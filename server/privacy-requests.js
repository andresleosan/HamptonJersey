import { json, fail, readJson, now, sha256 } from "./http.js";
import { NO_SALE, HAS_OPEN_OFFER, HAS_OPEN_SEARCH, OPEN_PRIVACY_REQUEST, tenancyLinkReady, linkTable, RUNNING_TENANCY } from "./retention.js";
import { tenanciesFor, linkedTenancies, tenancyItems, setTenancyLink } from "./tenancy-contact-links.js";
import { jerseyToday } from "./viewings.js";
import { normalizePhone } from "./applicants.js";
import { copyEmailReady } from "./privacy-copy-email-check.js";
import { queueCopyEmail, copyEmailInfo } from "./privacy-copy-emails.js";

// PRE-12: the team's register of privacy requests received by email, phone, letter or in person (migration 0101).
// A person records each one, links the contact, checks the identity and reviews the copy before handing it over.
// Nothing here deletes or sends anything: an erasure request lists what the existing Delete would remove and what the
// cleanup's own exceptions keep. Switched off (the default), nothing is mounted or read. The audit keeps ids and actions
// only; nothing personal goes to logs or events.
export const privacyRequestsReady = env => env?.PRE12_REQUESTS_READY === "1";

const KINDS = ["access", "rectification", "erasure", "objection", "portability"];
const VIAS = ["email", "phone", "letter", "in_person"];
const METHODS = ["photo_id", "details_on_record", "in_person", "other"];
const RESULTS = ["fulfilled", "partially_fulfilled", "refused", "withdrawn"];
const COPY_KINDS = ["access", "portability"];
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const STALE = "Someone else changed this request. Reload it before continuing.";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = v => typeof v === "string" && DATE.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const text = (v, max) => typeof v === "string" && v.trim().length >= 1 && v.trim().length <= max;
const bad = fields => json({ error: Object.values(fields)[0], fields }, 400);

const load = (env, id) => env.DB.prepare(`SELECT r.*, c.name AS contact_name FROM privacy_requests r
  LEFT JOIN contacts c ON c.id = r.contact_id WHERE r.id = ?`).bind(id).first();
const output = r => ({ id: r.id, kind: r.kind, received_on: r.received_on, received_via: r.received_via, due_on: r.due_on,
  reference: r.reference, contact: r.contact_id == null ? null : { id: r.contact_id, name: r.contact_name },
  assigned_to: r.assigned_to, identity: r.identity_method ? { method: r.identity_method, reference: r.identity_ref,
    verified_by: r.identity_verified_by, verified_at: r.identity_verified_at } : null,
  copy_review: r.copy_hash ? { sha256: r.copy_hash, reviewed_by: r.copy_reviewed_by, reviewed_at: r.copy_reviewed_at } : null,
  state: r.state, result: r.result, result_note: r.result_note, closed_by: r.closed_by, closed_at: r.closed_at,
  revision: r.revision, created_by: r.created_by, created_at: r.created_at, updated_at: r.updated_at });
const current = async (env, id) => (await load(env, id)) ?? fail(404, "Request not found");
const isAdmin = async (env, email) => !!(await env.DB.prepare("SELECT 1 FROM admins WHERE email = ?").bind(email).first());

// One change: compare-and-set on the revision of an open request (and any further condition), and its audit row in the
// same batch.
async function change(env, id, body, actor, action, set, where = "") {
  if (!Number.isSafeInteger(body?.revision)) fail(400, "Reload the request first");
  const ts = now(), [sql, binds] = set(ts);
  const [u] = await env.DB.batch([
    env.DB.prepare(`UPDATE privacy_requests SET ${sql}, revision = revision + 1, updated_by = ?, updated_at = ?
      WHERE id = ? AND revision = ? AND state = 'open'${where}`).bind(...binds, actor, ts, id, body.revision),
    env.DB.prepare(`INSERT INTO privacy_request_audit (request_id, revision, action, actor, at)
      SELECT id, revision, ?, ?, ? FROM privacy_requests WHERE id = ? AND changes() = 1`).bind(action, actor, ts, id),
  ]);
  if (!u.meta.changes) fail(409, (await current(env, id)).state === "closed" ? "This request is closed." : STALE);
  return json({ request: output(await load(env, id)) });
}

async function list({ env }) {
  const [{ results }, { results: team }] = await env.DB.batch([
    env.DB.prepare(`SELECT r.*, c.name AS contact_name FROM privacy_requests r LEFT JOIN contacts c ON c.id = r.contact_id
      ORDER BY r.state = 'closed', COALESCE(r.due_on, '9999-12-31'), r.received_on, r.created_at LIMIT 200`),
    env.DB.prepare("SELECT email, name FROM admins ORDER BY email"),
  ]);
  return json({ requests: results.map(output), team });
}

