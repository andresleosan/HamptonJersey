import test from "node:test";
import assert from "node:assert/strict";
import { makeEnv, seedListing, call, adminCookie, T0 } from "./helpers.mjs";
import * as searches from "../../server/search-state.js";
import { recomputeForListing } from "../../server/match-store.js";

const world = () => Object.assign(makeEnv(), { EST01_SEARCH_STATE_READY: "1", EST15_UNAVAILABILITY_READY: "1",
  EST16_AVAILABILITY_READY: "1", BUS01_MARKET_MATCHING_READY: "1", BUS10_IDENTITY_READY: "1", BUS28_ARCHIVE_REFRESH_READY: "1" });
const rows = (env, sql, ...args) => env.DB.raw.prepare(sql).all(...args).map(x => ({ ...x }));
const req = async (env, method, path, body) => call(env, method, path, { cookie: await adminCookie(), body });
const when = minutes => new Date(Date.now() + minutes * 60000).toISOString();
const home = (env, id = "HE-R001", bedrooms = 2) => seedListing(env, { id, matchable: 1, operation: "rent", sale_price: null,
  availability: "to_let", housing_category: "registered", rent: 1800, rent_period: "month", bedrooms, parish: "St Helier" });
const form = { operation: "rent", name: "Fixture Applicant", email: "search-one@example.test", phone: "+447700900111",
  budget_max: 2000, bedrooms_min: 2, parishes_wanted: ["St Helier"], privacy: true, marketing: false, turnstile: "fixture" };
const register = async (env, over = {}) => {
  const r = await call(env, "POST", "/applicants", { body: { ...form, ...over } });
  assert.equal(r.status, 201, r.text);
};
const captcha = t => t.mock.method(globalThis, "fetch", async () => Response.json({ success: true, hostname: "hampton.test" }));
const found = env => rows(env, "SELECT listing_id FROM matches WHERE status='found' ORDER BY listing_id").map(m => m.listing_id);
const notices = env => rows(env, "SELECT category FROM notifications WHERE resolved_at IS NULL ORDER BY id").map(n => n.category);
const withdrawn = (env, listing) => env.DB.raw.prepare(`INSERT INTO availability_confirmations
  (listing_id,status,confirmed_at,source,channel,evidence_ref,recorded_by,recorded_at,reason)
  VALUES (?,'unavailable',?,'owner','phone','Fixture','admin@example.test',?,'let')`).run(listing, T0, T0);

test("a registration, duplicate, change and new listing stay linked with one open review and no client message", async t => {
  captcha(t);
  const env = world();
  home(env); home(env, "HE-R002", 3); home(env, "HE-R003", 4); withdrawn(env, "HE-R003");
  await register(env);
  assert.deepEqual(found(env), ["HE-R001", "HE-R002"]);
  await register(env, { email: form.email.toUpperCase(), bedrooms_min: 3 });
  const [a] = rows(env, "SELECT id,contact_id,bedrooms_min,updated_at FROM applicants");
  assert.equal(rows(env, "SELECT id FROM applicants").length, 1);
  assert.deepEqual(rows(env, "SELECT id FROM contacts"), [{ id: a.contact_id }]);
  assert.equal(a.bedrooms_min, 2);
  assert.deepEqual(rows(env, "SELECT entity_type,entity_id FROM events WHERE type='applicant.duplicate_submitted'"),
    [{ entity_type: "contact", entity_id: String(a.contact_id) }]);
  assert.equal((await req(env, "PUT", `/admin/applicants/${a.id}`, { bedrooms_min: 3, updated_at: a.updated_at,
    criteria_confirmation: { confirmed: true } })).status, 200);
  assert.deepEqual(found(env), ["HE-R002"]);
  home(env, "HE-R004", 4);
  await recomputeForListing(env, "HE-R004", "system");
  await recomputeForListing(env, "HE-R004", "system");
  assert.deepEqual(found(env), ["HE-R002", "HE-R004"]);
  assert.deepEqual(notices(env), ["new_applicant", "matched", "new_applicant"]);
  assert.deepEqual(rows(env, "SELECT id FROM presentation_grants"), []);
  assert.deepEqual(rows(env, "SELECT ref FROM outbound"), []);
});

