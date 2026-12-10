// AGE-16: accepting a match of a home published on the website emails that home to the client a few minutes later, so
// the Accept can still be undone. One email per client and batch, each home decided again when the email is claimed,
// never twice, and nothing at all while switched off. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { makeEnv, seedListing, seedMedia, call, adminCookie, captured, plan, T0 } from "./listing-client.mjs";
import { recomputeForApplicant } from "../../server/match-store.js";
import { claimForHermes, settleForHermes } from "../../server/email.js";
import { sha256 } from "../../server/http.js";
import worker from "../../server/jobs.js";

const ADMIN = "admin@example.test", OTHER = "colleague@example.test", MIN = 60e3;
const run = (env, sql, ...a) => env.DB.raw.prepare(sql).run(...a);
const rows = (env, sql, ...a) => env.DB.raw.prepare(sql).all(...a).map(r => ({ ...r }));
const row = (env, sql, ...a) => rows(env, sql, ...a)[0];
const iso = ms => new Date(ms).toISOString();
const priorities = values => JSON.stringify({ version: 1, values, unknown: [] });

// The test's own clock: it starts now and moves only when the test says so. No calendar date is written anywhere.
const clock = t => { t.mock.timers.enable({ apis: ["Date"], now: Date.now() }); return ms => t.mock.timers.tick(ms); };
// The panel and the clock with the email pipeline as in production (Hermes's carrier, sending allowed, PRE-10, EST-15 and EST-16 on).
function world({ on = true, schema } = {}) {
  const env = makeEnv(schema);
  Object.assign(env, { HERMES_MAIL_READY: "1", PRE10_PURPOSE_READY: "1", EST15_UNAVAILABILITY_READY: "1", EST16_AVAILABILITY_READY: "1" },
    on && { AGE16_ACCEPT_EMAIL_READY: "1" });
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
// contact: another search of a client already there.
async function client(env, { contact, email = contact ? null : `age16-${++people}@example.test`, ...over } = {}) {
  const c = contact ?? Number(run(env, "INSERT INTO contacts (name, email, phone, last_activity_at, created_at, updated_at) VALUES ('Test Client', ?, ?, ?, ?, ?)",
    email, `+4477009${String(people).padStart(5, "0")}`, T0, T0, T0).lastInsertRowid);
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
const written = new Set(); // every event type of the feature these tests saw on a client's record
const history = (env, applicant) => rows(env, `SELECT type, actor, data FROM events WHERE entity_type = 'applicant' AND entity_id = ?
  AND type LIKE 'match.client_email_%' ORDER BY id`, String(applicant)).map(e => [written.add(e.type) && e.type.slice(19), e.actor, JSON.parse(e.data).listing_id ?? JSON.parse(e.data).homes]);
const tasks = env => rows(env, "SELECT task_key, title, task_reason, resolved_at, target_kind, target_id FROM notifications WHERE task_key LIKE 'accept-email:%' ORDER BY id");
// The carrier takes the next email of the queue and reports what Gmail said.
async function carried(env, outcome = "sent") {
  const c = await claimForHermes(env, "0");
  assert.ok(c, "an email is claimed");
  assert.equal(await settleForHermes(env, c.ref, c.token, outcome, outcome === "sent" ? `msg-${c.ref}` : null, outcome === "sent" ? `thread-${c.ref}` : null), "ok");
  // Gmail's thread is kept (once), so the carrier reads the client's reply there (server/hermes-mail.js).
  assert.equal(row(env, "SELECT gmail_thread_id AS t FROM outbound WHERE ref = ?", c.ref).t, outcome === "sent" ? `thread-${c.ref}` : null);
  return c;
}
const pass = async (env, ...a) => (await import("../../server/accept-email.js")).acceptEmailPass(env, ...a);

// Luis switched it on on 10-dic-2026, as a service message.
test("the website and the clock carry the same AGE16_ACCEPT_EMAIL_READY, as the owner left it", () => {
  const flag = file => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").match(/^AGE16_ACCEPT_EMAIL_READY = "(.*)"$/m)?.[1];
  assert.equal(flag("wrangler.toml"), "1");
  assert.equal(flag("jobs/wrangler.toml"), "1");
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

// The client's reply to the email comes back to the panel as the other replies do: its thread is one the carrier reads.
test("the thread of an email Gmail took is one the carrier reads, and the client's reply is stored linked to it", async t => {
  const tick = clock(t), env = world(), id = home(env, "HE-S001"), a = await client(env);
  Object.assign(env, { HERMES_KEY: "age16-door-key-age16-door-key-0123456789", HERMES_MAIL_KEY: "age16-mail-key-age16-mail-key-0123456789" });
  const door = (path, body) => call(env, "POST", `/hermes${path}`, { body, bearer: env.HERMES_MAIL_KEY, origin: null });
  await accept(env, a, id);
  tick(10 * MIN);
  const sent = await carried(env);
  const threads = await door("/mail/threads");
  assert.deepEqual(threads.data.threads.map(x => x.id), [`thread-${sent.ref}`], threads.text);
  const reply = await door("/mail/replies", { thread_id: `thread-${sent.ref}`, messages: [{ id: "g16", at: iso(Date.now() + 1000),
    from: "Test Client <age16-1@example.test>", subject: `Re: ${sent.subject}`, text: "Yes, I would like to view it." }] });
  assert.deepEqual([reply.status, reply.data], [200, { stored: 1 }], reply.text);
  assert.equal(row(env, "SELECT outbound_id FROM email_inbound").outbound_id, row(env, "SELECT id FROM outbound WHERE ref = ?", sent.ref).id);
});

// ---- When no email may go: one task for a person, by the client's record, with no detail of theirs.
const contactOf = (env, a) => row(env, "SELECT c.* FROM contacts c JOIN applicants a ON a.contact_id = c.id WHERE a.id = ?", a);
const BLOCKS = [
  ["no email address", env => client(env, { email: null }), () => {}, "The client has no email address the app can write to."],
  ["something that is not an address", env => client(env, { email: "not-an-address" }), () => {}, "The client has no email address the app can write to."],
  ["an address on the suppression list", env => client(env), async (env, a) => assert.equal((await call(env, "POST", "/admin/email/suppressions",
    { body: { address: contactOf(env, a).email }, cookie: await adminCookie() })).status, 200), "The client's email address is on the suppression list."],
  ["an objection to property alerts by email", env => client(env), async (env, a) => assert.equal((await call(env, "POST",
    `/admin/contacts/${contactOf(env, a).id}/marketing-objection`, { cookie: await adminCookie(),
      body: { purpose: "property_alerts", channel: "email", source: "phone", updated_at: contactOf(env, a).updated_at } })).status, 200),
  "The client objected to property alerts by email."],
];
for (const [why, make, block, reason] of BLOCKS) test(`with ${why}, nothing is queued and the team gets one task`, async t => {
  clock(t);
  const env = world();
  home(env, "HE-S001"); home(env, "HE-S002");
  const a = await make(env);
  await block(env, a);
  await accept(env, a, "HE-S001");
  await accept(env, a, "HE-S002");
  assert.equal(emails(env).length, 0);
  assert.deepEqual(tasks(env), [{ task_key: `accept-email:${a}:address`, title: "Accepted home not emailed to the client",
    task_reason: `${reason} Tell them about the home yourself.`, resolved_at: null, target_kind: "applicant", target_id: String(a) }]);
  assert.deepEqual(history(env, a), [["held", ADMIN, "HE-S001"], ["held", ADMIN, "HE-S002"]]);
  assert.deepEqual(rows(env, "SELECT client_email_ref FROM matches"), [{ client_email_ref: null }, { client_email_ref: null }]);
  // The Inbox shows it by the client's name, as its other tasks; the address is in none of what was written.
  const shown = (await call(env, "GET", "/admin/notifications?box=action", { cookie: await adminCookie() })).data.notifications
    .find(n => n.title === "Accepted home not emailed to the client");
  assert.deepEqual([shown.category, shown.link, shown.context_label], ["task", `#/applicants/${a}`, "Test Client"]);
  const written = JSON.stringify(rows(env, "SELECT title, task_reason FROM notifications")) + JSON.stringify(rows(env, "SELECT data FROM events WHERE type LIKE 'match.client_email_%'"));
  assert.ok(!written.includes("example.test") && !written.includes("not-an-address"));
  await pass(env);
  assert.equal(emails(env).length, 0);
});

test("with PRE-10 switched off its table is never read, and the email goes", async t => {
  clock(t);
  const env = world();
  delete env.PRE10_PURPOSE_READY;
  home(env, "HE-S001");
  const a = await client(env), seen = captured(env, /marketing_preferences/);
  await accept(env, a, "HE-S001");
  await claimForHermes(env, "0");
  assert.deepEqual([emails(env).length, seen.length], [1, 0]);
});

test("a home that fails a must-have can be accepted but is never emailed by itself: one task asks a person to decide", async t => {
  const tick = clock(t), env = world();
  home(env, "HE-S001"); home(env, "HE-S002", { bedrooms: 5 }); home(env, "HE-S003");
  const a = await client(env, { bedrooms_min: 1, bedrooms_max: 3, requirement_priorities: priorities({ budget: "must", bedrooms: "must" }) });
  assert.deepEqual(["HE-S001", "HE-S002", "HE-S003"].map(id => matchOf(env, a, id).requirements_rank), [0, 2, 0]);
  // Its details change after the last recompute, which then fails: the stored summary still says met.
  run(env, "UPDATE listings SET bedrooms = 6 WHERE id = 'HE-S003'");
  assert.equal(matchOf(env, a, "HE-S003").requirements_rank, 0, "stale, as after a failed recompute");
  for (const id of ["HE-S002", "HE-S003", "HE-S001"]) { await accept(env, a, id); tick(1000); }
  assert.deepEqual(tasks(env).map(x => [x.task_key, x.title, x.task_reason, x.target_kind, x.target_id, x.resolved_at]), ["HE-S002", "HE-S003"].map(id =>
    [`accept-email:${a}:${id}`, "Accepted home not emailed to the client", "The app does not email this home by itself, as it does not meet the search: "
      + `decide whether to send it to the client yourself. Fixture home ${id}: Must-have not met: Bedrooms.`, "applicant", String(a), null]));
  // The email carries the one that fails none, alone.
  const [o, ...more] = emails(env);
  assert.deepEqual([more.length, o.version, o.text.includes("HE-S001"), o.text.includes("HE-S002"), o.text.includes("HE-S003")], [0, 1, true, false, false]);
  assert.deepEqual(history(env, a), [["held", ADMIN, "HE-S002"], ["held", ADMIN, "HE-S003"], ["queued", ADMIN, "HE-S001"]]);
  tick(10 * MIN);
  await carried(env);
  await pass(env);
  assert.deepEqual(["HE-S001", "HE-S002", "HE-S003"].map(id => [matchOf(env, a, id).status, !!matchOf(env, a, id).client_emailed_at]),
    [["shortlisted", true], ["shortlisted", false], ["shortlisted", false]]);
});

test("a task about a home with a very long title is still written, cut to what the Inbox takes", async t => {
  clock(t);
  const env = world();
  home(env, "HE-S001", { bedrooms: 5, title: `Fixture ${"long ".repeat(120)}home` });
  const a = await client(env, { bedrooms_min: 1, bedrooms_max: 3, requirement_priorities: priorities({ budget: "must", bedrooms: "must" }) });
  await accept(env, a, "HE-S001");
  assert.deepEqual([tasks(env)[0]?.task_reason.length, matchOf(env, a, "HE-S001").client_email_ref], [500, null]);
});

// ---- What is sent is true when it is sent: each home is decided again in the claim itself.
// Two homes accepted for one client, queued in one email. Then something changes before it leaves. left: the homes the
// email still carries once the clock has run; said: why each other one left it, as the client's history has it.
const CHANGES = [
  ["its listing is unpublished", async env => assert.equal((await call(env, "POST", "/admin/listings/HE-S001/unpublish", { cookie: await adminCookie() })).status, 200), ["HE-S002"]],
  ["its listing is archived", env => run(env, "UPDATE listings SET archived_at = ?, published = 0, matchable = 0 WHERE id = 'HE-S001'", iso(Date.now())), ["HE-S002"]],
  ["the only photo the website shows of it is hidden", env => run(env, "UPDATE media SET public = 0 WHERE listing_id = 'HE-S001'"), ["HE-S002"]],
  ["its price changes, so its Accept is out of date", env => run(env, "UPDATE listings SET sale_price = 950000 WHERE id = 'HE-S001'"), ["HE-S002"]],
  ["it goes under offer", env => run(env, "UPDATE listings SET availability = 'under_offer' WHERE id = 'HE-S001'"), ["HE-S002"]],
  ["a person confirmed it is not available (EST-15)", env => run(env, `INSERT INTO availability_confirmations (listing_id, operation, status, confirmed_at,
    source, channel, evidence_ref, recorded_at, recorded_by) VALUES ('HE-S001', NULL, 'unavailable', ?1, 'owner', 'phone', 'Call note FIXTURE', ?1, ?2)`,
    iso(Date.now()), ADMIN), ["HE-S002"]],
  ["its match is back in Found (an Undo whose follow-up never ran)", env => run(env, `UPDATE matches SET status = 'found', reviewed_by = NULL,
    reviewed_at = NULL WHERE listing_id = 'HE-S001'`), ["HE-S002"], "cancelled"],
  ["the search's requirements change, so no Accept of it stands", env => run(env, "UPDATE applicants SET budget_max = 990000"), []],
  ["the search is archived", env => run(env, "UPDATE applicants SET archived_at = ?", iso(Date.now())), []],
  ["the search is resolved", async env => {
    const a = row(env, "SELECT id, updated_at FROM applicants");
    assert.equal((await call(env, "POST", `/admin/applicants/${a.id}/search`, { cookie: await adminCookie(),
      body: { state: "resolved", reason: "Fixture", updated_at: a.updated_at } })).status, 200);
  }, []],
];
for (const [what, change, left, said = "withdrawn"] of CHANGES) test(`before the email leaves, ${what}: the claim refuses it, then it goes without that home`, async t => {
  const tick = clock(t), env = world(), ids = ["HE-S001", "HE-S002"];
  for (const id of ids) home(env, id);
  const a = await client(env);
  for (const id of ids) await accept(env, a, id);
  tick(11 * MIN);
  await change(env);
  // Nothing has run since the change: the claim alone decides, and takes nothing.
  assert.equal(await claimForHermes(env, "0"), null);
  const [stale] = emails(env);
  assert.deepEqual([stale.status, stale.version], ["queued", 2]);
  await pass(env);
  await pass(env);
  const [o] = emails(env);
  assert.deepEqual(history(env, a).slice(2), ids.filter(id => !left.includes(id)).map(id => [said, "automation", id]));
  if (!left.length) {
    assert.equal(o.status, "cancelled", "an email is never empty");
    assert.equal(await claimForHermes(env, "0"), null);
  } else {
    assert.deepEqual([o.status, o.version, ...ids.map(id => o.text.includes(`Fixture home ${id}`))], ["queued", left.length, ...ids.map(id => left.includes(id))]);
    assert.equal((await carried(env)).text, o.text);
    await pass(env);
  }
  assert.deepEqual(ids.map(id => !!matchOf(env, a, id).client_emailed_at), ids.map(id => left.includes(id)));
  assert.deepEqual(ids.map(id => matchOf(env, a, id).client_email_ref), [null, null]);
  assert.equal(tasks(env).length, 0);
});

// What the website hides beyond "published, not archived, with a photo": a listing whose public text gives its address
// (server/routes/public.js reviewPublicListing) and a rental whose closure window is unresolved (PUB-16). Its /p/<id> page
// answers 404, and the email would carry the address; so such a home is never emailed.
const HIDDEN = [
  ["its public text gives the address (building and road)", (env, id) => {
    run(env, "INSERT INTO listing_details (listing_id, building_name_or_number) VALUES (?, 'Fixture Villa')", id);
    run(env, "UPDATE listings SET road_name = 'Rue Fixture', title = 'Fixture Villa on Rue Fixture' WHERE id = ?", id);
  }],
  ["its rental closure window is unresolved (PUB-16)", (env, id) => {
    env.PUB16_TIMED_CLOSURE_READY = "1";
    run(env, "INSERT INTO events (at, actor, entity_type, entity_id, type) VALUES (?, 'system', 'listing', ?, 'listing.updated')", T0, id);
    run(env, `INSERT INTO rental_closure_windows (closure_id, listing_id, close_event_id, state, opened_at, due_at, previous_availability,
      previous_published, previous_viewings_enabled, applied_updated_at) VALUES ('c1', ?, 1, 'open', ?, ?, 'to_let', 1, 1, ?)`, id, T0, iso(Date.parse(T0) + 864e5), T0);
  }],
];
const rental = env => home(env, "HE-R002", { operation: "rent", availability: "to_let", sale_price: null, rent: 2000, rent_period: "month" });
for (const [why, hide] of HIDDEN) {
  test(`a home the website hides because ${why} is not emailed when accepted: no email, no task, no mark`, async t => {
    clock(t);
    const env = world(), id = rental(env), a = await client(env, { operation: "rent", budget_max: 3000 });
    hide(env, id);
    await accept(env, a, id);
    await pass(env);
    assert.equal(emails(env).length, 0);
    assert.equal(tasks(env).length, 0);
    assert.deepEqual([matchOf(env, a, id).status, matchOf(env, a, id).client_email_ref], ["shortlisted", null]);
    assert.equal(await claimForHermes(env, "0"), null);
  });
  test(`a home queued in an email goes without it when the website hides it before the email leaves: ${why}`, async t => {
    const tick = clock(t), env = world(), shown = rental(env);
    home(env, "HE-S001");
    const a = await client(env, { operation: "rent", budget_max: 3000 }), b = await client(env, { budget_max: 1000000 });
    await accept(env, a, shown);
    await accept(env, b, "HE-S001");
    tick(11 * MIN);
    hide(env, shown);
    await pass(env);
    const [mine, other] = emails(env);
    assert.deepEqual([mine.status, other.status], ["cancelled", "queued"], "only the hidden home's email is taken out");
    assert.equal((await carried(env)).ref, other.ref, "the other client's email still goes");
    assert.equal(await claimForHermes(env, "0"), null);
    assert.equal(matchOf(env, a, shown).client_email_ref, null);
  });
}

test("a home renamed before the email leaves goes under its new title; a new address of the client gets the email", async t => {
  const tick = clock(t), env = world();
  home(env, "HE-S001");
  const a = await client(env);
  await accept(env, a, "HE-S001");
  tick(11 * MIN);
  run(env, "UPDATE listings SET title = 'Fixture home renamed' WHERE id = 'HE-S001'");
  assert.equal(await claimForHermes(env, "0"), null, "its text names a title the listing no longer has");
  await pass(env);
  assert.ok(emails(env)[0].text.includes("\nFixture home renamed\n") && !emails(env)[0].text.includes("Fixture home HE-S001"));
  run(env, "UPDATE contacts SET email = 'age16-moved@example.test'");
  assert.equal(await claimForHermes(env, "0"), null, "written to an address that is no longer the client's");
  await pass(env);
  const [o] = emails(env);
  assert.deepEqual([o.status, o.recipient, o.recipient_hash], ["queued", "age16-moved@example.test", await sha256("age16-moved@example.test")]);
  assert.equal((await carried(env)).to, "age16-moved@example.test");
  await pass(env);
  assert.equal(matchOf(env, a, "HE-S001").client_emailed_hash, await sha256("age16-moved@example.test"));
  assert.deepEqual(history(env, a), [["queued", ADMIN, "HE-S001"], ["sent", "automation", 1]]);
});

test("an address suppressed, an objection recorded or sending paused before the email leaves: it does not leave", async t => {
  for (const [why, block, reason] of [BLOCKS[2], BLOCKS[3]].map(([why, , block, reason]) => [why, block, reason])) {
    const tick = clock(t), env = world();
    home(env, "HE-S001");
    const a = await client(env);
    await accept(env, a, "HE-S001");
    tick(11 * MIN);
    await block(env, a);
    assert.equal(await claimForHermes(env, "0"), null, why);
    await pass(env);
    assert.deepEqual([emails(env)[0].status, matchOf(env, a, "HE-S001").client_email_ref], ["cancelled", null], why);
    t.mock.timers.reset();
  }
  const tick = clock(t), env = world();
  home(env, "HE-S001");
  const a = await client(env);
  await accept(env, a, "HE-S001");
  tick(11 * MIN);
  run(env, "INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('outbound', '{\"paused\":1}', ?, ?)", iso(Date.now()), ADMIN);
  assert.equal(await claimForHermes(env, "0"), null);
  await pass(env);
  assert.deepEqual([emails(env)[0].status, matchOf(env, a, "HE-S001").client_email_ref], ["queued", emails(env)[0].ref], "it waits for sending to resume");
  run(env, "DELETE FROM app_settings WHERE key = 'outbound'");
  assert.ok(await claimForHermes(env, "0"));
});

// ---- Never twice.
test("a home already emailed to the client is never sent again by a later Accept, alone or among new ones", async t => {
  const tick = clock(t), env = world();
  home(env, "HE-S001"); home(env, "HE-S002");
  const a = await client(env);
  await accept(env, a, "HE-S001");
  tick(10 * MIN);
  await carried(env);
  await pass(env);
  const sent = matchOf(env, a, "HE-S001").client_emailed_at;
  assert.ok(sent);
  // Undone and accepted again: nothing is marked, queued or asked of anyone. Nor after the client's address changed.
  for (const moved of [false, true]) {
    if (moved) run(env, "UPDATE contacts SET email = 'age16-moved@example.test'");
    await undo(env, a, "HE-S001");
    tick(MIN);
    await accept(env, a, "HE-S001");
    assert.deepEqual([emails(env).length, matchOf(env, a, "HE-S001").client_email_ref, matchOf(env, a, "HE-S001").client_emailed_at], [1, null, sent]);
  }
  // Accepted with a new one: only the new one goes.
  await accept(env, a, "HE-S002");
  const [, second] = emails(env);
  assert.deepEqual([second.version, second.text.includes("HE-S002"), second.text.includes("HE-S001")], [1, true, false]);
  tick(10 * MIN);
  await carried(env);
  await pass(env);
  assert.deepEqual(history(env, a), [["queued", ADMIN, "HE-S001"], ["sent", "automation", 1], ["queued", ADMIN, "HE-S002"], ["sent", "automation", 1]]);
  assert.equal(tasks(env).length, 0);
});

test("a home the client already had from an earlier search of theirs is not sent again from a new one", async t => {
  const tick = clock(t), env = world();
  home(env, "HE-S001"); home(env, "HE-S002");
  const a = await client(env);
  await accept(env, a, "HE-S001");
  await accept(env, a, "HE-S002");
  tick(10 * MIN);
  await carried(env);
  // That search is closed and the client registers again (one active search per client, category and operation). The
  // first home is accepted there before the clock has written down that Gmail took the email: it is queued.
  const { updated_at } = row(env, "SELECT updated_at FROM applicants WHERE id = ?", a);
  assert.equal((await call(env, "POST", `/admin/applicants/${a}/search`, { cookie: await adminCookie(),
    body: { state: "resolved", reason: "Fixture", updated_at } })).status, 200);
  const b = await client(env, { contact: contactOf(env, a).id });
  await accept(env, b, "HE-S001");
  assert.deepEqual(emails(env).map(o => o.status), ["accepted", "queued"]);
  // The clock writes it down for the first search only: the claim refuses the new email, and the clock then takes it back.
  await (await import("../../server/accept-email.js")).reconcile(env, a);
  tick(10 * MIN);
  assert.equal(await claimForHermes(env, "0"), null);
  await pass(env);
  assert.deepEqual(emails(env).map(o => o.status), ["accepted", "cancelled"]);
  assert.deepEqual(history(env, b), [["queued", ADMIN, "HE-S001"], ["withdrawn", "automation", "HE-S001"]]);
  // Written down, the second home is not even queued by its Accept in the new search.
  await accept(env, b, "HE-S002");
  assert.deepEqual([emails(env).length, matchOf(env, b, "HE-S002").client_email_ref, history(env, b).length, tasks(env).length], [2, null, 2, 0]);
});

test("REG-15's daily alert leaves out a home the Accept email already took to the same address", async t => {
  const tick = clock(t), env = world();
  env.REG15_ALERTS_READY = "1";
  run(env, "INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('saved_searches', ?, ?, ?)",
    JSON.stringify({ enabled: true, privacy_version: "privacy-fixture", approved_by: ADMIN, approved_at: T0 }), T0, ADMIN);
  home(env, "HE-S001"); home(env, "HE-S002");
  const a = await client(env), c = contactOf(env, a);
  // The client also saved a search on the website, which both homes fit, and allowed its alerts.
  run(env, `INSERT INTO marketing_preferences (contact_id, purpose, channel, value, source, notice_version, revision, updated_by, updated_at)
    VALUES (?, 'property_alerts', 'email', 'granted', 'web', 'privacy-fixture', 1, 'visitor', ?)`, c.id, T0);
  const before = iso(Date.parse(T0) - 864e5);
  run(env, `INSERT INTO saved_searches (status, email_hash, contact_id, criteria, notice_version, unsubscribe_token, alerted_through, created_at, confirmed_at)
    VALUES ('active', ?, ?, ?, 'privacy-fixture', ?, ?, ?, ?)`, await sha256(c.email), c.id,
    JSON.stringify({ operation: "buy", budget_max: 1000000, bedrooms_min: null, parishes: [], property_types: [] }), "f".repeat(64), before, before, before);
  await accept(env, a, "HE-S001");
  tick(10 * MIN);
  await carried(env);
  await pass(env);
  const { savedSearchPass } = await import("../../server/saved-searches.js");
  const seen = captured(env, /client_emailed_hash/);
  await savedSearchPass(env, iso(Date.now()));
  const alerts = rows(env, "SELECT text FROM outbound WHERE template = 'marketing.property_alerts'");
  assert.equal(alerts.length, 1);
  assert.deepEqual([alerts[0].text.includes("/p/HE-S002"), alerts[0].text.includes("/p/HE-S001")], [true, false]);
  // One statement for all the searches of the tick, answered by the index alone.
  assert.equal(seen.length, 1);
  assert.match(plan(env, seen[0]), /USING COVERING INDEX matches_client_emailed/);
});

// ---- What became of the email, written down by the clock.
const marks = env => rows(env, "SELECT listing_id, client_email_ref, client_emailed_at, client_emailed_hash FROM matches ORDER BY listing_id")
  .map(m => [m.listing_id, m.client_email_ref, m.client_emailed_at, m.client_emailed_hash]);

test("Gmail refuses the email: its homes are released, none is marked emailed and a person is told once", async t => {
  const tick = clock(t), env = world();
  home(env, "HE-S001"); home(env, "HE-S002");
  const a = await client(env);
  await accept(env, a, "HE-S001");
  await accept(env, a, "HE-S002");
  const [{ ref }] = emails(env);
  // A first try Gmail asks to repeat later: it waits in the queue with its homes, and nothing is written.
  tick(10 * MIN);
  await carried(env, "retry");
  await pass(env);
  assert.deepEqual([emails(env)[0].status, history(env, a).length, tasks(env).length], ["queued", 2, 0]);
  tick(10 * MIN);
  await carried(env, "failed");
  await pass(env);
  await pass(env); // once
  assert.deepEqual(marks(env), [["HE-S001", null, null, null], ["HE-S002", null, null, null]]);
  assert.deepEqual(history(env, a).slice(2), [["failed", "automation", 2]]);
  assert.deepEqual(tasks(env), [{ task_key: `accept-email:${a}:${ref}`, title: "Accepted home not emailed to the client",
    task_reason: "Gmail did not send the email with these accepted homes. Tell the client about them yourself: Fixture home HE-S001; Fixture home HE-S002.",
    resolved_at: null, target_kind: "applicant", target_id: String(a) }]);
  tick(30 * MIN);
  assert.equal(await claimForHermes(env, "0"), null, "never tried again by itself");
});

for (const [how, lose] of [["the carrier cannot say what Gmail did", env => carried(env, "unknown")],
  ["the carrier never comes back with a result", async (env, tick) => { assert.ok(await claimForHermes(env, "0")); tick(6 * MIN); await claimForHermes(env, "0"); }]])
  test(`${how}: the home is never sent again by the app, and a person is asked to check`, async t => {
    const tick = clock(t), env = world();
    home(env, "HE-S001");
    const a = await client(env);
    await accept(env, a, "HE-S001");
    const [{ ref }] = emails(env);
    tick(10 * MIN);
    await lose(env, tick);
    assert.equal(emails(env)[0].status, "unknown");
    await pass(env);
    await pass(env); // once
    // The address it may have gone to is kept on the home; when is not, as nobody knows that it went.
    assert.deepEqual(marks(env), [["HE-S001", null, null, await sha256(contactOf(env, a).email)]]);
    assert.deepEqual(history(env, a).slice(1), [["unknown", "automation", 1]]);
    assert.deepEqual(tasks(env), [{ task_key: `accept-email:${a}:${ref}`, title: "Accepted home may not have reached the client",
      task_reason: "It is not known whether Gmail sent the email with this accepted home. Look for it in Gmail's Sent folder and, if it is not there, "
        + "tell the client about it yourself: Fixture home HE-S001.", resolved_at: null, target_kind: "applicant", target_id: String(a) }]);
    await undo(env, a, "HE-S001");
    await accept(env, a, "HE-S001");
    assert.deepEqual([emails(env).length, matchOf(env, a, "HE-S001").client_email_ref], [1, null]);
  });

// ---- The clock.
for (const on of [false, true]) test(`the clock's pass with nothing waiting, switched ${on ? "on" : "off"}: one indexed lookup and nothing else`, async t => {
  const tick = clock(t), env = world({ on });
  home(env, "HE-S001");
  const a = await client(env);
  // Accepted homes there are: one emailed and written down (on), one accepted while switched off (off).
  await accept(env, a, "HE-S001");
  if (on) { tick(10 * MIN); await carried(env); await pass(env); }
  const before = JSON.stringify([rows(env, "SELECT * FROM matches"), rows(env, "SELECT * FROM outbound"), rows(env, "SELECT * FROM events")]);
  const seen = captured(env, /^/);
  await pass(env);
  assert.equal(seen.length, 1, seen.map(q => q.sql).join("\n"));
  assert.match(plan(env, seen[0]), /^(SCAN|SEARCH) matches USING (COVERING )?INDEX matches_client_email\b/);
  assert.equal(JSON.stringify([rows(env, "SELECT * FROM matches"), rows(env, "SELECT * FROM outbound"), rows(env, "SELECT * FROM events")]), before);
});

test("switched off with mail in the queue: the clock takes it back, and nothing of it is claimed meanwhile", async t => {
  const tick = clock(t), env = world();
  home(env, "HE-S001"); home(env, "HE-S002");
  const a = await client(env);
  await accept(env, a, "HE-S001");
  // A second Accept whose follow-up never ran: marked, not yet in the email.
  run(env, "UPDATE matches SET status = 'shortlisted', reviewed_by = ?, reviewed_at = ?, client_email_ref = 'new' WHERE listing_id = 'HE-S002'", ADMIN, iso(Date.now()));
  delete env.AGE16_ACCEPT_EMAIL_READY;
  tick(10 * MIN);
  assert.equal(await claimForHermes(env, "0"), null);
  await pass(env);
  assert.deepEqual([emails(env).map(o => o.status), marks(env)], [["cancelled"], [["HE-S001", null, null, null], ["HE-S002", null, null, null]]]);
  assert.deepEqual(history(env, a), [["queued", ADMIN, "HE-S001"], ["withdrawn", "automation", "HE-S001"]]);
  assert.equal(tasks(env).length, 0);
  // Switched on again, those Accepts are not picked up: only a new one is.
  env.AGE16_ACCEPT_EMAIL_READY = "1";
  await pass(env);
  assert.equal(emails(env).length, 1);
});

test("switched off after the email left: what became of it is still written down", async t => {
  const tick = clock(t), env = world();
  home(env, "HE-S001");
  const a = await client(env);
  await accept(env, a, "HE-S001");
  tick(10 * MIN);
  await carried(env);
  delete env.AGE16_ACCEPT_EMAIL_READY;
  await pass(env);
  assert.ok(matchOf(env, a, "HE-S001").client_emailed_at);
  assert.deepEqual(history(env, a), [["queued", ADMIN, "HE-S001"], ["sent", "automation", 1]]);
});

test("before migration 0132 the clock runs as before, switched on or off", async t => {
  const logged = t.mock.method(console, "error", () => {});
  for (const on of [false, true]) {
    const env = world({ on, schema: { through: 131 } });
    await pass(env);
    await worker.scheduled({ cron: "*/10 * * * *", scheduledTime: Date.now() }, env, { waitUntil() {} });
  }
  assert.deepEqual(logged.mock.calls.map(c => c.arguments[0]).filter(m => /accept/i.test(String(m))), []);
});

// The follow-up of a review fails (the database refuses its read): the review itself is saved.
async function unprepared(env, review) {
  const prepare = env.DB.prepare;
  env.DB.prepare = sql => { if (/LEFT JOIN outbound o\b/.test(sql)) throw new Error("fixture: no database"); return prepare.call(env.DB, sql); };
  try { return await review(); } finally { env.DB.prepare = prepare; }
}

test("the clock runs the pass: it queues an Accept whose follow-up failed, and a search it cannot settle does not hold the others", async t => {
  const tick = clock(t), env = world(), logged = t.mock.method(console, "error", () => {});
  // A home whose email cannot be written (longer than the queue takes) stays unsent, tick after tick.
  home(env, "HE-S001", { title: `Fixture ${"long ".repeat(10000)}home` });
  home(env, "HE-R002", { operation: "rent", availability: "to_let", sale_price: null, rent: 2000, rent_period: "month" });
  const stuck = await client(env), a = await client(env, { operation: "rent", budget_max: 3000 });
  await accept(env, stuck, "HE-S001");
  await unprepared(env, () => accept(env, a, "HE-R002"));
  assert.deepEqual([emails(env).length, matchOf(env, stuck, "HE-S001").client_email_ref, matchOf(env, a, "HE-R002").client_email_ref], [0, "new", "new"]);
  tick(4 * MIN);
  await worker.scheduled({ cron: "*/10 * * * *", scheduledTime: Date.now() }, env, { waitUntil() {} });
  // Queued by the clock, its minutes still counted from the Accept.
  const [o, ...more] = emails(env);
  assert.deepEqual([more.length, o?.entity_id, o?.next_attempt_at], [0, String(a), iso(Date.parse(matchOf(env, a, "HE-R002").reviewed_at) + 10 * MIN)]);
  assert.deepEqual(history(env, a), [["queued", ADMIN, "HE-R002"]]);
  assert.equal(matchOf(env, stuck, "HE-S001").client_email_ref, "new");
  assert.deepEqual(logged.mock.calls.map(c => c.arguments[0]).filter(m => /^Accept email/.test(String(m))),
    ["Accept email not prepared", "Accept email not prepared", "Accept email not settled"]);
});

test("the claim reads the matches only through the feature's own indexes, however many matches there are", async t => {
  const tick = clock(t), env = world();
  home(env, "HE-S001");
  const a = await client(env);
  await accept(env, a, "HE-S001");
  tick(10 * MIN);
  const seen = captured(env, /'match_accepted'/);
  assert.ok(await claimForHermes(env, "0"));
  assert.ok(seen.length >= 2, "the candidates and the claim itself");
  for (const q of seen) {
    const reads = plan(env, q).split("\n").filter(line => /^(SCAN|SEARCH) (m|x|matches)\b/.test(line) && !/media_/.test(line)); // m is also the photos' alias
    assert.ok(reads.length > 0 && reads.every(line => /USING (COVERING )?INDEX matches_client_email(ed)?\b/.test(line)), plan(env, q));
  }
});

// ---- The panel: how it learns that an Accept now emails the home (the sentence beside Accept, admin/src/MatchCard.jsx).
for (const on of [false, true]) test(`switched ${on ? "on, the matches and the review queue say the minutes an Accept can be undone" : "off, they say nothing of it"}`, async t => {
  clock(t);
  const env = world({ on }), cookie = await adminCookie(), minutes = on ? 10 : undefined;
  const queue = async () => (await call(env, "GET", "/admin/review", { cookie })).data;
  assert.equal((await queue()).accept_email_minutes, minutes, "also with nothing to review");
  home(env, "HE-S001");
  const a = await client(env);
  const page = (await call(env, "GET", `/admin/applicants/${a}/matches?status=found`, { cookie })).data;
  assert.deepEqual(page.matches.map(m => m.accept_email_minutes), [minutes]);
  assert.equal((await queue()).accept_email_minutes, minutes);
  const reviewed = await accept(env, a, "HE-S001");
  if (!on) assert.ok(!JSON.stringify([page, await queue(), reviewed]).includes("accept_email"));
});

test("everything the feature wrote on a client's record in these tests has a plain label in the panel's history", () => {
  const panel = readFileSync(new URL("../../admin/src/ApplicantDetail.jsx", import.meta.url), "utf8");
  const labelled = [...panel.matchAll(/"(match\.client_email_\w+)": "[A-Z][^"]+"/g)].map(m => m[1]);
  assert.deepEqual([...written].filter(type => !labelled.includes(type)), []);
  assert.deepEqual(labelled.map(type => type.slice(19)).sort(), ["cancelled", "failed", "held", "queued", "sent", "unknown", "withdrawn"]);
});

// ---- The exact text, for the owner to read before switching on: written from the template itself, with made-up homes.
// To write it again after changing the template: AGE16_WRITE_CORREO=1 node --test tests/server/age-16-accept-email.test.mjs
test("docs/roadmap/work/AGE-16/correo.md is what the template writes now", async () => {
  const { acceptEmail } = await import("../../server/accept-email.js"), { UNDO_MINUTES } = await import("../../server/accept-email-check.js");
  const flat = card({ id: "HE-R000", title: "Example two-bedroom apartment" });
  const house = card({ id: "HE-S000", title: "Example three-bedroom house", operation: "sale", rent: null, rent_period: null, sale_price: 750000, bedrooms: 3,
    parish: "St Brelade" }, { requirements_status: "pending", checks: [check("budget", "meets", "must"), check("bedrooms", "meets", "must"),
    check("parking", "unknown", "must"), check("outdoor", "fails", "preferred")] });
  const shown = cards => { const { subject, text } = acceptEmail(cards); return [`Asunto: \`${subject}\``, "", "```text", text, "```"]; };
  const doc = ["# AGE-16 · El correo que recibe el cliente", "",
    "Este archivo lo escribe la prueba `tests/server/age-16-accept-email.test.mjs` desde la plantilla real (`server/accept-email.js`), con casas "
      + "inventadas. Si la plantilla cambia y este archivo no, la prueba falla. Para escribirlo de nuevo: "
      + "`AGE16_WRITE_CORREO=1 node --test tests/server/age-16-accept-email.test.mjs`.", "",
    `- Sale ${UNDO_MINUTES} minutos después del último «Accept» de ese cliente, por la misma cola que el resto del correo de la app. Deshacer el «Accept» en ese tiempo saca la casa del correo; si no queda ninguna, el correo no sale.`,
    "- Un correo por cliente y tanda, solo texto y en inglés: sin fotos, sin notas internas, sin datos de contacto de anunciantes ni datos de otros clientes.",
    "- Cada casa se decide otra vez en el momento de enviar: sigue aceptada, sigue en la web y no se le envió antes a ese cliente.",
    "- Lo que falta por confirmar se dice como sin confirmar, nunca como cumplido. Una casa que incumple un requisito obligatorio no se envía sola: queda una tarea en el Inbox.", "",
    "## Una casa", "", ...shown([flat]), "", "## Varias casas en la misma tanda", "",
    "La segunda tiene un requisito obligatorio sin confirmar y una preferencia que no cumple.", "", ...shown([flat, house]), ""].join("\n");
  const file = new URL("../../docs/roadmap/work/AGE-16/correo.md", import.meta.url);
  if (process.env.AGE16_WRITE_CORREO === "1") writeFileSync(file, doc);
  assert.equal(readFileSync(file, "utf8"), doc);
});