async function create({ request, env, admin }) {
  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b)) fail(400, "Invalid format");
  // From a received email in the panel: how and when it arrived, and a reference naming the email, come from the email
  // row itself (its Jersey day), never from the browser; nothing of its sender, subject or text is copied.
  if (b.email_id !== undefined && b.email_id !== null) {
    if (!Number.isSafeInteger(b.email_id) || b.email_id < 1) return bad({ email_id: "Reload the email and try again" });
    const email = await env.DB.prepare("SELECT id, received_at FROM email_inbound WHERE id = ?").bind(b.email_id).first();
    if (!email) fail(404, "Email no longer exists. Refresh the list.");
    const day = jerseyToday(new Date(email.received_at));
    Object.assign(b, { received_via: "email", received_on: day, reference: `Email HE-IN-${email.id}, received ${day}` });
  }
  const errors = {};
  if (typeof b.id !== "string" || !new RegExp(`^${UUID}$`).test(b.id)) errors.id = "Reload the page and try again";
  if (!KINDS.includes(b.kind)) errors.kind = "Choose the type of request";
  if (!isDate(b.received_on) || b.received_on > jerseyToday()) errors.received_on = "Enter the day it arrived, not a future date";
  if (!VIAS.includes(b.received_via)) errors.received_via = "Choose how it arrived";
  const due = b.due_on ?? null;
  if (due !== null && (!isDate(due) || (isDate(b.received_on) && due < b.received_on))) errors.due_on = "Enter a deadline on or after the day it arrived";
  if (!text(b.reference, 200)) errors.reference = "Say where it came from, in up to 200 characters";
  const assigned = b.assigned_to ?? null;
  if (assigned !== null && (typeof assigned !== "string" || !(await isAdmin(env, assigned)))) errors.assigned_to = "Choose someone on the team";
  if (Object.keys(errors).length) return bad(errors);
  const ts = now(), reference = b.reference.trim();
  const [ins] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO privacy_requests (id, kind, received_on, received_via, due_on, reference, assigned_to,
      created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (id) DO NOTHING`)
      .bind(b.id, b.kind, b.received_on, b.received_via, due, reference, assigned, admin, ts, admin, ts),
    env.DB.prepare(`INSERT INTO privacy_request_audit (request_id, revision, action, actor, at)
      SELECT ?, 1, 'created', ?, ? WHERE changes() = 1`).bind(b.id, admin, ts),
  ]);
  const r = await load(env, b.id);
  // A repeated save of the same request returns it; the same id with something else is refused.
  if (!ins.meta.changes && (r.created_by !== admin || r.kind !== b.kind || r.received_on !== b.received_on
    || r.received_via !== b.received_via || r.reference !== reference)) fail(409, "This request was already saved differently. Reload the page.");
  return json({ request: output(r) }, ins.meta.changes ? 201 : 200);
}

async function update({ request, env, admin, params: [id] }) {
  const b = await readJson(request), cur = await current(env, id), errors = {};
  const due = b?.due_on ?? null, assigned = b?.assigned_to ?? null;
  if (due !== null && (!isDate(due) || due < cur.received_on)) errors.due_on = "Enter a deadline on or after the day it arrived";
  if (!text(b?.reference, 200)) errors.reference = "Say where it came from, in up to 200 characters";
  if (assigned !== null && (typeof assigned !== "string" || !(await isAdmin(env, assigned)))) errors.assigned_to = "Choose someone on the team";
  if (Object.keys(errors).length) return bad(errors);
  return change(env, id, b, admin, "updated", () => ["assigned_to = ?, due_on = ?, reference = ?", [assigned, due, b.reference.trim()]]);
}

// A person chooses the contact; an email or a phone that matches never links one by itself. Another contact (or none)
// clears the identity check and the copy review, which were for the previous one.
async function link({ request, env, admin, params: [id] }) {
  const b = await readJson(request);
  const contact = b?.contact_id ?? null;
  if (contact !== null && !Number.isSafeInteger(contact)) return bad({ contact_id: "Choose a contact" });
  if (contact !== null && !(await env.DB.prepare("SELECT 1 FROM contacts WHERE id = ?").bind(contact).first())) fail(404, "Contact not found");
  try {
    return await change(env, id, b, admin, "contact_linked", () => [`contact_id = ?, identity_method = NULL, identity_ref = NULL,
      identity_verified_by = NULL, identity_verified_at = NULL, copy_hash = NULL, copy_reviewed_by = NULL, copy_reviewed_at = NULL`, [contact]]);
  } catch (e) { if (/FOREIGN KEY/i.test(String(e?.message))) fail(404, "Contact not found"); throw e; }
}

// Search posted, so a name, email or phone never goes in an address or a log line. PUB-10: owner requests carry no
// contact, so the same search lists them too (from migration 0118), for a person to open and erase each one.
const WHERE_PERSON = `lower(name) LIKE ?1 ESCAPE '\\' OR lower(email) LIKE ?1 ESCAPE '\\' OR replace(phone, ' ', '') LIKE ?1 ESCAPE '\\'`;
async function searchContacts({ request, env }) {
  const q = (await readJson(request))?.q;
  if (typeof q !== "string" || q.trim().length < 2 || q.length > 100) return bad({ q: "Type at least 2 characters" });
  const like = `%${q.trim().toLowerCase().replace(/[\\%_]/g, c => `\\${c}`)}%`;
  const { results } = await env.DB.prepare(`SELECT id, name, email, phone FROM contacts WHERE ${WHERE_PERSON}
    ORDER BY name, id LIMIT 10`).bind(like).all();
  const owners = await hasTable(env, "owner_requests") ? (await env.DB.prepare(`SELECT id, name, email, phone, status, created_at
    FROM owner_requests WHERE ${WHERE_PERSON} ORDER BY created_at DESC, id LIMIT 10`).bind(like).all()).results : [];
  return json({ contacts: results, owner_requests: owners });
}
const hasTable = async (env, name) =>
  !!(await env.DB.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").bind(name).first());

// PUB-10: the owner requests with the contact's email or phone (both stored normalised); only possible matches, as
// viewing requests, for a person to check and erase one by one. Before 0118, none.
const ownerRequestCount = async (env, contactId) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM owner_requests o
  JOIN contacts c ON c.id = ? WHERE (c.email <> '' AND lower(o.email) = lower(c.email)) OR (c.phone <> '' AND o.phone = c.phone)`)
  .bind(contactId).first()).n;

