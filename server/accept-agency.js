// AGE-17 (AGE17_AGENCY_ENQUIRY_READY and AGE17_CLIENT_LINK_EMAIL_READY, in both wrangler.toml; migration 0133), decided
// 8-dic-2026, for a match a team member accepts whose home is NOT on the website (AGE-16 emails those that are):
//  1. Accept sends the agency the availability enquiry by itself, through the steps a person takes (server/consultations.js
//     auto), when the property's directory entry names one advertiser with an email address; else today's manual path stays and
//     an Inbox task says why. Only availability: a clarification of requirements is still approved by hand.
//  2. When the home is confirmed available (the agency's answer recorded by a person, or any confirmation in force), a private
//     presentation is made with the photos AGE-10 allows, the Accept counts as its review (AGE-11, rule in
//     server/operation-policy.js) and the client is emailed its private link, UNDO_MINUTES after that, so the Accept can still
//     be undone. No suitable photo, no address to write to, or a home that fails a must-have: nothing is sent and a task asks
//     a person; nothing is tried again by itself.
// Each step counts only the Accepts made after its own switch was first seen on (app_settings age17_*_since), and a switch
// off changes nothing but what is still queued, which the clock takes back. Making the presentation reads the photo store, so
// it runs in the panel's own requests (an answer, a confirmation, an Accept); the clock only settles, in SQL.
import { SITE, emailAddress } from "./email.js";
import { sha256, now } from "./http.js";
import { taskStatements } from "./notification-tasks.js";
import { enquiries } from "./consultations.js";
import { AVAILABLE, IN_FORCE } from "./match-pages.js";
import { activeSql } from "./applicants.js";
import { CARD, ENQUIRY_GATES, matchCard } from "./routes/matches.js";
import { archiveRefreshReady } from "./matching.js"; // BUS-28: the card reads the housing gate as the recompute does
import { ON_WEBSITE, BLOCKED, objected, price, why, shownOnWebsite } from "./accept-email.js";
import { matchReasons } from "./match-reasons.js";
import { reviewReady, snapshotOf, suitablePhotos, APPROVED_SNAPSHOT, recordSend, expiresAt } from "./private-presentations.js";
import { capturesReady } from "./property-captures.js";
import { presentationReviewRule } from "./operation-policy.js";
import { UNDO_MINUTES } from "./accept-email-check.js";
import { agencyEnquiryReady, clientLinkReady, LINK_EMAIL, FRESH_SQL } from "./accept-agency-check.js";

const { auto } = enquiries(ENQUIRY_GATES);
// AGE-12's own condition for its presentations (server/presentation-access.js, which the clock's bundle does not carry).
const presentationsReady = env => env?.AGE12_PRESENTATIONS_READY === "1" && env?.AGE10_PHOTOS_READY === "1" && capturesReady(env);
const SINCE = { enquiry: "age17_enquiry_since", link: "age17_link_since" };
// The Accept was made after the switch was first seen on. Over matches m.
const since = key => `m.reviewed_at >= (SELECT json_extract(value, '$.at') FROM app_settings WHERE key = '${key}')`;
// What the home must be for its presentation to be made and its link to leave, over matches m, listings l, applicants a: an
// Accept made after the switch, still standing for the search and the property as they are now, offered and confirmed
// available. Not on the website (AGE-16's) is not here: SQL says only when a home is not published, and the website also hides
// a published one, so it is decided in the code with the website's own answer (shownOnWebsite) wherever a home waits.
// The deepest rule goes last: D1 refuses an expression deeper than 100.
const ELIGIBLE = `${since(SINCE.link)} AND ${FRESH_SQL} AND ${AVAILABLE}`;
// A presentation made by this feature is the one of its own grant. A revoked one no longer stands in the way.
const OWN_GRANT = "FROM presentation_options o JOIN presentation_grants g ON g.id = o.grant_id WHERE o.match_id = m.id AND g.created_by = 'automation'";
// AGE-12: a link past its 90 days is as gone as a revoked one (the same test as VALID of server/presentation-access.js; the clock is SQL's, so no bind).
const UNEXPIRED = "(g.expires_at IS NULL OR g.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
// The home is already presented to its client: a link of anyone's that was sent and is not revoked or expired (the shape of EST-04's
// "waiting for the client", server/match-pages.js), or one of this feature's still being made. Over matches m.
const PRESENTED = `EXISTS (SELECT 1 FROM presentation_options o JOIN presentation_grants g ON g.id = o.grant_id WHERE o.match_id = m.id
  AND g.revoked_at IS NULL AND ${UNEXPIRED} AND (g.sent_at IS NOT NULL OR g.created_by = 'automation'))`;
