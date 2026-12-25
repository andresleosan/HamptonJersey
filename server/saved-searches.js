import { json, fail, readJson, now, sha256 } from "./http.js";
import { logEvent } from "./events.js";
import { verifyTurnstile } from "./turnstile.js";
import { OPTIONS, BUDGET } from "./applicants.js";
import { evaluate } from "./matching.js";
import { CANDIDATES_SQL } from "./match-store.js";
import { notConfirmedUnavailable } from "./property-facts.js";
import { emailAddress, emailDay, SITE } from "./email.js";
import { ALLOWED, MARKETING_TEMPLATE, purposeReady, setCommunicationPreference } from "./communication-preferences.js";

// REG-15: «Save this search» for website visitors (docs/roadmap/work/REG-15/plan.md). A visitor leaves an email and
// criteria; a confirmed search becomes a contact with the PRE-10 permission property_alerts by email, and the clock
// queues one daily email of new or changed homes, through the existing pipeline (server/email.js), which sends nothing
// until AUT-17. Off (or PRE-10 off), nothing here is mounted, run or read, and the table of migration 0107 is untouched.
export const savedSearchesReady = env => env?.REG15_ALERTS_READY === "1" && purposeReady(env);
export const CONFIRM_TEMPLATE = "saved_search_confirm";
export const ALERT_TEMPLATE = `${MARKETING_TEMPLATE}property_alerts`;
export const PENDING_DAYS = 7, DAILY_NEW = 40, PER_ADDRESS = 3, HOMES_PER_EMAIL = 10, SEARCHES_PER_TICK = 50;
const KEYS = ["email", "operation", "budget_max", "bedrooms_min", "parishes", "property_types", "consent",
  "privacy_version", "turnstile"];
const values = list => list.map(([v]) => v);
const PARISHES = values(OPTIONS.parishes), TYPES = values(OPTIONS.property_types);
const label = (list, v) => list.find(([k]) => k === v)?.[1] ?? v;
const token = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, "0")).join("");
const ago = (ts, days) => new Date(Date.parse(ts) - days * 864e5).toISOString();

// What the visitor sent, or the fields to fix. Criteria are stored as validated here and nothing else.
export function validateSavedSearch(b) {
  if (!b || typeof b !== "object" || Array.isArray(b) || Object.keys(b).some(k => !KEYS.includes(k)))
    return { errors: { form: "Invalid request" } };
  const errors = {}, email = emailAddress(b.email);
  if (!email) errors.email = "Enter a valid email address";
  if (!["rent", "buy"].includes(b.operation)) errors.operation = "Choose To rent or To buy";
  const [lo, hi] = BUDGET[b.operation] ?? BUDGET.buy;
  if (b.budget_max != null && !(Number.isInteger(b.budget_max) && b.budget_max >= lo && b.budget_max <= hi))
    errors.budget_max = `Enter a maximum from £${lo.toLocaleString("en-GB")} to £${hi.toLocaleString("en-GB")}`;
  if (b.bedrooms_min != null && !(Number.isInteger(b.bedrooms_min) && b.bedrooms_min >= 0 && b.bedrooms_min <= 10))
    errors.bedrooms_min = "Choose the minimum bedrooms";
  const list = (v, allowed) => v == null ? [] : Array.isArray(v) && v.length <= allowed.length && v.every(x => allowed.includes(x))
    ? [...new Set(v)] : null;
  const parishes = list(b.parishes, PARISHES), property_types = list(b.property_types, TYPES);
  if (!parishes) errors.parishes = "Choose parishes from the list";
  if (!property_types) errors.property_types = "Choose property types from the list";
  if (b.consent !== true) errors.consent = "Tick the box to receive property alerts by email";
  if (!(typeof b.privacy_version === "string" && b.privacy_version.length >= 1 && b.privacy_version.length <= 40))
    errors.privacy_version = "Privacy notice unavailable";
  if (Object.keys(errors).length) return { errors };
  return { value: { email, notice_version: b.privacy_version, turnstile: b.turnstile, criteria: { operation: b.operation,
    budget_max: b.budget_max ?? null, bedrooms_min: b.bedrooms_min ?? null, parishes, property_types } } };
}