// The person's identity, checked by a team member: who (the signed-in admin, never the body), how and when.
async function verify({ request, env, admin, params: [id] }) {
  const b = await readJson(request), cur = await current(env, id);
  if (cur.contact_id == null) return bad({ contact: "Link the contact first" });
  const ref = b?.reference ?? null;
  if (!METHODS.includes(b?.method)) return bad({ method: "Choose how the identity was checked" });
  if (ref !== null && ref !== "" && !text(ref, 120)) return bad({ reference: "Use up to 120 characters" });
  return change(env, id, b, admin, "identity_verified", ts => [`identity_method = ?, identity_ref = ?, identity_verified_by = ?,
    identity_verified_at = ?`, [b.method, ref ? ref.trim() : null, admin, ts]]);
}

// The cleanup's own exceptions (server/retention.js), read for this contact: the same rule keeps the same people,
// another open privacy request (not an erasure one) included.
async function holds(env, contactId, requestId) {
  const other = OPEN_PRIVACY_REQUEST.replace(/\)$/, " AND pr.id <> ?)"); // this request is not "another"
  const h = await env.DB.prepare(`SELECT NOT (${NO_SALE}) AS sale, ${HAS_OPEN_OFFER} AS open_offer, ${HAS_OPEN_SEARCH} AS open_search,
    ${other} AS privacy_request FROM contacts c WHERE c.id = ?`).bind(requestId, contactId).first();
  const kept = h ? ["sale", "open_offer", "open_search", "privacy_request"].filter(k => h[k]).map(code => ({ code })) : [];
  // PRE-12 (D4): with its switch and 0113, a running tenancy a person linked to this contact, as the cleanup and Delete.
  if (tenancyLinkReady(env) && await linkTable(env) && await env.DB.prepare(`SELECT 1 FROM contacts c WHERE c.id = ?1
    AND ${RUNNING_TENANCY}`).bind(contactId, jerseyToday()).first()) kept.push({ code: "running_tenancy" });
  return kept;
}

// What the existing Delete (an archived applicant's, §3.4) would remove for this contact, and what it leaves to a person.
// Viewing requests carry no contact id: those with the same non-empty email, or the same phone once normalised as the
// contact's is (normalizePhone), are only possible matches (other people can share them), counted for a person to check
// one by one, never deleted here. Rentals are not linked to contacts: named for a check by hand, never matched; with
// PRE12_TENANCY_LINK_READY, the tenancies a person linked and those still to check are counted, never deleted.
const STRIPPED = ["' '", "'-'", "'.'", "'('", "')'"].reduce((sql, c) => `replace(${sql}, ${c}, '')`, "v.phone");
async function matchedViewings(env, contactId, fields) {
  const c = await env.DB.prepare("SELECT email, phone FROM contacts WHERE id = ?").bind(contactId).first();
  if (!c) return [];
  const { results } = await env.DB.prepare(`SELECT ${cols(fields, "v")} FROM viewing_requests v
    WHERE (?1 <> '' AND v.email <> '' AND lower(v.email) = lower(?1))
      OR (length(?2) >= 9 AND v.phone <> '' AND substr(${STRIPPED}, -9) = substr(?2, -9)) ORDER BY v.id`).bind(c.email ?? "", c.phone ?? "").all();
  return results.filter(v => (c.email && v.email && v.email.toLowerCase() === c.email.toLowerCase())
    || (c.phone && normalizePhone(v.phone) === c.phone));
}
const possibleViewings = async (env, contactId) => (await matchedViewings(env, contactId, ["email", "phone"])).length;

// With PRE12_VIEWING_REVIEW_READY (migration 0111), a team member confirms one by one which of those possible matches
// are this person's, or takes a confirmation back; who and when are kept with ids only. A confirmation counts only for
// the contact linked when it was made, and only while the viewing request still exists and still matches. Before 0111
// is applied there are none.
export const viewingReviewReady = env => env?.PRE12_VIEWING_REVIEW_READY === "1";
const REVIEW = ["id", "date", "time", "listing_ref", "listing_title_snapshot", "name", "email", "phone", "status", "created_at"];
async function confirmations(env, r) {
  try {
    const { results } = await env.DB.prepare(`SELECT p.viewing_id, p.confirmed, p.actor, p.at FROM privacy_request_viewings p
      WHERE p.request_id = ?1 AND p.contact_id = ?2 AND p.id = (SELECT MAX(q.id) FROM privacy_request_viewings q
        WHERE q.request_id = ?1 AND q.contact_id = ?2 AND q.viewing_id = p.viewing_id)
        -- A confirmation made before the contact was last (re)linked was for an earlier link: it does not count.
        AND p.at >= COALESCE((SELECT MAX(a.at) FROM privacy_request_audit a WHERE a.request_id = ?1
          AND a.action = 'contact_linked'), '')`).bind(r.id, r.contact_id).all();
    return new Map(results.filter(d => d.confirmed).map(d => [d.viewing_id, { by: d.actor, at: d.at }]));
  } catch (e) { if (/no such table/.test(e?.message ?? "")) return new Map(); throw e; }
}
async function viewingsToReview(env, r) {
  const confirmed = await confirmations(env, r);
  return (await matchedViewings(env, r.contact_id, [...REVIEW, "updated_at"])).map(({ updated_at, ...v }) => {
    const c = confirmed.get(v.id);
    return { ...v, confirmed: c && !edited({ updated_at, created_at: v.created_at }, c) ? c : null };
  });
}
// A viewing request edited after it was confirmed needs confirming again: the confirmation was for what was read then.
const edited = (v, c) => (v.updated_at ?? v.created_at) > c.at;
async function confirmedViewings(env, r) {
  const confirmed = viewingReviewReady(env) ? await confirmations(env, r) : new Map();
  if (!confirmed.size) return [];
  const rows = await matchedViewings(env, r.contact_id, [...new Set([...VIEWING, "created_at", "updated_at"])]);
  return rows.filter(v => confirmed.has(v.id) && !edited(v, confirmed.get(v.id)))
    .map(v => Object.fromEntries(VIEWING.map(k => [k, v[k]])));
}