// Another match of this address (its hash, as an SQL expression) and this listing whose link email is queued, leaving or left and
// not yet settled, over matches m: a contact with two searches that accepted one home is emailed one link. strict: any queued
// email stands in the way (when one is queued); else only the one of a lower id does, so two queued never refuse each other.
const OTHER_LINK = (hash, strict) => `EXISTS (SELECT 1 FROM matches x INDEXED BY matches_agency_email JOIN outbound ox ON ox.ref = x.agency_email_ref
  WHERE x.agency_email_ref IS NOT NULL AND x.listing_id = m.listing_id AND x.id <> m.id AND ox.recipient_hash = ${hash}
    AND (ox.status IN ('sending', 'accepted', 'unknown') OR (ox.status = 'queued'${strict ? "" : " AND x.id < m.id"})))`;
const TASK_KEY = { enquiry: id => `age17:enquiry:${id}`, link: id => `age17:link:${id}` };
const TITLE = { enquiry: "Agency enquiry not sent by itself", link: "Private link not emailed to the client" };
const RESULT = { failed: { title: TITLE.link, reason: "Gmail did not send the email with the private link of an accepted home. Tell the client about it yourself" },
  unknown: { title: "Private link may not have reached the client", reason: "It is not known whether Gmail sent the email with the private link of "
    + "an accepted home. Look for it in Gmail's Sent folder and, if it is not there, tell the client yourself" } };
const GONE = "The home is confirmed as not available, so its private link was not emailed to the client. Tell them yourself.";
const WITHDRAWN = "The home is confirmed as not available, so its private link was taken back before it left and nothing was emailed to the client. Tell them yourself";
const b64u = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// The email, from the match card of the home and the client's private link: what the listing states, why it fits (as AGE-16
// says it: what is still to confirm is said as not confirmed) and the link. Never a photo, a note, a score, who reviewed it, the
// agency or another client. The raw link is in the email's text, the only place it is kept besides the client's own inbox.
export function linkEmail(card, link) {
  const l = card.listing, cost = price(l);
  return { subject: "A property confirmed available for your search with Hampton Estates", text: [
    "Hello,", "", "We have chosen a property for your search with Hampton Estates and checked that it is still available:", "",
    l.title, ...(cost ? [`- Price: ${cost}`] : []), ...(l.bedrooms != null ? [`- Bedrooms: ${l.bedrooms}`] : []),
    ...(l.parish ? [`- Parish: ${l.parish}`] : []), ...why(card).map(sentence => `- ${sentence}`),
    `- See its photos and tell us what you think: ${link}`, "",
    "This link is private to you: please do not share it. If you would like to view the property, or it is not right for you, "
      + "simply answer on that page or reply to this email. Reply too if you would rather not receive properties by email.",
    "", "Kind regards,", "Hampton Estates", "42 Bath Street, St Helier, Jersey JE2 4ST"].join("\n") };
}