// The saved criteria as the residential applicant evaluate() reads (JSON lists as text, as stored), with no priorities.
export const asApplicant = c => ({ search_category: "residential", operation: c.operation, budget_max: c.budget_max,
  bedrooms_min: c.bedrooms_min, parishes_wanted: JSON.stringify(c.parishes), area_answer: c.parishes.length ? "selected" : "any",
  property_types: JSON.stringify(c.property_types) });

// The same engine as applicants: the hard filters pass and no stated criterion fails. Unknown never excludes a home.
export function alertFits(criteria, listing) {
  const r = evaluate(asApplicant(criteria), listing);
  return r.pass && !r.checks.some(c => c.result === "fails") ? r : null;
}

export function describe(c) {
  const parts = [{ rent: "To rent", buy: "To buy" }[c.operation]];
  if (c.property_types.length) parts.push(c.property_types.map(t => label(OPTIONS.property_types, t)).join(", "));
  if (c.bedrooms_min) parts.push(`${c.bedrooms_min}+ bedrooms`);
  if (c.budget_max) parts.push(`up to £${c.budget_max.toLocaleString("en-GB")}${c.operation === "rent" ? " a month" : ""}`);
  parts.push(c.parishes.length ? c.parishes.join(", ") : "anywhere in Jersey");
  return parts.join(", ");
}

// PUB-10's pattern: the form is open only while app_settings.saved_searches is enabled, with the privacy notice version
// shown to the visitor and the person who approved the two fixed email templates. null: closed.
export async function savedSearchPolicy(env) {
  if (!savedSearchesReady(env)) return null;
  const r = await env.DB.prepare(`SELECT json_extract(value,'$.privacy_version') AS version, json_extract(value,'$.approved_by') AS by,
    json_extract(value,'$.approved_at') AS at FROM app_settings WHERE key='saved_searches' AND json_extract(value,'$.enabled')=1`).first();
  return r && typeof r.version === "string" && r.version.length >= 1 && r.version.length <= 40 && typeof r.by === "string" && r.by
    && typeof r.at === "string" && r.at ? { version: r.version, approved_by: r.by, approved_at: r.at } : null;
}
const OPEN = `EXISTS (SELECT 1 FROM app_settings WHERE key='saved_searches' AND json_extract(value,'$.enabled')=1
  AND json_extract(value,'$.privacy_version')=?)`;

const FOOTER = ["", "Hampton Estates", "42 Bath Street, St Helier, Jersey JE2 4ST", `Privacy notice: ${SITE}/#/privacy`];
const confirmText = (criteria, raw) => ["You asked Hampton Estates to email you new homes that match this search:", "",
  describe(criteria), "", `To start the alerts, open this link within ${PENDING_DAYS} days and press Confirm:`,
  `${SITE}/api/saved-searches/confirm?token=${raw}`, "",
  `If you did not ask for this, ignore this email: nothing more is sent and the request is deleted after ${PENDING_DAYS} days.`,
  ...FOOTER].join("\n");