test("the clock retries a failed first crossing once, even on concurrent ticks, and leaves the registration for review", async t => {
  captcha(t);
  const env = world();
  home(env);
  env.DB.raw.exec("CREATE TRIGGER failed_run BEFORE INSERT ON matches BEGIN SELECT RAISE(ABORT,'fixture'); END");
  await register(env);
  env.DB.raw.exec("DROP TRIGGER failed_run");
  assert.deepEqual(found(env), []);
  await searches.retrySearchPass(env, when(0));
  assert.deepEqual(found(env), [], "no overlap with a live request");
  env.DB.raw.prepare("UPDATE applicant_search_runs SET last_attempt_at=?,last_failure_at=?").run(when(-6), when(-6));
  await Promise.all([searches.retrySearchPass(env, when(0)), searches.retrySearchPass(env, when(0))]);
  await searches.retrySearchPass(env, when(10));
  assert.deepEqual(found(env), ["HE-R001"]);
  assert.deepEqual(notices(env), ["new_applicant", "matched"]);
  assert.equal(rows(env, "SELECT id FROM events WHERE type='applicant.search_retried'").length, 1);
  assert.equal(searches.searchRunState(rows(env, "SELECT * FROM applicant_search_runs")[0], when(0)).state, "searched");
  assert.deepEqual(rows(env, "SELECT ref FROM outbound"), []);
});

test("missed web registrations recover after a grace period. Closed searches and a clock missing availability checks are left alone", async t => {
  captcha(t);
  const env = world();
  await register(env);
  await register(env, { email: "search-two@example.test", phone: "+447700900222" });
  env.DB.raw.exec("DELETE FROM applicant_search_runs");
  env.DB.raw.prepare("UPDATE applicants SET archived_at=? WHERE id=2").run(when(-1));
  home(env);
  await searches.retrySearchPass(env, when(0));
  await searches.retrySearchPass({ ...env, EST15_UNAVAILABILITY_READY: "0" }, when(6));
  assert.deepEqual(found(env), []);
  await searches.retrySearchPass(env, when(6));
  assert.deepEqual(rows(env, "SELECT applicant_id FROM matches"), [{ applicant_id: 1 }]);
});