// The claim-time check, in SQL over its outbound row (server/accept-agency-check.js gives it to server/email.js): the home
// of this email is still as it was when it was queued: of this search, to the address that is still its contact's, who has not
// objected, its link in force, named in the text by its title as it is now, and never sent to this address before. That the
// website still does not show it is the clock's to check (settleOne, each tick, with the website's own answer): SQL cannot.
export const claimSql = env => `outbound.version = 1 AND EXISTS (SELECT 1 FROM matches m JOIN listings l ON l.id = m.listing_id
    JOIN applicants a ON a.id = m.applicant_id JOIN contacts who ON who.id = a.contact_id
  WHERE m.agency_email_ref = outbound.ref AND a.id = CAST(outbound.entity_id AS INTEGER) AND lower(trim(who.email)) = outbound.recipient
    AND instr(outbound.text, char(10) || l.title || char(10)) > 0 AND NOT ${objected(env, "a.contact_id")}
    AND NOT EXISTS (SELECT 1 FROM matches x WHERE x.client_emailed_hash = outbound.recipient_hash AND x.listing_id = m.listing_id AND x.id <> m.id)
    AND NOT ${OTHER_LINK("outbound.recipient_hash", false)}
    AND EXISTS (SELECT 1 FROM presentation_options o JOIN presentation_grants g ON g.id = o.grant_id WHERE o.match_id = m.id
      AND g.created_by = 'automation' AND g.sent_at IS NOT NULL AND g.revoked_at IS NULL)
    AND ${ELIGIBLE})`;

// In the batch of an Accept, for each switch that is on: when it was first seen on, kept once. So an Accept made before is
// never counted, whenever the agency answers.
export const markStatements = (env, ts) => Object.entries(SINCE).filter(([k]) => (k === "enquiry" ? agencyEnquiryReady : clientLinkReady)(env))
  .map(([, key]) => env.DB.prepare(`INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('${key}', json_object('at', ?1), ?1, 'automation')
    ON CONFLICT (key) DO NOTHING`).bind(ts));

