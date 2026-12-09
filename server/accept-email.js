// AGE-16 (AGE16_ACCEPT_EMAIL_READY, in both wrangler.toml; migration 0132), decided 8-dic-2026: when a member of the
// team accepts a match of a home published on the website, the client gets one plain-text email with the home, why it
// fits and its public page, a few minutes later so the Accept can still be undone.
import { SITE, emailAddress } from "./email.js";
import { sha256 } from "./http.js";
import { logEvent } from "./events.js";
import { taskStatements } from "./notification-tasks.js";
import { purposeReady } from "./communication-preferences.js";
import { listingAmount } from "./listing-pricing.js";
import { matchReasons } from "./match-reasons.js";
import { HAS_PUBLIC_PHOTO } from "./routes/listings.js";
import { readLive } from "./routes/public.js";
import lib from "../site/lib.js";
import { CARD, ENQUIRY_GATES, availableToAsk, matchCard } from "./routes/matches.js";
import { archiveRefreshReady } from "./matching.js"; // BUS-28: the card reads the housing gate as the recompute does
import { ACCEPT_EMAIL, UNDO_MINUTES, acceptEmailReady } from "./accept-email-check.js";

const SINCE = "accept_email_since";
const TASK = "Accepted home not emailed to the client";
// An email that did not leave, or whose fate nobody knows (Gmail's answer never came): what its task says, before the
// homes it carried. one: it carried one home.
const RESULT = {
  failed: { title: TASK, reason: one => `Gmail did not send the email with ${one ? "this accepted home" : "these accepted homes"}. `
    + `Tell the client about ${one ? "it" : "them"} yourself` },
  unknown: { title: "Accepted home may not have reached the client", reason: one => "It is not known whether Gmail sent the email with "
    + `${one ? "this accepted home" : "these accepted homes"}. Look for it in Gmail's Sent folder and, if it is not there, tell the client about `
    + `${one ? "it" : "them"} yourself` },
};
// Why no email may go to a client at all, as the task says it to the team. Never the address.
export const BLOCKED = { no_email: "The client has no email address the app can write to.", suppressed: "The client's email address is on the suppression list.",
  objected: "The client objected to property alerts by email." };
// PRE-10: whether a contact (an SQL expression) objected to property alerts by email, in the panel's Marketing or by an
// alert's own Stop link. That objection is the permission a client withdraws; consent is not asked for, as the search
// they registered is what asks for homes. "0" while PRE-10 is off: nothing then names its table (migration 0096).
export const objected = (env, contact) => (purposeReady(env) ? `EXISTS (SELECT 1 FROM marketing_preferences mp WHERE mp.contact_id = ${contact}
  AND mp.purpose = 'property_alerts' AND mp.channel = 'email' AND mp.value = 'objected')` : "0");

const SYMBOL = { GBP: "£", EUR: "€" };
// The price as the listing states it; nothing when it states none.
export const price = l => {
  const amount = listingAmount(l);
  if (amount == null) return null;
  const per = l.operation === "rent" ? { month: " a month", year: " a year" }[l.rent_period] ?? "" : "";
  return `${SYMBOL[l.currency] ?? ""}${Math.round(amount).toLocaleString("en-GB")}${per}`;
};
// BUS-25's line of why (server/match-reasons.js), said to the client one sentence a bullet. What is still to confirm is
// said as not confirmed, never as met; a sentence with no wording here goes as the panel says it.
const FOR_CLIENT = [["Meets the stated must-haves.", "It meets the must-haves you gave us."],
  ["Requirements to confirm.", "Not confirmed yet: how it compares with your requirements."],
  ["To confirm: ", "Not confirmed yet: "], ["Preference not met: ", "A preference it does not meet: "]];
export const why = card => matchReasons(card).line.split(/(?<=\.) /).map(sentence => {
  const said = FOR_CLIENT.find(([panel]) => sentence.startsWith(panel));
  return said ? said[1] + sentence.slice(said[0].length) : sentence;
});

// The email, from the match cards of the homes it carries (server/routes/matches.js matchCard), in that order: what the
// listing states, why it fits and its public page. Never a photo, a note, a score, who reviewed it or another client.
// Greeting and sign-off are those of AUT-25's welcome (server/applicant-welcome.js).
export function acceptEmail(cards) {
  const one = cards.length === 1, what = one ? "a property" : `${cards.length} properties`;
  return { subject: `${what[0].toUpperCase()}${what.slice(1)} for your search with Hampton Estates`, text: [
    "Hello,", "", `We have chosen ${what} for your search with Hampton Estates:`, "",
    ...cards.flatMap(card => {
      const l = card.listing, cost = price(l);
      return [l.title, ...(cost ? [`- Price: ${cost}`] : []), ...(l.bedrooms != null ? [`- Bedrooms: ${l.bedrooms}`] : []),
        ...(l.parish ? [`- Parish: ${l.parish}`] : []), ...why(card).map(sentence => `- ${sentence}`), `- See it here: ${SITE}/p/${l.id}`, ""];
    }),
    `If you would like to view ${one ? "it" : "any of them"}, or ${one ? "it is" : "they are"} not right for you, simply reply to this email. `
      + "Reply too if you would rather not receive properties by email.",
    "", "Kind regards,", "Hampton Estates", "42 Bath Street, St Helier, Jersey JE2 4ST"].join("\n") };
}