async function decideViewing({ request, env, admin, params: [id, viewing] }) {
  if (!viewingReviewReady(env)) fail(404, "Not found");
  const b = await readJson(request), r = await current(env, id), v = Number(viewing);
  if (r.state !== "open") fail(409, CLOSED);
  if (!COPY_KINDS.includes(r.kind) || r.contact_id == null) fail(400, "Link the contact of an access or portability request first");
  if (typeof b?.confirmed !== "boolean") return bad({ confirmed: "Say whether this viewing request is the person's" });
  if (!(await matchedViewings(env, r.contact_id, ["id", "email", "phone"])).some(x => x.id === v))
    fail(404, "This viewing request is not a possible match for the contact");
  // The copy changes, so its review (for the copy as it was) is cleared, as a new contact link does.
  const [{ meta }] = await env.DB.batch([env.DB.prepare(`INSERT INTO privacy_request_viewings (request_id, contact_id, viewing_id, confirmed, actor, at)
    SELECT id, contact_id, ?, ?, ?, ? FROM privacy_requests WHERE id = ? AND state = 'open' AND contact_id = ?`)
    .bind(v, b.confirmed ? 1 : 0, admin, now(), id, r.contact_id),
    env.DB.prepare(`UPDATE privacy_requests SET copy_hash = NULL, copy_reviewed_by = NULL, copy_reviewed_at = NULL
      WHERE id = ? AND changes() = 1`).bind(id)]);
  if (!meta.changes) fail(409, STALE);
  return json({ viewings: await viewingsToReview(env, r) });
}
// PRE-12 (server/tenancy-contact-links.js): from an open request with its contact, a person links or unlinks each
// proposed tenancy; the link lasts beyond the request.
async function decideTenancy({ request, env, admin, params: [id, tenancy] }) {
  if (!tenancyLinkReady(env)) fail(404, "Not found");
  const b = await readJson(request), r = await current(env, id);
  if (r.state !== "open") fail(409, CLOSED);
  if (r.contact_id == null) fail(400, "Link the contact first");
  if (typeof b?.linked !== "boolean") return bad({ linked: "Say whether this person is the tenant" });
  await setTenancyLink(env, Number(tenancy), r.contact_id, b.linked, admin, r.id); // still open and on that contact when written
  return json({ tenancies: await tenanciesFor(env, r.contact_id) });
}
// ADM-18: rental applications belong to a search by id and go with it (0117, ON DELETE CASCADE); before 0117, none.
async function erasurePlan(env, contactId, kept) {
  const applications = await hasTable(env, "rental_applications"), owners = await hasTable(env, "owner_requests");
  const facebook = await facebookConversations(env, contactId);
  const n = await env.DB.prepare(`SELECT
    (SELECT COUNT(*) FROM applicants WHERE contact_id = ?1) AS searches,
    (SELECT COUNT(*) FROM offers o JOIN applicants s ON s.id = o.applicant_id WHERE s.contact_id = ?1) AS offers,
    (SELECT COUNT(*) FROM matches m JOIN applicants s ON s.id = m.applicant_id WHERE s.contact_id = ?1) AS matches,
    (SELECT COUNT(*) FROM marketing_preferences WHERE contact_id = ?1) AS marketing_preferences${applications ? `,
    (SELECT COUNT(*) FROM rental_applications a JOIN applicants s ON s.id = a.applicant_id WHERE s.contact_id = ?1) AS rental_applications`
    : ""}`).bind(contactId).first();
  return { can_delete: kept.length === 0,
    remove: [{ item: "contact", count: 1 }, ...["searches", "offers", "matches", "marketing_preferences",
      ...(applications ? ["rental_applications"] : [])].map(item => ({ item, count: n[item] }))],
    by_hand: [{ item: "viewing_requests", count: await possibleViewings(env, contactId) },
      ...(owners ? [{ item: "owner_requests", count: await ownerRequestCount(env, contactId) }] : []),
      ...(tenancyLinkReady(env) ? await tenancyItems(env, contactId) : [{ item: "rentals", count: null }]),
      // MSG-01: Delete unlinks them (0109: ON DELETE SET NULL) and keeps them; named only for someone who has them.
      ...(facebook ? [{ item: "facebook_messages", count: facebook }] : [])] };
}

async function detail({ env, params: [id] }) {
  const r = await current(env, id);
  const kept = r.contact_id == null ? [] : await holds(env, r.contact_id, r.id);
  const [{ results: audit }] = await env.DB.batch([env.DB.prepare(`SELECT id, revision, action, actor, at FROM privacy_request_audit
    WHERE request_id = ? ORDER BY id`).bind(id)]);
  return json({ request: output(r), holds: kept, audit,
    erasure: r.kind === "erasure" && r.contact_id != null ? await erasurePlan(env, r.contact_id, kept) : null,
    ...(viewingReviewReady(env) && COPY_KINDS.includes(r.kind) && r.contact_id != null ? { viewings: await viewingsToReview(env, r) } : {}),
    ...(tenancyLinkReady(env) && r.contact_id != null ? { tenancies: await tenanciesFor(env, r.contact_id) } : {}),
    ...(COPY_KINDS.includes(r.kind) && await deliveryTable(env) ? { deliveries: await deliveries(env, r.id) } : {}),
    // PRE-12 (PRE12_COPY_EMAIL_READY): whether the reviewed copy can be emailed now, why not, and the email's state.
    ...(copyEmailReady(env) && COPY_KINDS.includes(r.kind) && await deliveryTable(env)
      ? { copy_email: await copyEmailInfo(env, r, () => buildCopy(env, r)) } : {}) });
}

