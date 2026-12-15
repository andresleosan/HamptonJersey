// AGE-19: where an accepted match stands after the team calls the agency, the agency's contact on its card, and the deal
// it ends in. Not interested and not available close the match (a rejection); a deal agreed cannot be undone while its
// sale or tenancy stands. Nothing is sent. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, seedListing, seedMedia, call, adminCookie, captured, T0 } from "./helpers.mjs";
import { recomputeForApplicant } from "../../server/match-store.js";

const ADMIN = "admin@example.test", OTHER = "colleague@example.test", MIN = 60e3;
const run = (env, sql, ...a) => env.DB.raw.prepare(sql).run(...a);
const rows = (env, sql, ...a) => env.DB.raw.prepare(sql).all(...a).map(r => ({ ...r }));
const row = (env, sql, ...a) => rows(env, sql, ...a)[0];
const ON = { AGE19_MATCH_STATUS_READY: "1", EST14_JOURNEY_READY: "1", EST15_UNAVAILABILITY_READY: "1", EST16_AVAILABILITY_READY: "1",
  ADM06_TENANCY_ORIGIN_READY: "1" };

function world(flags = ON, skip = []) {
  const env = Object.assign(makeEnv({ skip }), flags);
  run(env, "INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('email', ?, ?, ?)",
    JSON.stringify({ enabled: true, summary: false, recipients: [], revision: 1, approved_by: ADMIN, approved_at: T0 }), T0, ADMIN);
  return env;
}
let photos = 0, people = 0;
// A home for sale at £900,000, on the website: published with a public photo.
function home(env, id, over = {}) {
  seedListing(env, { id, title: `Fixture home ${id}`, matchable: 1, parish: "St Saviour", bedrooms: 3, bathrooms: 2, sale_price: 900000, ...over });
  seedMedia(env, { id: `P${String(++photos).padStart(5, "0")}`, listing_id: id });
  return id;
}
// A client buying up to £1M; every home seeded so far is proposed to them. → search id
async function client(env, over = {}) {
  const c = Number(run(env, "INSERT INTO contacts (name, email, phone, last_activity_at, created_at, updated_at) VALUES ('Test Client', ?, ?, ?, ?, ?)",
    `age19-${++people}@example.test`, `+4477009${String(people).padStart(5, "0")}`, T0, T0, T0).lastInsertRowid);
  const a = { contact_id: c, operation: "buy", stage: "searching", source: "phone", budget_max: 1000000, pets: '[{"kind":"none"}]',
    requirement_priorities: JSON.stringify({ version: 1, values: { budget: "must" }, unknown: [] }), created_at: T0, updated_at: T0, ...over };
  const cols = Object.keys(a);
  const id = Number(run(env, `INSERT INTO applicants (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...Object.values(a)).lastInsertRowid);
  await recomputeForApplicant(env, id, "system");
  return id;
}
const req = async (env, method, path, body, email = ADMIN) => call(env, method, path, { body, cookie: await adminCookie(email) });
const matchOf = (env, a, listing) => row(env, "SELECT * FROM matches WHERE applicant_id = ? AND listing_id = ?", a, listing);
const review = (env, a, listing, body) => req(env, "PUT", `/admin/matches/${matchOf(env, a, listing).id}`, body);
async function accept(env, a, listing) {
  const r = await review(env, a, listing, { status: "shortlisted", from: "found" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
}
const setCall = (env, a, listing, body, email) => req(env, "PUT", `/admin/matches/${matchOf(env, a, listing).id}/call`, body, email);
const cards = async (env, a, status = "shortlisted") => (await req(env, "GET", `/admin/applicants/${a}/matches?status=${status}`)).data.matches;
const history = (env, a, type) => rows(env, "SELECT actor, data FROM events WHERE entity_type = 'applicant' AND entity_id = ? AND type = ? ORDER BY id",
  String(a), type).map(e => ({ actor: e.actor, ...JSON.parse(e.data) }));
// An advertiser in the directory (AGE-04) for these homes.
const advertiser = (env, name, listing_ids, contacts, over = {}) => Number(run(env, `INSERT INTO advertisers (name, kind, details, activity_on,
    created_at, updated_at, updated_by${over.suppressed_at ? ", suppressed_at" : ""}) VALUES (?, 'agency', ?, '2026-10-07', ?, ?, ?${over.suppressed_at ? ", ?" : ""})`,
  name, JSON.stringify({ contacts, channels: [], source_ids: [], listing_ids, commission: "", photo_permission: "" }), T0, T0, ADMIN,
  ...(over.suppressed_at ? [over.suppressed_at] : [])).lastInsertRowid);

test("off, or on before 0135: no route, the same cards and not one query more", async t => {
  const outputs = [];
  for (const [flags, skip] of [[{ ...ON, AGE19_MATCH_STATUS_READY: undefined }, []], [{ ...ON, AGE19_MATCH_STATUS_READY: "0" }, []],
    [ON, [135]]]) {
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-08T09:00:00.000Z") });
    photos = 0; people = 0;
    const env = world(flags, skip), id = home(env, "HE-S001"), a = await client(env);
    advertiser(env, "Fixture Agency", [id], [{ name: "Office", email: "office@agency.example", phones: [{ label: "Office", number: "01534 000000" }] }]);
    await accept(env, a, id);
    assert.equal((await setCall(env, a, id, { status: "awaiting_viewing", from: null })).status, 404);
    const seen = captured(env, /./);
    const list = await cards(env, a);
    assert.equal("call" in list[0], false);
    assert.equal("contacts" in list[0], false);
    outputs.push({ list, sql: seen.map(s => s.sql).filter(s => !/sqlite_master/.test(s)) });
  }
  assert.deepEqual(outputs[1].list, outputs[0].list);
  assert.deepEqual(outputs[1].sql, outputs[0].sql, "switched off: not one query more");
  assert.deepEqual(outputs[2].list, outputs[0].list, "on before the migration: as off");
  assert.match(readFileSync(new URL("../../wrangler.toml", import.meta.url), "utf8"), /^AGE19_MATCH_STATUS_READY = "1"$/m);
});

test("an accepted match starts at Need to contact the agency, with its advertisers' email and phones (never a suppressed one)", async () => {
  const env = world(), id = home(env, "HE-S001"), other = home(env, "HE-S002"), a = await client(env);
  advertiser(env, "Fixture Agency", [id, other], [{ name: "Office", email: "office@agency.example", phones: [{ label: "Office", number: "01534 000000" }] },
    { name: "Nobody", email: "", phones: [] }]);
  advertiser(env, "Removed Agency", [id], [{ name: "Gone", email: "gone@agency.example", phones: [] }], { suppressed_at: T0 });
  // A home the directory reaches through one of its sources (research_sources), as the enquiries do.
  run(env, "INSERT INTO research_sources (source_id, property_id) VALUES ('SRC-1', ?)", other);
  run(env, `INSERT INTO advertisers (name, kind, details, activity_on, created_at, updated_at, updated_by) VALUES ('Owner Direct', 'individual', ?,
    '2026-10-07', ?, ?, ?)`, JSON.stringify({ contacts: [{ name: "Owner", email: null, phones: [{ label: "Mobile", number: "07700 900000" }] }],
    channels: [], source_ids: ["SRC-1"], listing_ids: [], commission: "", photo_permission: "" }), T0, T0, ADMIN);
  assert.ok((await cards(env, a, "found")).every(c => !("call" in c)), "a proposed match has no call status yet");
  await accept(env, a, id);
  await accept(env, a, other);
  const byId = Object.fromEntries((await cards(env, a)).map(c => [c.listing.id, c]));
  assert.deepEqual(byId[id].call, { status: "contact_agency", reason: null, changed_at: null, changed_by: null });
  assert.deepEqual(byId[id].contacts, [{ id: byId[id].contacts[0].id, name: "Fixture Agency", kind: "agency",
    contacts: [{ name: "Office", email: "office@agency.example", phones: [{ label: "Office", number: "01534 000000" }] }] }]);
  assert.deepEqual(byId[other].contacts.map(c => c.name), ["Fixture Agency", "Owner Direct"]);
  assert.deepEqual(byId[other].contacts[1].contacts, [{ name: "Owner", email: null, phones: [{ label: "Mobile", number: "07700 900000" }] }]);
});

test("the two open states switch both ways with who and when; a stale card, a match not accepted or a closed search is refused", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-08T09:00:00.000Z") });
  const env = world(), id = home(env, "HE-S001"), a = await client(env);
  assert.equal((await setCall(env, a, id, { status: "awaiting_viewing", from: null })).status, 409, "a proposed match is accepted first");
  await accept(env, a, id);
  const revision = () => row(env, "SELECT matches_revision r FROM applicants WHERE id = ?", a).r, before = revision();
  assert.equal((await setCall(env, a, id, { status: "awaiting_viewing", from: null })).status, 200);
  t.mock.timers.tick(MIN);
  assert.equal((await setCall(env, a, id, { status: "contact_agency", from: null })).status, 409, "the card was stale");
  assert.equal((await setCall(env, a, id, { status: "contact_agency", from: "awaiting_viewing" }, OTHER)).status, 200);
  const m = matchOf(env, a, id);
  assert.deepEqual([m.status, m.call_status, m.call_reason, m.call_changed_by, m.call_changed_at], ["shortlisted", "contact_agency", null, OTHER,
    "2026-10-08T09:01:00.000Z"]);
  assert.deepEqual(history(env, a, "match.call_status_changed").map(e => [e.actor, e.from, e.to]),
    [[ADMIN, "contact_agency", "awaiting_viewing"], [OTHER, "awaiting_viewing", "contact_agency"]]);
  assert.equal(revision(), before, "an open state leaves the search's matches as they were: a colleague's Review is not stale");
  assert.equal((await setCall(env, a, id, { status: "deal_agreed", from: "contact_agency" })).status, 400, "a deal is recorded with its form");
  assert.equal((await setCall(env, a, id, { status: "contact_agency", from: "contact_agency" })).status, 200, "the same state again is a no-op");
  assert.equal(history(env, a, "match.call_status_changed").length, 2);
  run(env, "UPDATE applicants SET archived_at = ? WHERE id = ?", T0, a);
  assert.equal((await setCall(env, a, id, { status: "awaiting_viewing", from: "contact_agency" })).status, 409);
});

test("Not interested closes the match as a rejection with its reason and records the client's no in EST-14; other needs a note", async () => {
  const env = world(), id = home(env, "HE-S001"), a = await client(env);
  await accept(env, a, id);
  assert.equal((await setCall(env, a, id, { status: "not_interested", from: null })).status, 400, "a reason is needed");
  assert.equal((await setCall(env, a, id, { status: "not_interested", from: null, reason: "let" })).status, 400, "the match reasons only");
  assert.equal((await setCall(env, a, id, { status: "not_interested", from: null, reason: "other" })).status, 400, "other needs a note");
  const r = await setCall(env, a, id, { status: "not_interested", from: null, reason: "other", note: "Wants a garden" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data, { match_id: matchOf(env, a, id).id, status: "rejected", call: "not_interested" });
  const m = matchOf(env, a, id);
  assert.deepEqual([m.status, m.reject_reason, m.reviewed_by, m.call_status, m.call_reason], ["rejected", "other", ADMIN, "not_interested", "other"]);
  assert.deepEqual(rows(env, "SELECT action, reason_code, note, created_by FROM match_journey_steps WHERE match_id = ?", m.id),
    [{ action: "not_interested", reason_code: "other", note: "Wants a garden", created_by: ADMIN }]);
  assert.deepEqual(history(env, a, "match.reviewed").at(-1), { actor: ADMIN, listing_id: id, from: "shortlisted", to: "rejected", reason: "other",
    via: "call", search_version: history(env, a, "match.reviewed").at(-1).search_version, listing_version: history(env, a, "match.reviewed").at(-1).listing_version });
  assert.equal(JSON.stringify(history(env, a, "match.interest_changed")).includes("garden"), false, "the note stays in the step");
  const [card] = await cards(env, a, "rejected");
  assert.deepEqual([card.call.status, card.call.reason, card.journey?.interest], ["not_interested", "other", "not_interested"]);
  assert.equal((await setCall(env, a, id, { status: "contact_agency", from: "not_interested" })).status, 409, "a closed match is reopened with Review again");
});

test("Property not available anymore closes it, confirms by phone that the house is gone, and other searches stop proposing it", async () => {
  const env = world(), id = home(env, "HE-S001"), a = await client(env), b = await client(env);
  assert.ok(matchOf(env, b, id), "the other search is proposed the home");
  await accept(env, a, id);
  assert.equal((await setCall(env, a, id, { status: "not_available", from: null, reason: "price" })).status, 400);
  assert.equal((await setCall(env, a, id, { status: "not_available", from: null, reason: "under_offer" })).status, 200);
  const m = matchOf(env, a, id);
  assert.deepEqual([m.status, m.reject_reason, m.call_status, m.call_reason], ["rejected", "other", "not_available", "under_offer"]);
  const c = row(env, "SELECT status, source, channel, reason, recorded_by, evidence_ref, operation FROM availability_confirmations WHERE listing_id = ?", id);
  assert.deepEqual(c, { status: "unavailable", source: "agency", channel: "phone", reason: "under_offer", recorded_by: ADMIN,
    evidence_ref: `Phone call to the advertiser (match ${m.id})`, operation: "sale" });
  assert.equal(matchOf(env, b, id), undefined, "the other search's proposal of it is gone");
  assert.deepEqual(rows(env, "SELECT * FROM match_journey_steps"), [], "not the client's no");
});

test("closing a match takes back AGE-16's email that has not gone, as Undo does", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-08T09:00:00.000Z") });
  const env = world({ ...ON, AGE16_ACCEPT_EMAIL_READY: "1", HERMES_MAIL_READY: "1", PRE10_PURPOSE_READY: "1" }), id = home(env, "HE-S001"), a = await client(env);
  await accept(env, a, id);
  const queued = () => rows(env, "SELECT status FROM outbound WHERE template = 'match_accepted'").map(o => o.status);
  assert.deepEqual(queued(), ["queued"]);
  t.mock.timers.tick(3 * MIN);
  assert.equal((await setCall(env, a, id, { status: "not_interested", from: null, reason: "price" })).status, 200);
  assert.deepEqual(queued(), ["cancelled"]);
});

test("Review again reopens a closed match from the start; a deal agreed is not undone while its sale stands", async () => {
  const env = world(), id = home(env, "HE-S001"), a = await client(env);
  await accept(env, a, id);
  assert.equal((await setCall(env, a, id, { status: "not_interested", from: null, reason: "area" })).status, 200);
  assert.equal((await review(env, a, id, { status: "found", from: "rejected" })).status, 200);
  assert.deepEqual([matchOf(env, a, id).call_status, matchOf(env, a, id).call_changed_by], [null, null], "the trigger cleared it");
  await accept(env, a, id);
  assert.equal((await cards(env, a))[0].call.status, "contact_agency");
  // A deal stands: its sale is in progress.
  const m = matchOf(env, a, id);
  const offer = Number(run(env, `INSERT INTO offers (listing_id, applicant_id, amount, status, created_at, created_by, updated_at, updated_by)
    VALUES (?, ?, 880000, 'accepted', ?, ?, ?, ?)`, id, a, T0, ADMIN, T0, ADMIN).lastInsertRowid);
  const sale = Number(run(env, `INSERT INTO sales (listing_id, applicant_id, offer_id, price, created_at, created_by, updated_at, updated_by)
    VALUES (?, ?, ?, 880000, ?, ?, ?, ?)`, id, a, offer, T0, ADMIN, T0, ADMIN).lastInsertRowid);
  run(env, "UPDATE matches SET call_status = 'deal_agreed' WHERE id = ?", m.id);
  const undo = await review(env, a, id, { status: "found", from: "shortlisted" });
  assert.deepEqual([undo.status, undo.data.error], [409, "This match has a deal agreed. If it fell through, record that in Sales or end the tenancy in Rentals first."]);
  assert.equal((await setCall(env, a, id, { status: "contact_agency", from: "deal_agreed" })).status, 409);
  // The sale fell through: the match may go back.
  run(env, "UPDATE sales SET status = 'fallen_through', fell_through_reason = 'buyer_withdrew', closed_at = ? WHERE id = ?", T0, sale);
  assert.equal((await review(env, a, id, { status: "found", from: "shortlisted" })).status, 200);
});

// ---- Deal agreed: a sale -------------------------------------------------------------------------------------------------
const deal = (env, a, listing, body) => req(env, "POST", `/admin/matches/${matchOf(env, a, listing).id}/deal`, body);

test("a sale: the offer at the agreed price accepted as Sales does, its fees, the listing under offer, the buyer at Agreed", async () => {
  const env = world(), id = home(env, "HE-S001"), a = await client(env);
  await accept(env, a, id);
  assert.equal((await setCall(env, a, id, { status: "awaiting_viewing", from: null })).status, 200);
  const r = await deal(env, a, id, { from: "awaiting_viewing", price: "880000", fee: 15000, shared_agency: "Fixture Agency", shared_fee: 5000 });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const offer = row(env, "SELECT * FROM offers WHERE applicant_id = ?", a), sale = row(env, "SELECT * FROM sales WHERE applicant_id = ?", a);
  assert.deepEqual([offer.amount, offer.status, offer.listing_id], [880000, "accepted", id]);
  assert.deepEqual([sale.id, sale.offer_id, sale.price, sale.fee, sale.shared_agency, sale.shared_fee, sale.status],
    [r.data.sale_id, offer.id, 880000, 15000, "Fixture Agency", 5000, "in_progress"]);
  assert.equal(row(env, "SELECT COUNT(*) n FROM sale_milestones WHERE sale_id = ?", sale.id).n, 9);
  assert.equal(row(env, "SELECT availability FROM listings WHERE id = ?", id).availability, "under_offer");
  assert.equal(row(env, "SELECT stage FROM applicants WHERE id = ?", a).stage, "agreed");
  const m = matchOf(env, a, id);
  assert.deepEqual([m.status, m.call_status, m.call_changed_by], ["shortlisted", "deal_agreed", ADMIN]);
  assert.deepEqual(history(env, a, "match.call_status_changed").at(-1), { actor: ADMIN, listing_id: id, match_id: m.id, from: "awaiting_viewing",
    to: "deal_agreed", reason: null, offer_id: offer.id });
  const [card] = await cards(env, a);
  assert.deepEqual([card.call.status, card.journey.stage], ["deal_agreed", "agreed"]);
  assert.equal((await deal(env, a, id, { from: "deal_agreed", price: 1 })).status, 409, "one deal per match");
});

test("a sale is written only whole: a missing price, a share above the fee, a stale card or a sale in progress writes nothing", async () => {
  const env = world(), id = home(env, "HE-S001"), other = home(env, "HE-S002"), a = await client(env), b = await client(env);
  await accept(env, a, id);
  const none = () => [row(env, "SELECT COUNT(*) n FROM offers").n, row(env, "SELECT COUNT(*) n FROM sales").n, matchOf(env, a, id).call_status];
  let r = await deal(env, a, id, { from: null, fee: 100 });
  assert.deepEqual([r.status, Object.keys(r.data.fields)], [400, ["price"]]);
  r = await deal(env, a, id, { from: null, price: 880000, fee: 1000, shared_fee: 2000 });
  assert.deepEqual([r.status, Object.keys(r.data.fields)], [400, ["shared_fee"]]);
  assert.equal((await deal(env, a, id, { from: "awaiting_viewing", price: 880000 })).status, 409);
  assert.deepEqual(none(), [0, 0, null]);
  // Another buyer's sale of the same home is in progress.
  await accept(env, b, id);
  assert.equal((await deal(env, b, id, { from: null, price: 870000 })).status, 201);
  r = await deal(env, a, id, { from: null, price: 880000 });
  assert.deepEqual([r.status, r.data.error], [409, "This listing already has a sale in progress"]);
  assert.equal(row(env, "SELECT COUNT(*) n FROM offers WHERE applicant_id = ?", a).n, 0);
  assert.equal(matchOf(env, a, id).call_status, null);
  // A home withdrawn after it was accepted is not dealt.
  await accept(env, a, other);
  run(env, "UPDATE listings SET availability = 'withdrawn' WHERE id = ?", other);
  r = await deal(env, a, other, { from: null, price: 1 });
  assert.deepEqual([r.status, r.data.error], [400, "This listing is not for sale"]);
  assert.equal(row(env, "SELECT COUNT(*) n FROM offers WHERE listing_id = ?", other).n, 0);
});

// ---- Deal agreed: a let --------------------------------------------------------------------------------------------------
const letHome = (env, id) => home(env, id, { operation: "rent", availability: "to_let", sale_price: null, rent: 2000, rent_period: "month" });
const renter = (env, over = {}) => client(env, { operation: "rent", budget_max: 2500, ...over });
const TENANCY = { tenant_name: "Test Tenant", kind: "fixed", regime: "2025", start_on: "2026-11-01", end_on: "2027-10-31", rent: 2000,
  due_day: 1, deposit: 2000 };
// The managed property, added in Rentals first as the panel does: its landlord, then the property.
async function managed(env, service = "full") {
  const { data: { landlord } } = await req(env, "POST", "/admin/landlords", { name: "Test Landlord", email: "landlord@example.test" });
  const r = await req(env, "POST", "/admin/rentals", { landlord_id: landlord.id, address: "1 Fixture Road", parish: "St Saviour", service,
    fee_percent: service === "full" ? 10 : null, has_gas: null });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.rental.id;
}

test("a let: the tenancy from the match on a managed property, the listing Let agreed, the search at Agreed", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-08T09:00:00.000Z") });
  const env = world(), id = letHome(env, "HE-L001"), a = await renter(env), b = await renter(env);
  assert.ok(matchOf(env, b, id), "another search is proposed the home too");
  await accept(env, a, id);
  const rid = await managed(env);
  const r = await deal(env, a, id, { from: null, rental_id: rid, tenancy: TENANCY });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const tenancy = row(env, "SELECT * FROM tenancies WHERE id = ?", r.data.tenancy_id);
  assert.deepEqual([r.data.rental_id, tenancy.rental_id, tenancy.tenant_name, tenancy.rent, tenancy.deposit, tenancy.start_on, tenancy.ended_on],
    [rid, rid, "Test Tenant", 2000, 2000, "2026-11-01", null]);
  assert.deepEqual(row(env, "SELECT rental_id, listing_id, applicant_id, created_by FROM tenancy_origins WHERE tenancy_id = ?", tenancy.id),
    { rental_id: rid, listing_id: id, applicant_id: a, created_by: ADMIN });
  assert.equal(row(env, "SELECT availability FROM listings WHERE id = ?", id).availability, "let_agreed");
  assert.equal(row(env, "SELECT stage FROM applicants WHERE id = ?", a).stage, "agreed");
  assert.equal(matchOf(env, b, id), undefined, "a home Let agreed is no longer proposed to others");
  const [card] = await cards(env, a);
  assert.deepEqual([card.call.status, card.journey.stage], ["deal_agreed", "agreed"]);
  assert.equal((await review(env, a, id, { status: "found", from: "shortlisted" })).status, 409, "Undo is refused while the tenancy runs");
});

test("a let adds nothing with a field missing, answers as New tenancy does, and never lets a home twice", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-08T09:00:00.000Z") });
  const env = world(), id = letHome(env, "HE-L001"), a = await renter(env), b = await renter(env);
  await accept(env, a, id);
  await accept(env, b, id);
  const rid = await managed(env), other = await managed(env, "let_only");
  const counts = () => ["tenancies", "tenancy_origins"].map(n => row(env, `SELECT COUNT(*) n FROM ${n}`).n);
  let r = await deal(env, a, id, { from: null, tenancy: TENANCY });
  assert.deepEqual([r.status, Object.keys(r.data.fields)], [400, ["rental_id"]]);
  r = await deal(env, a, id, { from: null, rental_id: rid, tenancy: { ...TENANCY, rent: null, end_on: null } });
  assert.equal(r.status, 400);
  assert.deepEqual(Object.keys(r.data.fields).sort(), ["end_on", "rent"], "New tenancy's own field names");
  // Full management from before this month asks from when Hampton collects (P22), as New tenancy does.
  r = await deal(env, a, id, { from: null, rental_id: rid, tenancy: { ...TENANCY, start_on: "2026-01-01", end_on: "2026-12-31" } });
  assert.deepEqual([r.status, Object.keys(r.data.fields)], [400, ["collect_from"]]);
  assert.deepEqual(counts(), [0, 0], "nothing added");
  assert.equal((await deal(env, a, id, { from: null, rental_id: rid, tenancy: TENANCY })).status, 201);
  // The other search accepted the same home: its tenancy is refused while A's runs.
  r = await deal(env, b, id, { from: null, rental_id: other, tenancy: TENANCY });
  assert.deepEqual([r.status, r.data.error], [409, "This home is already let: its tenancy was recorded from another search."]);
  assert.deepEqual(counts(), [1, 1]);
  assert.equal(matchOf(env, b, id).call_status, null);
});

test("Property not available anymore needs EST-15 and EST-16 on: the reason is kept and the other searches stop", async () => {
  const env = world({ ...ON, EST15_UNAVAILABILITY_READY: "0" }), id = home(env, "HE-S001"), a = await client(env);
  await accept(env, a, id);
  const r = await setCall(env, a, id, { status: "not_available", from: null, reason: "sold" });
  assert.deepEqual([r.status, r.data.error], [409, "Confirmed unavailability is switched off. Record it on the listing."]);
  assert.equal(matchOf(env, a, id).status, "shortlisted");
});