const NO_STORE = { "cache-control": "no-store" };
// One answer whether the search was saved, capped or suppressed, so nothing tells whether an address is on file.
async function create({ request, env }) {
  const policy = await savedSearchPolicy(env) ?? fail(503, "Property alerts are not available");
  const r = validateSavedSearch(await readJson(request, 4096));
  if (r.errors) return json({ error: "Please check the marked answers.", fields: r.errors }, 400, NO_STORE);
  const v = r.value;
  if (v.notice_version !== policy.version) fail(409, "Privacy notice changed. Please reload and review it.");
  if (!(await verifyTurnstile(v.turnstile, env.TURNSTILE_SECRET, request.headers.get("cf-connecting-ip"), new URL(request.url).hostname)))
    fail(400, "The anti-spam check expired or failed. Please try again.");
  const ts = now(), raw = token(), hash = await sha256(v.email), criteria = JSON.stringify(v.criteria);
  const confirm = await sha256(raw), ref = crypto.randomUUID().replaceAll("-", "");
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO saved_searches (status,email,email_hash,criteria,notice_version,confirm_hash,unsubscribe_token,created_at)
      SELECT 'pending',?,?,?,?,?,?,? WHERE ${OPEN}
        AND (SELECT COUNT(*) FROM saved_searches WHERE created_at >= ?) < ${DAILY_NEW}
        AND (SELECT COUNT(*) FROM saved_searches WHERE email_hash = ?) < ${PER_ADDRESS}`)
      .bind(v.email, hash, criteria, v.notice_version, confirm, token(), ts, v.notice_version, ago(ts, 1), hash),
    // The one row a public route queues (server/email.js): approved in advance by whoever opened the form.
    env.DB.prepare(`INSERT INTO outbound (ref,dedupe_key,template,entity_id,version,recipient,recipient_hash,subject,text,status,
        approved_by,approved_at,created_at,updated_at)
      SELECT ?,?,'${CONFIRM_TEMPLATE}',CAST(last_insert_rowid() AS TEXT),1,?,?,'Confirm your Hampton Estates property alert',?,
        'queued',json_extract(value,'$.approved_by'),json_extract(value,'$.approved_at'),?,? FROM app_settings
      WHERE key='saved_searches' AND changes() = 1 AND NOT EXISTS (SELECT 1 FROM email_suppressions WHERE address_hash = ?)`)
      .bind(ref, confirm, v.email, hash, confirmText(v.criteria, raw), ts, ts, hash),
  ]);
  return json({ ok: true }, 202, NO_STORE);
}

// A link from an email opens this page; only its button (a POST) changes anything, as mail scanners open links.
// no-referrer makes a form POST send Origin: null. strict-origin keeps the origin check working
// without ever including the token-bearing URL in Referer, even on the same site.
// The website's look (DESIGN.md), all sea like its not-found page: the values of site/base.css, the logo of site/index.html
// and the website's own letter, the one thing its policy lets it fetch.
const LOGO = `<svg viewBox="0 0 2153 666" fill="currentColor" role="img" aria-label="Hampton Estates"><path fill-rule="evenodd" d="M505 125l-3 0-12-36-30 9-2 0-24-74 1-1 74-24 1 1 12 36 29-9 3 0 24 74-2 1zM639 289l-321-250-4-2-4 2-291 250-19-22 293-252 13-6 11-1 11 3 8 5 321 250 0 1zM465 88l21-7 2-1-9-27 0-3 33-11 2-1-10-28-59 19 18 56 1 3zM509 115l58-19-19-60-23 8 9 30-2 1-33 11 8 27 1 2zM499 77l25-8-8-22-27 9 6 21 1 1zM326 326l-15 1-10-2-9-3-11-6-11-9-6-9-6-12-3-12 0-14 2-10 4-11 7-11 9-9 7-5 10-5 12-3 12-1 12 2 9 3 11 6 11 9 7 9 4 10 3 10 1 11-1 13-3 10-6 12-5 7-11 9-11 6zM325 305l5-2 9-5 6-5 5-7 5-14 1-10-2-7-3-7-5-8-11-9-7-3-8-2-6 0-8 1-13 6-6 5-6 8-5 14 0 10 1 7 6 13 6 6 6 4 13 5 11 1zM481 666l-420-1 0-387 28 0 1 1 0 357 391 0zM596 414l-66-1 0-15 1-1 48 0 1-1 0-118 15 0 1 1z"/><path class="logo-letters" fill-rule="evenodd" d="M404 592l-28 0 0-83-1-1-87 0-1 84-28 0 1-183 27 1 1 73 88 0 0-73 28 0zM1481 592l-138 0 0-182 134 0-1 24-105 1 0 50 99 1 0 24-1 0-98 1 0 55 1 1 108 0 1 1zM969 595l-15 1-8-2-8-4-7-7-2-6-2-13 0-84-16-1 0-20 15-1 1-31 25-15 1 0 0 46 22 1 0 20-22 1 1 84 1 3 3 3 3 0 13 0 1 1 3 22zM1678 595l-15 1-8-2-8-4-7-7-2-6-2-13 0-84-16-1 0-20 15-1 1-31 25-15 1 0 0 46 22 1 0 20-22 1 0 84 2 3 3 3 3 0 13 0 1 1 3 22zM1886 595l-15 1-8-2-8-4-7-7-2-6-2-13 0-84-16-1 0-20 15-1 1-31 25-15 1 0 0 46 22 1 0 20-22 1 0 84 2 3 3 3 3 0 13 0 1 1 3 22zM486 595l-16 1-9-2-11-4-9-6-5-6-5-11-1-15 1-7 4-9 4-6 6-5 8-5 12-4 37-6 17-4 1-9-3-8-4-5-7-4-10-2-11 0-10 2-7 4-6 7-4 12-24-3-1-2 3-10 6-12 6-7 9-6 11-4 16-3 17 0 11 1 13 4 11 7 5 7 3 8 2 13 1 73 2 11 5 12-27 0-3-6-2-6-1-1-18 11zM755 592l-25 0 0-84-2-15-3-7-3-3-6-3-7-1-9 1-10 5-6 6-3 9-2 14 0 78-26 0-1-95-2-8-4-6-6-3-8-2-8 2-10 5-6 7-3 7-3 21 0 72-26 0 0-133 23-1 1 13 9-7 12-6 9-2 15 0 11 3 6 3 7 6 5 7 6-6 8-7 10-4 8-2 13 0 8 1 13 5 5 5 5 7 3 8 2 9zM810 642l-26 0 0-183 24 0 1 11 10-8 11-5 13-2 14 2 13 5 10 7 9 11 5 10 4 12 2 13 0 17-2 15-6 17-8 12-10 9-13 7-12 3-14 0-11-3-13-8-1 0zM1057 595l-15 1-9-2-11-3-11-6-10-9-6-8-5-10-4-16-1-10 1-23 3-13 6-13 7-10 11-8 12-6 14-3 17 0 10 2 9 3 10 6 8 7 7 9 6 13 3 12 1 15-1 19-3 14-5 11-7 10-12 9-13 6zM1241 592l-26 0 0-84-1-11-2-6-4-6-9-5-9-1-9 1-9 4-7 6-4 8-3 19 0 75-26 0 0-133 23-1 1 1 0 12 1 0 7-6 7-5 11-3 8-1 13 0 9 2 8 3 10 7 5 7 3 6 3 16zM1566 595l-17 1-11-2-8-2-9-4-9-7-5-6-5-10-3-10-1-5 25-4 4 12 5 8 9 5 10 2 9 0 10-2 8-5 4-6 1-5-1-5-4-5-7-3-34-10-14-5-11-7-7-10-3-10 0-8 4-14 5-8 8-6 8-4 10-3 9-1 15 0 11 2 11 4 7 4 7 7 4 7 3 10 1 6-25 4-4-12-5-6-8-3-10-1-12 1-6 2-4 3-3 5 0 7 5 6 7 3 34 10 17 6 5 3 6 5 6 11 2 10-1 10-3 9-5 8-7 7-6 4-10 4zM1750 595l-16 1-9-2-11-4-9-6-5-6-5-11-1-15 1-7 4-9 4-6 6-5 8-5 12-4 37-6 17-4 1-9-3-8-4-5-7-4-10-2-11 0-10 2-7 4-6 7-4 12-24-3-1-2 3-10 6-12 6-7 9-6 11-4 16-3 17 0 11 1 13 4 11 7 5 7 3 8 2 13 1 73 2 11 5 12-27 0-3-6-2-6-1-1-18 11zM1977 595l-16 1-10-2-13-4-9-5-11-9-6-9-4-9-4-14-2-13 2-22 3-12 7-15 7-9 10-8 12-6 14-3 14 0 12 2 11 4 9 6 8 8 7 11 4 10 3 13 1 22-1 2-95 0 3 15 6 11 10 9 5 2 9 2 13-1 10-5 7-8 7-13 26 4-6 16-6 9-6 7-13 8-9 3zM2108 595l-17 1-11-2-8-2-9-4-9-7-5-6-5-10-3-10-1-5 25-4 4 12 5 8 9 5 10 2 9 0 10-2 8-5 4-6 1-5-1-5-4-5-7-3-34-10-14-5-11-7-7-10-3-10 0-8 4-14 5-8 8-6 8-4 10-3 9-1 15 0 11 2 11 4 7 4 7 7 4 7 3 10 1 6-25 4-4-12-5-6-8-3-10-1-12 1-6 2-4 3-3 5 0 7 5 6 7 3 34 10 17 6 5 3 6 5 6 11 2 10-1 10-3 9-5 8-7 7-6 4-10 4zM845 573l6-2 7-4 7-7 3-5 3-8 2-10 1-23-5-17-7-11-10-7-7-2-6 0-8 2-5 3-10 11-6 15-2 22 3 18 3 8 4 6 5 5 7 4 7 2zM1053 573l7-2 7-4 9-10 3-6 3-11 1-23-3-17-5-8-4-5-11-7-9-2-7 0-13 4-9 7-4 6-5 15-1 23 4 18 4 8 4 5 11 7 9 2zM1998 511l-3-14-5-8-5-5-7-4-13-2-12 2-11 7-7 10-4 13 1 1zM487 574l8-2 9-4 5-4 5-6 4-10 2-10-1-10-16 4-34 7-4 2-5 5-2 5-1 5 2 7 3 5 9 5 6 1zM1751 574l8-2 9-4 5-4 5-6 4-10 2-10-1-10-16 4-30 6-8 3-5 5-2 5-1 5 2 7 3 5 9 5 6 1z"/></svg>`;
const STYLE = `@font-face { font-family: Land; src: url(/assets/fonts/land-2.woff2) format("woff2"); font-weight: 400 600; font-display: swap; }
@font-face { font-family: "Land fallback"; src: local("Arial"), local("Liberation Sans"); size-adjust: 95%; ascent-override: 105.8%; descent-override: 31%; line-gap-override: 0%; }
*{box-sizing:border-box}
body{--m:max(clamp(20px,3.2vw,64px),env(safe-area-inset-left,0px),env(safe-area-inset-right,0px));--s1:clamp(20px,2.2vw,36px);--s2:clamp(40px,4.6vw,80px);margin:0;padding:0 var(--m) var(--s2);background:#2b6ca3;color:#fff;font:400 clamp(1.1875rem,1.05rem + .42vw,1.5625rem)/1.38 Land,"Land fallback",Arial,sans-serif;-webkit-font-smoothing:antialiased;overflow-wrap:break-word}
header{display:flex;align-items:center;min-height:clamp(88px,6.2vw,128px)}
svg{display:block;height:clamp(56px,3.9vw,80px);max-width:100%}
main{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--s1);padding-top:22px}
h1,p{margin:0}
h1{font-size:min(clamp(2.5rem,3.9vw,5.25rem),19vw);font-weight:430;line-height:.98;letter-spacing:-.034em;text-wrap:balance}
p{max-width:38rem;text-wrap:pretty}
button{min-height:54px;padding:8px 26px;border:0;border-radius:0;background:#f0c7b8;color:#323644;font:500 1.0625rem/1.2 Land,"Land fallback",Arial,sans-serif;cursor:pointer}
@media (hover:hover){button:hover{background:#fff}}
button:active{background:#323644;color:#fff}
a{display:inline-flex;align-items:center;min-height:44px;color:inherit;font-size:1.0625rem;font-weight:500;text-underline-offset:.22em}
:focus-visible{outline:3px solid;outline-offset:3px}
button:focus-visible{outline-color:#fff}
@media (max-width:599px){button{width:100%}}
@media (min-width:56.25em){main{grid-template-columns:minmax(0,1fr) minmax(0,2fr);column-gap:0;padding-top:var(--s2)}
h1{grid-row:1/span 3;padding-right:calc(var(--s1) + var(--m)/3)}main>:not(h1){grid-column:2;margin-left:calc(var(--s2) - var(--m)/3)}}
@media print{body{padding:0;background:none;color:#323644}header{color:#2b6ca3}button{display:none}}`;
const page = (title, text, action, link = '<a href="/properties">See our properties</a>') => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#2b6ca3"><title>${title} · Hampton Estates</title>
<style>${STYLE}</style></head><body><header>${LOGO}</header><main><h1>${title}</h1><p>${text}</p>${action
  ? `<form method="post"><button type="submit">${action}</button></form>` : ""}<p>${link}</p></main></body></html>`,
{ status: 200, headers: { "content-type": "text/html; charset=utf-8", ...NO_STORE, "referrer-policy": action ? "strict-origin" : "no-referrer",
  "x-robots-tag": "noindex", "x-frame-options": "DENY",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; form-action 'self'; frame-ancestors 'none'" } });
const linkToken = request => {
  const t = new URL(request.url).searchParams.get("token");
  return typeof t === "string" && /^[0-9a-f]{64}$/.test(t) ? t : null;
};
const GONE = () => page("Link no longer valid", "This link has expired or was already used. If you have already confirmed your alert, there is nothing more to do.", null,
  '<a href="/alerts">If not, save your search again</a>');

const confirmPage = ({ request }) => linkToken(request)
  ? page("Confirm your property alert", "Press Confirm to receive new homes that match your search by email.", "Confirm") : GONE();

async function confirm({ request, env }) {
  const raw = linkToken(request), ts = now();
  if (!raw || !(await savedSearchPolicy(env))) return GONE();
  const s = await env.DB.prepare(`SELECT id, email, criteria, notice_version FROM saved_searches
    WHERE confirm_hash = ? AND status = 'pending' AND created_at >= ?`).bind(await sha256(raw), ago(ts, PENDING_DAYS)).first();
  if (!s) return GONE();
  // The same contact as the website's registration finds: by email. Only an address the visitor proved is used.
  const find = () => env.DB.prepare("SELECT id, updated_at FROM contacts WHERE email = ? ORDER BY id LIMIT 1").bind(s.email).first();
  let contact = await find();
  if (!contact) {
    await env.DB.prepare(`INSERT INTO contacts (name,email,privacy_ack_at,last_activity_at,created_at,updated_at,updated_by)
      VALUES ('Website alert',?,?,?,?,?,'public')`).bind(s.email, ts, ts, ts, ts).run();
    contact = await find();
  }
  await setCommunicationPreference(env, { contact_id: contact.id, purpose: "property_alerts", channel: "email", value: "granted",
    source: "web", notice_version: s.notice_version, evidence_ref: `saved_search:${s.id}`, expected_revision: contact.updated_at }, "public");
  const { operation } = JSON.parse(s.criteria);
  await env.DB.batch([
    env.DB.prepare(`UPDATE saved_searches SET status='active', contact_id=?, email=NULL, confirm_hash=NULL, confirmed_at=?,
      alerted_through=? WHERE id=? AND status='pending'`).bind(contact.id, ts, ts, s.id),
    ...logEvent(env, { actor: "public", entity_type: "contact", entity_id: String(contact.id), type: "saved_search.confirmed",
      data: { saved_search_id: s.id, operation } },
    { category: "new_applicant", title: `Property alerts confirmed · ${label(OPTIONS.operation, operation)}`, action_required: false },
    { ifInserted: true }),
    // Confirming is the person's own activity (retention), also when the permission was already granted and setting it
    // again wrote nothing; only if this confirmation was the one recorded.
    env.DB.prepare(`UPDATE contacts SET last_activity_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM saved_searches
      WHERE id = ? AND status = 'active' AND confirmed_at = ?)`).bind(ts, contact.id, s.id, ts),
  ]);
  return page("Property alerts confirmed", "Thank you. We will email you when a new home matches your search.");
}

const unsubscribePage = ({ request }) => linkToken(request)
  ? page("Stop property alerts", "Press Stop to receive no more property alerts from us.", "Stop alerts") : GONE();

// The objection (PRE-10) also cancels queued alerts; the contact's saved searches are deleted.
async function unsubscribe({ request, env }) {
  const raw = linkToken(request);
  let s;
  try { s = raw && await env.DB.prepare("SELECT id, contact_id FROM saved_searches WHERE unsubscribe_token = ?").bind(raw).first(); }
  catch (e) { if (!/no such table/.test(e?.message ?? "")) throw e; } // 0107 not applied: nothing was ever sent
  if (!s) return page("Property alerts stopped", "You will not receive property alerts from this search.");
  if (s.contact_id != null) {
    const c = await env.DB.prepare("SELECT updated_at FROM contacts WHERE id = ?").bind(s.contact_id).first();
    if (c) await setCommunicationPreference(env, { contact_id: s.contact_id, purpose: "property_alerts", channel: "email",
      value: "objected", source: "web", evidence_ref: `saved_search:${s.id}`, expected_revision: c.updated_at }, "public");
  }
  await env.DB.prepare(`DELETE FROM saved_searches WHERE id = ? OR (contact_id IS NOT NULL AND contact_id = ?)`)
    .bind(s.id, s.contact_id).run();
  return page("Property alerts stopped", "You will not receive property alerts from us any more.");
}

const availability = async ({ env }) => {
  const p = await savedSearchPolicy(env);
  return json({ available: !!p, ...(p ? { privacy_version: p.version, options: { parishes: PARISHES,
    property_types: OPTIONS.property_types, operation: OPTIONS.operation } } : {}) }, 200, NO_STORE);
};

const alertText = (criteria, homes, unsubscribeToken) => ["New homes for your saved search:", describe(criteria), "",
  ...homes.flatMap(({ row, pub, fit }) => [pub.title, [fit.checks.find(c => c.key === "budget")?.evidence,
    row.bedrooms != null && `${row.bedrooms} bedroom${row.bedrooms === 1 ? "" : "s"}`, row.parish].filter(Boolean).join(", "),
  `${SITE}/p/${row.id}`, ""]),
  "You receive this because you asked Hampton Estates for property alerts by email.",
  `Stop these alerts: ${SITE}/api/saved-searches/unsubscribe?token=${unsubscribeToken}`, ...FOOTER].join("\n");

// The clock: pending searches go after PENDING_DAYS; then each active search whose contact still allows property alerts
// by email gets, at most once a Jersey day, one email with the website's homes published or changed since its last one.
// Runs while PRE-10 is on, even with REG-15 switched off afterwards: expired requests go with their unsent
// confirmation; with the form closed no confirmation waits in the queue, and with the switch off no alert does either.
export async function savedSearchCleanup(env, ts = now()) {
  if (!purposeReady(env)) return;
  const open = !!(await savedSearchPolicy(env)), cut = ago(ts, PENDING_DAYS);
  try {
    await env.DB.batch([
      env.DB.prepare(`UPDATE outbound SET status = 'cancelled', updated_at = ?1 WHERE status = 'queued' AND (template = ?2
        AND (?3 = 0 OR entity_id IN (SELECT CAST(id AS TEXT) FROM saved_searches WHERE status = 'pending' AND created_at < ?4))
        OR template = ?5 AND ?6 = 0)`).bind(ts, CONFIRM_TEMPLATE, open ? 1 : 0, cut, ALERT_TEMPLATE, savedSearchesReady(env) ? 1 : 0),
      env.DB.prepare("DELETE FROM saved_searches WHERE status = 'pending' AND created_at < ?").bind(cut),
    ]);
  } catch (e) { if (!/no such table/.test(e?.message ?? "")) throw e; } // 0107 not applied: nothing was ever saved
}

export async function savedSearchPass(env, ts = now()) {
  if (!savedSearchesReady(env)) return;
  const policy = await savedSearchPolicy(env);
  if (!policy) return;
  // Each search at most once in 24 h, never to a suppressed address: neither can hold the 50 a tick for everyone else.
  const { results: searches } = await env.DB.prepare(`SELECT s.id, s.contact_id, s.criteria, s.alerted_through,
      s.unsubscribe_token, s.email_hash, c.email FROM saved_searches s JOIN contacts c ON c.id = s.contact_id
    WHERE s.status = 'active' AND c.email IS NOT NULL AND ${ALLOWED("s.contact_id", "'property_alerts'", "'email'")}
      AND s.alerted_through < ? AND NOT EXISTS (SELECT 1 FROM email_suppressions WHERE address_hash = s.email_hash)
    ORDER BY s.alerted_through, s.id LIMIT ${SEARCHES_PER_TICK}`).bind(ago(ts, 1)).all();
  if (!searches.length) return;
  const { readLive } = await import("./routes/public.js");
  // ts is taken before the listings are read: a home changed while they are read is newer, so the next pass sees it.
  const started = ts;
  const [live, { results: offered }, { results: told }] = await Promise.all([readLive(env),
    env.DB.prepare(`SELECT id FROM listings WHERE ${CANDIDATES_SQL}${notConfirmedUnavailable(env)}`).all(),
    // AGE-16: the homes an Accept email already took to these addresses are not news for them (index matches_client_emailed).
    env.DB.prepare(`SELECT client_emailed_hash || listing_id AS home FROM matches
      WHERE client_emailed_hash IN (${searches.map(() => "?").join(",")})`).bind(...searches.map(s => s.email_hash)).all()]);
  const ids = new Set(offered.map(r => r.id)), homes = live.filter(x => ids.has(x.row.id)), had = new Set(told.map(r => r.home));
  const day = emailDay(ts);
  for (const s of searches) {
    const criteria = JSON.parse(s.criteria);
    const fits = homes.filter(x => x.row.updated_at > s.alerted_through && !had.has(s.email_hash + x.row.id))
      .map(x => ({ ...x, fit: alertFits(criteria, x.row) })).filter(x => x.fit).slice(0, HOMES_PER_EMAIL);
    const hash = await sha256(s.email);
    // Only to the address that confirmed: if the team changed the contact's email, no alert until it confirms again.
    const send = fits.length > 0 && hash === s.email_hash;
    // Advancing every search read keeps the 50 a tick moving through all of them (ORDER BY alerted_through).
    const advance = env.DB.prepare(`UPDATE saved_searches SET alerted_through = ? WHERE id = ?${send ? " AND changes() = 1" : ""}`)
      .bind(started, s.id);
    if (!send) { await advance.run(); continue; }
    const ref = crypto.randomUUID().replaceAll("-", "");
    // One per search and day (dedupe_key); a conflict leaves alerted_through as it is, so tomorrow's email has them.
    await env.DB.batch([env.DB.prepare(`INSERT INTO outbound (ref,dedupe_key,template,entity_id,version,recipient,recipient_hash,
        subject,text,status,approved_by,approved_at,created_at,updated_at)
      SELECT ?,?,'${ALERT_TEMPLATE}',?,1,?,?,?,?,'queued',?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM email_suppressions WHERE address_hash = ?)
      ON CONFLICT (dedupe_key) DO NOTHING`).bind(ref, await sha256(`${ALERT_TEMPLATE}\0${s.id}\0${day}`), String(s.contact_id),
      s.email, hash, `${fits.length} new home${fits.length === 1 ? "" : "s"} for your saved search`,
      alertText(criteria, fits, s.unsubscribe_token), policy.approved_by, policy.approved_at, ts, ts, hash), advance]);
  }
}

// Mounted on its own while PRE-10 is on and REG-15 is off: a link in an alert already sent always works.
export const unsubscribeRoutes = [
  ["GET", /^\/saved-searches\/unsubscribe$/, unsubscribePage],
  ["POST", /^\/saved-searches\/unsubscribe$/, unsubscribe],
];
export default [
  ["GET", /^\/saved-searches\/availability$/, availability],
  ["POST", /^\/saved-searches$/, create],
  ["GET", /^\/saved-searches\/confirm$/, confirmPage],
  ["POST", /^\/saved-searches\/confirm$/, confirm],
  ...unsubscribeRoutes,
];