// The copy for an access or portability request: explicit fields of the records linked to the contact by id, read in one
// batch, never SELECT *. Every column of those records is either in the copy or named in not_included with its reason;
// so are the sources a person reviews separately (messages, sales, rentals, viewing requests matched only by email or
// phone, the panel's history).
const CONTACT = ["name", "email", "phone", "preferred_channel", "best_time", "privacy_ack_at", "marketing_opt_in_at",
  "consent_source", "created_at", "updated_at", "last_activity_at", "last_contact_at"];
const SEARCH = ["id", "operation", "search_category", "search_operation", "stage", "source", "search_state",
  "created_at", "updated_at", "first_reviewed_at", "archived_at", "resolved_at", "budget_min", "budget_max",
  "budget_stretch", "property_types", "bedrooms_min", "bedrooms_max", "bedrooms_ideal", "bathrooms_min", "parking_spaces", "outdoor",
  "furnished", "pets", "parishes_wanted", "parishes_excluded", "preferred_parish", "area_answer", "near", "move_in_date",
  "lease_term_months", "buyer_position", "mortgage_aip", "housing_status", "household_total", "household_adults", "household_children",
  "household_children_status", "requirements", "requirement_priorities", "preferred_language", "viewing_availability",
  "commercial_kind", "commercial_use", "commercial_purchase", "commercial_rent", "commercial_rent_period", "commercial_premium",
  "commercial_expenses", "area_min", "area_max", "area_unit"];
const OFFER = ["id", "applicant_id", "listing_id", "amount", "status", "counter_amount", "created_at", "updated_at"];
const MATCH = ["id", "applicant_id", "listing_id", "status", "reject_reason", "created_at", "updated_at", "reviewed_at"];
const PREFERENCE = ["purpose", "channel", "value", "source", "notice_version", "updated_at"];
const VIEWING = ["id", "listing_id", "listing_ref", "listing_title_snapshot", "kind", "date", "time", "end_time", "name", "email",
  "phone", "status", "outcome", "interest_removed_at", "interest_reason", "reminded_at", "reminded_channel", "feedback_at",
  "created_at", "updated_at"];
const STAFF = "Names of our team members who recorded or changed it; they are not your details.";
const NOTES = "Internal notes our team wrote; reviewed separately, as they can hold other people's details.";
const NOT_INCLUDED = [
  { section: "contact", fields: ["id"], reason: "Our internal record number; it says nothing about you." },
  { section: "contact", fields: ["updated_by"], reason: STAFF },
  { section: "searches", fields: ["contact_id"], reason: "Our internal record number of your contact details, given above." },
  { section: "searches", fields: ["assigned_to", "updated_by", "resolved_by"], reason: STAFF },
  { section: "searches", fields: ["household_children_ages", "household_ages_at"],
    reason: "Ages of children in the household are reviewed separately before they are shared." },
  { section: "searches", fields: ["matches_revision", "match_ranking_version", "match_inputs_revision"],
    reason: "Internal version counters of the matching; they hold no details." },
  { section: "searches", fields: ["lost_reason", "resolution_reason"], reason: NOTES },
  // SAP-12 (migration 0131): named here and never selected, so the copy reads the same before that migration.
  { section: "searches", fields: ["ninety_notice_at", "ninety_confirmed_at", "ninety_task_at"],
    reason: "Dates of our 90-day check of a search, if it has had one: when we emailed you, when your answer was recorded and when "
      + "our team was reminded to call you. The emails and the history, which hold them too, are reviewed separately." },
  { section: "offers", fields: ["note"], reason: NOTES },
  { section: "offers", fields: ["conditions"], reason: "Conditions written as free text; reviewed by hand, as they can hold other people's details." },
  { section: "offers", fields: ["created_by", "updated_by"], reason: STAFF },
  { section: "matches", fields: ["score", "checks", "requirements_rank", "area_preference_rank"],
    reason: "Internal figures the app works out to order homes for you; reviewed separately so they can be explained." },
  { section: "matches", fields: ["reviewed_by"], reason: STAFF },
  { section: "matches", fields: ["client_email_ref", "client_emailed_at", "client_emailed_hash", "agency_email_ref"],
    reason: "Our record of the email that took a home to you; emails are reviewed separately." },
  // AGE-19 (migration 0135): named here and never selected, so the copy reads the same before that migration.
  { section: "matches", fields: ["call_status", "call_reason", "call_changed_at"],
    reason: "Where each home you accepted stood after our team called its agency, and why it closed; the search's history, which "
      + "records each change, is reviewed separately." },
  { section: "matches", fields: ["call_changed_by"], reason: STAFF },
  { section: "marketing_preferences", fields: ["contact_id", "revision"], reason: "Internal record numbers; they hold no details." },
  { section: "marketing_preferences", fields: ["evidence_ref", "updated_by"],
    reason: "Our internal reference to where the answer was recorded, and who recorded it." },
  { section: "emails_and_chats", reason: "Emails and website chats are reviewed separately, as they can hold other people's details." },
  { section: "sales", reason: "Sale files also hold the other party's and lawyers' details; reviewed separately." },
  { section: "rentals", reason: "Rental records are kept apart from this register and reviewed separately." },
  { section: "viewing_requests", reason: "Viewing requests are matched to you only by email or phone, so our team checks each one before sharing it." },
  { section: "history", reason: "The panel's internal log of changes; reviewed separately." },
];
// Named only when the copy holds linked tenancies (D3: identity, address and dates), so a copy without them keeps its hash.
const TENANCY_NOT_INCLUDED = [
  { section: "tenancies", fields: ["rental_id", "payment_ref", "regime", "law_scope", "financial_revision"],
    reason: "Our internal record numbers and codes; they say nothing about you." },
  { section: "tenancies", fields: ["occupants"], reason: "Other people living in the home, sometimes children; reviewed separately before they are shared." },
  { section: "tenancies", fields: ["notes"], reason: NOTES },
  { section: "tenancies", fields: ["created_by", "updated_by"], reason: STAFF },
  { section: "tenancies", fields: ["created_at", "updated_at"], reason: "When our record was written or changed; reviewed with the rental file." },
  { section: "tenancies", fields: ["rent", "due_day", "deposit", "deposit_received_on", "deposit_protected_on", "deposit_ref",
    "opening_balance", "last_rent_change_on", "collect_from"],
    reason: "Rent, deposit and payment details follow their own policy and are reviewed separately with the rental file." },
  { section: "tenancies", fields: ["inventory_in_on", "inventory_out_on"], reason: "Inventories are reviewed separately with the rental file." },
  { section: "tenancies", fields: ["landlord_id", "service", "fee_percent"],
    reason: "The landlord's record and how we manage the home; they are not your details." },
  { section: "tenancy_records", reason: "Rent changes, charges, payments, arrears steps, deposit proposals, contracts, signatures, "
    + "inventories, inspections and repairs follow their own policy and are reviewed separately, as they can hold other people's details." },
];
const cols = (fields, alias) => fields.map(f => `${alias}.${f}`).join(", ");
// Named only when the copy holds confirmed viewing requests, so a copy without them keeps its hash.
const VIEWING_NOT_INCLUDED = [
  { section: "viewing_requests", fields: ["agent", "negotiator_id", "updated_by", "reminded_by", "feedback_by"], reason: STAFF },
  { section: "viewing_requests", fields: ["notes", "outcome_note", "interest_note"], reason: NOTES },
  { section: "viewing_requests", fields: ["interest_same_as"],
    reason: "Points to another person's record of ours; reviewed by hand, as it can hold other people's details." },
];

