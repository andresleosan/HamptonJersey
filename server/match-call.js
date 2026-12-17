// AGE-19 (docs/roadmap/work/AGE-19/decisiones.md): where an accepted match stands after the team calls the agency, with
// the agency's contact on the card. Migration 0135 and AGE19_MATCH_STATUS_READY; off or before it, nothing here is read
// or written and the routes answer 404. Two states keep the match accepted (contact the agency, waiting for a viewing);
// not interested and not available close it, which is a rejection, so no reader of "shortlisted" treats it as live
// (AGE-16 and AGE-17 take back what has not gone, as on Undo). Deal agreed is set only with its sale or tenancy.
// Sends nothing.
import { json, fail, readJson, now } from "./http.js";
import { activeSql, isActive, REJECT_REASONS } from "./applicants.js";
import { confirmationStatements, propagate, REASONS as UNAVAILABLE } from "./availability-confirmations.js";
import { unavailabilityReady } from "./property-facts.js";
import { journeyReady } from "./match-journey.js";
import { acceptEmailReady } from "./accept-email-check.js";
import { clientLinkReady } from "./accept-agency-check.js";

export const callReady = env => env?.AGE19_MATCH_STATUS_READY === "1";
// The trigger is the migration's last statement: present, 0135 is applied.
export async function callOn(env) {
  if (!callReady(env)) return false;
  return !!(await env.DB.prepare("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'matches_call_reset'").first());
}

export const OPEN = ["contact_agency", "awaiting_viewing"], CLOSING = ["not_interested", "not_available"];
const STALE = "Someone changed this match meanwhile. Reload to see it.", NO_REASONS = REJECT_REASONS.map(([k]) => k);
export const DEAL_LIVE = "This match has a deal agreed. If it fell through, record that in Sales or end the tenancy in Rentals first.";

// SQL, with m the match in scope: its sale (in progress or completed) or the tenancy it started (not ended) still stands.
export const liveDeal = (env, m = "m") => `(EXISTS (SELECT 1 FROM sales s WHERE s.applicant_id = ${m}.applicant_id
    AND s.listing_id = ${m}.listing_id AND s.status IN ('in_progress', 'completed'))${env?.ADM06_TENANCY_ORIGIN_READY === "1"
  ? ` OR EXISTS (SELECT 1 FROM tenancy_origins o JOIN tenancies t ON t.id = o.tenancy_id WHERE o.applicant_id = ${m}.applicant_id
    AND o.listing_id = ${m}.listing_id AND (t.ended_on IS NULL OR t.ended_on > date('now')))` : ""})`;

// Undo of an accepted match (review): refused while its deal stands. A fallen-through sale or an ended tenancy lets it go.
export async function undoBlocked(env, matchId) {
  if (!(await callOn(env))) return false;
  return !!(await env.DB.prepare(`SELECT 1 FROM matches m WHERE m.id = ? AND m.call_status = 'deal_agreed' AND ${liveDeal(env)}`)
    .bind(matchId).first());
}

// For match cards: id => { status, reason, changed_at, changed_by } and listing => its advertisers' contacts, each read
// once for all the cards. null while off: the cards are as before.
export async function callReader(env, rows) {
  if (!rows.length || !(await callOn(env))) return null;
  const ids = rows.map(r => r.id), listings = [...new Set(rows.filter(r => r.status === "shortlisted").map(r => JSON.parse(r.listing).id))];
  const marks = ids.map(() => "?").join(","), lmarks = listings.map(() => "?").join(",");
  const [calls, contacts, hampton] = await Promise.all([
    env.DB.prepare(`SELECT id, call_status, call_reason, call_changed_at, call_changed_by FROM matches WHERE id IN (${marks})`).bind(...ids).all(),
    // The directory's advertisers of each home (AGE-04), itself or through one of its sources, whose data is still there (AGE-14).
    listings.length ? env.DB.prepare(`SELECT j.value AS listing_id, a.id, a.name, a.kind, a.details FROM advertisers a,
        json_each(a.details, '$.listing_ids') j WHERE a.suppressed_at IS NULL AND j.value IN (${lmarks})
      UNION SELECT s.property_id, a.id, a.name, a.kind, a.details FROM advertisers a, json_each(a.details, '$.source_ids') j
        JOIN research_sources s ON s.source_id = j.value WHERE a.suppressed_at IS NULL AND s.property_id IN (${lmarks})
      ORDER BY 1, 3 COLLATE NOCASE, 2`).bind(...listings, ...listings).all() : { results: [] },
    // AGE-18: Hampton's own homes (its photos): no agency to ask, so a card with no contact says so.
    listings.length ? env.DB.prepare(`SELECT DISTINCT listing_id FROM media WHERE origin = 'hampton' AND listing_id IN (${lmarks})`)
      .bind(...listings).all() : { results: [] },
  ]);
  const byId = new Map(calls.results.map(c => [c.id, c])), byListing = new Map(), own = new Set(hampton.results.map(r => r.listing_id));
  for (const a of contacts.results) {
    const list = byListing.get(a.listing_id) ?? [];
    if (list.some(x => x.id === a.id) || list.length >= 10) continue;
    const people = (JSON.parse(a.details).contacts ?? []).map(c => ({ name: c.name ?? null, email: c.email ?? null,
      phones: (c.phones ?? []).filter(p => p?.number).map(p => ({ label: p.label ?? null, number: p.number })) }))
      .filter(c => c.email || c.phones.length);
    byListing.set(a.listing_id, [...list, { id: a.id, name: a.name, kind: a.kind, contacts: people }]);
  }
  return card => {
    const c = byId.get(card.id);
    if (card.status === "shortlisted") return { call: { status: c?.call_status ?? "contact_agency", reason: c?.call_reason ?? null,
      changed_at: c?.call_changed_at ?? null, changed_by: c?.call_changed_by ?? null }, contacts: byListing.get(card.listing.id) ?? [],
      own: !!card.listing.published || own.has(card.listing.id) };
    return c?.call_status ? { call: { status: c.call_status, reason: c.call_reason, changed_at: c.call_changed_at, changed_by: c.call_changed_by } } : {};
  };
}

