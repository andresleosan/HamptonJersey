// SAP-11: Viewing is no longer offered as a stage (viewings happen while Searching). A search that already has it keeps
// it, is read as before and can leave it; nothing is moved into it; the website's options keep their list.
import test from "node:test";
import assert from "node:assert/strict";
import { makeEnv, seedListing, call, adminCookie } from "./helpers.mjs";
import { offeredStages } from "../../server/applicants.js";

const ADMIN = "admin@example.test";
const STAGES = [["new", "New"], ["searching", "Searching"], ["viewing", "Viewing"], ["offer", "Offer / Application"],
  ["agreed", "Agreed"], ["completed", "Completed"], ["paused", "Paused"], ["lost", "Lost"]];
const OFFERED = STAGES.filter(([stage]) => stage !== "viewing");
const req = async (env, method, path, body) => call(env, method, path, { body, cookie: await adminCookie(ADMIN) });
const applicant = (env, id) => env.DB.raw.prepare("SELECT * FROM applicants WHERE id = ?").get(id);
const events = (env, id) => env.DB.raw.prepare("SELECT type, data FROM events WHERE entity_type = 'applicant' AND entity_id = ? ORDER BY id")
  .all(String(id)).map(e => ({ type: e.type, data: e.data == null ? null : JSON.parse(e.data) }));
let people = 0;
// A search added in the panel (stage New). stage: where an older search already is, written as it is stored.
async function search(env, stage, over = {}) {
  const n = ++people;
  const r = await req(env, "POST", "/admin/applicants", { name: `Fixture Search ${n}`, email: `sap11-${n}@example.test`,
    source: "phone", operation: "rent", budget_max: 2000, bedrooms_min: 2, ...over });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  if (stage) env.DB.raw.prepare("UPDATE applicants SET stage = ? WHERE id = ?").run(stage, r.data.id);
  return r.data.id;
}
// As the panel saves: on the version it read.
const put = (env, id, patch) => req(env, "PUT", `/admin/applicants/${id}`, { updated_at: applicant(env, id).updated_at, ...patch });

test("Viewing is not offered, except to the search that already has it; the website still reads the eight stages", async () => {
  assert.deepEqual(offeredStages(), OFFERED);
  assert.deepEqual(offeredStages("searching"), OFFERED);
  assert.deepEqual(offeredStages("viewing"), STAGES, "in its usual place, between Searching and Offer");
  // Written out here, not compared with OPTIONS itself: this is the list the website has always received.
  const r = await call(makeEnv(), "GET", "/applicants/options");
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.stages, STAGES);
  assert.deepEqual(Object.keys(r.data), ["operation", "parishes", "property_types", "outdoor", "furnished", "parking", "pet_kinds",
    "buyer_position", "mortgage_aip", "housing_status", "channels", "stages", "sources"]);
});

test("a search cannot be moved into Viewing: the save is refused and nothing is written", async () => {
  const env = makeEnv();
  for (const from of [null, "searching", "offer", "paused"]) {
    const id = await search(env, from), before = applicant(env, id), history = events(env, id);
    const r = await put(env, id, { stage: "viewing" });
    assert.equal(r.status, 400, `from ${from ?? "new"}: ${JSON.stringify(r.data)}`);
    assert.deepEqual(r.data.fields, { stage: "Viewing is no longer a stage: viewings happen while Searching. Choose another stage." });
    assert.deepEqual(applicant(env, id), before);
    assert.deepEqual(events(env, id), history);
  }
  // A value that was never a stage keeps its own message.
  const unknown = await put(env, await search(env), { stage: "visiting" });
  assert.deepEqual([unknown.status, unknown.data.fields], [400, { stage: "Choose one of the stages" }]);
  // Not with other changes in the same save either: none of them is applied.
  const id = await search(env), before = applicant(env, id);
  const r = await put(env, id, { stage: "viewing", assigned_to: ADMIN });
  assert.equal(r.status, 400);
  assert.deepEqual(applicant(env, id), before);
});

test("a search already in Viewing is read with its stage and saved without leaving it", async () => {
  const env = makeEnv(), id = await search(env, "viewing"), other = await search(env, "searching");
  const detail = await req(env, "GET", `/admin/applicants/${id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.applicant.stage, "viewing");
  const list = await req(env, "GET", "/admin/applicants");
  assert.deepEqual(list.data.applicants.map(a => [a.id, a.stage]).sort(), [[id, "viewing"], [other, "searching"]]);
  // The stored value still filters, for a link or a tab opened before the change.
  const only = await req(env, "GET", "/admin/applicants?stage=viewing");
  assert.deepEqual([only.status, only.data.applicants.map(a => a.id)], [200, [id]]);

  // Assigned to, on its own.
  const owner = await put(env, id, { assigned_to: ADMIN });
  assert.equal(owner.status, 200, JSON.stringify(owner.data));
  assert.deepEqual([owner.data.applicant.stage, owner.data.applicant.assigned_to], ["viewing", ADMIN]);
  // The whole form sent back as it was read, stage included: nothing to save.
  const full = (await req(env, "GET", `/admin/applicants/${id}`)).data.applicant;
  const echo = await req(env, "PUT", `/admin/applicants/${id}`, full);
  assert.equal(echo.status, 200, JSON.stringify(echo.data));
  assert.equal(echo.data.applicant.updated_at, full.updated_at);
  // The same form with new criteria.
  const edited = await req(env, "PUT", `/admin/applicants/${id}`, { ...full, budget_max: 2500, criteria_confirmation: { confirmed: true } });
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
  assert.deepEqual([edited.data.applicant.stage, edited.data.applicant.budget_max], ["viewing", 2500]);
  assert.deepEqual(events(env, id).map(e => e.type), ["applicant.created", "applicant.updated", "applicant.updated"]);
});

test("a search in Viewing can be moved to another stage, and not back", async () => {
  const env = makeEnv(), id = await search(env, "viewing");
  const moved = await put(env, id, { stage: "offer" });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
  assert.equal(moved.data.applicant.stage, "offer");
  assert.deepEqual(events(env, id).at(-1), { type: "applicant.stage_changed", data: { before: { stage: "viewing" }, after: { stage: "offer" } } });
  const before = applicant(env, id), history = events(env, id);
  const back = await put(env, id, { stage: "viewing" });
  assert.equal(back.status, 400);
  assert.deepEqual(applicant(env, id), before);
  assert.deepEqual(events(env, id), history);
  // Lost keeps asking for its reason on the way out of Viewing, as from any other stage.
  const lost = await search(env, "viewing");
  assert.ok((await put(env, lost, { stage: "lost" })).data.fields.lost_reason);
  assert.equal((await put(env, lost, { stage: "lost", lost_reason: "Stopped answering" })).data.applicant.stage, "lost");
});

test("an offer still takes a buyer on from Viewing", async () => {
  const env = makeEnv();
  seedListing(env, { id: "HE-R001", matchable: 1 });
  const id = await search(env, "viewing", { operation: "buy", budget_max: 900000 });
  const r = await req(env, "POST", "/admin/offers", { listing_id: "HE-R001", applicant_id: id, amount: 750000 });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(applicant(env, id).stage, "offer");
  const moved = events(env, id).find(e => e.type === "applicant.stage_changed");
  assert.deepEqual([moved.data.before, moved.data.after], [{ stage: "viewing" }, { stage: "offer" }]);
});