// ADM-18: the columns any team member sees in a property's list of applications. The answers and the decision stay
// behind ADM-18's own permission for that home (case_data_read), so a person allowed to read them reviews them separately.
// Named only when there are any, so a copy without them keeps its hash.
const APPLICATION = ["id", "applicant_id", "rent", "status", "submitted_at", "decided_at", "created_at", "updated_at"];
const APPLICATION_NOT_INCLUDED = [
  { section: "rental_applications", fields: ["rental_id", "revision", "submit_operation_id"],
    reason: "Our internal record numbers and codes; they say nothing about you." },
  { section: "rental_applications", fields: ["answers", "affordability_status", "policy_version", "decision_reason"],
    reason: "Your answers about work, income, referees and guarantor, and our decision, are reviewed separately by the team "
      + "member allowed to read applications for that home, as they can hold other people's details." },
  { section: "rental_applications", fields: ["created_by", "updated_by", "decided_by"], reason: STAFF },
];
const rentalApplications = async (env, contactId) => (await hasTable(env, "rental_applications") ? (await env.DB.prepare(`SELECT
  ${cols(APPLICATION, "a")} FROM rental_applications a JOIN applicants s ON s.id = a.applicant_id WHERE s.contact_id = ?
  ORDER BY a.id`).bind(contactId).all()).results : []);
// PUB-10: owner requests are matched only by email or phone, so they are named for a person to check, never copied here.
const OWNER_NOT_INCLUDED = { section: "owner_requests", reason: "Requests sent through our «Sell or let» form are matched to you "
  + "only by email or phone, so our team checks each one before sharing it." };

// REG-15: the website alerts this person confirmed (never their tokens). Only when there are any, so a copy someone
// already reviewed keeps its hash; without migration 0107 there are none.
async function propertyAlerts(env, contactId) {
  try {
    return (await env.DB.prepare(`SELECT criteria, created_at, confirmed_at FROM saved_searches
      WHERE contact_id = ? AND status = 'active' ORDER BY id`).bind(contactId).all()).results;
  } catch (e) { if (/no such table/.test(e?.message ?? "")) return []; throw e; }
}

// MSG-01: Facebook messages are treated like website chats: named, reviewed by hand, never copied here. Named only for
// someone who has them, so a copy already reviewed keeps its hash; without migration 0109 there are none.
const FACEBOOK_NOT_INCLUDED = { section: "facebook_messages",
  reason: "Messages sent to our Facebook page are reviewed separately, as they can hold other people's details." };
async function facebookConversations(env, contactId) {
  try {
    return (await env.DB.prepare("SELECT COUNT(*) AS n FROM channel_conversations WHERE contact_id = ?").bind(contactId).first()).n;
  } catch (e) { if (/no such table/.test(e?.message ?? "")) return 0; throw e; }
}