// { status, from, reason?, note? }: the new state, the one the card showed (null: never set) and, to close, why.
export function validateCall(b, journeyOn) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: "Invalid format" };
  if (![...OPEN, ...CLOSING].includes(b.status)) return { error: "Choose where this match stands" };
  if (b.from != null && ![...OPEN, ...CLOSING, "deal_agreed"].includes(b.from)) return { error: "Invalid format" };
  const reasons = b.status === "not_interested" ? NO_REASONS : b.status === "not_available" ? UNAVAILABLE : null;
  if (reasons ? !reasons.includes(b.reason) : b.reason != null)
    return { error: b.status === "not_available" ? "Choose why the property is not available" : reasons ? "Choose why it is not going ahead" : "Invalid format" };
  const note = b.note == null ? "" : typeof b.note === "string" ? b.note.trim() : null;
  if (note === null || note.length > 300) return { error: "Use 300 characters or fewer" };
  // EST-14 keeps a client's no with its reason; "other" needs a few words there.
  if (b.status === "not_interested" && b.reason === "other" && journeyOn && !note) return { error: "Say why in a few words" };
  return { value: { status: b.status, from: b.from ?? null, reason: reasons ? b.reason : null,
    note: b.status === "not_interested" && note ? note : null } };
}

const JOURNEY_NEXT = "(SELECT COALESCE(MAX(revision), 0) + 1 FROM match_journey_steps s WHERE s.applicant_id = ? AND s.listing_id = ?)";