// On the website, as the panel's «Not on website» reads it (admin/src/MatchCard.jsx): published, not archived and with
// a photo the website shows. Over listings l. The rest of what hides a listing is checked in reconcile (readLive).
export const ON_WEBSITE = `l.published = 1 AND l.archived_at IS NULL AND ${HAS_PUBLIC_PHOTO}`;
// What SQL cannot say of "on the website": the website's own answer, from the function its public page reads. It also hides a listing
// whose public text gives its address and a rental whose closure window is unresolved (PUB-16); its page then answers 404.
export const shownOnWebsite = async (env, listingId) => (await readLive(env, listingId)).some(x => lib.shownOnSite(x.pub));
// What a home must be for its email to leave, over matches m, its listing l and its search a: that address (its hash,
// as an SQL expression) was never sent it, it was accepted after the switch was first seen on, it is on the website, and
// its Accept still stands for the search and the property as they are now, the property still offered (the gate of an
// enquiry: BUS-15, EST-15). The deepest rule goes last: D1 refuses an expression deeper than 100 (server/email.js).
const sendable = (env, hash) => `NOT EXISTS (SELECT 1 FROM matches x WHERE x.client_emailed_hash = ${hash} AND x.listing_id = m.listing_id)
  AND m.reviewed_at >= (SELECT json_extract(value, '$.at') FROM app_settings WHERE key = '${SINCE}')
  AND ${ON_WEBSITE} AND ${ENQUIRY_GATES.general}${availableToAsk(env)}`;

// The claim-time check, in SQL over its outbound row (server/accept-email-check.js gives it to server/email.js): the
// homes waiting in this email are exactly as many as its text was written for, and each is still sendable, of this
// search, to the address that is still its contact's, who has not objected, and named in that text by its title as it
// is now. A suppressed address is refused by the pipeline itself, for every template.
export const claimSql = env => `outbound.version = (SELECT COUNT(*) FROM matches m WHERE m.client_email_ref = outbound.ref)
  AND outbound.version = (SELECT COUNT(*) FROM matches m JOIN listings l ON l.id = m.listing_id JOIN applicants a ON a.id = m.applicant_id
      JOIN contacts who ON who.id = a.contact_id
    WHERE m.client_email_ref = outbound.ref AND a.id = CAST(outbound.entity_id AS INTEGER) AND lower(trim(who.email)) = outbound.recipient
      AND instr(outbound.text, char(10) || l.title || char(10)) > 0 AND NOT ${objected(env, "a.contact_id")}
      AND ${sendable(env, "outbound.recipient_hash")})`;

// In the batch of an Accept (server/routes/matches.js), switched on: when the switch was first seen on, kept once, and
// the home marked for its email. So an Accept that is saved is never missed, and one made before is never marked.
export const acceptStatements = (env, matchId, ts) => [
  env.DB.prepare(`INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('${SINCE}', json_object('at', ?1), ?1, 'automation')
    ON CONFLICT (key) DO NOTHING`).bind(ts),
  env.DB.prepare(`UPDATE matches SET client_email_ref = 'new' WHERE id = ? AND status = 'shortlisted' AND client_email_ref IS NULL
    AND client_emailed_hash IS NULL`).bind(matchId),
];

