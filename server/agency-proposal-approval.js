// The authenticated panel handler has already checked the human's preview and
// the agency's identity. This signature never goes through Accept (or its mail
// hooks), closes a notice, activates the private link or sends a message.
import { fail, now, sha256 } from "./http.js";
import { activeSql } from "./applicants.js";
import { pendingEvidence } from "./agency-proof.js";
import { capturesReady } from "./property-captures.js";
import { FRESH_SQL, clientLinkReady } from "./accept-agency-check.js";
import { IN_FORCE, AVAILABLE } from "./match-pages.js";
import { reviewReady, suitablePhotos, snapshotOf, privateToken, privateUrl } from "./private-presentations.js";

const stale = () => fail(409, "This proposal changed or cannot be signed. Reload the agency reply and review it again.");
const fields = ["title", "location", "bedrooms", "bathrooms", "operation", "sale_price", "rent", "rent_period", "currency", "summary"];
// Read before checking storage, then compare inside the write. Include the order,
// labels, versions and storage keys even for an approved file missing from R2.
const photoState = `(SELECT json_group_array(json_array(id,media_id,label,blob_key,etag,bytes,version)) FROM (
  SELECT f.id,f.media_id,f.label,f.blob_key,f.etag,f.bytes,p.version
    FROM property_capture_assets f JOIN image_permissions p ON p.media_id=f.media_id
    WHERE f.capture_id=(SELECT MAX(id) FROM property_captures WHERE listing_id=l.id)
      AND f.state='stored' AND p.version=(SELECT MAX(version) FROM image_permissions WHERE media_id=f.media_id)
      AND p.status='private_approved' AND p.original_etag=f.etag AND p.original_bytes=f.bytes
    ORDER BY f.position,f.id))`;
const source = `EXISTS (SELECT 1 FROM notifications n JOIN events e ON e.id=n.event_id
    JOIN admins signer ON signer.email=?2
    WHERE n.id=?1 AND n.target_kind='applicant' AND n.target_id=?3
      AND n.action_required=1 AND n.resolved_at IS NULL AND n.target_deleted=0 AND ${pendingEvidence}
      AND json_extract(e.data,'$.source')=?4 AND json_extract(e.data,'$.reply')=?5
      AND n.task_key LIKE 'hermes:proposal:%' AND e.actor='hermes:agency' AND e.type='hermes.agency_proposal_ready')
  AND EXISTS (SELECT 1 FROM outbound WHERE id=?4 AND status='accepted' AND template IN ('agency_check','enquiry'))
  AND ?5=(SELECT id FROM email_inbound WHERE outbound_id=?4 ORDER BY received_at DESC,id DESC LIMIT 1)`;
// Group predicates to stay below D1's expression-depth limit.
const eligible = `(${source}) AND (a.id=?3 AND m.id=?6 AND l.id=?7
  AND a.match_inputs_revision=?8 AND a.matches_revision=?9
  AND COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=l.id),0)=?10)
  AND (${activeSql("a")} AND a.stage IN ('new','searching','viewing') AND a.search_category='residential'
  AND (a.move_in_date IS NULL OR a.move_in_date>=date('now'))
  AND NOT EXISTS (SELECT 1 FROM privacy_requests WHERE contact_id=a.contact_id AND state='open')
  AND NOT EXISTS (SELECT 1 FROM marketing_preferences WHERE contact_id=a.contact_id AND purpose='property_alerts' AND value='objected'))
  AND (m.status='found' AND m.requirements_rank=0 AND m.client_email_ref IS NULL
  AND m.client_emailed_hash IS NULL AND m.agency_email_ref IS NULL
  AND NOT EXISTS (SELECT 1 FROM presentation_options o JOIN presentation_grants g ON g.id=o.grant_id
    WHERE o.match_id=m.id AND g.revoked_at IS NULL))
  AND (l.archived_at IS NULL AND l.matchable=1 AND l.use='residential'
  AND ((l.operation='sale' AND l.availability='for_sale' AND a.operation='buy')
    OR (l.operation='rent' AND l.availability IN ('to_let','lease') AND a.operation='rent')))
  AND (${IN_FORCE}='available' AND ${FRESH_SQL} AND ?11=(SELECT MAX(c.confirmed_at) FROM availability_confirmations c
    WHERE c.listing_id=l.id AND (c.operation IS NULL OR c.operation=l.operation)))
  AND ${photoState}=?12 AND (${fields.map(k => `l.${k} IS json_extract(?13,'$.${k}')`).join(" AND ")})`;