// PUT /admin/matches/:id/call. One batch: the match (and, to close it, its rejection), the history and what closing
// writes elsewhere: EST-14's "not interested" (one source for the client's no), or EST-16's confirmation by phone.
async function setCall({ request, env, admin, params: [id] }) {
  if (!(await callOn(env))) fail(404, "Not found");
  const journeyOn = journeyReady(env) && !!(await env.DB.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'match_journey_steps'").first());
  const { value: v, error } = validateCall(await readJson(request), journeyOn);
  if (error) fail(400, error);
  // EST-15 and EST-16: the reason is kept and the other searches stop proposing the home only with both on.
  if (v.status === "not_available" && !unavailabilityReady(env)) fail(409, "Confirmed unavailability is switched off. Record it on the listing.");
  const m = await env.DB.prepare(`SELECT m.id, m.applicant_id, m.listing_id, m.status, m.call_status, a.archived_at, a.search_state,
      a.match_inputs_revision, COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id = m.listing_id), 0) AS listing_version,
      ${liveDeal(env)} AS live FROM matches m JOIN applicants a ON a.id = m.applicant_id WHERE m.id = ?`).bind(Number(id)).first();
  if (!m) fail(404, "Match not found");
  if (m.archived_at) fail(409, "Restore this search to change its matches");
  if (!isActive(m)) fail(409, "Reopen this search to change its matches.");
  if (m.status !== "shortlisted") fail(409, m.status === "found" ? "Accept the match first." : STALE);
  // The card shows a match never called as "contact_agency": either word stands for it.
  if ((m.call_status ?? "contact_agency") !== (v.from ?? "contact_agency")) fail(409, STALE);
  if (m.call_status === "deal_agreed" && m.live) fail(409, DEAL_LIVE);
  if (v.status === (m.call_status ?? "contact_agency")) return json({ match_id: m.id, status: m.status, call: v.status });
  const ts = now(), closing = CLOSING.includes(v.status), rejectReason = v.status === "not_interested" ? v.reason : closing ? "other" : null;
  const stmts = [
    env.DB.prepare(`UPDATE matches SET call_status = ?, call_reason = ?, call_changed_at = ?, call_changed_by = ?,
        status = CASE WHEN ? THEN 'rejected' ELSE status END, reject_reason = CASE WHEN ? THEN ? ELSE reject_reason END,
        reviewed_by = CASE WHEN ? THEN ? ELSE reviewed_by END, reviewed_at = CASE WHEN ? THEN ? ELSE reviewed_at END, updated_at = ?
      WHERE id = ? AND status = 'shortlisted' AND call_status IS ?
        AND EXISTS (SELECT 1 FROM applicants a WHERE a.id = matches.applicant_id AND ${activeSql("a")})`)
      .bind(v.status, v.reason, ts, admin, closing ? 1 : 0, closing ? 1 : 0, rejectReason, closing ? 1 : 0, admin, closing ? 1 : 0, ts, ts,
        m.id, m.call_status),
    // Nothing changed (a change landed after our read): the NOT NULL of landlords.name fails the batch.
    env.DB.prepare("INSERT INTO landlords (name) SELECT NULL WHERE changes() = 0"),
    env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) VALUES (?, ?, 'applicant', ?, 'match.call_status_changed', ?)`)
      .bind(ts, admin, String(m.applicant_id), JSON.stringify({ listing_id: m.listing_id, match_id: m.id, from: m.call_status ?? "contact_agency",
        to: v.status, reason: v.reason })),
    // Closing is a rejection: the same event as one, so history and its readers see it as such.
    ...(closing ? [env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) VALUES (?, ?, 'applicant', ?, 'match.reviewed', ?)`)
      .bind(ts, admin, String(m.applicant_id), JSON.stringify({ listing_id: m.listing_id, from: "shortlisted", to: "rejected", reason: rejectReason,
        via: "call", search_version: m.match_inputs_revision, listing_version: m.listing_version }))] : []),
    ...(v.status === "not_interested" && journeyOn ? [
      env.DB.prepare(`INSERT INTO match_journey_steps (applicant_id, listing_id, match_id, revision, action, reason_code, note,
          search_version, created_at, created_by) VALUES (?, ?, ?, ${JOURNEY_NEXT}, 'not_interested', ?, ?, ?, ?, ?)`)
        .bind(m.applicant_id, m.listing_id, m.id, m.applicant_id, m.listing_id, v.reason, v.note, m.match_inputs_revision, ts, admin),
      env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data)
        SELECT ?, ?, 'applicant', CAST(s.applicant_id AS TEXT), 'match.interest_changed', json_object('listing_id', s.listing_id,
          'match_id', s.match_id, 'action', s.action, 'reason_code', s.reason_code, 'revision', s.revision, 'search_version', s.search_version)
        FROM match_journey_steps s WHERE s.applicant_id = ? AND s.listing_id = ? ORDER BY s.revision DESC LIMIT 1`)
        .bind(ts, admin, m.applicant_id, m.listing_id)] : []),
    ...(v.status === "not_available" ? confirmationStatements(env, m.listing_id, { status: "unavailable", confirmed_at: ts, source: "agency",
      channel: "phone", evidence_ref: `Phone call to the advertiser (match ${m.id})`, scope: "operation", reason: v.reason }, admin, ts) : []),
  ];
  try { await env.DB.batch(stmts); }
  catch (e) {
    const cur = await env.DB.prepare("SELECT status, call_status FROM matches WHERE id = ?").bind(m.id).first();
    if (!cur || cur.status !== "shortlisted" || (cur.call_status ?? null) !== (m.call_status ?? null)) fail(409, STALE);
    throw e;
  }
  if (closing) {
    // AGE-16 and AGE-17: what the Accept prepared and has not gone is taken back, as on Undo. A failure leaves it to the clock.
    if (acceptEmailReady(env)) try { await (await import("./accept-email.js")).reconcile(env, m.applicant_id, { actor: admin }); }
    catch { console.error("Accept email not taken back"); }
    if (clientLinkReady(env)) try { await (await import("./accept-agency.js")).agencyLinkPass(env); } catch { console.error("Agency link not taken back"); }
  }
  if (v.status === "not_available") await propagate(env, m.listing_id, admin); // the other searches stop proposing it
  return json({ match_id: m.id, status: closing ? "rejected" : "shortlisted", call: v.status });
}

export const callRoutes = [["PUT", /^\/admin\/matches\/(\d+)\/call$/, setCall, true]];