// One search's accepted homes and their email, brought to what the facts say now. After an Accept or its Undo (the
// route, with who did it), and by the clock for every search with a home still waiting. Idempotent: it writes only
// what changed, and never touches an email that is no longer in the queue. Switched off (the clock only), no home may
// go: what is queued is taken back, and what already left is still written down.
export async function reconcile(env, applicantId, { t = Date.now(), actor = "automation" } = {}) {
  const ts = new Date(t).toISOString(), id = String(applicantId);
  const who = await env.DB.prepare(`SELECT lower(trim(c.email)) AS email, ${objected(env, "c.id")} AS objected
    FROM applicants a JOIN contacts c ON c.id = a.contact_id WHERE a.id = ?`).bind(applicantId).first();
  if (!who) return;
  const to = emailAddress(who.email), hash = to ? await sha256(to) : "";
  const { results } = await env.DB.prepare(`SELECT ${CARD}, m.listing_id, m.client_email_ref AS ref,
      (${acceptEmailReady(env) ? sendable(env, "?1") : "0"}) AS sendable,
      EXISTS (SELECT 1 FROM email_suppressions WHERE address_hash = ?1) AS suppressed,
      o.status AS email, o.claimed_at, o.recipient, o.recipient_hash, o.version AS homes, o.text
    FROM matches m JOIN listings l ON l.id = m.listing_id JOIN applicants a ON a.id = m.applicant_id
      LEFT JOIN outbound o ON o.ref = m.client_email_ref
    WHERE m.applicant_id = ?2 AND m.client_email_ref IS NOT NULL ORDER BY m.reviewed_at, m.id`).bind(hash, applicantId).all();
  // What SQL cannot say of "on the website": the website's own answer, from the function its public page reads, for each home
  // that is still to go. It also hides a listing whose public text gives its address and a rental whose closure window is
  // unresolved (PUB-16); its page then answers 404 and the email would carry what the website keeps back. Such a home is
  // treated as off the website. A listing is read only for a home waiting here, and never while switched off.
  const shown = new Set();
  for (const id of new Set(results.filter(r => r.sendable && (r.ref === "new" || r.email === "queued")).map(r => r.listing_id)))
    if (await shownOnWebsite(env, id)) shown.add(id);
  const waiting = results.map(row => matchCard({ ...row, sendable: row.sendable && shown.has(row.listing_id) ? 1 : 0 }, undefined, undefined, undefined, { housingGate: archiveRefreshReady(env) })), stmts = [];
  const blocked = !to ? "no_email" : waiting[0]?.suppressed ? "suppressed" : who.objected ? "objected" : null;
  const event = (type, data, by = "automation") => logEvent(env, { actor: by, entity_type: "applicant", entity_id: id,
    type: `match.client_email_${type}`, data }, null, { ifChanged: true });
  const QUEUED = "EXISTS (SELECT 1 FROM outbound WHERE ref = ? AND status = 'queued')";
  // A home leaves its mark or its email, unless that email was claimed meanwhile (it is then leaving with the home, and
  // is settled when its result is known). What follows it in the batch is written only if it left.
  const drop = m => env.DB.prepare(`UPDATE matches SET client_email_ref = NULL WHERE id = ? AND client_email_ref = ?
    AND NOT EXISTS (SELECT 1 FROM outbound WHERE ref = ? AND status NOT IN ('queued', 'cancelled'))`).bind(m.id, m.ref, m.ref);
  // A home that is not emailed and its task, on the client's record: one task for a client the app may not write to
  // (key "address"), one for each home a person must decide on (its listing). A reason is cut to what a task takes.
  const held = (m, key, reason) => [drop(m), ...event("held", { listing_id: m.listing_id }, m.reviewed_by ?? actor),
    ...taskStatements(env, { taskKey: `accept-email:${id}:${key}`, eventId: null, category: "task", title: TASK, target: { kind: "applicant", id },
      reason: reason.slice(0, 500) }, { ifInserted: true })];

  // An email with a result. Gmail took it: its homes are marked emailed, with when and the address it went to. Gmail
  // refused it: they are released, and a person is told. Nobody knows: they keep the address it may have gone to, so
  // the app never sends them there again, and a person is asked to look.
  for (const m of waiting.filter((m, i) => ["accepted", "failed", "unknown"].includes(m.email) && waiting.findIndex(x => x.ref === m.ref) === i)) {
    const homes = waiting.filter(x => x.ref === m.ref), sent = m.email === "accepted", task = RESULT[m.email];
    stmts.push(env.DB.prepare(`UPDATE matches SET client_emailed_at = ?, client_emailed_hash = ?, client_email_ref = NULL
      WHERE client_email_ref = ?`).bind(sent ? m.claimed_at : null, m.email === "failed" ? null : m.recipient_hash, m.ref),
    ...event(sent ? "sent" : m.email, { homes: homes.length }),
    ...(sent ? [] : taskStatements(env, { taskKey: `accept-email:${id}:${m.ref}`, eventId: null, category: "task", title: task.title,
      target: { kind: "applicant", id }, reason: `${task.reason(homes.length === 1)}: ${homes.map(x => x.listing.title).join("; ")}.`.slice(0, 500) },
      { ifInserted: true })));
  }

  // Each home just accepted (marked 'new') or waiting in an email that has not left is decided now. One that may not go
  // (off the website, no longer offered, its Accept out of date, sent to this address before) loses its mark, or leaves
  // its email; an Accept undone takes its home out of its email; a home that fails a must-have, or a client the app may
  // not write to, gets none and a person is told.
  const emails = new Map(), joining = [];
  for (const m of waiting) {
    const mark = m.ref === "new", queued = m.email === "queued", home = { listing_id: m.listing_id };
    if (!mark && !queued && m.email != null && m.email !== "cancelled") continue; // being sent, or with a result
    if (queued && !emails.has(m.ref)) emails.set(m.ref, { homes: m.homes, text: m.text, recipient: m.recipient, riders: [] });
    if (!m.sendable) stmts.push(drop(m), ...(mark ? [] : m.status === "shortlisted" ? event("withdrawn", home) : event("cancelled", home, actor)));
    // Evaluated now, never read from what the match stored: a home that fails a must-have, or is outside the search,
    // is not emailed by itself (plan, point 8).
    else if (!["meets", "pending"].includes(m.requirements_status)) stmts.push(...held(m, m.listing_id, "The app does not email this home by itself, "
      + `as it does not meet the search: decide whether to send it to the client yourself. ${m.listing.title}: ${matchReasons(m).line}`));
    else if (blocked) stmts.push(...held(m, "address", `${BLOCKED[blocked]} Tell them about the home yourself.`));
    else if (mark) joining.push(m);
    else if (queued) emails.get(m.ref).riders.push(m);
    else stmts.push(drop(m), ...event("withdrawn", home)); // its email was taken out of the queue by someone else, or is gone
  }
  // Those that may go join the email in the queue, or start one: one email per client and batch.
  if (joining.length && !emails.size) emails.set(crypto.randomUUID().replaceAll("-", ""), { riders: [] });
  const open = [...emails.keys()].at(-1);
  for (const [ref, email] of emails) {
    const joined = ref === open && joining.length > 0, riders = waiting.filter(m => email.riders.includes(m) || (joined && joining.includes(m)));
    // An email is never empty: with no home left it is taken out of the queue.
    if (!riders.length) { stmts.push(env.DB.prepare("UPDATE outbound SET status = 'cancelled', updated_at = ? WHERE ref = ? AND status = 'queued'").bind(ts, ref)); continue; }
    // Written from the homes as they are now, by the latest Accept; it may leave UNDO_MINUTES after that one.
    const { subject, text } = acceptEmail(riders), last = riders.at(-1);
    const due = joined ? new Date(Date.parse(last.reviewed_at) + UNDO_MINUTES * 60e3).toISOString() : null;
    if (email.text === undefined) stmts.push(env.DB.prepare(`INSERT INTO outbound (ref, dedupe_key, template, entity_id, version, recipient,
        recipient_hash, subject, text, status, approved_by, approved_at, next_attempt_at, created_at, updated_at)
      VALUES (?, ?, '${ACCEPT_EMAIL}', ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?)`).bind(ref, await sha256(`${ACCEPT_EMAIL}\0${id}\0${ref}`), id,
      riders.length, to, hash, subject, text, last.reviewed_by, last.reviewed_at, due, ts, ts));
    else if (joined || text !== email.text || riders.length !== email.homes || to !== email.recipient) stmts.push(env.DB.prepare(`UPDATE outbound
        SET version = ?, recipient = ?, recipient_hash = ?, subject = ?, text = ?, approved_by = ?, approved_at = ?,
          next_attempt_at = COALESCE(?, next_attempt_at), updated_at = ? WHERE ref = ? AND status = 'queued'`)
      .bind(riders.length, to, hash, subject, text, last.reviewed_by, last.reviewed_at, due, ts, ref));
    if (joined) for (const m of joining) stmts.push(env.DB.prepare(`UPDATE matches SET client_email_ref = ? WHERE id = ? AND client_email_ref = 'new'
      AND ${QUEUED}`).bind(ref, m.id, ref), ...event("queued", { listing_id: m.listing_id }, m.reviewed_by));
  }
  if (stmts.length) await env.DB.batch(stmts);
}

// The clock (server/jobs.js), after the email pass, also switched off: every search with a home whose email is still to
// settle. With none, one lookup that its index answers alone (matches_client_email) and nothing else.
export async function acceptEmailPass(env, t = Date.now()) {
  let results;
  try { ({ results } = await env.DB.prepare("SELECT applicant_id FROM matches WHERE client_email_ref IS NOT NULL").all()); }
  catch (e) { if (/no such column/.test(e?.message ?? "")) return; throw e; } // before migration 0132 nothing waits
  // One search that cannot be settled does not hold the others; nothing of it or its client goes to the logs.
  for (const applicantId of new Set(results.map(r => r.applicant_id)))
    try { await reconcile(env, applicantId, { t }); } catch { console.error("Accept email not settled"); }
}