async function buildCopy(env, r) {
  if (!COPY_KINDS.includes(r.kind)) fail(400, "Only access and portability requests have a copy");
  if (r.contact_id == null || !r.identity_method) fail(400, "Link the contact and check the identity first");
  const [{ results: [contact] }, { results: searches }, { results: offers }, { results: matches }, { results: prefs }] =
    await env.DB.batch([
      env.DB.prepare(`SELECT ${cols(CONTACT, "c")} FROM contacts c WHERE c.id = ?`).bind(r.contact_id),
      env.DB.prepare(`SELECT ${cols(SEARCH, "s")} FROM applicants s WHERE s.contact_id = ? ORDER BY s.id`).bind(r.contact_id),
      env.DB.prepare(`SELECT ${cols(OFFER, "o")} FROM offers o JOIN applicants s ON s.id = o.applicant_id WHERE s.contact_id = ?
        ORDER BY o.id`).bind(r.contact_id),
      env.DB.prepare(`SELECT ${cols(MATCH, "m")} FROM matches m JOIN applicants s ON s.id = m.applicant_id WHERE s.contact_id = ?
        ORDER BY m.id`).bind(r.contact_id),
      env.DB.prepare(`SELECT ${cols(PREFERENCE, "p")} FROM marketing_preferences p WHERE p.contact_id = ?
        ORDER BY p.purpose, p.channel`).bind(r.contact_id),
    ]);
  if (!contact) fail(404, "Contact not found");
  const alerts = await propertyAlerts(env, r.contact_id), facebook = await facebookConversations(env, r.contact_id);
  const viewings = await confirmedViewings(env, r);
  const tenancies = tenancyLinkReady(env) ? await linkedTenancies(env, r.contact_id) : [];
  const applications = await rentalApplications(env, r.contact_id);
  const owners = await hasTable(env, "owner_requests") ? await ownerRequestCount(env, r.contact_id) : 0;
  const not_included = [...NOT_INCLUDED, ...(viewings.length ? VIEWING_NOT_INCLUDED : []),
    ...(tenancies.length ? TENANCY_NOT_INCLUDED : []), ...(facebook ? [FACEBOOK_NOT_INCLUDED] : []),
    ...(applications.length ? APPLICATION_NOT_INCLUDED : []), ...(owners ? [OWNER_NOT_INCLUDED] : [])];
  const copy = { schema_version: 1, controller: "Hampton Estates LTD", request_id: r.id, contact, searches, offers,
    matches, marketing_preferences: prefs, ...(viewings.length ? { viewing_requests: viewings } : {}),
    ...(tenancies.length ? { tenancies } : {}), ...(applications.length ? { rental_applications: applications } : {}),
    ...(alerts.length ? { property_alerts: alerts } : {}), not_included };
  const document = JSON.stringify(copy, null, 2);
  return { copy, document, sha256: await sha256(document) };
}

// Opening the copy is audited (ids only) and changes nothing else; a closed request serves no copy.
const CLOSED = "This request is closed.";
async function copyPreview({ env, admin, params: [id] }) {
  const r = await current(env, id);
  if (r.state !== "open") fail(409, CLOSED);
  const { copy, sha256: hash } = await buildCopy(env, r);
  await env.DB.prepare(`INSERT INTO privacy_request_audit (request_id, revision, action, actor, at) VALUES (?, ?, 'copy_viewed', ?, ?)`)
    .bind(r.id, r.revision, admin, now()).run();
  return json({ copy, sha256: hash });
}

// The reviewer confirms the copy they read (its hash); if the data changed meanwhile, they read it again.
async function reviewCopy({ request, env, admin, params: [id] }) {
  const b = await readJson(request), { sha256: hash } = await buildCopy(env, await current(env, id));
  if (b?.sha256 !== hash) fail(409, "The data changed since you opened the copy. Review it again.");
  return change(env, id, b, admin, "copy_reviewed", ts => ["copy_hash = ?, copy_reviewed_by = ?, copy_reviewed_at = ?", [hash, admin, ts]]);
}

const csvText = v => (/^(?:[\u0000-\u001f\u007f-\u009f]|\s*[=+\-@])/.test(v) ? `'${v}` : v);
const csvCell = v => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
function toCsv(copy) {
  const rows = [["section", "record", "field", "value"]];
  const add = (section, record, obj) => { for (const [k, v] of Object.entries(obj)) rows.push([section, String(record), k, v == null ? "" : String(v)]); };
  add("contact", 1, copy.contact);
  for (const s of ["searches", "offers", "matches", "marketing_preferences", "viewing_requests", "tenancies",
    "rental_applications", "property_alerts"]) (copy[s] ?? []).forEach((x, i) => add(s, i + 1, x));
  copy.not_included.forEach((n, i) => rows.push(["not_included", String(i + 1), n.section,
    `${n.fields ? `${n.fields.join(" ")}: ` : ""}${n.reason}`]));
  return rows.map(r => r.map((v, i) => csvCell(i === 3 ? csvText(v) : v)).join(",")).join("\r\n") + "\r\n";
}

