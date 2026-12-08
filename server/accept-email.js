// AGE-16 (AGE16_ACCEPT_EMAIL_READY, in both wrangler.toml; migration 0132): Luis, 8-dic-2026: when a member of the team
// accepts a match of a home published on the website, the client gets one plain-text email with the home, why it fits
// and its public page, a few minutes later so the Accept can still be undone.
import { SITE, emailAddress } from "./email.js";
import { sha256 } from "./http.js";
import { logEvent } from "./events.js";
import { listingAmount } from "./listing-pricing.js";
import { matchReasons } from "./match-reasons.js";
import { HAS_PUBLIC_PHOTO } from "./routes/listings.js";
import { CARD, ENQUIRY_GATES, availableToAsk, matchCard } from "./routes/matches.js";
import { ACCEPT_EMAIL, UNDO_MINUTES } from "./accept-email-check.js";

const SINCE = "accept_email_since";

const SYMBOL = { GBP: "£", EUR: "€" };
// The price as the listing states it; nothing when it states none.
const price = l => {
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
const why = card => matchReasons(card).line.split(/(?<=\.) /).map(sentence => {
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
// a photo the website shows. Over listings l.
const ON_WEBSITE = `l.published = 1 AND l.archived_at IS NULL AND ${HAS_PUBLIC_PHOTO}`;
// What a home must be for its email to leave, over matches m, its listing l and its search a: that address (its hash,
// as an SQL expression) was never sent it, it was accepted after the switch was first seen on, it is on the website, and
// its Accept still stands for the search and the property as they are now, the property still offered (the gate of an
// enquiry: BUS-15, EST-15). The deepest rule goes last: D1 refuses an expression deeper than 100 (server/email.js).
const sendable = (env, hash) => `m.client_emailed_hash IS NULL
  AND NOT EXISTS (SELECT 1 FROM matches x WHERE x.client_emailed_hash = ${hash} AND x.listing_id = m.listing_id)
  AND m.reviewed_at >= (SELECT json_extract(value, '$.at') FROM app_settings WHERE key = '${SINCE}')
  AND ${ON_WEBSITE} AND ${ENQUIRY_GATES.general}${availableToAsk(env)}`;

// The claim-time check, in SQL over its outbound row (server/accept-email-check.js gives it to server/email.js): the
// homes waiting in this email are exactly as many as its text was written for, and each is still sendable, of this
// search, to the address that is still its contact's, and named in that text by its title as it is now.
export const claimSql = env => `outbound.version = (SELECT COUNT(*) FROM matches m WHERE m.client_email_ref = outbound.ref)
  AND outbound.version = (SELECT COUNT(*) FROM matches m JOIN listings l ON l.id = m.listing_id JOIN applicants a ON a.id = m.applicant_id
      JOIN contacts who ON who.id = a.contact_id
    WHERE m.client_email_ref = outbound.ref AND a.id = CAST(outbound.entity_id AS INTEGER) AND lower(trim(who.email)) = outbound.recipient
      AND instr(outbound.text, char(10) || l.title || char(10)) > 0 AND ${sendable(env, "outbound.recipient_hash")})`;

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
// what changed, and never touches an email that is no longer in the queue.
export async function reconcile(env, applicantId, { t = Date.now(), actor = "automation" } = {}) {
  const ts = new Date(t).toISOString(), id = String(applicantId);
  const who = await env.DB.prepare(`SELECT lower(trim(c.email)) AS email FROM applicants a JOIN contacts c ON c.id = a.contact_id
    WHERE a.id = ?`).bind(applicantId).first();
  if (!who) return;
  const to = emailAddress(who.email), hash = to ? await sha256(to) : "";
  const { results } = await env.DB.prepare(`SELECT ${CARD}, m.listing_id, m.client_email_ref AS ref, (${sendable(env, "?1")}) AS sendable,
      o.status AS email, o.claimed_at, o.recipient_hash, o.version AS homes, o.text
    FROM matches m JOIN listings l ON l.id = m.listing_id JOIN applicants a ON a.id = m.applicant_id
      LEFT JOIN outbound o ON o.ref = m.client_email_ref
    WHERE m.applicant_id = ?2 AND m.client_email_ref IS NOT NULL ORDER BY m.reviewed_at, m.id`).bind(hash, applicantId).all();
  const waiting = results.map(row => matchCard(row)), stmts = [];
  const event = (type, data, by = "automation") => logEvent(env, { actor: by, entity_type: "applicant", entity_id: id,
    type: `match.client_email_${type}`, data }, null, { ifChanged: true });
  const QUEUED = "EXISTS (SELECT 1 FROM outbound WHERE ref = ? AND status = 'queued')";

  // An email Gmail accepted: its homes are marked emailed, with the address it went to.
  for (const m of waiting.filter((m, i) => m.email === "accepted" && waiting.findIndex(x => x.ref === m.ref) === i))
    stmts.push(env.DB.prepare(`UPDATE matches SET client_emailed_at = ?, client_emailed_hash = ?, client_email_ref = NULL
      WHERE client_email_ref = ?`).bind(m.claimed_at, m.recipient_hash, m.ref),
    ...event("sent", { homes: waiting.filter(x => x.ref === m.ref).length }));

  // Each email still in the queue keeps the homes that may still go. An Accept undone takes its home out.
  const emails = new Map();
  for (const m of waiting.filter(m => m.email === "queued")) {
    if (!emails.has(m.ref)) emails.set(m.ref, { homes: m.homes, text: m.text, riders: [] });
    if (m.sendable) emails.get(m.ref).riders.push(m);
    else if (m.status !== "shortlisted") stmts.push(env.DB.prepare(`UPDATE matches SET client_email_ref = NULL WHERE id = ? AND client_email_ref = ?
      AND ${QUEUED}`).bind(m.id, m.ref, m.ref), ...event("cancelled", { listing_id: m.listing_id }, actor));
  }
  // The homes just accepted are decided once, here. One that may not go (off the website, or sent to this address
  // before) loses its mark and nothing else happens. Those that may go join the email in the queue, or start one: one
  // email per client and batch.
  const marked = waiting.filter(m => m.ref === "new"), joining = marked.filter(m => m.sendable);
  for (const m of marked) if (!joining.includes(m))
    stmts.push(env.DB.prepare("UPDATE matches SET client_email_ref = NULL WHERE id = ? AND client_email_ref = 'new'").bind(m.id));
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
    else if (joined || text !== email.text || riders.length !== email.homes) stmts.push(env.DB.prepare(`UPDATE outbound SET version = ?, subject = ?,
        text = ?, approved_by = ?, approved_at = ?, next_attempt_at = COALESCE(?, next_attempt_at), updated_at = ? WHERE ref = ? AND status = 'queued'`)
      .bind(riders.length, subject, text, last.reviewed_by, last.reviewed_at, due, ts, ref));
    if (joined) for (const m of joining) stmts.push(env.DB.prepare(`UPDATE matches SET client_email_ref = ? WHERE id = ? AND client_email_ref = 'new'
      AND ${QUEUED}`).bind(ref, m.id, ref), ...event("queued", { listing_id: m.listing_id }, m.reviewed_by));
  }
  if (stmts.length) await env.DB.batch(stmts);
}

// The clock (server/jobs.js), after the email pass: every search with a home whose email is still to settle.
export async function acceptEmailPass(env, t = Date.now()) {
  const { results } = await env.DB.prepare("SELECT DISTINCT applicant_id FROM matches WHERE client_email_ref IS NOT NULL").all();
  for (const { applicant_id } of results) await reconcile(env, applicant_id, { t });
}