test("availability recorded between reading candidates and committing the recompute cannot resurrect a match or its task", async t => {
  captcha(t);
  for (const byHome of [false, true]) {
    const env = world();
    await register(env);
    home(env);
    const batch = env.DB.batch.bind(env.DB);
    let raced = false;
    env.DB.batch = stmts => {
      if (!raced && stmts.some(s => /INSERT INTO matches\(/i.test(s.sql))) {
        raced = true;
        withdrawn(env, "HE-R001");
      }
      return batch(stmts);
    };
    if (byHome) await recomputeForListing(env, "HE-R001", "system");
    else await searches.recomputeForApplicantWithStatus(env, 1, "system");
    assert.ok(raced);
    assert.deepEqual(found(env), []);
    assert.deepEqual(notices(env), ["new_applicant"]);
  }
});

test("review skips stale matches on withdrawn properties and a direct Accept cannot approve one", async t => {
  captcha(t);
  const env = world();
  for (const n of [1,2,3,4,5]) home(env, `HE-R00${n}`);
  await register(env);
  withdrawn(env, "HE-R001");
  env.DB.raw.exec("UPDATE listings SET matchable=0 WHERE id='HE-R002'");
  env.DB.raw.prepare("UPDATE listings SET archived_at=?,matchable=0,published=0 WHERE id='HE-R003'").run(T0);
  const r = await req(env, "GET", "/admin/review");
  assert.equal(r.status, 200, r.text);
  assert.equal(r.data.remaining, 2);
  assert.equal(r.data.listing.id, "HE-R004");
  assert.equal((await req(env, "GET", `/admin/review?after=${r.data.match.id}`)).data.listing.id, "HE-R005");
  for (const { id } of rows(env, "SELECT id FROM matches WHERE listing_id<'HE-R004'")) {
    const accept = await req(env, "PUT", `/admin/matches/${id}`, { status: "shortlisted", from: "found" });
    assert.equal(accept.status, 409, accept.text);
  }
  assert.deepEqual(rows(env, "SELECT id FROM events WHERE type='match.reviewed'"), []);
});

test("an older withdrawal cannot erase the last Found after a newer availability check finished first", async t => {
  captcha(t);
  for (const byHome of [true, false]) {
    const env = world();
    home(env);
    await register(env);
    const active = () => rows(env, "SELECT id FROM notifications WHERE category='matched' AND resolved_at IS NULL");
    const original = active();
    assert.equal(original.length, 1);
    withdrawn(env, "HE-R001");
    const batch = env.DB.batch.bind(env.DB);
    let raced = false;
    env.DB.batch = async stmts => {
      if (!raced && stmts.some(s => /DELETE FROM matches WHERE/.test(s.sql))) {
        raced = true;
        const later = new Date(Date.parse(T0) + 60000).toISOString();
        env.DB.raw.prepare(`INSERT INTO availability_confirmations
          (listing_id,status,confirmed_at,source,channel,evidence_ref,recorded_by,recorded_at)
          VALUES ('HE-R001','available',?,'owner','phone','Fixture','admin@example.test',?)`).run(later, later);
        await recomputeForListing(env, "HE-R001", "system");
        assert.deepEqual(found(env), ["HE-R001"]);
      }
      return batch(stmts);
    };
    if (byHome) await recomputeForListing(env, "HE-R001", "system");
    else await searches.recomputeForApplicantWithStatus(env, 1, "system");
    assert.ok(raced);
    assert.deepEqual(found(env), ["HE-R001"]);
    assert.deepEqual(active(), original);
    assert.equal(rows(env, "SELECT id FROM events WHERE type='applicant.matched'").length, 1);
  }
});

test("Review and Accept recheck the effective operation and category while rematching lags behind", async t => {
  captcha(t);
  const env = world();
  for (const n of [1, 2, 3, 4]) home(env, `HE-R00${n}`);
  await register(env);
  const matches = rows(env, "SELECT id FROM matches ORDER BY listing_id");
  const accept = i => req(env, "PUT", `/admin/matches/${matches[i].id}`, { status: "shortlisted", from: "found" });
  const next = async i => {
    const r = await req(env, "GET", "/admin/review");
    assert.equal(r.status, 200, r.text);
    assert.equal(r.data.remaining, 1);
    assert.equal(r.data.match.id, matches[i].id);
  };
  env.DB.raw.exec(`UPDATE listings SET operation='sale', availability='for_sale' WHERE id='HE-R001';
    UPDATE listings SET use='commercial' WHERE id='HE-R002';
    UPDATE listings SET use='commercial',operation='business',availability='for_sale' WHERE id='HE-R003';`);
  await next(3);
  for (const i of [0, 1, 2]) assert.equal((await accept(i)).status, 409);
  env.DB.raw.exec("UPDATE applicants SET operation='buy'");
  await next(0);
  assert.equal((await accept(3)).status, 409);
  env.DB.raw.exec("UPDATE applicants SET operation='rent',search_category='commercial'");
  await next(1);
  assert.equal((await accept(2)).status, 409);
  env.DB.raw.exec("UPDATE applicants SET search_operation='transfer'");
  await next(2);
  assert.equal((await accept(1)).status, 409);
  assert.equal((await accept(2)).status, 200);
});