// What was done or not done for a match, on the client's record; with a key, once, and with its task.
const event = (env, applicantId, type, data, actor, key) => env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data)
  SELECT ?, ?, 'applicant', ?, ?, ?${key ? " WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE task_key = ?)" : ""}`)
  .bind(now(), actor, String(applicantId), `match.agency_${type}`, JSON.stringify(data), ...(key ? [key] : []));
const held = (env, m, kind, reason, actor) => env.DB.batch([event(env, m.applicant_id, `${kind}_held`, { listing_id: m.listing_id }, actor, TASK_KEY[kind](m.id)),
  ...taskStatements(env, { taskKey: TASK_KEY[kind](m.id), eventId: null, category: "task", title: TITLE[kind], target: { kind: "applicant", id: String(m.applicant_id) },
    reason: `${reason} (${m.title})`.slice(0, 500) }, { ifInserted: true })]);

// After an Accept (the route, with who did it), switched on: the enquiry to the agency and, when the home is already confirmed
// available, its presentation. Each failure is its own: the review stays saved and the manual path is today's.
export async function afterAccept(env, matchId, admin) {
  const m = await env.DB.prepare(`SELECT m.id, m.applicant_id, m.listing_id, l.title, (${ON_WEBSITE}) AS on_site,
      ${agencyEnquiryReady(env) ? since(SINCE.enquiry) : "0"} AS counts FROM matches m JOIN listings l ON l.id = m.listing_id
    WHERE m.id = ? AND m.status = 'shortlisted'`).bind(matchId).first();
  if (!m || (m.on_site && await shownOnWebsite(env, m.listing_id))) return; // shown on the website: AGE-16's
  if (m.counts) {
    let r;
    try { r = await auto(env, admin, m.id); } catch { r = { held: "The enquiry could not be prepared." }; }
    if (r.held) await held(env, m, "enquiry", r.owner ? r.held : `${r.held} Ask the agency yourself, as before.`, admin); // AGE-21: an owner is called
    else if (r.sent || r.joined) await env.DB.batch([event(env, m.applicant_id, `enquiry_${r.sent ? "sent" : "joined"}`, { listing_id: m.listing_id }, admin)]);
  }
  await present(env, { listingId: m.listing_id, matchId: m.id, admin });
}

// The homes of a listing whose private link may be made now, or the one match: confirmed available, accepted after the
// switch, not sent to this client before. From the answer or confirmation (the route, after it propagated) and from an Accept.
export async function afterConfirmation(env, listingId, admin) {
  await present(env, { listingId, admin });
  await notAvailable(env, listingId);
}

// A home confirmed as not available whose private link was to follow its confirmation: nothing is sent and a person is told, once.
async function notAvailable(env, listingId) {
  if (!clientLinkReady(env)) return;
  let results;
  try {
    ({ results } = await env.DB.prepare(`SELECT m.id, m.applicant_id, m.listing_id, l.title, m.reviewed_by, (${ON_WEBSITE}) AS on_site FROM matches m JOIN listings l ON l.id = m.listing_id
      JOIN applicants a ON a.id = m.applicant_id WHERE m.listing_id = ? AND m.status = 'shortlisted' AND m.agency_email_ref IS NULL AND m.client_email_ref IS NULL
        AND m.client_emailed_hash IS NULL AND ${activeSql("a")} AND NOT EXISTS (SELECT 1 FROM notifications WHERE task_key = 'age17:link:' || m.id)
        AND NOT ${PRESENTED} AND ${since(SINCE.link)} AND ${IN_FORCE} = 'unavailable'`).bind(listingId).all());
  } catch (e) { if (/no such (column|table)/.test(e?.message ?? "")) return; throw e; }
  if (results[0]?.on_site && await shownOnWebsite(env, listingId)) return;
  for (const m of results) await held(env, m, "link", GONE, m.reviewed_by);
}

async function present(env, { listingId, matchId = null, admin }) {
  if (!clientLinkReady(env) || !presentationsReady(env) || !presentationReviewRule(env).accept_is_review) return;
  let ids;
  try {
    ({ results: ids } = await env.DB.prepare(`SELECT m.id, (${ON_WEBSITE}) AS on_site FROM matches m JOIN listings l ON l.id = m.listing_id JOIN applicants a ON a.id = m.applicant_id
      WHERE m.listing_id = ?1 AND (?2 IS NULL OR m.id = ?2) AND m.client_email_ref IS NULL AND m.agency_email_ref IS NULL AND m.client_emailed_hash IS NULL
        AND NOT EXISTS (SELECT 1 FROM notifications WHERE task_key = 'age17:link:' || m.id)
        AND NOT ${PRESENTED} AND ${ELIGIBLE}`).bind(listingId, matchId).all());
  } catch (e) { if (/no such (column|table)/.test(e?.message ?? "")) return; throw e; } // before migration 0133 nothing waits
  // A home the website shows is AGE-16's; one it hides (it gives the address, a closure window is open) is not on the website.
  if (ids[0]?.on_site && await shownOnWebsite(env, listingId)) return;
  // One home that cannot be prepared does not hold the others; nothing of it or its client goes to the logs.
  for (const { id } of ids) try { await presentOne(env, id, admin); } catch { console.error("Agency link not prepared"); }
}

async function presentOne(env, id, admin) {
  const row = await env.DB.prepare(`SELECT ${CARD}, m.listing_id, lower(trim(c.email)) AS email, ${objected(env, "a.contact_id")} AS objected
    FROM matches m JOIN listings l ON l.id = m.listing_id JOIN applicants a ON a.id = m.applicant_id JOIN contacts c ON c.id = a.contact_id WHERE m.id = ?`).bind(id).first();
  if (!row) return;
  const card = matchCard(row, undefined, undefined, undefined, { housingGate: archiveRefreshReady(env) }), m = { id, applicant_id: row.applicant_id, listing_id: row.listing_id, title: card.listing.title };
  const to = emailAddress(row.email), hash = to ? await sha256(to) : "";
  const suppressed = to && await env.DB.prepare("SELECT 1 FROM email_suppressions WHERE address_hash = ?").bind(hash).first();
  const reason = !["meets", "pending"].includes(card.requirements_status) ? "The app does not email this home by itself, as it does not meet the search: decide whether to send it to the client yourself. "
      + matchReasons(card).line : !to ? BLOCKED.no_email : suppressed ? BLOCKED.suppressed : row.objected ? BLOCKED.objected : null;
  if (reason) return held(env, m, "link", reason, row.reviewed_by);
  // Sent to this address before (an earlier search, AGE-16's email or this one): nothing to send and nothing to say.
  if (await env.DB.prepare("SELECT 1 FROM matches WHERE client_emailed_hash = ? AND listing_id = ?").bind(hash, row.listing_id).first()) return;
  if (!(await suitablePhotos(env, row.listing_id)).length)
    return held(env, m, "link", "The home has no photo that may be shown to clients (AGE-10), so its private link was not emailed.", row.reviewed_by);

  const ts = now(), token = b64u(crypto.getRandomValues(new Uint8Array(32))), tokenHash = await sha256(token);
  const [{ meta }] = await env.DB.batch([
    env.DB.prepare("INSERT INTO presentation_grants (applicant_id, token_hash, created_at, created_by) VALUES (?, ?, ?, 'automation')").bind(row.applicant_id, tokenHash, ts),
    env.DB.prepare(`INSERT INTO presentation_options (grant_id, match_id, listing_id, position)
      SELECT id, ?, ?, 0 FROM presentation_grants WHERE token_hash = ?`).bind(id, row.listing_id, tokenHash)]);
  const grantId = meta.last_row_id, review = reviewReady(env);
  // The grant exists now and nothing else does: whatever fails from here on revokes it and leaves a task, so a home is never left
  // with a link in force that nobody was told of, nor retried without anyone knowing. Except the grant of the email the match
  // waits in (its dedupe key): another request that made a grant for the same match meanwhile must not keep its own live.
  const dedupe = await sha256(`${LINK_EMAIL}\0${id}\0${grantId}`);
  const revoke = () => env.DB.prepare(`UPDATE presentation_grants SET revoked_at = ?, revoked_by = 'automation' WHERE id = ? AND revoked_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM matches m JOIN outbound o ON o.ref = m.agency_email_ref WHERE m.id = ? AND o.dedupe_key = ?)`).bind(now(), grantId, id, dedupe).run();
  const ref = crypto.randomUUID().replaceAll("-", "");
  try {
    const snap = await snapshotOf(env, grantId);
    if (snap.blockers.length) throw new Error("blocked");
    const { subject, text } = linkEmail(card, `${SITE}/presentation#${token}`), due = new Date(Date.parse(ts) + UNDO_MINUTES * 60e3).toISOString();
    const live = "EXISTS (SELECT 1 FROM presentation_grants WHERE id = ? AND sent_at IS NOT NULL AND revoked_at IS NULL)";
    await env.DB.batch([
      // The Accept is the review of this presentation (AGE-11), by the person who accepted; the link then works, once sent.
      ...(review ? [env.DB.prepare(`INSERT INTO presentation_reviews (grant_id, version, snapshot, snapshot_hash, approved_by, approved_at) VALUES (?, 1, ?, ?, ?, ?)`)
          .bind(grantId, JSON.stringify(snap.snapshot), snap.snapshot_hash, row.reviewed_by, ts),
        env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) SELECT ?, ?, 'applicant', ?, 'applicant.presentation_approved',
          json_object('version', 1, 'grant_id', ?, 'review_version', 1, 'homes', 1, 'by', 'accept') WHERE changes() = 1`)
          .bind(ts, row.reviewed_by, String(row.applicant_id), grantId)] : []),
      env.DB.prepare(`UPDATE presentation_grants SET sent_at = ?, sent_by = 'automation', expires_at = ? WHERE id = ? AND sent_at IS NULL AND revoked_at IS NULL${review ? APPROVED_SNAPSHOT : ""}`)
        .bind(ts, expiresAt(ts), grantId, ...(review ? [snap.snapshot_hash] : [])),
      ...(review ? [recordSend(env, grantId, snap.snapshot_hash)] : []),
      env.DB.prepare(`INSERT INTO outbound (ref, dedupe_key, template, entity_id, version, recipient, recipient_hash, subject, text, status, approved_by,
          approved_at, next_attempt_at, created_at, updated_at)
        SELECT ?, ?, '${LINK_EMAIL}', ?, 1, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ? WHERE ${live} AND EXISTS (SELECT 1 FROM matches m JOIN listings l ON l.id = m.listing_id
          JOIN applicants a ON a.id = m.applicant_id WHERE m.id = ? AND m.agency_email_ref IS NULL AND NOT ${OTHER_LINK("?", true)}
            AND NOT EXISTS (SELECT 1 FROM presentation_options o JOIN presentation_grants g ON g.id = o.grant_id WHERE o.match_id = m.id AND g.id <> ?
              AND g.revoked_at IS NULL AND ${UNEXPIRED} AND g.sent_at IS NOT NULL AND g.created_by <> 'automation') AND ${ELIGIBLE}) ON CONFLICT (dedupe_key) DO NOTHING`)
        .bind(ref, dedupe, String(row.applicant_id), to, hash, subject, text, row.reviewed_by, row.reviewed_at, due, ts, ts, grantId, id, hash, grantId),
      env.DB.prepare("UPDATE matches SET agency_email_ref = ? WHERE id = ? AND agency_email_ref IS NULL AND EXISTS (SELECT 1 FROM outbound WHERE ref = ? AND status = 'queued')").bind(ref, id, ref),
      env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) SELECT ?, ?, 'applicant', ?, 'match.agency_link_queued', ?
        WHERE EXISTS (SELECT 1 FROM matches WHERE id = ? AND agency_email_ref = ?)`).bind(ts, admin ?? row.reviewed_by, String(row.applicant_id), JSON.stringify({ listing_id: row.listing_id }), id, ref)]);
  } catch {
    await revoke();
    return held(env, m, "link", "The private link of this home could not be prepared, so nothing was emailed to the client.", row.reviewed_by);
  }
  // The email did not go in the queue (the home changed meanwhile, or another request was first): no link stays in force without one.
  if (!(await env.DB.prepare("SELECT 1 FROM matches WHERE id = ? AND agency_email_ref = ?").bind(id, ref).first())) await revoke();
}

