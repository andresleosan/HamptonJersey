// BUS-25: the Review queue leaves out the matches that fail a must-have; they stay in their search's Matches tab.
// Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { makeEnv, seedListing, call, adminCookie, captured, plan, T0 } from "./listing-client.mjs";
import { recomputeForApplicant } from "../../server/match-store.js";

const at = min => new Date(Date.parse(T0) + min * 60e3).toISOString();
const run = (env, sql, ...args) => env.DB.raw.prepare(sql).run(...args);
const rows = (env, sql, ...args) => env.DB.raw.prepare(sql).all(...args).map(r => ({ ...r }));
const req = async (env, method, path, body) => call(env, method, path, { body, cookie: await adminCookie() });
const priorities = values => JSON.stringify({ version: 1, values, unknown: [] });

let contacts = 0;
// An active buyer up to £1M with no pets and its must-haves; minute orders the queue (the oldest search first).
function seedApplicant(env, minute, over) {
  const c = run(env, "INSERT INTO contacts (name, email, last_activity_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    `Search ${minute}`, `bus25-${++contacts}@example.test`, T0, T0, T0);
  const a = { contact_id: Number(c.lastInsertRowid), operation: "buy", stage: "searching", source: "phone", budget_max: 1000000,
    pets: '[{"kind":"none"}]', created_at: at(minute), updated_at: at(minute), ...over };
  const cols = Object.keys(a);
  return Number(run(env, `INSERT INTO applicants (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    ...Object.values(a)).lastInsertRowid);
}
const home = (env, id, over = {}) => seedListing(env, { id, matchable: 1, parish: "St Saviour", bedrooms: 3, bathrooms: 2,
  sale_price: 900000, ...over });
const stored = (env, applicant) => rows(env, "SELECT id, listing_id, requirements_rank FROM matches WHERE applicant_id = ? ORDER BY listing_id", applicant);
const queue = async (env, after) => (await req(env, "GET", `/admin/review${after ? `?after=${after}` : ""}`)).data;
// The whole queue from the top, as the page walks it with Skip.
async function walk(env) {
  const seen = [];
  for (let d = await queue(env); d.match; d = await queue(env, d.match.id)) seen.push(d);
  return seen;
}

test("the queue serves what meets or is to confirm, never a match that fails a must-have", async () => {
  const env = makeEnv();
  home(env, "HE-R001");
  home(env, "HE-R002", { bedrooms: 4, sale_price: 800000 });
  // The oldest search wants two bedrooms at most: both homes fail that must-have. The next one needs parking, which
  // neither home states: to confirm. The newest one's only must-have, its budget, is met by both.
  const strict = seedApplicant(env, 0, { bedrooms_min: 1, bedrooms_max: 2, requirement_priorities: priorities({ bedrooms: "must", budget: "must" }) });
  const parking = seedApplicant(env, 1, { parking_spaces: 1, requirement_priorities: priorities({ parking: "must", budget: "must" }) });
  const easy = seedApplicant(env, 2, { requirement_priorities: priorities({ budget: "must" }) });
  for (const a of [strict, parking, easy]) await recomputeForApplicant(env, a, "system");
  assert.deepEqual(stored(env, strict).map(m => m.requirements_rank), [2, 2], "stored as alternatives");
  assert.deepEqual(stored(env, parking).map(m => m.requirements_rank), [1, 1], "stored as to confirm");
  assert.deepEqual(stored(env, easy).map(m => m.requirements_rank), [0, 0], "stored as met");

  // The search with nothing but failed must-haves is walked past, and its matches are not counted.
  const first = await queue(env);
  assert.deepEqual([first.applicant.id, first.match.requirements_status, first.remaining], [parking, "pending", 4]);
  const seen = await walk(env);
  assert.deepEqual(seen.map(d => [d.applicant.id, d.match.requirements_status]),
    [[parking, "pending"], [parking, "pending"], [easy, "meets"], [easy, "meets"]]);
  assert.deepEqual(await queue(env, seen.at(-1).match.id), { match: null, remaining: 4 }, "the skipped ones remain, and only those");

  // Nothing vanished: both are still in the search's Matches tab, last, saying what fails, and can be decided there.
  const tab = (await req(env, "GET", `/admin/applicants/${strict}/matches?status=found`)).data;
  assert.deepEqual(tab.matches.map(m => m.requirements_status), ["alternative", "alternative"]);
  assert.equal(tab.counts.found, 2);
  const [one, other] = stored(env, strict);
  // After a match the queue does not serve (it failed its must-have while the page showed it): on to the next search.
  assert.equal((await queue(env, one.id)).applicant.id, parking);
  const accepted = await req(env, "PUT", `/admin/matches/${one.id}`, { status: "shortlisted", from: "found" });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  assert.equal(accepted.data.match.requirements_status, "alternative", "approving waives no must-have");
  assert.equal((await req(env, "PUT", `/admin/matches/${other.id}`, { status: "rejected", reject_reason: "size", from: "found" })).status, 200);

  // A home with two bedrooms arrives: the strict search now has one match to review, served first; its history is not.
  home(env, "HE-R003", { bedrooms: 2 });
  for (const a of [strict, parking, easy]) await recomputeForApplicant(env, a, "system");
  const again = await walk(env);
  assert.deepEqual(again.map(d => d.applicant.id), [strict, parking, parking, parking, easy, easy, easy]);
  assert.deepEqual([again[0].listing.id, again[0].match.requirements_status], ["HE-R003", "meets"]);
  assert.equal(again.some(d => d.match.requirements_status === "alternative"), false);
  assert.equal((await queue(env)).remaining, 7);
});

test("a search whose found matches all fail a must-have leaves the queue empty", async () => {
  const env = makeEnv();
  home(env, "HE-R001");
  const strict = seedApplicant(env, 0, { bedrooms_min: 1, bedrooms_max: 2, requirement_priorities: priorities({ bedrooms: "must" }) });
  await recomputeForApplicant(env, strict, "system");
  assert.deepEqual(await queue(env), { match: null, remaining: 0 });
  assert.equal((await req(env, "GET", `/admin/applicants/${strict}/matches?status=found`)).data.matches.length, 1);
});

test("the queue still reads one search's found matches at a time, by the page index", async () => {
  const env = makeEnv();
  home(env, "HE-R001");
  const a = seedApplicant(env, 0, { requirement_priorities: priorities({ budget: "must" }) });
  await recomputeForApplicant(env, a, "system");
  const seen = captured(env, /FROM matches m JOIN listings l[\s\S]*JOIN contacts c/);
  assert.equal((await queue(env)).applicant.id, a);
  assert.equal(seen.length, 2, "the rest of that search, and the next search");
  for (const q of seen) assert.doesNotMatch(plan(env, q), /SCAN (m|f)\b/, plan(env, q));
});
