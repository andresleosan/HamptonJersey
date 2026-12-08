// AGE-16: accepting a match of a home published on the website emails that home to the client a few minutes later, so
// the Accept can still be undone. One email per client and batch, each home decided again when the email is claimed,
// never twice, and nothing at all while switched off. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, seedListing, seedMedia, call, adminCookie, captured, plan, T0 } from "./listing-client.mjs";
import { recomputeForApplicant } from "../../server/match-store.js";
import { claimForHermes, settleForHermes } from "../../server/email.js";
import { sha256 } from "../../server/http.js";

const ADMIN = "admin@example.test", OTHER = "colleague@example.test", MIN = 60e3;
const run = (env, sql, ...a) => env.DB.raw.prepare(sql).run(...a);
const rows = (env, sql, ...a) => env.DB.raw.prepare(sql).all(...a).map(r => ({ ...r }));
const row = (env, sql, ...a) => rows(env, sql, ...a)[0];
const iso = ms => new Date(ms).toISOString();
const priorities = values => JSON.stringify({ version: 1, values, unknown: [] });

// The test's own clock: it starts now and moves only when the test says so. No calendar date is written anywhere.
const clock = t => { t.mock.timers.enable({ apis: ["Date"], now: Date.now() }); return ms => t.mock.timers.tick(ms); };
// The panel and the clock with the email pipeline as in production (Hermes's carrier, sending allowed, PRE-10 on).
function world({ on = true } = {}) {
  const env = makeEnv();
  Object.assign(env, { HERMES_MAIL_READY: "1", PRE10_PURPOSE_READY: "1" }, on && { AGE16_ACCEPT_EMAIL_READY: "1" });
  run(env, "INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('email', ?, ?, ?)",
    JSON.stringify({ enabled: true, summary: false, recipients: [], revision: 1, approved_by: ADMIN, approved_at: T0 }), T0, ADMIN);
  return env;
}
let homes = 0, people = 0;
// A home for sale at £900,000 with three bedrooms, on the website unless told otherwise: published, with a public photo.
function home(env, id, { photo = true, ...over } = {}) {
  seedListing(env, { id, title: `Fixture home ${id}`, matchable: 1, parish: "St Saviour", bedrooms: 3, bathrooms: 2, sale_price: 900000, ...over });
  if (photo) seedMedia(env, { id: `P${String(++homes).padStart(5, "0")}`, listing_id: id });
  return id;
}
// A client looking to buy up to £1M, the budget a must-have, with every home seeded so far proposed to them. → search id
async function client(env, { email = `age16-${++people}@example.test`, ...over } = {}) {
  const c = Number(run(env, "INSERT INTO contacts (name, email, last_activity_at, created_at, updated_at) VALUES ('Test Client', ?, ?, ?, ?)",
    email, T0, T0, T0).lastInsertRowid);
  const a = { contact_id: c, operation: "buy", stage: "searching", source: "phone", budget_max: 1000000, pets: '[{"kind":"none"}]',
    requirement_priorities: priorities({ budget: "must" }), created_at: T0, updated_at: T0, ...over };
  const cols = Object.keys(a);
  const id = Number(run(env, `INSERT INTO applicants (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...Object.values(a)).lastInsertRowid);
  await recomputeForApplicant(env, id, "system");
  return id;
}
const matchOf = (env, applicant, listing) => row(env, "SELECT * FROM matches WHERE applicant_id = ? AND listing_id = ?", applicant, listing);
const review = async (env, applicant, listing, body, email = ADMIN) =>
  call(env, "PUT", `/admin/matches/${matchOf(env, applicant, listing).id}`, { body, cookie: await adminCookie(email) });
async function accept(env, applicant, listing, email) {
  const r = await review(env, applicant, listing, { status: "shortlisted", from: "found" }, email);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
async function undo(env, applicant, listing) {
  const r = await review(env, applicant, listing, { status: "found", from: "shortlisted" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
const emails = env => rows(env, "SELECT * FROM outbound WHERE template = 'match_accepted' ORDER BY id");
const history = (env, applicant) => rows(env, `SELECT type, actor, data FROM events WHERE entity_type = 'applicant' AND entity_id = ?
  AND type LIKE 'match.client_email_%' ORDER BY id`, String(applicant)).map(e => [e.type.slice(19), e.actor, JSON.parse(e.data).listing_id ?? JSON.parse(e.data).homes]);
const tasks = env => rows(env, "SELECT task_key, title, task_reason, resolved_at, target_kind, target_id FROM notifications WHERE task_key LIKE 'accept-email:%' ORDER BY id");
// The carrier takes the next email of the queue and reports what Gmail said.
async function carried(env, outcome = "sent") {
  const c = await claimForHermes(env, "0");
  assert.ok(c, "an email is claimed");
  assert.equal(await settleForHermes(env, c.ref, c.token, outcome, outcome === "sent" ? `msg-${c.ref}` : null, outcome === "sent" ? `thread-${c.ref}` : null), "ok");
  return c;
}
const pass = async (env, ...a) => (await import("../../server/accept-email.js")).acceptEmailPass(env, ...a);

test("the website and the clock carry the same AGE16_ACCEPT_EMAIL_READY, off until the owner switches it on", () => {
  const flag = file => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").match(/^AGE16_ACCEPT_EMAIL_READY = "(.*)"$/m)?.[1];
  assert.equal(flag("wrangler.toml"), "0");
  assert.equal(flag("jobs/wrangler.toml"), "0");
});

test("migration 0132 only adds empty columns and indexes to the matches already there", () => {
  const sql = readFileSync(new URL("../../migrations/0132_match_client_email.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  const statements = sql.split(";").map(s => s.trim()).filter(Boolean);
  assert.ok(statements.every(s => /^ALTER TABLE matches ADD COLUMN \w+ TEXT$/.test(s)
    || /^CREATE INDEX \w+ ON matches ?\([\w, ]+\) WHERE \w+ IS NOT NULL$/.test(s)), "ADD COLUMN and CREATE INDEX only");
  const env = makeEnv({ through: 131 });
  run(env, "INSERT INTO contacts (name, email, last_activity_at, created_at, updated_at) VALUES ('Test Client', 'age16-m@example.test', ?, ?, ?)", T0, T0, T0);
  run(env, "INSERT INTO applicants (contact_id, operation, stage, source, created_at, updated_at) VALUES (1, 'rent', 'searching', 'phone', ?, ?)", T0, T0);
  run(env, `INSERT INTO listings (id, use, title, operation, availability, published, specs, created_at, updated_at, updated_by)
    VALUES ('HE-R001', 'residential', 'Fixture home', 'rent', 'to_let', 1, '[]', ?, ?, 'fixture')`, T0, T0);
  run(env, "INSERT INTO matches (applicant_id, listing_id, score, checks, status, created_at, updated_at) VALUES (1, 'HE-R001', 70, '[]', 'found', ?, ?)", T0, T0);
  const before = row(env, "SELECT * FROM matches"), revision = row(env, "SELECT matches_revision FROM applicants").matches_revision;
  env.DB.raw.exec(sql);
  assert.deepEqual(row(env, "SELECT * FROM matches"), { ...before, client_email_ref: null, client_emailed_at: null, client_emailed_hash: null });
  // Writing them is not a review: the search's matches keep their revision, so no open page is asked to reload.
  run(env, "UPDATE matches SET client_email_ref = 'new', client_emailed_at = ?, client_emailed_hash = 'h'", T0);
  assert.equal(row(env, "SELECT matches_revision FROM applicants").matches_revision, revision);
  assert.equal(env.DB.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
});

// ---- The email: plain text, in the voice of AUT-25's welcome.
const check = (key, result, priority, more = {}) => ({ key, result, evidence: null, ...(priority && { priority }), ...more });
// A match card as server/routes/matches.js gives it, as far as the email reads it.
const card = (listing = {}, over = {}) => ({ requirements_status: "meets", checks: [check("budget", "meets", "must"), check("bedrooms", "meets", "must")],
  listing: { id: "HE-R001", title: "Fixture Cottage", operation: "rent", rent: 1800, rent_period: "month", sale_price: null, premium: null,
    currency: "GBP", bedrooms: 2, parish: "St Helier", ...listing }, ...over });
const SIGN_OFF = ["", "Kind regards,", "Hampton Estates", "42 Bath Street, St Helier, Jersey JE2 4ST"];

test("the email for one property: its facts, why it fits and its public page, signed as the welcome is", async () => {
  const { acceptEmail } = await import("../../server/accept-email.js");
  const { welcomeEmail } = await import("../../server/applicant-welcome.js");
  const { subject, text } = acceptEmail([card()]);
  assert.equal(subject, "A property for your search with Hampton Estates");
  assert.equal(text, ["Hello,", "", "We have chosen a property for your search with Hampton Estates:", "",
    "Fixture Cottage", "- Price: £1,800 a month", "- Bedrooms: 2", "- Parish: St Helier", "- It meets the must-haves you gave us.",
    "- See it here: https://www.hamptonestatesjersey.com/p/HE-R001", "",
    "If you would like to view it, or it is not right for you, simply reply to this email. Reply too if you would rather not receive "
      + "properties by email.", ...SIGN_OFF].join("\n"));
  // The same greeting and sign-off as AUT-25's welcome, whatever that one says.
  const welcome = welcomeEmail({ operation: "rent", parishes_wanted: "[]", email: "x@example.test" }).text.split("\n");
  assert.equal(text.split("\n")[0], welcome[0]);
  assert.deepEqual(text.split("\n").slice(-3), welcome.slice(-3));
});

test("the email for several properties is one email, in the order given", async () => {
  const { acceptEmail } = await import("../../server/accept-email.js");
  const { subject, text } = acceptEmail([card(), card({ id: "HE-S002", title: "Fixture House", operation: "sale", rent: null, rent_period: null,
    sale_price: 779000, bedrooms: 3, parish: "St Saviour" })]);
  assert.equal(subject, "2 properties for your search with Hampton Estates");
  assert.equal(text, ["Hello,", "", "We have chosen 2 properties for your search with Hampton Estates:", "",
    "Fixture Cottage", "- Price: £1,800 a month", "- Bedrooms: 2", "- Parish: St Helier", "- It meets the must-haves you gave us.",
    "- See it here: https://www.hamptonestatesjersey.com/p/HE-R001", "",
    "Fixture House", "- Price: £779,000", "- Bedrooms: 3", "- Parish: St Saviour", "- It meets the must-haves you gave us.",
    "- See it here: https://www.hamptonestatesjersey.com/p/HE-S002", "",
    "If you would like to view any of them, or they are not right for you, simply reply to this email. Reply too if you would rather not "
      + "receive properties by email.", ...SIGN_OFF].join("\n"));
});

test("a requirement still to confirm is said as not confirmed, never as met; a missed preference is said too", async () => {
  const { acceptEmail } = await import("../../server/accept-email.js");
  const lines = c => acceptEmail([c]).text.split("\n").filter(l => l.startsWith("- ") && !/^- (Price|Bedrooms|Parish|See it here):/.test(l));
  assert.deepEqual(lines(card({}, { requirements_status: "pending", checks: [check("budget", "meets", "must"), check("parking", "unknown", "must"),
    check("pets", "unknown", "must"), check("furnished", "fails", "preferred")] })),
    ["- Not confirmed yet: Parking, Pets.", "- A preference it does not meet: Furnished."]);
  assert.deepEqual(lines(card({}, { checks: [check("budget", "meets", "must"), check("furnished", "fails", "preferred")] })),
    ["- It meets the must-haves you gave us.", "- A preference it does not meet: Furnished."]);
  // A search whose requirements carry no priorities yet: nothing is claimed for it.
  assert.deepEqual(lines(card({}, { requirements_status: "pending", checks: [] })), ["- Not confirmed yet: how it compares with your requirements."]);
  for (const c of [card({}, { requirements_status: "pending", checks: [check("parking", "unknown", "must")] }),
    card({}, { requirements_status: "pending", checks: [] })]) assert.doesNotMatch(acceptEmail([c]).text, /meets/i);
});

test("the email states only what the listing says: a missing price, bedrooms or parish is left out, and nothing internal goes", async () => {
  const { acceptEmail } = await import("../../server/accept-email.js");
  const bare = acceptEmail([card({ rent: null, rent_period: null, bedrooms: null, parish: null })]).text;
  assert.deepEqual(bare.split("\n").slice(4, 8), ["Fixture Cottage", "- It meets the must-haves you gave us.",
    "- See it here: https://www.hamptonestatesjersey.com/p/HE-R001", ""]);
  const prices = [[{ rent: 21600, rent_period: "year" }, "£21,600 a year"], [{ rent: 950, rent_period: null }, "£950"],
    [{ operation: "sale", sale_price: 1250000, rent: null }, "£1,250,000"], [{ currency: "EUR" }, "€1,800 a month"],
    [{ operation: "business", premium: 85000, rent: 2000 }, "£85,000"]];
  for (const [listing, said] of prices) assert.ok(acceptEmail([card(listing)]).text.includes(`\n- Price: ${said}\n`), said);
  // Evidence, scores, who reviewed it and the checks themselves stay in the panel.
  const noisy = card({}, { score: 77, reviewed_by: "admin@example.test", checks: [check("budget", "meets", "must", { evidence: "£1,800 a month, internal note" })] });
  for (const s of ["internal note", "77", "admin@example.test", "undefined", "null", "—"]) assert.ok(!acceptEmail([noisy]).text.includes(s), s);
});

// ---- Accept, the undo window and what leaves.
test("accepting a home on the website queues one email that may leave ten minutes later; taken by Gmail, the home is marked emailed", async t => {
  const tick = clock(t), env = world(), id = home(env, "HE-S001"), a = await client(env);
  await accept(env, a, id);
  const m = matchOf(env, a, id), [o, ...more] = emails(env);
  assert.equal(more.length, 0);
  assert.deepEqual([o.entity_id, o.version, o.status, o.recipient, o.approved_by, o.approved_at], [String(a), 1, "queued", "age16-1@example.test", ADMIN, m.reviewed_at]);
  assert.equal(o.next_attempt_at, iso(Date.parse(m.reviewed_at) + 10 * MIN), "ten minutes from the Accept");
  assert.equal(o.subject, "A property for your search with Hampton Estates");
  for (const s of ["Fixture home HE-S001", "- Price: £900,000", "- Bedrooms: 3", "- Parish: St Saviour", "- It meets the must-haves you gave us.",
    "https://www.hamptonestatesjersey.com/p/HE-S001"]) assert.ok(o.text.includes(s), s);
  assert.equal(m.client_email_ref, o.ref);
  assert.deepEqual(history(env, a), [["queued", ADMIN, id]]);
  // Inside the window nothing leaves, also when the clock runs.
  assert.equal(await claimForHermes(env, "0"), null);
  tick(10 * MIN - 1000);
  await pass(env);
  assert.equal(await claimForHermes(env, "0"), null);
  tick(1000);
  const sent = await carried(env);
  assert.deepEqual([sent.to, sent.text], ["age16-1@example.test", o.text]);
  await pass(env);
  await pass(env);
  const after = matchOf(env, a, id), [done] = emails(env);
  assert.deepEqual([after.client_email_ref, after.client_emailed_at, after.client_emailed_hash], [null, done.claimed_at, await sha256("age16-1@example.test")]);
  assert.deepEqual(history(env, a), [["queued", ADMIN, id], ["sent", "automation", 1]]);
  assert.equal(after.status, "shortlisted");
  assert.equal(tasks(env).length, 0);
  assert.equal(await claimForHermes(env, "0"), null);
});

test("undoing the Accept inside the window cancels its email: nothing leaves, and accepting again starts a new window", async t => {
  const tick = clock(t), env = world(), id = home(env, "HE-S001"), a = await client(env);
  await accept(env, a, id);
  tick(3 * MIN);
  await undo(env, a, id);
  assert.deepEqual(emails(env).map(o => o.status), ["cancelled"]);
  assert.deepEqual([matchOf(env, a, id).status, matchOf(env, a, id).client_email_ref], ["found", null]);
  assert.deepEqual(history(env, a), [["queued", ADMIN, id], ["cancelled", ADMIN, id]]);
  // Rejecting the home afterwards, and the clock, change nothing of it.
  assert.equal((await review(env, a, id, { status: "rejected", reject_reason: "price", from: "found" })).status, 200);
  tick(20 * MIN);
  await pass(env);
  assert.equal(await claimForHermes(env, "0"), null);
  assert.deepEqual(emails(env).map(o => o.status), ["cancelled"]);
  assert.equal(history(env, a).length, 2);
  // Back to Found and accepted again: its own email, ten minutes from this Accept.
  assert.equal((await review(env, a, id, { status: "found", from: "rejected" })).status, 200);
  await accept(env, a, id);
  const [, again] = emails(env);
  assert.deepEqual([again.status, again.next_attempt_at], ["queued", iso(Date.parse(matchOf(env, a, id).reviewed_at) + 10 * MIN)]);
  tick(10 * MIN);
  assert.equal((await carried(env)).ref, again.ref);
});

test("each further Accept inside the window joins the same email, the window is counted from the latest, and an undone home leaves it", async t => {
  const tick = clock(t), env = world(), ids = ["HE-S001", "HE-S002", "HE-S003"];
  for (const id of ids) home(env, id);
  const a = await client(env);
  await accept(env, a, "HE-S001");
  tick(4 * MIN);
  await accept(env, a, "HE-S002", OTHER);
  tick(4 * MIN);
  await accept(env, a, "HE-S003");
  const [o, ...more] = emails(env), latest = matchOf(env, a, "HE-S003").reviewed_at;
  assert.equal(more.length, 0, "one email for the batch");
  assert.deepEqual([o.version, o.status, o.subject], [3, "queued", "3 properties for your search with Hampton Estates"]);
  assert.deepEqual([o.next_attempt_at, o.approved_by, o.approved_at], [iso(Date.parse(latest) + 10 * MIN), ADMIN, latest]);
  assert.deepEqual(ids.map(id => o.text.indexOf(`Fixture home ${id}`)).map((at, i, all) => at > (all[i - 1] ?? 0)), [true, true, true], "in the order accepted");
  assert.deepEqual(ids.map(id => matchOf(env, a, id).client_email_ref), [o.ref, o.ref, o.ref]);
  // Ten minutes after the first Accept the last one has had only two: nothing leaves yet.
  tick(2 * MIN + 1000);
  assert.equal(await claimForHermes(env, "0"), null);
  // One of them undone inside the window: the email goes without it.
  await undo(env, a, "HE-S002");
  const [less] = emails(env);
  assert.deepEqual([less.ref, less.version, less.status, less.subject], [o.ref, 2, "queued", "2 properties for your search with Hampton Estates"]);
  assert.ok(!less.text.includes("HE-S002") && less.text.includes("HE-S001") && less.text.includes("HE-S003"));
  tick(8 * MIN);
  assert.equal((await carried(env)).text, less.text);
  await pass(env);
  assert.deepEqual(ids.map(id => !!matchOf(env, a, id).client_emailed_at), [true, false, true]);
  assert.deepEqual(history(env, a), [["queued", ADMIN, "HE-S001"], ["queued", OTHER, "HE-S002"], ["queued", ADMIN, "HE-S003"],
    ["cancelled", ADMIN, "HE-S002"], ["sent", "automation", 2]]);
});

test("a home that is not on the website sends nothing when accepted: not published, or with no photo the website shows", async t => {
  clock(t);
  const env = world(), ids = ["HE-S001", "HE-S002", "HE-S003", "HE-S004"];
  home(env, "HE-S001", { published: 0 });
  home(env, "HE-S002", { photo: false });
  home(env, "HE-S003", { photo: false });
  seedMedia(env, { id: "X00001", listing_id: "HE-S003", public: 0 }); // a photo the website does not show
  home(env, "HE-S004", { photo: false });
  seedMedia(env, { id: "X00002", listing_id: "HE-S004", kind: "floorplan" }); // public, but not a photo
  const a = await client(env);
  for (const id of ids) await accept(env, a, id);
  assert.equal(emails(env).length, 0);
  assert.equal(tasks(env).length, 0);
  assert.deepEqual(history(env, a), []);
  assert.deepEqual(ids.map(id => [matchOf(env, a, id).status, matchOf(env, a, id).client_email_ref]), ids.map(() => ["shortlisted", null]));
  // The Accept was of a home off the website: a photo shown later does not send it by itself.
  run(env, "UPDATE media SET public = 1 WHERE id = 'X00001'");
  await pass(env);
  assert.equal(emails(env).length, 0);
});

// ---- Switched off, and what was accepted before it was switched on.
const OWN = /client_email|accept_email|match_accepted|outbound/;
test("switched off, an Accept and its Undo run no statement of this feature: nothing is marked, queued or written", async t => {
  clock(t);
  const env = world({ on: false }), id = home(env, "HE-S001"), a = await client(env);
  const seen = captured(env, OWN), before = row(env, "SELECT COUNT(*) AS n FROM events").n;
  const accepted = await accept(env, a, id);
  await undo(env, a, id);
  await accept(env, a, id);
  assert.deepEqual(seen.map(q => q.sql), []);
  assert.equal("accept_email_minutes" in accepted.match, false);
  assert.equal(emails(env).length, 0);
  assert.equal(rows(env, "SELECT 1 FROM app_settings WHERE key = 'accept_email_since'").length, 0);
  assert.deepEqual(rows(env, "SELECT client_email_ref, client_emailed_at, client_emailed_hash FROM matches"),
    [{ client_email_ref: null, client_emailed_at: null, client_emailed_hash: null }]);
  assert.equal(row(env, "SELECT COUNT(*) AS n FROM events").n - before, 3, "the three reviews and nothing else");
  // The same Accept switched on does run them: the check above is looking at the right statements.
  const on = world(), other = await client(on, { email: "age16-on@example.test" });
  home(on, "HE-S001");
  await recomputeForApplicant(on, other, "system");
  const live = captured(on, OWN);
  await accept(on, other, "HE-S001");
  assert.ok(live.length > 0);
});

test("a match accepted before the switch was first seen on is never emailed, also after switching on", async t => {
  const tick = clock(t), env = world({ on: false });
  home(env, "HE-S001"); home(env, "HE-S002");
  const a = await client(env);
  await accept(env, a, "HE-S001");
  tick(MIN);
  env.AGE16_ACCEPT_EMAIL_READY = "1";
  await pass(env);
  assert.equal(emails(env).length, 0);
  assert.equal(rows(env, "SELECT 1 FROM app_settings WHERE key = 'accept_email_since'").length, 0, "the clock alone does not start it");
  // The first Accept seen switched on is when it starts, and that home goes.
  await accept(env, a, "HE-S002");
  const [o] = emails(env), first = matchOf(env, a, "HE-S002").reviewed_at;
  assert.equal(JSON.parse(row(env, "SELECT value FROM app_settings WHERE key = 'accept_email_since'").value).at, first);
  assert.deepEqual([o.version, o.text.includes("HE-S002"), o.text.includes("HE-S001")], [1, true, false]);
  // Even a home accepted before, put in that email by hand with its title, is refused when the email is claimed.
  run(env, "UPDATE matches SET client_email_ref = ? WHERE listing_id = 'HE-S001'", o.ref);
  run(env, "UPDATE outbound SET version = 2, text = replace(text, char(10) || 'Fixture home HE-S002', char(10) || 'Fixture home HE-S001' || char(10) || char(10) || 'Fixture home HE-S002') WHERE ref = ?", o.ref);
  tick(11 * MIN);
  assert.equal(await claimForHermes(env, "0"), null);
  // A later Accept does not move the start.
  tick(MIN);
  await undo(env, a, "HE-S002");
  await accept(env, a, "HE-S002");
  assert.equal(JSON.parse(row(env, "SELECT value FROM app_settings WHERE key = 'accept_email_since'").value).at, first);
});