// Only the copy a person reviewed, unchanged since: anything else is 409 and needs a new review.
async function download({ request, env, params: [id] }) {
  const r = await current(env, id), format = new URL(request.url).searchParams.get("format");
  if (!["json", "csv"].includes(format)) fail(400, "Choose JSON or CSV");
  if (r.state !== "open") fail(409, CLOSED);
  if (!r.copy_hash) fail(409, "Review the copy before downloading it.");
  const built = await buildCopy(env, r);
  if (built.sha256 !== r.copy_hash) fail(409, "The data changed after the review. Review the copy again.");
  return new Response(format === "json" ? built.document : toCsv(built.copy), { headers: {
    "content-type": format === "json" ? "application/json; charset=utf-8" : "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="hampton-data-copy-${r.id}.${format}"`, "cache-control": "no-store" } });
}

// PRE-12 (spec 2026-11-08, POST /delivery): with migration 0120, a team member records that the reviewed copy was handed
// over outside the app (by hand, by post or from the team's own email): what shows it and the result. It sends nothing and
// never closes the request (unknown is not received). The copy must still be the one reviewed: rebuilt and compared just
// before the write, which itself requires the same review (copy_hash). The evidence stays in its own row: the audit,
// events and logs never carry it. Before 0120, nothing is mounted (404) or listed. With PRE12_COPY_EMAIL_READY, method
// approved_email instead queues the reviewed copy as one email to the contact's current address, from the same checks
// (server/privacy-copy-emails.js); its result is written back by the clock once known. Without the switch, that method is
// refused as any other that is not a handover.
const DELIVERY_RESULTS = ["accepted", "unknown", "failed"];
const deliveryTable = env => hasTable(env, "privacy_request_deliveries");
async function deliver({ request, env, admin, params: [id] }) {
  if (!(await deliveryTable(env))) fail(404, "Not found");
  const b = await readJson(request), r = await current(env, id), errors = {};
  const emailing = b?.method === "approved_email" && copyEmailReady(env);
  if (!emailing && b?.method !== "manual_handoff") errors.method = "Only a handover made outside the app can be recorded";
  if (!emailing && !DELIVERY_RESULTS.includes(b?.result)) errors.result = "Choose the result of the handover";
  if (!emailing && !text(b?.evidence_ref, 200)) errors.evidence_ref = "Say what shows the handover, in up to 200 characters";
  if (Object.keys(errors).length) return bad(errors);
  if (!Number.isSafeInteger(b.revision)) fail(400, "Reload the request first");
  if (!COPY_KINDS.includes(r.kind)) fail(400, "Only access and portability requests have a copy");
  if (r.state !== "open") fail(409, CLOSED);
  if (!r.copy_hash) fail(409, "Review the copy before recording its handover.");
  const built = await buildCopy(env, r);
  if (built.sha256 !== r.copy_hash) fail(409, "The data changed after the review. Review the copy again.");
  if (emailing) {
    await queueCopyEmail(env, r, built, admin, b.revision);
    return json({ request: output(await load(env, id)) });
  }
  const ts = now();
  const [u] = await env.DB.batch([
    env.DB.prepare(`UPDATE privacy_requests SET revision = revision + 1, updated_by = ?, updated_at = ?
      WHERE id = ? AND revision = ? AND state = 'open' AND copy_hash = ?`).bind(admin, ts, id, b.revision, r.copy_hash),
    env.DB.prepare(`INSERT INTO privacy_request_deliveries (request_id, revision, method, copy_hash, evidence_ref, result, actor, at)
      SELECT id, revision, 'manual_handoff', copy_hash, ?, ?, ?, ? FROM privacy_requests WHERE id = ? AND changes() = 1`)
      .bind(b.evidence_ref.trim(), b.result, admin, ts, id),
  ]);
  if (!u.meta.changes) fail(409, (await current(env, id)).state === "closed" ? CLOSED : STALE);
  return json({ request: output(await load(env, id)) });
}
const deliveries = async (env, id) => (await env.DB.prepare(`SELECT id, revision, method, copy_hash, evidence_ref, result, actor, at
  FROM privacy_request_deliveries WHERE request_id = ? ORDER BY id`).bind(id).all()).results;

// The result is the team's record. Closing an erasure request deletes nothing; an access or portability request is
// fulfilled only with a reviewed copy.
async function close({ request, env, admin, params: [id] }) {
  const b = await readJson(request), cur = await current(env, id), note = b?.note ?? null;
  if (!RESULTS.includes(b?.result)) return bad({ result: "Choose the result" });
  if (note !== null && note !== "" && !text(note, 500)) return bad({ note: "Use up to 500 characters" });
  const sent = COPY_KINDS.includes(cur.kind) && ["fulfilled", "partially_fulfilled"].includes(b.result);
  if (sent && !cur.copy_hash) return bad({ result: "Review the copy before recording it as sent" });
  // The write requires the same review (copy_hash): a review cleared meanwhile refuses it (409).
  return change(env, id, b, admin, "closed", ts => ["state = 'closed', result = ?, result_note = ?, closed_by = ?, closed_at = ?",
    [b.result, note ? note.trim() : null, admin, ts]], sent ? " AND copy_hash IS NOT NULL" : "");
}

// The panel's counter: open requests (Settings shows the page while the switch is on).
export const openPrivacyCount = async env =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM privacy_requests WHERE state = 'open'").first()).n;

const ONE = `^/admin/privacy-requests/(${UUID})`;
export default [
  ["GET", /^\/admin\/privacy-requests$/, list, true],
  ["POST", /^\/admin\/privacy-requests$/, create, true],
  ["POST", /^\/admin\/privacy-requests\/contact-search$/, searchContacts, true],
  ["GET", new RegExp(`${ONE}$`), detail, true],
  ["PUT", new RegExp(`${ONE}$`), update, true],
  ["POST", new RegExp(`${ONE}/contact$`), link, true],
  ["POST", new RegExp(`${ONE}/identity$`), verify, true],
  ["GET", new RegExp(`${ONE}/copy$`), copyPreview, true],
  ["POST", new RegExp(`${ONE}/copy-review$`), reviewCopy, true],
  ["GET", new RegExp(`${ONE}/copy/download$`), download, true],
  ["POST", new RegExp(`${ONE}/close$`), close, true],
  ["POST", new RegExp(`${ONE}/delivery$`), deliver, true],
  ["POST", new RegExp(`${ONE}/viewings/([1-9]\\d{0,14})$`), decideViewing, true],
  ["POST", new RegExp(`${ONE}/tenancies/([1-9]\\d{0,14})$`), decideTenancy, true],
];
