// AGE-20: Clients › Shortlisted, the accepted matches of every active search in two groups, by where each stands after
// the call (AGE-19), the one accepted longest ago first, a page at a time, each with its search and its advertisers'
// contacts. Read only: nothing is written or sent. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { makeEnv, seedListing, seedMedia, call, adminCookie, T0 } from "./helpers.mjs";
import { recomputeForApplicant } from "../../server/match-store.js";

const ADMIN = "admin@example.test";
const run = (env, sql, ...a) => env.DB.raw.prepare(sql).run(...a);
const row = (env, sql, ...a) => ({ ...env.DB.raw.prepare(sql).get(...a) });
const ON = { AGE19_MATCH_STATUS_READY: "1", EST14_JOURNEY_READY: "1", EST15_UNAVAILABILITY_READY: "1", EST16_AVAILABILITY_READY: "1",
  ADM06_TENANCY_ORIGIN_READY: "1" };

const world = (flags = ON, skip = []) => Object.assign(makeEnv({ skip }), flags);
let photos = 0, people = 0;
// A home for sale at £900,000, on the website.
function home(env, id) {
  seedListing(env, { id, title: `Fixture home ${id}`, matchable: 1, parish: "St Saviour", bedrooms: 3, bathrooms: 2, sale_price: 900000 });
  seedMedia(env, { id: `P${String(++photos).padStart(5, "0")}`, listing_id: id });
  return id;
}
// A client buying up to £1M; every home seeded so far is proposed to them. → search id
async function client(env, name, over = {}) {
  const c = Number(run(env, "INSERT INTO contacts (name, email, phone, last_activity_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    name, `age20-${++people}@example.test`, `+4477009${String(people).padStart(5, "0")}`, T0, T0, T0).lastInsertRowid);
  const a = { contact_id: c, operation: "buy", stage: "searching", source: "phone", budget_max: 1000000, pets: '[{"kind":"none"}]',
    requirement_priorities: JSON.stringify({ version: 1, values: { budget: "must" }, unknown: [] }), move_in_date: "2027-01-15",
    created_at: T0, updated_at: T0, ...over };
  const cols = Object.keys(a);
  const id = Number(run(env, `INSERT INTO applicants (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...Object.values(a)).lastInsertRowid);
  await recomputeForApplicant(env, id, "system");
  return id;
}
const req = async (env, method, path, body) => call(env, method, path, { body, cookie: await adminCookie(ADMIN) });
const matchOf = (env, a, listing) => row(env, "SELECT * FROM matches WHERE applicant_id = ? AND listing_id = ?", a, listing);
// Accepts the match as a person does, then dates that acceptance (at), so the order can be checked. → match id
async function accept(env, a, listing, at) {
  const m = matchOf(env, a, listing), r = await req(env, "PUT", `/admin/matches/${m.id}`, { status: "shortlisted", from: "found" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  if (at) run(env, "UPDATE matches SET reviewed_at = ? WHERE id = ?", at, m.id);
  return m.id;
}
const page = (env, query) => req(env, "GET", `/admin/shortlisted${query}`);
const ids = list => list.map(m => m.id);
const at = minutes => new Date(Date.parse(T0) + minutes * 60e3).toISOString();

test("switched off, or on before 0135: there is no page", async () => {
  for (const [flags, skip] of [[{ ...ON, AGE19_MATCH_STATUS_READY: "0" }, []], [ON, [135]]]) {
    const env = world(flags, skip), id = home(env, "HE-S001"), a = await client(env, "Client One");
    await accept(env, a, id);
    assert.equal((await page(env, "?status=contact_agency")).status, 404);
  }
});

test("only the accepted matches of active searches, each in its group, the one accepted longest ago first", async () => {
  const env = world(), h1 = home(env, "HE-S001"), h2 = home(env, "HE-S002"), h3 = home(env, "HE-S003");
  const one = await client(env, "Client One"), two = await client(env, "Client Two"), paused = await client(env, "Client Paused");
  const later = await accept(env, one, h1, at(30)), first = await accept(env, two, h1, at(10)), viewing = await accept(env, two, h2, at(20));
  await accept(env, paused, h1, at(5));
  run(env, "UPDATE applicants SET archived_at = ? WHERE id = ?", T0, paused); // an archived search: not on the page
  // Found (not accepted) and rejected matches are not on the page either.
  const rejected = matchOf(env, one, h3);
  assert.equal((await req(env, "PUT", `/admin/matches/${rejected.id}`, { status: "rejected", from: "found", reject_reason: "price" })).status, 200);
  // Where the call left one of them (AGE-19's own route).
  assert.equal((await req(env, "PUT", `/admin/matches/${viewing}/call`, { status: "awaiting_viewing", from: null })).status, 200);

  const contact = await page(env, "?status=contact_agency"), wait = await page(env, "?status=awaiting_viewing");
  assert.equal(contact.status, 200, JSON.stringify(contact.data));
  assert.deepEqual(ids(contact.data.matches), [first, later], "oldest accepted first");
  assert.deepEqual(ids(wait.data.matches), [viewing]);
  assert.deepEqual(contact.data.counts, { contact_agency: 2, awaiting_viewing: 1 });
  assert.equal(contact.data.next, null);
  const m = contact.data.matches[0];
  assert.equal(m.status, "shortlisted");
  assert.equal(m.listing.id, h1);
  assert.equal(m.call.status, "contact_agency");
  assert.deepEqual(m.applicant, { id: two, name: "Client Two", move_in_date: "2027-01-15", ...row(env, `SELECT c.email, c.phone,
    a.matches_revision FROM applicants a JOIN contacts c ON c.id = a.contact_id WHERE a.id = ?`, two) });
  assert.ok(Array.isArray(m.contacts), "the advertisers' contacts, as on the applicant's card");
  assert.equal(wait.data.matches[0].call.status, "awaiting_viewing");
});

test("a page at a time: 25 rows and a cursor, none repeated or skipped, and a deal agreed is no longer on it", async () => {
  const env = world(), homes = Array.from({ length: 27 }, (_, i) => home(env, `HE-S${String(i + 1).padStart(3, "0")}`));
  const a = await client(env, "Client One"), accepted = [];
  for (const [i, id] of homes.entries()) accepted.push(await accept(env, a, id, at(i % 2 ? 50 - i : i))); // not in id order
  // A deal agreed is the end of the process: it leaves both groups.
  run(env, "UPDATE matches SET call_status = 'deal_agreed' WHERE id = ?", accepted[3]);
  const want = accepted.filter(id => id !== accepted[3])
    .sort((x, y) => row(env, "SELECT reviewed_at FROM matches WHERE id = ?", x).reviewed_at.localeCompare(row(env, "SELECT reviewed_at FROM matches WHERE id = ?", y).reviewed_at) || x - y);
  const one = await page(env, "?status=contact_agency");
  assert.equal(one.data.matches.length, 25);
  assert.equal(typeof one.data.next, "string");
  const two = await page(env, `?status=contact_agency&after=${encodeURIComponent(one.data.next)}`);
  assert.equal(two.status, 200, JSON.stringify(two.data));
  assert.equal(two.data.next, null);
  assert.deepEqual([...ids(one.data.matches), ...ids(two.data.matches)], want);
  assert.deepEqual(one.data.counts, { contact_agency: 26, awaiting_viewing: 0 });
});

test("what may be asked: a known group, a well-formed cursor and nothing else; and only with a session", async () => {
  const env = world();
  for (const q of ["", "?status=deal_agreed", "?status=contact_agency&status=awaiting_viewing", "?status=contact_agency&only=x",
    "?status=contact_agency&after=12", "?status=contact_agency&after=x_1", "?status=contact_agency&after=2026-10-07T10:00:00.000Z_1&after=2026-10-07T10:00:00.000Z_2"])
    assert.equal((await page(env, q)).status, 400, q);
  assert.equal((await call(env, "GET", "/admin/shortlisted?status=contact_agency")).status, 401);
});

test("AGE-18: each accepted home says whether it is Hampton's own, so one with no contact can say why", async () => {
  const env = world(), site = home(env, "HE-S001");
  const listing = (id, over) => seedListing(env, { id, title: `Fixture home ${id}`, matchable: 1, parish: "St Saviour", bedrooms: 3,
    bathrooms: 2, sale_price: 900000, published: 0, ...over });
  listing("HE-S002"); seedMedia(env, { id: "PX0001", listing_id: "HE-S002", origin: "external", public: 0, provider: "Some Agency" });
  listing("HE-S003"); seedMedia(env, { id: "PX0002", listing_id: "HE-S003" }); // Hampton's own photo, not on the website
  const a = await client(env, "Client One");
  for (const h of [site, "HE-S002", "HE-S003"]) await accept(env, a, h);
  const { data } = await page(env, "?status=contact_agency"), by = new Map(data.matches.map(m => [m.listing.id, m]));
  assert.deepEqual([...by.keys()].sort(), ["HE-S001", "HE-S002", "HE-S003"]);
  assert.equal(by.get("HE-S001").own, true); assert.equal(by.get("HE-S003").own, true); assert.equal(by.get("HE-S002").own, false);
  for (const m of data.matches) assert.deepEqual(m.contacts, []);
});

test("AGE-21: a Hampton home's owner, kept in the directory as OFE-02 keeps the seller, is on its row with their type", async () => {
  const env = world(), site = home(env, "HE-S001"), a = await client(env, "Client One");
  const owner = { name: "Owner", email: "owner@example.test", phones: [{ label: "Mobile", number: "07700 900000" }] };
  const r = await req(env, "POST", "/admin/advertisers", { name: "Fixture Owner", kind: "individual", channels: [], source_ids: [],
    listing_ids: [site], commission: "", photo_permission: "", contacts: [owner] });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  await accept(env, a, site);
  const [m] = (await page(env, "?status=contact_agency")).data.matches;
  assert.equal(m.own, true);
  assert.deepEqual(m.contacts, [{ id: r.data.advertiser.id, name: "Fixture Owner", kind: "individual", contacts: [owner] }]);
});