// One home whose link email is queued or has a result, brought to what the facts say now. Gmail took it: the home is marked
// emailed (as AGE-16's are, so no alert or Accept email repeats it). Gmail refused it: the link is revoked and a person is told.
// Nobody knows: the link stays and a person is asked to look. No longer eligible, or switched off: the email is taken back
// and the link revoked; an email claimed meanwhile is left to settle on the next tick.
async function settleOne(env, id) {
  const m = await env.DB.prepare(`SELECT m.id, m.applicant_id, m.listing_id, l.title, m.agency_email_ref AS ref, o.status AS email, o.claimed_at, o.recipient_hash,
      (${ELIGIBLE} AND NOT EXISTS (SELECT 1 FROM matches x WHERE x.client_emailed_hash = o.recipient_hash AND x.listing_id = m.listing_id AND x.id <> m.id)
        AND NOT ${OTHER_LINK("o.recipient_hash", false)}) AS eligible, (${ON_WEBSITE}) AS on_site, ${IN_FORCE} AS in_force
    FROM matches m JOIN listings l ON l.id = m.listing_id JOIN applicants a ON a.id = m.applicant_id LEFT JOIN outbound o ON o.ref = m.agency_email_ref
    WHERE m.id = ?`).bind(id).first();
  if (!m?.ref || m.email === "sending") return;
  const ts = now(), clear = env.DB.prepare("UPDATE matches SET agency_email_ref = NULL WHERE id = ? AND agency_email_ref = ?").bind(id, m.ref);
  // Unless that email was claimed meanwhile (it is then leaving, and is settled when its result is known).
  const unclaimed = "NOT EXISTS (SELECT 1 FROM outbound WHERE ref = ? AND status NOT IN ('queued', 'cancelled'))";
  // Every link of this feature that the home has: more than one can exist (two requests made one each), and the one emailed must not stay.
  const revoke = (guard = "") => env.DB.prepare(`UPDATE presentation_grants SET revoked_at = ?, revoked_by = 'automation' WHERE revoked_at IS NULL
    AND id IN (SELECT g.id FROM presentation_options o JOIN presentation_grants g ON g.id = o.grant_id WHERE o.match_id = ? AND g.created_by = 'automation')${guard && ` AND ${guard}`}`)
    .bind(ts, id, ...(guard ? [m.ref] : []));
  const log = (type, where = "", ...args) => env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) SELECT ?, 'automation', 'applicant', ?, 'match.agency_${type}', ?${where}`)
    .bind(ts, String(m.applicant_id), JSON.stringify({ listing_id: m.listing_id }), ...args);
  const task = result => taskStatements(env, { taskKey: TASK_KEY.link(id), eventId: null, category: "task", title: result.title,
    target: { kind: "applicant", id: String(m.applicant_id) }, reason: `${result.reason}: ${m.title}.`.slice(0, 500) }, { ifInserted: true });
  if (m.email === "accepted" || m.email === "unknown")
    await env.DB.batch([env.DB.prepare("UPDATE matches SET client_emailed_at = ?, client_emailed_hash = ?, agency_email_ref = NULL WHERE id = ? AND agency_email_ref = ?")
      .bind(m.email === "accepted" ? m.claimed_at : null, m.recipient_hash, id, m.ref), log(m.email === "accepted" ? "link_sent" : "link_unknown"),
      ...(m.email === "accepted" ? [] : task(RESULT.unknown))]);
  // Queued and still eligible; unless the website shows the home now (its own answer, read only for a link waiting here): AGE-16's.
  else if (m.email === "queued" && clientLinkReady(env) && m.eligible && !(m.on_site && await shownOnWebsite(env, m.listing_id))) return;
  else if (m.email === "queued")
    await env.DB.batch([env.DB.prepare("UPDATE outbound SET status = 'cancelled', updated_at = ? WHERE ref = ? AND status = 'queued'").bind(ts, m.ref),
      revoke(unclaimed), env.DB.prepare(`UPDATE matches SET agency_email_ref = NULL WHERE id = ? AND agency_email_ref = ? AND ${unclaimed}`).bind(id, m.ref, m.ref),
      log("link_withdrawn", " WHERE NOT EXISTS (SELECT 1 FROM matches WHERE id = ? AND agency_email_ref = ?)", id, m.ref),
      ...(m.in_force === "unavailable" ? task({ title: TITLE.link, reason: WITHDRAWN }) : [])]);
  else // failed, cancelled by someone or gone: no link stays in force
    await env.DB.batch([revoke(), clear, log(m.email === "failed" ? "link_failed" : "link_withdrawn"),
      ...(m.email === "failed" ? task(RESULT.failed) : [])]);
}

// The clock (server/jobs.js), after the email pass, also switched off: every home whose link email is still to settle. With
// none, one lookup that its index answers alone (matches_agency_email) and nothing else.
export async function agencyLinkPass(env) {
  let results;
  try { ({ results } = await env.DB.prepare("SELECT id FROM matches WHERE agency_email_ref IS NOT NULL").all()); }
  catch (e) { if (/no such column/.test(e?.message ?? "")) return; throw e; } // before migration 0133 nothing waits
  // One home that cannot be settled does not hold the others; nothing of it or its client goes to the logs.
  for (const { id } of results) try { await settleOne(env, id); } catch { console.error("Agency link not settled"); }
}
