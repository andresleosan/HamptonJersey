// AGE-17: accepting a match of a home that is NOT on the website asks the agency whether it is available (one switch) and,
// once it is confirmed available, makes the client's private presentation and emails its link (the other), ten minutes
// later so the Accept can still be undone. Each switch counts only the Accepts made after it was first seen on; switched
// off, nothing changes. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { makeEnv, seedListing, seedMedia, call, adminCookie, captured, plan, T0 } from "./listing-client.mjs";
import { configure } from "./email-helpers.mjs";
import { recomputeForApplicant } from "../../server/match-store.js";
import { extractFeatures } from "../../server/listing-features.js";
import { enquiryText } from "../../server/consultations.js";
import { PRESENTATION_REVIEW_RULE, presentationReviewRule } from "../../server/operation-policy.js";
import worker from "../../server/jobs.js";
import { claimForHermes, settleForHermes } from "../../server/email.js";
import { sha256 } from "../../server/http.js";
import { afterConfirmation } from "../../server/accept-agency.js";

const ADMIN = "admin@example.test", OTHER = "colleague@example.test", MIN = 60e3, HOME = "HE-R001", DESK = "desk@agency.example.test";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
const run = (env, sql, ...a) => env.DB.raw.prepare(sql).run(...a);
const rows = (env, sql, ...a) => env.DB.raw.prepare(sql).all(...a).map(r => ({ ...r }));
const row = (env, sql, ...a) => rows(env, sql, ...a)[0];
const req = async (env, method, path, body, who = ADMIN) => call(env, method, path, { body, cookie: await adminCookie(who) });
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.data)); return r.data; };
const iso = ms => new Date(ms).toISOString();

// The test's own clock: it starts now and moves only when the test says so. No calendar date is written anywhere.
const clocks = new WeakMap();
const clock = t => { if (!clocks.has(t)) { t.mock.timers.enable({ apis: ["Date"], now: Date.now() }); clocks.set(t, ms => t.mock.timers.tick(ms)); } return clocks.get(t); };
// The panel and the clock with the email service as in production (sending allowed, its sender running), PRE-10, EST-15, EST-16 and the
// private presentations on. enquiry and link: the two switches of AGE-17; review: AGE-11's.
function world({ enquiry = true, link = true, review = true } = {}) {
  const env = makeEnv();
  Object.assign(env, { AGE03_ENQUIRIES_READY: "1", AGE05_SEND_READY: "1", AGE06_RESPONSES_READY: "1", EST15_UNAVAILABILITY_READY: "1",
    EST16_AVAILABILITY_READY: "1", SPR03_CAPTURE_READY: "1", AGE10_PHOTOS_READY: "1", AGE12_PRESENTATIONS_READY: "1", PRE10_PURPOSE_READY: "1",
    EMAIL_SERVICE_READY: "true", SAP02_COUNTS_READY: "1" }, review && { AGE11_REVIEW_READY: "1" }, enquiry && { AGE17_AGENCY_ENQUIRY_READY: "1" },
  link && { AGE17_CLIENT_LINK_EMAIL_READY: "1" });
  env.sent = [];
  env.EMAIL = { async send(message) { env.sent.push(message); return { messageId: `provider-${env.sent.length}` }; } };
  configure(env, { summary: false, recipients: [] });
  sender(env);
  return env;
}
// What the clock writes on each tick about the app's email sender: here, running just now.
const sender = env => run(env, `INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('email_worker', ?, ?, 'system')
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`, JSON.stringify({ at: iso(Date.now()), ready: true }), T0);
// The clock: the website's vars, which a test does not tell apart from the clock's own.
const tick = (env, vars = env) => worker.scheduled({ cron: "*/10 * * * *", scheduledTime: Date.now() }, vars, { waitUntil() {} });
// The subject server/consultations.js gives an enquiry email: the property, its place and our reference.
const enquirySubject = l => `Enquiry about ${l.title}, ${l.location} (our reference ${l.id})`;
const home = (env, id = HOME, over = {}) => seedListing(env, { id, title: `Fixture home ${id}`, operation: "rent", availability: "to_let", rent: 1800,
  rent_period: "month", sale_price: null, bedrooms: 2, bathrooms: 2, housing_category: "registered", matchable: 1, published: 0,
  ...extractFeatures({ description: "Parking for two cars" }), parish: "St Helier", location: "St Helier", ...over });