export async function approveAgencyDraft(env, admin, d, request) {
  if (!reviewReady(env) || !capturesReady(env) || env.AGE10_PHOTOS_READY !== "1" || env.AGE12_PRESENTATIONS_READY !== "1"
    || clientLinkReady(env) || !admin || !d.photos?.length) stale();
  const sql = (text, ...args) => env.DB.prepare(text).bind(...args);
  // The native hash includes the grant id. Predict AUTOINCREMENT without reserving
  // it. The actual insert must return that id or the entire transaction rolls back.
  const before = await sql(`SELECT COALESCE((SELECT seq FROM sqlite_sequence WHERE name='presentation_grants'),0)+1 AS id,
    ${photoState} AS photos FROM listings l WHERE l.id=?`, d.listing).first();
  if (!before || !Number.isSafeInteger(before.id)) stale();
  const photos = await suitablePhotos(env, d.listing);
  if (!photos.length || JSON.stringify(photos) !== JSON.stringify(d.photos)) stale();
  const grant_id = before.id, home = Object.fromEntries(fields.map(k => [k, d.home[k]]));
  const snapshot = JSON.stringify({ grant_id, homes: [{ match_id: d.match, listing_id: d.listing, ...home,
    availability_confirmed_at: d.confirmed_at, photos }] });
  const token = privateToken(), digest = await sha256(snapshot), tokenHash = await sha256(token);
  const draft = "draft:" + (await sha256(crypto.randomUUID())).slice(0,58), ts = now();
  const refs = [d.notice, admin, String(d.applicant), d.source, d.reply];
  try {
    await env.DB.batch([
      sql(`INSERT INTO presentation_grants(applicant_id,token_hash,created_at,created_by)
        SELECT a.id,?14,?15,?2 FROM matches m JOIN applicants a ON a.id=m.applicant_id JOIN listings l ON l.id=m.listing_id
        WHERE ${eligible}`, ...refs, d.match, d.listing, d.inputs, d.revision, d.stock, d.confirmed_at,
        before.photos, JSON.stringify(home), draft, ts),
      // grant_id is NOT NULL. Never attach to a previous insert or a concurrent grant.
      sql(`INSERT INTO presentation_options(grant_id,match_id,listing_id,position)
        VALUES(CASE WHEN changes()=1 AND last_insert_rowid()=?1 THEN ?1 END,?2,?3,0)`, grant_id, d.match, d.listing),
      sql(`UPDATE matches SET status='shortlisted',reviewed_at=?1,reviewed_by=?2,updated_at=?1
        WHERE id=?3 AND status='found'`, ts, admin, d.match),
      sql("UPDATE applicants SET first_reviewed_at=? WHERE id=? AND first_reviewed_at IS NULL", ts, d.applicant),
      sql(`INSERT INTO events(at,actor,entity_type,entity_id,type,data) VALUES
        (?1,?2,'applicant',?3,'match.reviewed',?4),
        (?1,?2,'applicant',?3,'hermes.agency_proposal_signed',?5),
        (?1,?2,'applicant',?3,'applicant.presentation_approved',?6)`, ts, admin, String(d.applicant),
        JSON.stringify({ listing_id: d.listing, from: "found", to: "shortlisted", reason: null,
          search_version: d.inputs, listing_version: d.stock }),
        JSON.stringify({ version: 1, grant_id, notice: d.notice, match_id: d.match, listing_id: d.listing,
          source: d.source, reply: d.reply, inputs: d.inputs, stock: d.stock }),
        JSON.stringify({ version: 1, grant_id, review_version: 1, homes: 1 })),
      // Require all three audit entries and the review itself. A missing record
      // makes the NOT NULL token_hash update abort the entire batch.
      sql(`INSERT INTO presentation_reviews(grant_id,version,snapshot,snapshot_hash,approved_by,approved_at)
        SELECT ?,1,?,?,?,? WHERE changes()=3`, grant_id, snapshot, digest, admin, ts),
      sql(`UPDATE presentation_grants SET token_hash=CASE WHEN changes()=1 AND EXISTS (
        SELECT 1 FROM presentation_options o JOIN matches m ON m.id=o.match_id JOIN applicants a ON a.id=m.applicant_id
        JOIN listings l ON l.id=m.listing_id WHERE o.grant_id=?1 AND ${AVAILABLE}) THEN ?2 END
        WHERE id=?1 AND token_hash=?3 AND created_by=?4`, grant_id, tokenHash, draft, admin),
    ]);
  } catch (e) {
    if (/NOT NULL constraint failed: (presentation_options\.grant_id|presentation_grants\.token_hash)/i.test(e.message)) stale();
    throw e;
  }
  // Storage cannot participate in D1's transaction. Withhold the only copy of
  // the token if the photos, native snapshot, reviewer or reply changed.
  try {
    const current = await snapshotOf(env, grant_id);
    if (current.blockers.length || current.snapshot_hash !== digest || !await sql(`SELECT 1 FROM presentation_grants g
    JOIN presentation_reviews r ON r.grant_id=g.id WHERE ${source} AND g.id=?6 AND g.token_hash=?7
      AND g.created_by=?2 AND g.sent_at IS NULL AND g.revoked_at IS NULL AND r.approved_by=?2 AND r.snapshot_hash=?8
      AND r.version=(SELECT MAX(version) FROM presentation_reviews WHERE grant_id=g.id)`,
      ...refs, grant_id, tokenHash, digest).first()) stale();
    return { grant_id, link: privateUrl(request, token) };
  } catch (error) {
    // Nothing was disclosed. Revoke only this new, undelivered selection,
    // retaining its review for audit. Never undo another person's later edits.
    const heldAt = now();
    await env.DB.batch([
      sql(`UPDATE presentation_grants SET revoked_at=?, revoked_by=? WHERE id=? AND token_hash=?
        AND sent_at IS NULL AND revoked_at IS NULL AND created_by=? AND created_at=?`,
        heldAt,admin,grant_id,tokenHash,admin,ts),
      sql(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
        SELECT ?,?,'applicant',?,'hermes.agency_proposal_withheld',? WHERE changes()=1`,
        heldAt,admin,String(d.applicant),JSON.stringify({version:1,grant_id,notice:d.notice,match_id:d.match})),
      sql(`UPDATE matches SET status='found',reviewed_at=NULL,reviewed_by=NULL,updated_at=?
        WHERE changes()=1 AND id=? AND status='shortlisted' AND reviewed_at=? AND reviewed_by=? AND updated_at=?
          AND client_email_ref IS NULL AND client_emailed_hash IS NULL AND agency_email_ref IS NULL
          AND NOT EXISTS (SELECT 1 FROM presentation_options o JOIN presentation_grants g ON g.id=o.grant_id
            WHERE o.match_id=matches.id AND g.revoked_at IS NULL)`,heldAt,d.match,ts,admin,ts),
    ]);
    throw error;
  }
}