let people = 0;
async function client(env, { email = `age17-${++people}@example.test`, name = "Test Client" } = {}) {
  const n = ++people, c = run(env, "INSERT INTO contacts (name, email, phone, last_activity_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    name, email, `+4477009${String(n).padStart(5, "0")}`, T0, T0, T0);
  const a = { contact_id: Number(c.lastInsertRowid), operation: "rent", stage: "searching", source: "phone", budget_max: 2000, bedrooms_min: 2,
    parking_spaces: 2, pets: '[{"kind":"none"}]', household_adults: 2, household_children: 1, household_total: 3, created_at: T0, updated_at: T0,
    requirement_priorities: JSON.stringify({ version: 1, values: { budget: "must", bedrooms: "must", parking: "must" }, unknown: [] }) };
  const cols = Object.keys(a);
  const id = Number(run(env, `INSERT INTO applicants (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...Object.values(a)).lastInsertRowid);
  await recomputeForApplicant(env, id, "system");
  return id;
}
const matchOf = (env, a, listing = HOME) => row(env, "SELECT * FROM matches WHERE applicant_id = ? AND listing_id = ?", a, listing);
const accept = async (env, a, listing = HOME, who = ADMIN) =>
  ok(await req(env, "PUT", `/admin/matches/${matchOf(env, a, listing).id}`, { status: "shortlisted", from: "found" }, who));
const undo = async (env, a, listing = HOME) => ok(await req(env, "PUT", `/admin/matches/${matchOf(env, a, listing).id}`, { status: "found", from: "shortlisted" }));
// The listing's advertiser, with a desk that has an email, or none.
const agency = async (env, { contacts = [{ name: "Agency Desk", email: DESK, phones: [{ label: "Office", number: "01534 000000" }] }], name = "Fixture Agency" } = {}) =>
  ok(await req(env, "POST", "/admin/advertisers", { name, kind: "agency", channels: [], source_ids: [], listing_ids: [HOME], commission: "",
    photo_permission: "", contacts }), 201).advertiser.id;
// The listing has a capture whose photo a person approved for clients (AGE-10), and no confirmation of availability in force.
async function photos(env, listing = HOME) {
  seedMedia(env, { id: `P${listing.slice(3)}`, listing_id: listing, r2_key: `uploads/${listing}.png`, position: 0, label: "Front", origin: "upload", created_by: ADMIN, public: 0 });
  env.MEDIA.store.set(`uploads/${listing}.png`, { body: PNG, type: "image/png" });
  ok(await req(env, "POST", `/admin/listings/${listing}/availability`, { status: "available", confirmed_at: iso(Date.now() - 3600e3), source: "owner",
    channel: "phone", evidence_ref: "Call note FIXTURE", scope: "property" }), 201);
  const asset = row(env, "SELECT id FROM property_capture_assets ORDER BY id DESC").id;
  ok(await req(env, "POST", "/admin/photo-permissions", { asset_id: asset, version: 0, status: "private_approved", basis: "own" }));
  run(env, "DELETE FROM availability_confirmations");
}
const enquiries = env => rows(env, "SELECT * FROM consultations ORDER BY id");
const outbound = (env, template) => rows(env, "SELECT * FROM outbound WHERE template = ? ORDER BY id", template);
const links = env => outbound(env, "match_presentation");
const grants = env => rows(env, "SELECT * FROM presentation_grants ORDER BY id");
const tasks = env => rows(env, "SELECT task_key, title, task_reason, resolved_at, target_kind FROM notifications WHERE task_key LIKE 'age17:%' ORDER BY id");
const history = (env, a) => rows(env, "SELECT type, actor FROM events WHERE entity_type = 'applicant' AND entity_id = ? AND type LIKE 'match.agency_%' ORDER BY id", String(a))
  .map(e => [e.type.slice(13), e.actor]);
// The agency answers (a person records it): the enquiry is sent by the clock first.
async function answered(env, outcome = "available", who = ADMIN) {
  const c = enquiries(env).at(-1);
  assert.equal(c.status, "sent", "the enquiry went out");
  const r = await req(env, "POST", `/admin/consultations/${c.id}/response`, { operation_id: crypto.randomUUID(), revision: c.revision, outcome,
    answered_at: iso(Date.now()), via: "phone", answered_by: "Desk receptionist", scope: "property", evidence_ref: "Call log FIXTURE", ...(outcome === "unavailable" && { reason: "let" }) }, who);
  return ok(r);
}
// An Accept that asks the agency and gets it sent: the usual first half.
async function asked(env, t, { files = true, email } = {}) {
  const move = clock(t);
  home(env);
  if (files) await photos(env);
  await agency(env);
  const a = await client(env, { email });
  await accept(env, a);
  await tick(env);
  return { a, move };
}

// Luis switched the agency enquiry on on 9-dic-2026; the client's link email stays off until he switches it on.
test("the website and the clock carry the same two switches, each as the owner left it", () => {
  for (const [name, value] of [["AGE17_AGENCY_ENQUIRY_READY", "1"], ["AGE17_CLIENT_LINK_EMAIL_READY", "0"]]) {
    const flag = file => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").match(new RegExp(`^${name} = "(.*)"$`, "m"))?.[1];
    assert.equal(flag("wrangler.toml"), value, name);
    assert.equal(flag("jobs/wrangler.toml"), value, name);
  }
});

test("migration 0133 only adds an empty column and an index to the matches already there", () => {
  const sql = readFileSync(new URL("../../migrations/0133_match_agency_link.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  const statements = sql.split(";").map(s => s.trim()).filter(Boolean);
  assert.ok(statements.every(s => /^ALTER TABLE matches ADD COLUMN \w+ TEXT$/.test(s) || /^CREATE INDEX \w+ ON matches ?\([\w, ]+\) WHERE \w+ IS NOT NULL$/.test(s)));
  const env = makeEnv({ through: 132 });
  run(env, "INSERT INTO contacts (name, email, last_activity_at, created_at, updated_at) VALUES ('Test Client', 'age17-m@example.test', ?, ?, ?)", T0, T0, T0);
  run(env, "INSERT INTO applicants (contact_id, operation, stage, source, created_at, updated_at) VALUES (1, 'rent', 'searching', 'phone', ?, ?)", T0, T0);
  run(env, `INSERT INTO listings (id, use, title, operation, availability, published, specs, created_at, updated_at, updated_by)
    VALUES ('HE-R001', 'residential', 'Fixture home', 'rent', 'to_let', 1, '[]', ?, ?, 'fixture')`, T0, T0);
  run(env, "INSERT INTO matches (applicant_id, listing_id, score, checks, status, created_at, updated_at) VALUES (1, 'HE-R001', 70, '[]', 'found', ?, ?)", T0, T0);
  const before = row(env, "SELECT * FROM matches"), revision = row(env, "SELECT matches_revision FROM applicants").matches_revision;
  env.DB.raw.exec(sql);
  assert.deepEqual(row(env, "SELECT * FROM matches"), { ...before, agency_email_ref: null });
  run(env, "UPDATE matches SET agency_email_ref = 'x'");
  assert.equal(row(env, "SELECT matches_revision FROM applicants").matches_revision, revision);
  assert.equal(env.DB.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
});

// ---- The written rule.
test("the written rule of the presentation review: unchanged, word for word, while the switch is off; dated while it is on", () => {
  for (const env of [undefined, {}, { AGE17_CLIENT_LINK_EMAIL_READY: "0" }, { AGE17_AGENCY_ENQUIRY_READY: "1" }]) {
    assert.deepEqual(presentationReviewRule(env), { decision: "presentation_review", by: "person", accept_is_review: false,
      text: "The review of a private presentation is a decision of a person." });
  }
  assert.equal(PRESENTATION_REVIEW_RULE, "The review of a private presentation is a decision of a person.");
  const on = presentationReviewRule({ AGE17_CLIENT_LINK_EMAIL_READY: "1" });
  assert.equal(on.accept_is_review, true);
  assert.equal(on.text, "The review of a private presentation is a decision of a person. From 8 December 2026, with the client email of a private link "
    + "switched on, the Accept of a person on a match is the review of the private presentation of that home.");
});

// ---- The email.
const check = (key, result, priority) => ({ key, result, evidence: null, ...(priority && { priority }) });
const card = (listing = {}, over = {}) => ({ requirements_status: "meets", checks: [check("budget", "meets", "must"), check("bedrooms", "meets", "must")],
  listing: { id: "HE-R001", title: "Fixture Cottage", operation: "rent", rent: 1800, rent_period: "month", sale_price: null, premium: null,
    currency: "GBP", bedrooms: 2, parish: "St Helier", ...listing }, ...over });
const LINK = "https://www.hamptonestatesjersey.com/presentation#TOKEN-FOR-THE-TEST";

test("the email: the home's facts, why it fits (what is unconfirmed said so) and the private link; nothing internal", async () => {
  const { linkEmail } = await import("../../server/accept-agency.js");
  const { subject, text } = linkEmail(card(), LINK);
  assert.equal(subject, "A property confirmed available for your search with Hampton Estates");
  assert.equal(text, ["Hello,", "", "We have chosen a property for your search with Hampton Estates and checked that it is still available:", "",
    "Fixture Cottage", "- Price: £1,800 a month", "- Bedrooms: 2", "- Parish: St Helier", "- It meets the must-haves you gave us.",
    `- See its photos and tell us what you think: ${LINK}`, "",
    "This link is private to you: please do not share it. If you would like to view the property, or it is not right for you, simply answer on that page "
      + "or reply to this email. Reply too if you would rather not receive properties by email.", "", "Kind regards,", "Hampton Estates",
    "42 Bath Street, St Helier, Jersey JE2 4ST"].join("\n"));
  const unconfirmed = linkEmail(card({}, { requirements_status: "pending", checks: [check("budget", "meets", "must"), check("parking", "unknown", "must"),
    check("outdoor", "fails", "preferred")] }), LINK).text;
  assert.match(unconfirmed, /Not confirmed yet: /);
  assert.doesNotMatch(unconfirmed, /It meets the must-haves/);
  const bare = linkEmail(card({ rent: null, rent_period: null, bedrooms: null, parish: null }), LINK).text;
  assert.doesNotMatch(bare, /Price|Bedrooms|Parish|null|undefined/);
});

// ---- Part one: the enquiry.
test("an Accept of a home not on the website sends the agency the availability enquiry, approved in the name of who accepted", async t => {
  const env = world(), { a } = await asked(env, t);
  const [c, ...more] = enquiries(env), [mail, ...others] = outbound(env, "enquiry");
  assert.deepEqual([more.length, c.kind, c.status, c.approved_by, c.prepared_by, c.occupants, c.asks_availability], [0, "general", "sent", ADMIN, ADMIN, null, 1]);
  assert.equal(others.length, 0);
  assert.equal(mail.recipient, DESK);
  assert.equal(mail.subject, enquirySubject({ id: HOME, title: `Fixture home ${HOME}`, location: "St Helier" }));
  assert.equal(mail.text, enquiryText({ listing: { id: HOME, title: `Fixture home ${HOME}`, location: "St Helier", operation: "rent" }, asks: true, occupants: null }));
  assert.doesNotMatch(mail.text, /Test Client|age17-|household/);
  assert.deepEqual(env.sent.map(m => m.to ?? m.recipient).flat().filter(Boolean).map(x => x.address ?? x), [DESK]);
  assert.deepEqual(history(env, a), [["enquiry_sent", ADMIN]]);
  assert.deepEqual(tasks(env), []);
});

test("another person's accept of the same home joins the open enquiry and sends nothing more", async t => {
  const env = world(), { a } = await asked(env, t), b = await client(env);
  assert.deepEqual(history(env, a), [["enquiry_sent", ADMIN]]);
  await accept(env, b, HOME, OTHER);
  assert.equal(enquiries(env).length, 1);
  assert.equal(outbound(env, "enquiry").length, 1);
  assert.equal(rows(env, "SELECT 1 FROM consultation_matches").length, 2);
  assert.deepEqual(history(env, b), [["enquiry_joined", OTHER]]);
});

test("no advertiser with an email, or several: nothing is sent and an Inbox task says why; the manual path is today's", async t => {
  for (const [label, setup, why] of [
    ["none", env => agency(env, { contacts: [{ name: "No Channel", email: "", phones: [{ label: "Office", number: "01534 000000" }] }] }), /no advertiser with an email/],
    ["several", async env => { await agency(env); await agency(env, { name: "Second Agency", contacts: [{ name: "Desk Two", email: "two@agency.example.test", phones: [] }] }); }, /more than one advertiser/]]) {
    const env = world();
    clock(t);
    home(env); await photos(env); await setup(env);
    const a = await client(env);
    await accept(env, a);
    assert.deepEqual([enquiries(env).length, outbound(env, "enquiry").length], [0, 0], label);
    const [task, ...rest] = tasks(env);
    assert.deepEqual([rest.length, task.task_key, task.title, task.target_kind], [0, `age17:enquiry:${matchOf(env, a).id}`, "Agency enquiry not sent by itself", "applicant"], label);
    assert.match(task.task_reason, why, label);
    assert.deepEqual(history(env, a), [["enquiry_held", ADMIN]], label);
    // Today's path: a person prepares it as before.
    const m = matchOf(env, a).id, c = (await req(env, "GET", `/admin/matches/${m}/consultation`)).data;
    assert.equal(c.can, "general", label);
  }
});

// AGE-21 (Luis, 18-dic-2026): the owner of a Hampton home is kept in the directory as an individual or an organisation, so
// the team can call them from the card. The app never writes to them by itself: that would be a new kind of email nobody
// decided. An agency of such a home is still asked as before.
test("AGE-21: an Accept never emails the owner of a Hampton home by itself; a task says to call them, and an agency of it is asked as before", async t => {
  // Hampton's home by its own photo, or by being published (here hidden by the website: no photo it may show); elsewhere an
  // individual is still asked, as before.
  for (const [who, hampton, sends] of [["individual", "photo", false], ["entity", "photo", false], ["agency", "photo", true],
    ["individual", "published", false], ["individual", null, true]]) {
    const env = world(), kind = `${who} ${hampton ?? "elsewhere"}`;
    clock(t);
    home(env, HOME, hampton === "published" ? { published: 1 } : {});
    if (hampton === "photo") seedMedia(env, { id: "H1", listing_id: HOME }); // Hampton's own photo
    await photos(env);
    ok(await req(env, "POST", "/admin/advertisers", { name: `Fixture ${who}`, kind: who, channels: [], source_ids: [], listing_ids: [HOME],
      commission: "", photo_permission: "", contacts: [{ name: "Owner", email: DESK, phones: [{ label: "Mobile", number: "07700 900000" }] }] }), 201);
    const a = await client(env);
    await accept(env, a);
    assert.deepEqual([enquiries(env).length, outbound(env, "enquiry").length], sends ? [1, 1] : [0, 0], kind);
    if (sends) { assert.deepEqual(tasks(env), [], kind); continue; }
    const [task, ...rest] = tasks(env);
    assert.deepEqual([rest.length, task.task_key, task.title], [0, `age17:enquiry:${matchOf(env, a).id}`, "Agency enquiry not sent by itself"], kind);
    assert.match(task.task_reason, /Hampton home.*owner.*call/i, kind);
    assert.doesNotMatch(task.task_reason, /Ask the agency/, kind);
    assert.deepEqual(history(env, a), [["enquiry_held", ADMIN]], kind);
    // A person can still prepare the enquiry to copy, as before.
    assert.equal((await req(env, "GET", `/admin/matches/${matchOf(env, a).id}/consultation`)).data.can, "general", kind);
  }
});

test("the email service is not running: the enquiry is prepared and approved as a person would, not sent, and a task says so", async t => {
  const env = world();
  clock(t);
  home(env); await photos(env); await agency(env);
  run(env, "DELETE FROM app_settings WHERE key = 'email_worker'");
  const a = await client(env);
  await accept(env, a);
  const [c] = enquiries(env);
  assert.deepEqual([c.status, c.approved_by, outbound(env, "enquiry").length], ["manual_pending", ADMIN, 0]);
  assert.match(tasks(env)[0].task_reason, /sender is not running/);
});

test("a confirmation already in force says available: no enquiry is sent, and the link follows at once", async t => {
  const env = world();
  clock(t);
  home(env); await photos(env); await agency(env);
  ok(await req(env, "POST", `/admin/listings/${HOME}/availability`, { status: "available", confirmed_at: iso(Date.now() - 3600e3), source: "owner",
    channel: "phone", evidence_ref: "Call note FIXTURE", scope: "property" }), 201);
  const a = await client(env);
  await accept(env, a);
  assert.deepEqual([enquiries(env).length, outbound(env, "enquiry").length, links(env).length], [0, 0, 1]);
});

test("an available confirmation older than 14 days does not count: the agency is asked again and no link leaves until it answers", async t => {
  const env = world();
  clock(t);
  home(env); await photos(env); await agency(env);
  ok(await req(env, "POST", `/admin/listings/${HOME}/availability`, { status: "available", confirmed_at: iso(Date.now() - 15 * 864e5), source: "owner",
    channel: "phone", evidence_ref: "Call note FIXTURE", scope: "property" }), 201);
  const a = await client(env);
  await accept(env, a);
  const [c] = enquiries(env);
  assert.deepEqual([enquiries(env).length, c.asks_availability, outbound(env, "enquiry").length, links(env).length], [1, 1, 1, 0]);
  assert.deepEqual(history(env, a), [["enquiry_sent", ADMIN]]);
});

test("a confirmation already in force says not available: refuse the stale Accept before any enquiry or email", async t => {
  const env = world();
  clock(t);
  home(env); await agency(env);
  const a = await client(env);
  // In force before the Accept, written without its propagation, which would take the match away.
  run(env, `INSERT INTO availability_confirmations (listing_id, operation, status, confirmed_at, source, channel, evidence_ref, recorded_by, recorded_at, reason)
    VALUES (?, NULL, 'unavailable', ?, 'owner', 'phone', 'Call note FIXTURE', ?, ?, 'let')`, HOME, iso(Date.now() - 3600e3), ADMIN, iso(Date.now() - 3600e3));
  const id = row(env, "SELECT id FROM matches WHERE applicant_id = ?", a).id;
  const result = await req(env, "PUT", `/admin/matches/${id}`, { status: "shortlisted", from: "found" });
  assert.equal(result.status, 409);
  assert.deepEqual([enquiries(env).length, outbound(env, "enquiry").length, links(env).length], [0, 0, 0]);
  assert.equal(row(env, "SELECT status FROM matches WHERE id = ?", id).status, "found");
  assert.equal(tasks(env).length, 0);
});

test("with AGE-16's switch on too, a home on the website is only its email and one that is not is only this feature's", async t => {
  const env = world(), move = clock(t);
  env.AGE16_ACCEPT_EMAIL_READY = "1";
  const site = "HE-R002";
  home(env, site, { published: 1 });
  seedMedia(env, { id: "W00001", listing_id: site });
  home(env); await photos(env); await agency(env);
  const a = await client(env);
  await accept(env, a, site);
  await accept(env, a);
  await tick(env);
  const accepted = outbound(env, "match_accepted");
  assert.deepEqual([accepted.length, accepted[0].text.includes(`Fixture home ${site}`), accepted[0].text.includes(`Fixture home ${HOME}`)], [1, true, false]);
  assert.deepEqual(enquiries(env).map(c => c.listing_id), [HOME]);
  await answered(env);
  assert.deepEqual(links(env).map(m => [m.text.includes(`Fixture home ${HOME}`), m.text.includes(site)]), [[true, false]]);
  move(11 * MIN); await tick(env); await tick(env);
  assert.deepEqual([matchOf(env, a).client_emailed_at !== null, matchOf(env, a, site).client_emailed_at !== null], [true, true]);
});

test("a home on the website is AGE-16's: this feature does nothing for it", async t => {
  const env = world();
  clock(t);
  home(env, HOME, { published: 1 });
  seedMedia(env, { id: "W00001", listing_id: HOME });
  await photos(env); await agency(env);
  const a = await client(env);
  await accept(env, a);
  assert.deepEqual([enquiries(env).length, links(env).length, tasks(env).length, history(env, a).length], [0, 0, 0, 0]);
});

// ---- Part two: the presentation and the link.
test("the agency answers it is available: the presentation is made, the Accept is its review, the link is emailed ten minutes later", async t => {
  const env = world(), { a, move } = await asked(env, t);
  assert.deepEqual(links(env), []);
  const answeredAt = Date.now();
  await answered(env);
  const [mail, ...more] = links(env), m = matchOf(env, a);
  assert.deepEqual([more.length, mail.status, mail.recipient, mail.entity_id, mail.version, mail.approved_by, mail.approved_at], [0, "queued", row(env, "SELECT email FROM contacts").email,
    String(a), 1, ADMIN, m.reviewed_at]);
  assert.equal(mail.next_attempt_at, iso(answeredAt + 10 * MIN), "the window counts from when it is queued, the Accept may be days old");
  assert.equal(m.agency_email_ref, mail.ref);
  // The link in the email is the link of the grant: only its hash is kept; it works only once sent.
  const token = mail.text.match(/presentation#([A-Za-z0-9_-]{43})$/m)?.[1];
  assert.ok(token, "the email carries the raw link");
  const [g, ...otherGrants] = grants(env);
  assert.deepEqual([otherGrants.length, g.token_hash, g.created_by, g.sent_by, g.revoked_at], [0, createHash("sha256").update(token).digest("hex"), "automation", "automation", null]);
  assert.ok(g.sent_at);
  assert.equal(g.expires_at, iso(Date.parse(g.sent_at) + 90 * 86400e3), "AGE-12: the link expires 90 days after it is sent");
  assert.deepEqual(rows(env, "SELECT match_id, listing_id FROM presentation_options"), [{ match_id: m.id, listing_id: HOME }]);
  // AGE-11: the approval is the Accept's, by the person who accepted, of the snapshot as it stands, and the link was sent under it.
  const r = row(env, "SELECT * FROM presentation_reviews");
  assert.deepEqual([r.grant_id, r.version, r.approved_by], [g.id, 1, ADMIN]);
  assert.equal(JSON.parse(r.snapshot).homes[0].photos.length, 1);
  assert.equal(row(env, "SELECT review_id FROM presentation_sends").review_id, r.id);
  // Nothing before its time; then it goes through the pipeline and the home is marked emailed.
  const before = env.sent.length;
  move(5 * MIN); await tick(env);
  assert.equal(env.sent.length, before);
  move(6 * MIN); await tick(env);
  assert.equal(env.sent.length, before + 1);
  assert.match(env.sent.at(-1).text, new RegExp(`presentation#${token}`));
  await tick(env);
  const done = matchOf(env, a);
  assert.deepEqual([done.agency_email_ref, !!done.client_emailed_at, done.client_emailed_hash],
    [null, true, createHash("sha256").update(row(env, "SELECT email FROM contacts").email).digest("hex")]);
  assert.deepEqual(history(env, a).map(h => h[0]), ["enquiry_sent", "link_queued", "link_sent"]);
  // The client opens it: the page shows the home and its photo.
  const session = await call(env, "POST", "/presentation/session", { body: { token } });
  assert.equal(session.status, 200, session.text);
  const options = (await call(env, "GET", "/presentation/options", { cookie: session.headers.get("set-cookie").split(";")[0] })).data.options;
  assert.deepEqual(options.map(o => [o.listing.id, o.photos.length]), [[HOME, 1]]);
});

test("without AGE-11's review the link is still made and sent, with no approval row", async t => {
  const env = world({ review: false }), { a } = await asked(env, t);
  await answered(env);
  assert.equal(links(env).length, 1);
  assert.deepEqual([rows(env, "SELECT 1 FROM presentation_reviews").length, rows(env, "SELECT 1 FROM presentation_sends").length, grants(env)[0].sent_at !== null], [0, 0, true]);
  assert.ok(a);
});

test("the agency answers it is not available: no link and no email, and a person is told once; other answers say nothing", async t => {
  for (const outcome of ["no_answer", "more_info"]) {
    const env = world();
    await asked(env, t);
    await answered(env, outcome);
    assert.deepEqual([links(env).length, grants(env).length, tasks(env).length], [0, 0, 0], outcome);
  }
  const env = world(), { a } = await asked(env, t);
  await answered(env, "unavailable");
  assert.deepEqual([links(env).length, grants(env).length], [0, 0]);
  const [task, ...rest] = tasks(env);
  assert.deepEqual([rest.length, task.task_key, task.title, task.target_kind], [0, `age17:link:${matchOf(env, a).id}`, "Private link not emailed to the client", "applicant"]);
  assert.match(task.task_reason, /confirmed as not available.*Tell them yourself/);
  // The same answer again, and a later confirmation that it is available, write nothing more and send nothing by themselves.
  const c = enquiries(env)[0];
  ok(await req(env, "POST", `/admin/consultations/${c.id}/response`, { operation_id: c.response_operation_id, revision: c.revision, outcome: "unavailable",
    answered_at: iso(Date.now()), via: "phone", answered_by: "x", scope: "property", evidence_ref: "x", reason: "let" }));
  assert.deepEqual([tasks(env).length, history(env, a).filter(h => h[0] === "link_held").length], [1, 1]);
});

test("a link queued and then the home is confirmed not available: the email is taken back, the link revoked and a person is told", async t => {
  const env = world(), { a, move } = await asked(env, t);
  await answered(env);
  assert.equal(links(env)[0].status, "queued");
  move(MIN);
  ok(await req(env, "POST", `/admin/listings/${HOME}/availability`, { status: "unavailable", confirmed_at: iso(Date.now()), source: "agency", channel: "phone",
    evidence_ref: "Call note FIXTURE", scope: "property", reason: "let" }), 201);
  await tick(env);
  assert.deepEqual([links(env)[0].status, matchOf(env, a).agency_email_ref, grants(env)[0].revoked_at !== null], ["cancelled", null, true]);
  assert.match(tasks(env).find(x => x.task_key === `age17:link:${matchOf(env, a).id}`).task_reason, /taken back before it left/);
  assert.deepEqual(history(env, a).map(h => h[0]).slice(-2), ["link_queued", "link_withdrawn"]);
});

test("no photo suitable for clients: nothing is made or sent, one task asks a person, and it is not tried again by itself", async t => {
  const env = world(), { a } = await asked(env, t, { files: false });
  await answered(env);
  assert.deepEqual([links(env).length, grants(env).length], [0, 0]);
  const [task, ...rest] = tasks(env).filter(x => x.task_key.startsWith("age17:link:"));
  assert.deepEqual([rest.length, task.task_key, task.title], [0, `age17:link:${matchOf(env, a).id}`, "Private link not emailed to the client"]);
  assert.match(task.task_reason, /no photo that may be shown to clients/);
  // The same answer again (a retry) and another confirmation write nothing more.
  const c = enquiries(env)[0];
  ok(await req(env, "POST", `/admin/consultations/${c.id}/response`, { operation_id: c.response_operation_id, revision: c.revision, outcome: "available",
    answered_at: iso(Date.now()), via: "phone", answered_by: "x", scope: "property", evidence_ref: "x" }));
  assert.deepEqual([links(env).length, tasks(env).filter(x => x.task_key.startsWith("age17:link:")).length, history(env, a).filter(h => h[0] === "link_held").length], [0, 1, 1]);
});

// A statement of the second step fails (the database refuses it): the grant just made is revoked, a person is told and it is not tried again.
test("a failure after the link was made leaves no link in force: it is revoked, a person is told and nothing is tried again by itself", async t => {
  const env = world(), { a } = await asked(env, t), logged = t.mock.method(console, "error", () => {});
  const prepare = env.DB.prepare;
  env.DB.prepare = sql => { if (/INSERT INTO presentation_reviews/.test(sql)) throw new Error("fixture: no database"); return prepare.call(env.DB, sql); };
  try { await answered(env); } finally { env.DB.prepare = prepare; }
  assert.deepEqual([links(env).length, matchOf(env, a).agency_email_ref, grants(env).map(g => [g.sent_at, g.revoked_at !== null])], [0, null, [[null, true]]]);
  const [task, ...rest] = tasks(env);
  assert.deepEqual([rest.length, task.task_key, task.task_reason], [0, `age17:link:${matchOf(env, a).id}`,
    `The private link of this home could not be prepared, so nothing was emailed to the client. (Fixture home ${HOME})`]);
  const c = enquiries(env)[0];
  ok(await req(env, "POST", `/admin/consultations/${c.id}/response`, { operation_id: c.response_operation_id, revision: c.revision, outcome: "available",
    answered_at: iso(Date.now()), via: "phone", answered_by: "x", scope: "property", evidence_ref: "x" }));
  assert.deepEqual([links(env).length, grants(env).length, tasks(env).length], [0, 1, 1]);
  assert.deepEqual(logged.mock.calls.map(c => c.arguments[0]).filter(m => /^Agency/.test(String(m))), []);
});

test("a client with no address to write to, on the suppression list or who objected gets no link; a task says which", async t => {
  const { sha256 } = await import("../../server/http.js");
  for (const [label, prepare, why] of [
    ["no address", (env, a) => run(env, "UPDATE contacts SET email = NULL WHERE id = (SELECT contact_id FROM applicants WHERE id = ?)", a), /no email address/],
    ["suppressed", async (env, a) => run(env, "INSERT INTO email_suppressions (address_hash, reason, created_at) VALUES (?, 'provider', ?)",
      await sha256(row(env, "SELECT email FROM contacts WHERE id = (SELECT contact_id FROM applicants WHERE id = ?)", a).email), T0), /suppression list/],
    ["objected", (env, a) => run(env, `INSERT INTO marketing_preferences (contact_id, purpose, channel, value, source, notice_version, revision, updated_by, updated_at)
      VALUES ((SELECT contact_id FROM applicants WHERE id = ?), 'property_alerts', 'email', 'objected', 'phone', 'v1', 1, 'fixture', ?)`, a, T0), /objected/]]) {
    const env = world(), { a } = await asked(env, t);
    await prepare(env, a);
    await answered(env);
    assert.deepEqual([links(env).length, grants(env).length], [0, 0], label);
    assert.match(tasks(env).find(x => x.task_key.startsWith("age17:link:")).task_reason, why, label);
  }
});

test("a home that fails a must-have is not emailed by itself: a task asks a person", async t => {
  const env = world();
  clock(t);
  home(env); await photos(env); await agency(env);
  const a = await client(env);
  // Its details changed after the last recompute (which then failed): the stored summary still says met, the card is evaluated now.
  run(env, "UPDATE listings SET bedrooms = 1 WHERE id = ?", HOME);
  await accept(env, a);
  run(env, `INSERT INTO availability_confirmations (listing_id, operation, status, confirmed_at, source, channel, evidence_ref, recorded_by, recorded_at)
    VALUES (?, NULL, 'available', ?, 'agency', 'phone', 'Call note FIXTURE', ?, ?)`, HOME, iso(Date.now()), ADMIN, iso(Date.now()));
  await (await import("../../server/accept-agency.js")).afterConfirmation(env, HOME, ADMIN);
  assert.deepEqual([links(env).length, grants(env).length], [0, 0]);
  assert.match(tasks(env).find(x => x.task_key === `age17:link:${matchOf(env, a).id}`)?.task_reason ?? "", /does not meet the search.*Must-have not met: Bedrooms/);
});

test("undoing the Accept inside the window takes the email back and revokes the link; accepting again makes a new one", async t => {
  const env = world(), { a, move } = await asked(env, t);
  await answered(env);
  const token = links(env)[0].text.match(/presentation#([A-Za-z0-9_-]{43})$/m)[1];
  move(3 * MIN);
  await undo(env, a);
  assert.deepEqual([links(env)[0].status, matchOf(env, a).agency_email_ref, grants(env)[0].revoked_at !== null], ["cancelled", null, true]);
  assert.equal((await call(env, "POST", "/presentation/session", { body: { token } })).status, 404);
  move(20 * MIN); await tick(env);
  assert.equal(env.sent.filter(m => /presentation#/.test(m.text)).length, 0);
  assert.deepEqual(history(env, a).map(h => h[0]).slice(-2), ["link_queued", "link_withdrawn"]);
  // Accepted again: the enquiry is answered, so the link is made again from the confirmation in force.
  await accept(env, a);
  assert.equal(links(env).length, 2);
  assert.equal(links(env)[1].status, "queued");
  assert.equal(grants(env).filter(g => !g.revoked_at).length, 1);
});

test("the answer is recorded for several clients who accepted the home: one grant and one email each, and a retry adds none", async t => {
  const env = world(), { a } = await asked(env, t), b = await client(env), c = await client(env);
  await accept(env, b, HOME, OTHER); await accept(env, c, HOME, OTHER);
  await answered(env);
  assert.deepEqual([links(env).length, grants(env).length, new Set(links(env).map(m => m.recipient)).size], [3, 3, 3]);
  assert.deepEqual(rows(env, "SELECT DISTINCT approved_by FROM outbound WHERE template = 'match_presentation' ORDER BY approved_by").map(r => r.approved_by), [ADMIN, OTHER]);
  const c0 = enquiries(env)[0];
  ok(await req(env, "POST", `/admin/consultations/${c0.id}/response`, { operation_id: c0.response_operation_id, revision: c0.revision, outcome: "available",
    answered_at: iso(Date.now()), via: "phone", answered_by: "x", scope: "property", evidence_ref: "x" }));
  assert.deepEqual([links(env).length, grants(env).length], [3, 3]);
  assert.ok(a);
});

// A second active search of the same contact, with its own matches. The index that keeps one active search for each contact,
// category and operation is dropped in this test's database: two searches reaching one home is exactly what that rule is not
// relied on for here (a listing that offers both operations, a search moved between categories, data from before the index).
async function secondSearch(env, of) {
  run(env, "DROP INDEX applicants_active_category_operation");
  const b = await client(env);
  run(env, "UPDATE applicants SET contact_id = ? WHERE id = ?", row(env, "SELECT contact_id FROM applicants WHERE id = ?", of).contact_id, b);
  return b;
}
// A grant someone else (or an earlier call) made for the match, sent and in force; `by` is who made it.
const presented = (env, matchId, applicantId, { by = ADMIN, sent = true, revoked = false, expires = null } = {}) => {
  const g = Number(run(env, `INSERT INTO presentation_grants (applicant_id, token_hash, created_at, created_by, sent_at, sent_by, revoked_at, revoked_by, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, applicantId, createHash("sha256").update(`fixture-${crypto.randomUUID()}`).digest("hex"), iso(Date.now()), by,
    sent ? iso(Date.now()) : null, sent ? by : null, revoked ? iso(Date.now()) : null, revoked ? by : null, expires).lastInsertRowid);
  run(env, "INSERT INTO presentation_options (grant_id, match_id, listing_id, position) VALUES (?, ?, ?, 0)", g, matchId, HOME);
  return g;
};

test("a home a person already presented to the client gets no second link from the app; a revoked presentation does not stand in the way", async t => {
  const env = world(), { a } = await asked(env, t);
  presented(env, matchOf(env, a).id, a);
  await answered(env);
  assert.deepEqual([links(env).length, grants(env).length, tasks(env).length, matchOf(env, a).agency_email_ref], [0, 1, 0, null]);
  const env2 = world(), { a: a2 } = await asked(env2, t);
  presented(env2, matchOf(env2, a2).id, a2, { revoked: true });
  await answered(env2);
  assert.deepEqual([links(env2).length, grants(env2).length], [1, 2]);
});

test("AGE-12: a presentation past its 90 days no more stands in the way than a revoked one, by a person or by the app; one in force still does", async t => {
  for (const [by, expires, links_] of [[ADMIN, "2020-01-01T00:00:00.000Z", 1], ["automation", "2020-01-01T00:00:00.000Z", 1], [ADMIN, "2999-01-01T00:00:00.000Z", 0]]) {
    const env = world(), { a } = await asked(env, t);
    presented(env, matchOf(env, a).id, a, { by, expires });
    await answered(env);
    assert.deepEqual([links(env).length, grants(env).length], [links_, links_ + 1], `${by} ${expires}`);
  }
});

test("one contact with two searches that accepted the same home is emailed one link, not two", async t => {
  const env = world(), { a, move } = await asked(env, t), b = await secondSearch(env, a);
  await accept(env, b);
  await answered(env);
  assert.deepEqual([links(env).length, grants(env).filter(g => g.revoked_at === null).length], [1, 1]);
  move(11 * MIN); await tick(env); await tick(env); await tick(env);
  assert.equal(env.sent.filter(m => /presentation#/.test(m.text)).length, 1);
  assert.deepEqual([matchOf(env, a).client_emailed_at !== null, matchOf(env, b).agency_email_ref], [true, null]);
});

test("two links queued for one address and home by some race: the carrier takes one and the clock takes the other back", async t => {
  const env = world(), { a, move } = await asked(env, t), b = await secondSearch(env, a);
  await accept(env, b);
  await answered(env);
  const [first] = links(env), mb = matchOf(env, b), g = presented(env, mb.id, b, { by: "automation" }), ref = "f".repeat(32);
  run(env, `INSERT INTO outbound (ref, dedupe_key, template, entity_id, version, recipient, recipient_hash, subject, text, status, approved_by, approved_at,
      next_attempt_at, created_at, updated_at) SELECT ?, 'fixture-second', template, ?, version, recipient, recipient_hash, subject, text, 'queued', approved_by, approved_at,
      next_attempt_at, created_at, updated_at FROM outbound WHERE id = ?`, ref, String(b), first.id);
  run(env, "UPDATE matches SET agency_email_ref = ? WHERE id = ?", ref, mb.id);
  move(11 * MIN);
  assert.equal((await carried(env)).ref, first.ref);
  assert.equal(await claimForHermes(env, "0"), null, "the second email to the same address for the same home is not claimed");
  await tick(env); await tick(env);
  assert.deepEqual([links(env).map(m => m.status), matchOf(env, b).agency_email_ref, grants(env).find(x => x.id === g).revoked_at !== null], [["accepted", "cancelled"], null, true]);
});

test("a second link of the same home made at the same time leaves no live link but the one emailed; an Undo takes back every link of the home", async t => {
  const env = world(), { a } = await asked(env, t);
  env.AGE17_CLIENT_LINK_EMAIL_READY = "0";
  await answered(env);
  env.AGE17_CLIENT_LINK_EMAIL_READY = "1";
  await Promise.all([afterConfirmation(env, HOME, ADMIN), afterConfirmation(env, HOME, ADMIN)]);
  const [mail, ...more] = links(env), live = grants(env).filter(g => g.revoked_at === null);
  assert.deepEqual([more.length, live.length], [0, 1]);
  assert.match(mail.text, new RegExp(`presentation#`));
  assert.equal(live[0].token_hash, createHash("sha256").update(mail.text.match(/presentation#([A-Za-z0-9_-]{43})$/m)[1]).digest("hex"), "the link in force is the one emailed");
  // Another link of the match, made by the app and later than the emailed one, is revoked with it.
  presented(env, matchOf(env, a).id, a, { by: "automation" });
  await undo(env, a);
  assert.deepEqual([grants(env).filter(g => g.revoked_at === null).length, links(env)[0].status, matchOf(env, a).agency_email_ref], [0, "cancelled", null]);
});

// What the website hides beyond "published, not archived, with a photo": a public text that gives the address.
const showing = env => { home(env, HOME, { published: 1 }); seedMedia(env, { id: "W00001", listing_id: HOME }); };
const hide = env => { run(env, "INSERT INTO listing_details (listing_id, building_name_or_number) VALUES (?, 'Fixture Villa')", HOME);
  run(env, "UPDATE listings SET road_name = 'Rue Fixture', title = 'Fixture Villa on Rue Fixture' WHERE id = ?", HOME); };

test("a home that is published but that the website hides is not on the website: AGE-16 skips it and this feature asks the agency and emails the private link", async t => {
  const env = world(), move = clock(t);
  env.AGE16_ACCEPT_EMAIL_READY = "1";
  showing(env); hide(env); await photos(env); await agency(env);
  const a = await client(env);
  await accept(env, a);
  await tick(env);
  assert.deepEqual([outbound(env, "match_accepted").length, enquiries(env).length], [0, 1]);
  await answered(env);
  assert.equal(links(env).length, 1);
  move(11 * MIN); await tick(env); await tick(env);
  assert.deepEqual([env.sent.filter(m => /presentation#/.test(m.text)).length, matchOf(env, a).client_emailed_at !== null, outbound(env, "match_accepted").length], [1, true, 0]);
});

test("a home on the website that the website shows stays AGE-16's even when the agency's answer comes later; one that turns visible while its link is queued has the link taken back", async t => {
  const env = world(), move = clock(t);
  showing(env); hide(env); await photos(env); await agency(env);
  const a = await client(env);
  await accept(env, a);
  await tick(env);
  await answered(env);
  assert.equal(links(env).length, 1);
  run(env, "DELETE FROM listing_details WHERE listing_id = ?", HOME);
  run(env, "UPDATE listings SET road_name = NULL, title = ? WHERE id = ?", `Fixture home ${HOME}`, HOME);
  move(MIN); await tick(env);
  assert.deepEqual([links(env)[0].status, matchOf(env, a).agency_email_ref, grants(env)[0].revoked_at !== null], ["cancelled", null, true]);
});

test("a confirmation recorded directly, not through the enquiry, also makes the link", async t => {
  const env = world(), move = clock(t);
  home(env); await photos(env); await agency(env);
  run(env, "UPDATE app_settings SET value = value WHERE 1 = 0");
  const a = await client(env);
  await accept(env, a);
  await tick(env);
  ok(await req(env, "POST", `/admin/listings/${HOME}/availability`, { status: "available", confirmed_at: iso(Date.now()), source: "agency", channel: "email",
    evidence_ref: "Email FIXTURE", scope: "property" }), 201);
  assert.equal(links(env).length, 1);
  assert.ok(move);
});

// ---- Each switch alone, the marker, and off.
test("only the enquiry switch: the agency is asked and its answer makes no link", async t => {
  const env = world({ link: false }), { a } = await asked(env, t);
  await answered(env);
  assert.deepEqual([outbound(env, "enquiry").length, links(env).length, grants(env).length, tasks(env).length], [1, 0, 0, 0]);
  assert.equal(row(env, "SELECT 1 AS x FROM app_settings WHERE key = 'age17_link_since'"), undefined);
  assert.ok(a);
});

test("only the link switch: nothing is asked by itself; an answer a person records makes the link", async t => {
  const env = world({ enquiry: false });
  const move = clock(t);
  home(env); await photos(env); await agency(env);
  const a = await client(env);
  await accept(env, a);
  assert.deepEqual([enquiries(env).length, outbound(env, "enquiry").length, tasks(env).length, history(env, a).length], [0, 0, 0, 0]);
  assert.equal(row(env, "SELECT 1 AS x FROM app_settings WHERE key = 'age17_enquiry_since'"), undefined);
  // A person prepares, approves and sends the enquiry as before, and records the answer.
  const m = matchOf(env, a).id, ctx = (await req(env, "GET", `/admin/matches/${m}/consultation`)).data;
  const c = ok(await req(env, "POST", `/admin/matches/${m}/consultation`, { operation_id: crypto.randomUUID(), kind: "general", advertiser_id: ctx.advertisers[0].id }), 201).consultation;
  ok(await req(env, "POST", `/admin/consultations/${c.id}/manual-send`, { operation_id: crypto.randomUUID(), revision: 1, sent_at: iso(Date.now()), via: "phone",
    evidence_ref: "Call note FIXTURE" }));
  ok(await req(env, "POST", `/admin/consultations/${c.id}/response`, { operation_id: crypto.randomUUID(), revision: 1, outcome: "available", answered_at: iso(Date.now()),
    via: "phone", answered_by: "Desk", scope: "property", evidence_ref: "Call log FIXTURE" }));
  assert.equal(links(env).length, 1);
  assert.ok(move);
});

test("an Accept made before a switch was first seen on is never counted, also after switching on; the next one is", async t => {
  const move = clock(t), env = world({ enquiry: false, link: false });
  home(env); await photos(env); await agency(env);
  const before = await client(env), after = await client(env);
  await accept(env, before);
  assert.equal(rows(env, "SELECT 1 FROM app_settings WHERE key LIKE 'age17_%'").length, 0);
  Object.assign(env, { AGE17_AGENCY_ENQUIRY_READY: "1", AGE17_CLIENT_LINK_EMAIL_READY: "1" });
  move(MIN);
  await accept(env, after);
  await tick(env);
  const c = enquiries(env)[0];
  assert.deepEqual(rows(env, "SELECT applicant_id FROM consultation_matches cm JOIN matches m ON m.id = cm.match_id").map(r => r.applicant_id), [after]);
  await answered(env);
  assert.deepEqual(links(env).map(m => m.entity_id), [String(after)]);
  assert.deepEqual(rows(env, "SELECT key FROM app_settings WHERE key LIKE 'age17_%' ORDER BY key").map(r => r.key), ["age17_enquiry_since", "age17_link_since"]);
  assert.ok(c);
  // Each marker is its own: the enquiry's switch seen on first leaves the link's unwritten until it is on at an Accept.
  const half = world({ link: false });
  home(half); await agency(half);
  await accept(half, await client(half));
  assert.deepEqual(rows(half, "SELECT key FROM app_settings WHERE key LIKE 'age17_%'").map(r => r.key), ["age17_enquiry_since"]);
});

test("switched off, an Accept and its Undo run no statement of this feature and write nothing", async t => {
  const env = world({ enquiry: false, link: false }), move = clock(t);
  home(env); await photos(env); await agency(env);
  const a = await client(env);
  const seen = captured(env, /age17|agency_email_ref|match_presentation|presentation_grants/);
  const accepted = await accept(env, a);
  await undo(env, a);
  await accept(env, a);
  assert.deepEqual(seen.map(q => q.sql), []);
  assert.equal("accept_agency" in accepted.match, false);
  assert.deepEqual([enquiries(env).length, grants(env).length, links(env).length, tasks(env).length], [0, 0, 0, 0]);
  assert.equal(rows(env, "SELECT 1 FROM app_settings WHERE key LIKE 'age17_%'").length, 0);
  assert.equal(history(env, a).length, 0);
  assert.ok(move);
  // The same Accept switched on does run them: the check above is looking at the right statements.
  const on = world();
  home(on); await agency(on);
  const other = await client(on);
  const live = captured(on, /age17|agency_email_ref|match_presentation|presentation_grants/);
  await accept(on, other);
  assert.ok(live.length > 0);
});

test("switched off after the link was queued: the clock takes the email back and revokes the link; nothing is claimed meanwhile", async t => {
  const env = world(), { a, move } = await asked(env, t);
  await answered(env);
  assert.equal(links(env)[0].status, "queued");
  const token = links(env)[0].text.match(/presentation#([A-Za-z0-9_-]{43})$/m)[1];
  // The clock has its own copy of the switch, now off.
  delete env.AGE17_CLIENT_LINK_EMAIL_READY;
  move(11 * MIN);
  await tick(env);
  assert.deepEqual([links(env)[0].status, env.sent.filter(m => /presentation#/.test(m.text)).length, matchOf(env, a).agency_email_ref, grants(env)[0].revoked_at !== null],
    ["cancelled", 0, null, true]);
  assert.equal((await call(env, "POST", "/presentation/session", { body: { token } })).status, 404);
});

// The carrier takes the next email of the queue and reports what Gmail said.
async function carried(env, outcome = "sent") {
  env.HERMES_MAIL_READY = "1";
  const c = await claimForHermes(env, "0");
  assert.ok(c, "an email is claimed");
  assert.equal(await settleForHermes(env, c.ref, c.token, outcome, outcome === "sent" ? `msg-${c.ref}` : null, outcome === "sent" ? `thread-${c.ref}` : null), "ok");
  return c;
}

test("the carrier takes the link email and Gmail accepts it: the home is marked emailed to that address, and the app never sends it there again", async t => {
  const env = world(), { a, move } = await asked(env, t);
  await answered(env);
  move(11 * MIN);
  const c = await carried(env);
  assert.equal(c.recipient ?? row(env, "SELECT recipient FROM outbound WHERE template = 'match_presentation'").recipient, row(env, "SELECT email FROM contacts").email);
  await tick(env);
  assert.deepEqual([links(env)[0].status, matchOf(env, a).agency_email_ref, matchOf(env, a).client_emailed_hash], ["accepted", null, await sha256(row(env, "SELECT email FROM contacts").email)]);
  assert.equal(grants(env)[0].revoked_at, null);
});

test("Gmail refuses the email: the link is revoked, the home is not marked emailed, a person is told once and it is never tried again", async t => {
  const env = world(), { a, move } = await asked(env, t);
  await answered(env);
  move(11 * MIN);
  await carried(env, "failed");
  await tick(env); await tick(env);
  const m = matchOf(env, a);
  assert.deepEqual([links(env)[0].status, m.agency_email_ref, m.client_emailed_hash, m.client_emailed_at, grants(env)[0].revoked_at !== null], ["failed", null, null, null, true]);
  assert.deepEqual(tasks(env).map(x => [x.task_key, x.title, x.task_reason]), [[`age17:link:${m.id}`, "Private link not emailed to the client",
    `Gmail did not send the email with the private link of an accepted home. Tell the client about it yourself: Fixture home ${HOME}.`]]);
  assert.deepEqual(history(env, a).map(h => h[0]).slice(-2), ["link_queued", "link_failed"]);
  move(30 * MIN);
  assert.equal(await claimForHermes(env, "0"), null, "never tried again by itself");
});

test("nobody knows what Gmail did: the link stays, the address is kept so the app never writes to it again, and a person is asked to check", async t => {
  const env = world(), { a, move } = await asked(env, t);
  await answered(env);
  move(11 * MIN);
  await carried(env, "unknown");
  await tick(env); await tick(env);
  const m = matchOf(env, a);
  assert.deepEqual([links(env)[0].status, m.agency_email_ref, m.client_emailed_at, m.client_emailed_hash, grants(env)[0].revoked_at],
    ["unknown", null, null, await sha256(row(env, "SELECT email FROM contacts").email), null]);
  assert.deepEqual(tasks(env).map(x => [x.title, x.task_reason]), [["Private link may not have reached the client",
    `It is not known whether Gmail sent the email with the private link of an accepted home. Look for it in Gmail's Sent folder and, if it is not there, tell the client yourself: Fixture home ${HOME}.`]]);
});

test("the clock settles with its own vars and no photo store: it reads one index lookup when nothing waits", async t => {
  const env = world(), { a, move } = await asked(env, t);
  const clockVars = { DB: env.DB, EMAIL: env.EMAIL, EMAIL_SERVICE_READY: "true", AGE05_SEND_READY: "1", PRE10_PURPOSE_READY: "1", AGE17_CLIENT_LINK_EMAIL_READY: "1" };
  await answered(env);
  move(11 * MIN);
  await tick(env, clockVars);
  await tick(env, clockVars);
  assert.deepEqual([matchOf(env, a).agency_email_ref, !!matchOf(env, a).client_emailed_at], [null, true]);
  // Nothing pending: the pass reads the matches only through its index, once.
  const seen = captured(env, /agency_email_ref/);
  await tick(env, clockVars);
  const reads = seen.filter(q => /FROM matches WHERE agency_email_ref IS NOT NULL/.test(q.sql));
  assert.equal(seen.filter(q => !/FROM outbound/.test(q.sql)).length, reads.length, "no other statement of the pass (the email pass's own is the pipeline's)");
  assert.equal(reads.length, 1);
  assert.match(plan(env, reads[0]), /USING (COVERING )?INDEX matches_agency_email\b/);
});

test("the carrier's claim of a link email reads the matches only through the feature's own indexes", async t => {
  const env = world(), { move } = await asked(env, t);
  await answered(env);
  move(11 * MIN);
  const seen = captured(env, /'match_presentation'/);
  assert.ok(await carried(env), "the email is claimed");
  assert.ok(seen.length >= 2, "the candidates and the claim itself");
  for (const q of seen) {
    const reads = plan(env, q).split("\n").filter(line => /^(SCAN|SEARCH) (m|x|matches)\b/.test(line) && !/media_/.test(line)); // m is also the photos' alias
    assert.ok(reads.length > 0 && reads.every(line => /USING (COVERING )?INDEX (matches_agency_email|matches_client_emailed)\b/.test(line) || /USING INTEGER PRIMARY KEY/.test(line)), plan(env, q));
  }
});

// ---- The panel: how it learns what an Accept now does.
for (const on of [false, true]) test(`switched ${on ? "on, the matches and the review queue say what an Accept does" : "off, they say nothing of it"}`, async t => {
  clock(t);
  const env = world({ enquiry: on, link: on });
  home(env); await agency(env);
  const a = await client(env), cookie = await adminCookie();
  const queue = (await call(env, "GET", "/admin/review", { cookie })).data;
  const page = (await call(env, "GET", `/admin/applicants/${a}/matches?status=found`, { cookie })).data;
  const note = on ? { enquiry: true, link: true, minutes: 10 } : undefined;
  assert.deepEqual(queue.accept_agency, note);
  assert.deepEqual(page.matches.map(m => m.accept_agency), [note]);
});

test("everything the feature wrote on a client's record in these tests has a plain label in the panel's history", () => {
  const panel = readFileSync(new URL("../../admin/src/ApplicantDetail.jsx", import.meta.url), "utf8");
  const labelled = [...panel.matchAll(/"(match\.agency_\w+)": "[A-Z][^"]+"/g)].map(m => m[1].slice(13)).sort();
  assert.deepEqual(labelled, ["enquiry_held", "enquiry_joined", "enquiry_sent", "link_failed", "link_held", "link_queued", "link_sent", "link_unknown", "link_withdrawn"]);
});

// ---- The exact text, for the owner to read before switching on: written from the template itself, with made-up homes.
// To write it again after changing the template: AGE17_WRITE_CORREO=1 node --test tests/server/age-17-accept-agency.test.mjs
test("docs/roadmap/work/AGE-17/correo.md is what the templates write now", async () => {
  const { linkEmail } = await import("../../server/accept-agency.js");
  const shown = (subject, text) => [`Asunto: \`${subject}\``, "", "```text", text, "```"];
  const flat = card({ id: "HE-R000", title: "Example two-bedroom apartment" });
  const house = card({ id: "HE-S000", title: "Example three-bedroom house", operation: "sale", rent: null, rent_period: null, sale_price: 750000, bedrooms: 3,
    parish: "St Brelade" }, { requirements_status: "pending", checks: [check("budget", "meets", "must"), check("bedrooms", "meets", "must"),
    check("parking", "unknown", "must"), check("outdoor", "fails", "preferred")] });
  const one = linkEmail(flat, LINK), two = linkEmail(house, LINK);
  const ask = enquiryText({ listing: { id: "HE-R000", title: "Example two-bedroom apartment", location: "St Helier", operation: "rent" }, asks: true, occupants: null });
  const doc = ["# AGE-17 · Los correos", "",
    "Este archivo lo escribe la prueba `tests/server/age-17-accept-agency.test.mjs` desde las plantillas reales, con casas inventadas. Si una plantilla "
      + "cambia y este archivo no, la prueba falla. Para escribirlo de nuevo: `AGE17_WRITE_CORREO=1 node --test tests/server/age-17-accept-agency.test.mjs`.", "",
    "## 1. A la agencia, al aceptar (interruptor `AGE17_AGENCY_ENQUIRY_READY`)", "",
    "Es el texto de la consulta de disponibilidad de AGE-03, el mismo que una persona aprobaría a mano. Sale en cuanto se acepta, a la única agencia de la ficha "
      + "con correo, aprobado en nombre de quien aceptó. No nombra al cliente ni su hogar. Las aclaraciones de requisitos no se envían solas.", "",
    `Asunto: \`${enquirySubject({ id: "HE-R000", title: "Example two-bedroom apartment", location: "St Helier" })}\``, "", "```text", ask, "```", "",
    "## 2. Al cliente, cuando se confirma la disponibilidad (interruptor `AGE17_CLIENT_LINK_EMAIL_READY`)", "",
    "- Sale 10 minutos después de registrarse que la casa sigue disponible (no desde el «Accept», que puede ser de días antes), por la misma cola que el resto del correo "
      + "de la app. Deshacer el «Accept» en ese tiempo retira el correo y revoca el enlace.",
    "- Solo texto y en inglés: sin fotos (están en la página del enlace), sin notas internas, sin datos de la agencia ni de otros clientes.",
    "- Solo cuentan las coincidencias aceptadas después de encender el interruptor. Sin foto apta (AGE-10), sin correo del cliente, o si el cliente se opuso o está "
      + "en la lista de supresión, no se envía y queda una tarea en el Inbox.",
    "- El enlace del ejemplo es inventado: el real son 256 bits al azar, y solo se guarda su huella (el texto del correo en cola lleva el enlace, como todo correo).", "",
    "### Una casa, todo confirmado", "", ...shown(one.subject, one.text), "", "### Una casa con un requisito sin confirmar y una preferencia que no cumple", "",
    ...shown(two.subject, two.text), ""].join("\n");
  const file = new URL("../../docs/roadmap/work/AGE-17/correo.md", import.meta.url);
  if (process.env.AGE17_WRITE_CORREO === "1") writeFileSync(file, doc);
  assert.equal(readFileSync(file, "utf8"), doc);
});

test("AGE-19: a match the call closes before the carrier takes its enquiry: the enquiry is never claimed or sent", async t => {
  const env = world({ link: false });
  Object.assign(env, { AGE19_MATCH_STATUS_READY: "1", HERMES_MAIL_READY: "1" });
  clock(t);
  // As in production: Hermes carries the mail, its carrier asked the door just now and the clock's last tick knew it.
  for (const [key, value] of [["email_worker", { at: iso(Date.now()), ready: true, hermes: true }], ["hermes_mail_seen", { at: iso(Date.now()) }]])
    run(env, `INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, 'system')
      ON CONFLICT (key) DO UPDATE SET value = excluded.value`, key, JSON.stringify(value), T0);
  home(env);
  await agency(env);
  const a = await client(env);
  await accept(env, a);
  assert.deepEqual([enquiries(env).map(c => c.status), outbound(env, "enquiry").map(o => o.status)], [["queued"], ["queued"]]);
  ok(await req(env, "PUT", `/admin/matches/${matchOf(env, a).id}/call`, { status: "not_interested", from: null, reason: "price" }));
  assert.equal(await claimForHermes(env, "0"), null, "the carrier is given nothing");
  await tick(env);
  // The clock takes the email back and the enquiry returns to manual sending.
  assert.deepEqual([enquiries(env).map(c => c.status), outbound(env, "enquiry").map(o => o.status), env.sent.length],
    [["manual_pending"], ["cancelled"], 0]);
});
