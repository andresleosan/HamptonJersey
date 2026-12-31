// AGE-11: the extra human review of a private presentation before a person sends AGE-12's link. The snapshot (homes,
// availability confirmation and its date, conditions, AGE-10's suitable photos checked in storage) is approved as a
// version; sending needs the latest approval to match the snapshot rebuilt then (stale: 409), and the client's page
// shows only the approved snapshot. Off, or before migration 0115, AGE-12 answers as before. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { makeEnv, seedListing, seedMedia, call, adminCookie, captured, T0 } from "./listing-client.mjs";
import { recomputeForApplicant } from "../../server/match-store.js";
import { extractFeatures } from "../../server/listing-features.js";
import { readFirstPropertyReceiptFacts } from "../../server/private-presentations.js";

const ADMIN = "admin@example.test", COLLEAGUE = "colleague@example.test", HOME = "HE-R001", OTHER = "HE-R002";
const run = (env, sql, ...args) => env.DB.raw.prepare(sql).run(...args);
const rows = (env, sql, ...args) => env.DB.raw.prepare(sql).all(...args).map(r => ({ ...r }));
const req = async (env, method, path, body, who = ADMIN) => call(env, method, path, { body, cookie: await adminCookie(who) });
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.data)); return r.data; };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);

const home = (env, id) => seedListing(env, { id, title: `Fixture ${id}`, operation: "rent", availability: "to_let", rent: 1800, rent_period: "month",
  sale_price: null, bedrooms: 2, bathrooms: 2, housing_category: "registered", matchable: 1, published: 0,
  ...extractFeatures({ description: "Parking for two cars" }), parish: "St Helier", location: "St Helier" });
async function client(env) {
  const c = run(env, "INSERT INTO contacts (name, email, phone, last_activity_at, created_at, updated_at) VALUES ('Fixture Client', ?, ?, ?, ?, ?)",
    "age11-client@example.test", "+447700900111", T0, T0, T0);
  const a = Number(run(env, `INSERT INTO applicants (contact_id, operation, stage, source, budget_max, bedrooms_min, parking_spaces, pets,
    household_adults, household_children, household_total, created_at, updated_at, requirement_priorities) VALUES (?, 'rent',
    'searching', 'phone', 2000, 2, 2, '[{"kind":"none"}]', 2, 0, 2, ?, ?, ?)`, Number(c.lastInsertRowid), T0, T0,
    JSON.stringify({ version: 1, values: { budget: "must", bedrooms: "must", parking: "must" }, unknown: [] })).lastInsertRowid);
  await recomputeForApplicant(env, a, "system");
  return a;
}
const matchOf = (env, a, listing) => rows(env, "SELECT id FROM matches WHERE applicant_id = ? AND listing_id = ?", a, listing)[0].id;
const confirm = async (env, listing, status = "available", confirmed_at = "2026-11-10T09:30:00.000Z") =>
  ok(await req(env, "POST", `/admin/listings/${listing}/availability`, { status, confirmed_at, source: "owner", channel: "phone",
    evidence_ref: "Call note FIXTURE", scope: "property" }), 201);

// Two homes confirmed available, both approved for the client. The first has three captured photos: two suitable
// (P1, P3), one branded (P2); the second one suitable photo (Q1).
async function world({ review = true, presentations = true, schema } = {}) {
  const env = makeEnv(schema);
  Object.assign(env, { EST16_AVAILABILITY_READY: "1", SPR03_CAPTURE_READY: "1", AGE10_PHOTOS_READY: "1", SAP02_COUNTS_READY: "1" },
    presentations && { AGE12_PRESENTATIONS_READY: "1" }, review && { AGE11_REVIEW_READY: "1" });
  home(env, HOME); home(env, OTHER);
  for (const [id, listing, label, pos] of [["P1", HOME, "Front", 0], ["P2", HOME, "Branded", 1], ["P3", HOME, "Garden", 2], ["Q1", OTHER, "Hall", 0]]) {
    seedMedia(env, { id, listing_id: listing, r2_key: `uploads/${id}.png`, position: pos, label, origin: "upload", created_by: ADMIN, public: 0 });
    env.MEDIA.store.set(`uploads/${id}.png`, { body: PNG, type: "image/png" });
  }
  await confirm(env, HOME); await confirm(env, OTHER);
  const asset = media => rows(env, "SELECT id FROM property_capture_assets WHERE media_id = ? ORDER BY id DESC", media)[0].id;
  for (const [media, body] of [["P1", { status: "private_approved", basis: "own" }], ["P2", { status: "branded" }],
    ["P3", { status: "private_approved", basis: "own" }], ["Q1", { status: "private_approved", basis: "own" }]])
    ok(await req(env, "POST", "/admin/photo-permissions", { asset_id: asset(media), version: 0, ...body }));
  const a = await client(env);
  for (const l of [HOME, OTHER]) ok(await req(env, "PUT", `/admin/matches/${matchOf(env, a, l)}`, { status: "shortlisted", from: "found" }));
  return { env, a, asset };
}
const link = async (env, a, listings = [HOME]) =>
  ok(await req(env, "POST", `/admin/applicants/${a}/presentations`, { match_ids: listings.map(l => matchOf(env, a, l)) }), 201);
const review = async (env, id) => ok(await req(env, "GET", `/admin/presentations/${id}/review`));
const approve = (env, id, body, who) => req(env, "POST", `/admin/presentations/${id}/approve`, body, who);
const send = (env, id) => req(env, "POST", `/admin/presentations/${id}/sent`, {});
async function approved(env, id) {
  const r = await review(env, id);
  return ok(await approve(env, id, { snapshot_hash: r.snapshot_hash, version: r.approval?.version ?? 0 }));
}
async function session(env, g) {
  const r = await call(env, "POST", "/presentation/session", { body: { token: new URL(g.link).hash.slice(1) } });
  assert.equal(r.status, 200, r.text);
  return r.headers.get("set-cookie").split(";")[0];
}
const as = (env, cookie, method, path, body) => call(env, method, path, { body, cookie });

test("the review shows the exact snapshot: chosen homes only, their confirmation date, conditions and suitable photos", async () => {
  const { env, a, asset } = await world();
  const g = await link(env, a); // OTHER is approved and available too, but the team did not choose it
  const r = await review(env, g.id);
  assert.equal(r.enabled, true);
  assert.match(r.snapshot_hash, /^[0-9a-f]{64}$/);
  assert.deepEqual(r.blockers, []);
  assert.equal(r.approval, null);
  assert.deepEqual(r.snapshot.homes.map(h => [h.listing_id, h.title, h.operation, h.rent, h.rent_period, h.availability_confirmed_at]),
    [[HOME, `Fixture ${HOME}`, "rent", 1800, "month", "2026-11-10T09:30:00.000Z"]]);
  assert.deepEqual(r.snapshot.homes[0].photos.map(p => [p.asset_id, p.label]), [[asset("P1"), "Front"], [asset("P3"), "Garden"]]);
  assert.ok(!JSON.stringify(r).includes("age11-client")); // no contact details
  // Staff only.
  assert.equal((await call(env, "GET", `/admin/presentations/${g.id}/review`)).status, 401);
  assert.equal((await call(env, "POST", `/admin/presentations/${g.id}/approve`, { body: {} })).status, 401);
});

test("sending needs an approval of the snapshot as it stands: none, or a stale one, answers 409 and the link stays dormant", async () => {
  const { env, a } = await world();
  const g = await link(env, a);
  const none = await send(env, g.id);
  assert.equal(none.status, 409);
  assert.match(none.data.error, /Review and approve/);
  const first = ok(await approve(env, g.id, { snapshot_hash: (await review(env, g.id)).snapshot_hash, version: 0 }));
  assert.deepEqual([first.approval.version, first.approval.approved_by, first.approved_current], [1, ADMIN, true]);
  // The panel says it is approved.
  assert.equal(ok(await req(env, "GET", `/admin/applicants/${a}/presentations`)).grants[0].approval.version, 1);
  // The description changes after the approval: the snapshot is stale and cannot be sent.
  run(env, "UPDATE listings SET summary = 'Now with a new kitchen' WHERE id = ?", HOME);
  const stale = await send(env, g.id);
  assert.equal(stale.status, 409);
  assert.match(stale.data.error, /changed since it was approved/);
  assert.equal(rows(env, "SELECT sent_at FROM presentation_grants")[0].sent_at, null);
  const r = await review(env, g.id);
  assert.equal(r.approved_current, false);
  // Approving the old preview is refused too; the new one is version 2.
  assert.equal((await approve(env, g.id, { snapshot_hash: first.snapshot_hash, version: 1 })).status, 409);
  const second = ok(await approve(env, g.id, { snapshot_hash: r.snapshot_hash, version: 1 }));
  assert.equal(second.approval.version, 2);
  assert.equal(second.snapshot.homes[0].summary, "Now with a new kitchen");
  // Approving again what is already approved writes nothing.
  assert.equal((await approve(env, g.id, { snapshot_hash: r.snapshot_hash, version: 2 })).status, 409);
  ok(await send(env, g.id));
  // Once sent, the snapshot is closed: no new approval.
  assert.equal((await approve(env, g.id, { snapshot_hash: r.snapshot_hash, version: 2 })).status, 409);
  assert.equal(rows(env, "SELECT COUNT(*) AS n FROM presentation_reviews")[0].n, 2);
  assert.equal(rows(env, "SELECT COUNT(*) AS n FROM events WHERE type = 'applicant.presentation_approved'")[0].n, 2);
  assert.throws(() => run(env, "UPDATE presentation_reviews SET approved_by = 'x'"), /append-only/);
});

test("a home not confirmed available, no longer approved, or without a suitable photo blocks the approval", async () => {
  for (const [label, change, code] of [
    ["availability unknown", async (env) => confirm(env, HOME, "unknown", "2026-11-11T09:30:00.000Z"), "not_confirmed"],
    ["match rejected", async (env, a) => run(env, "UPDATE matches SET status = 'rejected', reject_reason = 'other' WHERE id = ?", matchOf(env, a, HOME)), "not_confirmed"],
    ["no suitable photo", async (env, a, asset) => {
      for (const m of ["P1", "P3"]) ok(await req(env, "POST", "/admin/photo-permissions", { asset_id: asset(m), version: 1, status: "revoked" }));
    }, "no_photo"],
  ]) {
    const { env, a, asset } = await world();
    const g = await link(env, a);
    await change(env, a, asset);
    const r = await review(env, g.id);
    assert.deepEqual(r.blockers.map(b => [b.listing_id, b.code]), [[HOME, code]], label);
    if (code === "not_confirmed") assert.equal(r.snapshot.homes[0].availability_confirmed_at, null, label); // never shown as confirmed
    const refused = await approve(env, g.id, { snapshot_hash: r.snapshot_hash, version: 0 });
    assert.equal(refused.status, 409, label);
    assert.equal(rows(env, "SELECT COUNT(*) AS n FROM presentation_reviews")[0].n, 0, label);
  }
});

test("a photo changed in storage since SPR-03 checked it is left out of the snapshot", async () => {
  const { env, a, asset } = await world();
  const g = await link(env, a);
  env.MEDIA.store.set("uploads/P3.png", { body: PNG, type: "image/png", etag: "other" });
  assert.deepEqual((await review(env, g.id)).snapshot.homes[0].photos.map(p => p.asset_id), [asset("P1")]);
});

test("two people approving the same preview at once: one approval", async () => {
  const { env, a } = await world();
  const g = await link(env, a), { snapshot_hash } = await review(env, g.id);
  const both = await Promise.all([approve(env, g.id, { snapshot_hash, version: 0 }), approve(env, g.id, { snapshot_hash, version: 0 }, COLLEAGUE)]);
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  assert.equal(rows(env, "SELECT COUNT(*) AS n FROM presentation_reviews")[0].n, 1);
});

test("the client sees only the approved snapshot: later changes and photos stay out, withdrawals and lost availability still apply", async () => {
  const { env, a, asset } = await world();
  const g = await link(env, a), mine = matchOf(env, a, HOME);
  await approved(env, g.id);
  ok(await send(env, g.id));
  const cookie = await session(env, g);
  // After sending: the title and description change, the branded photo becomes suitable.
  run(env, "UPDATE listings SET title = 'Changed title', summary = 'Changed summary' WHERE id = ?", HOME);
  ok(await req(env, "POST", "/admin/photo-permissions", { asset_id: asset("P2"), version: 1, status: "private_approved", basis: "own" }));
  const [o] = ok(await as(env, cookie, "GET", "/presentation/options")).options;
  assert.equal(o.match_id, mine);
  assert.equal(o.offered, true);
  assert.deepEqual([o.listing.title, o.listing.summary, o.listing.rent, o.listing.availability_confirmed_at],
    [`Fixture ${HOME}`, null, 1800, "2026-11-10T09:30:00.000Z"]);
  assert.deepEqual(o.photos.map(p => p.label), ["Front", "Garden"]);
  assert.equal((await as(env, cookie, "GET", `/presentation/photos/${asset("P2")}`)).status, 404); // not in the snapshot
  assert.equal((await as(env, cookie, "GET", `/presentation/photos/${asset("P1")}`)).status, 200);
  // AGE-10's withdrawal still blocks the photo.
  ok(await req(env, "POST", "/admin/photo-permissions", { asset_id: asset("P1"), version: 1, status: "revoked" }));
  assert.deepEqual(ok(await as(env, cookie, "GET", "/presentation/options")).options[0].photos.map(p => p.label), ["Garden"]);
  assert.equal((await as(env, cookie, "GET", `/presentation/photos/${asset("P1")}`)).status, 404);
  // No longer confirmed available: nothing of the home, and no answer.
  await confirm(env, HOME, "unknown", "2026-11-12T09:30:00.000Z");
  const [gone] = ok(await as(env, cookie, "GET", "/presentation/options")).options;
  assert.deepEqual(gone, { match_id: mine, choice: null, answered_at: null, offered: false, listing: null, photos: [] });
  assert.equal((await as(env, cookie, "GET", `/presentation/photos/${asset("P3")}`)).status, 404);
  assert.equal((await as(env, cookie, "POST", "/presentation/respond", { match_id: mine, choice: "interested" })).status, 409);
  // Confirmed again: the answer goes through as AGE-12's.
  await confirm(env, HOME, "available", "2026-11-13T09:30:00.000Z");
  ok(await as(env, cookie, "POST", "/presentation/respond", { match_id: mine, choice: "interested" }));
  assert.deepEqual(rows(env, "SELECT choice FROM presentation_options"), [{ choice: "interested" }]);
});

test("a link sent before the review existed keeps AGE-12's view once switched on", async () => {
  const { env, a } = await world({ review: false });
  const g = await link(env, a);
  ok(await send(env, g.id));
  const cookie = await session(env, g);
  const before = ok(await as(env, cookie, "GET", "/presentation/options"));
  env.AGE11_REVIEW_READY = "1";
  assert.deepEqual(ok(await as(env, cookie, "GET", "/presentation/options")), before);
  assert.equal((await review(env, g.id)).approval, null);
});

// Timestamps, ids of time and tokens differ between two runs.
const plain = data => JSON.parse(JSON.stringify(data).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "T").replace(/#[A-Za-z0-9_-]{43}/g, "#token"));
async function age12Run(env, a) {
  const out = [];
  const g = await link(env, a);
  out.push(plain(g), plain(ok(await req(env, "GET", `/admin/applicants/${a}/presentations`))));
  out.push(plain(ok(await send(env, g.id))));
  const cookie = await session(env, g);
  out.push(plain(ok(await as(env, cookie, "GET", "/presentation/options"))));
  out.push((await as(env, cookie, "GET", `/presentation/photos/${rows(env, "SELECT id FROM property_capture_assets ORDER BY id")[0].id}`)).status);
  out.push(plain(ok(await as(env, cookie, "POST", "/presentation/respond", { match_id: matchOf(env, a, HOME), choice: "call_me" }))));
  out.push(plain(ok(await req(env, "POST", `/admin/presentations/${g.id}/revoke`, {}))));
  return out;
}

test("off, AGE-12 reads nothing of the review and answers as switched on before migration 0115", async () => {
  const off = await world({ review: false }), seen = captured(off.env, /presentation_(reviews|receipts)/);
  const answers = await age12Run(off.env, off.a);
  assert.deepEqual(seen, []);
  assert.deepEqual(ok(await req(off.env, "GET", "/admin/presentations/1/review")), { enabled: false });
  assert.equal((await approve(off.env, 1, { snapshot_hash: "0".repeat(64), version: 0 })).status, 404);
  const unmigrated = await world({ schema: { skip: [115] } });
  assert.deepEqual(await age12Run(unmigrated.env, unmigrated.a), answers);
  assert.deepEqual(ok(await req(unmigrated.env, "GET", "/admin/presentations/1/review")), { enabled: false });
  assert.equal((await approve(unmigrated.env, 1, { snapshot_hash: "0".repeat(64), version: 0 })).status, 404);
  // AGE-12 off: AGE-11 has nothing to review either.
  const age12off = await world({ presentations: false });
  assert.deepEqual(ok(await req(age12off.env, "GET", "/admin/presentations/1/review")), { enabled: false });
});

// ANA-06's receipt: a person records that the client confirmed receiving a home of a sent link, with the real time and
// a conversation logged with that client as evidence; corrections and revocations are new revisions with a reason.
const receipt = (env, id, body, who) => req(env, "POST", `/admin/presentations/${id}/receipts`, body, who);
const conversation = async (env, a) => {
  const contact = rows(env, "SELECT contact_id FROM applicants WHERE id = ?", a)[0].contact_id;
  ok(await req(env, "POST", `/admin/contacts/${contact}/conversation`));
  return rows(env, "SELECT id, at FROM events WHERE type = 'contact.conversation' ORDER BY id DESC LIMIT 1")[0];
};

test("a receipt is recorded only on a sent link's home, with a real time and a conversation with that client after sending", async () => {
  const { env, a } = await world();
  const mine = matchOf(env, a, HOME), before = await conversation(env, a);
  const g = await link(env, a);
  await approved(env, g.id);
  const unsent = await receipt(env, g.id, { match_id: mine, revision: 0, status: "verified", received_at: before.at, evidence_event_id: before.id });
  assert.equal(unsent.status, 409);
  ok(await send(env, g.id));
  const sent = rows(env, "SELECT sent_at FROM presentation_grants WHERE id = ?", g.id)[0].sent_at, talk = await conversation(env, a);
  const base = { match_id: mine, revision: 0, status: "verified", received_at: sent, evidence_event_id: talk.id };
  const state = () => ({ m: rows(env, "SELECT * FROM matches ORDER BY id"), a: rows(env, "SELECT * FROM applicants ORDER BY id"),
    g: rows(env, "SELECT * FROM presentation_grants"), o: rows(env, "SELECT * FROM presentation_options") });
  const was = state();
  for (const [label, body, status] of [
    ["unknown time", { ...base, received_at: undefined }, 400],
    ["not a time", { ...base, received_at: "yesterday-ish" }, 400],
    ["future", { ...base, received_at: "2099-01-01T10:00:00.000Z" }, 400],
    ["before sending", { ...base, received_at: "2026-01-01T10:00:00.000Z" }, 400],
    ["conversation before sending", { ...base, evidence_event_id: before.id }, 400],
    ["no evidence", { ...base, evidence_event_id: undefined }, 400],
    ["not a conversation", { ...base, evidence_event_id: rows(env, "SELECT id FROM events WHERE type = 'applicant.presentation_approved'")[0].id }, 400],
    ["another home", { ...base, match_id: matchOf(env, a, OTHER) }, 404],
    ["a reason is needed to correct", { ...base, revision: 1 }, 400],
    ["revoke with nothing in force", { match_id: mine, revision: 0, status: "revoked", reason: "Wrong" }, 409],
  ]) assert.equal((await receipt(env, g.id, body)).status, status, label);
  assert.equal((await call(env, "POST", `/admin/presentations/${g.id}/receipts`, { body: base })).status, 401);
  assert.equal(rows(env, "SELECT COUNT(*) AS n FROM presentation_receipts")[0].n, 0);
  // Two people at once: one receipt.
  const both = await Promise.all([receipt(env, g.id, base), receipt(env, g.id, base, COLLEAGUE)]);
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  const panel = both.find(r => r.status === 200).data;
  assert.equal(panel.review, true);
  assert.deepEqual(panel.conversations.map(c => c.id), [talk.id, before.id]);
  const shown = panel.grants[0].options[0].receipt;
  assert.deepEqual([shown.revision, shown.status, shown.received_at, shown.evidence_event_id], [1, "verified", sent, talk.id]);
  // Correction on a stale revision: 409; with the revision seen and a reason: revision 2.
  assert.equal((await receipt(env, g.id, { ...base, reason: "Time fixed" })).status, 409);
  ok(await receipt(env, g.id, { ...base, revision: 1, received_at: talk.at, reason: "The client gave the exact time" }));
  assert.deepEqual(await readFirstPropertyReceiptFacts(env, a), [{ grant_id: g.id, match_id: mine, listing_id: HOME, received_at: talk.at,
    sent_at: sent, availability_confirmed_at: "2026-11-10T09:30:00.000Z" }]);
  // Revoked: nothing in force for ANA-06; a second revocation is refused.
  ok(await receipt(env, g.id, { match_id: mine, revision: 2, status: "revoked", reason: "Said in error" }));
  assert.equal((await receipt(env, g.id, { match_id: mine, revision: 3, status: "revoked", reason: "Again" })).status, 409);
  assert.deepEqual(await readFirstPropertyReceiptFacts(env, a), []);
  assert.deepEqual(rows(env, "SELECT revision, status, reason FROM presentation_receipts ORDER BY revision"), [
    { revision: 1, status: "verified", reason: null }, { revision: 2, status: "verified", reason: "The client gave the exact time" },
    { revision: 3, status: "revoked", reason: "Said in error" }]);
  // Audit events: ids and states only, never the time, the reason or contact details.
  const events = rows(env, "SELECT data FROM events WHERE type = 'applicant.presentation_receipt' ORDER BY id").map(e => JSON.parse(e.data));
  assert.deepEqual(events.map(e => [e.revision, e.status]), [[1, "verified"], [2, "verified"], [3, "revoked"]]);
  assert.ok(!JSON.stringify(events).includes("Said in error") && !JSON.stringify(events).includes("@"));
  assert.throws(() => run(env, "UPDATE presentation_receipts SET reason = 'x'"), /append-only/);
  // Nothing else changed: no match, search, link or answer.
  assert.deepEqual(state(), was);
  // A home whose match is deleted is gone from the link: no receipt, and its history goes with it.
  run(env, "DELETE FROM matches WHERE id = ?", mine);
  assert.equal((await receipt(env, g.id, { ...base, revision: 3, reason: "Again" })).status, 404);
  assert.equal(rows(env, "SELECT COUNT(*) AS n FROM presentation_receipts")[0].n, 0);
});

test("off, or before migration 0115, receipts are not recorded and ANA-06 reads none", async () => {
  for (const opts of [{ review: false }, { schema: { skip: [115] } }]) {
    const { env, a } = await world(opts);
    const g = await link(env, a);
    assert.equal((await receipt(env, g.id, { match_id: matchOf(env, a, HOME), revision: 0, status: "revoked", reason: "x" })).status, 404);
    assert.equal(await readFirstPropertyReceiptFacts(env, a), null);
    assert.equal("conversations" in ok(await req(env, "GET", `/admin/applicants/${a}/presentations`)), false);
  }
});

// A confirmation that says unknown, written between the checks and the write (a race), straight into the table.
const unknownNow = (env, listing) => run(env, `INSERT INTO availability_confirmations (listing_id, operation, status, confirmed_at, source, channel,
  evidence_ref, recorded_at, recorded_by) VALUES (?, NULL, 'unknown', ?, 'owner', 'phone', 'Race FIXTURE', ?, ?)`, listing, "2026-11-12T09:30:00.000Z",
  "2026-11-12T09:30:00.000Z", ADMIN);
const beforeBatch = (env, marker, effect) => {
  const batch = env.DB.batch.bind(env.DB);
  env.DB.batch = stmts => { if (stmts.some(s => s.sql.includes(marker))) effect(); return batch(stmts); };
};

test("the sent UPDATE itself requires every home still approved, offered and confirmed available, and records the approval sent", async () => {
  const { env, a } = await world();
  const g = await link(env, a);
  await approved(env, g.id);
  beforeBatch(env, "UPDATE presentation_grants", () => unknownNow(env, HOME));
  const raced = await send(env, g.id);
  assert.equal(raced.status, 409);
  assert.deepEqual(rows(env, "SELECT sent_at FROM presentation_grants"), [{ sent_at: null }]);
  assert.equal(rows(env, "SELECT COUNT(*) AS n FROM presentation_sends")[0].n, 0);
  // Sent normally: the approval it went under is recorded.
  const fresh = await world(), g2 = await link(fresh.env, fresh.a), approval = await approved(fresh.env, g2.id);
  ok(await send(fresh.env, g2.id));
  assert.deepEqual(rows(fresh.env, "SELECT s.grant_id, r.version, r.snapshot_hash FROM presentation_sends s JOIN presentation_reviews r ON r.id = s.review_id"),
    [{ grant_id: g2.id, version: 1, snapshot_hash: approval.snapshot_hash }]);
});

test("a link approved but sent while the review was off keeps AGE-12's view when switched on again", async () => {
  const { env, a } = await world();
  const g = await link(env, a);
  await approved(env, g.id);
  run(env, "UPDATE listings SET summary = 'Changed after the approval' WHERE id = ?", HOME);
  env.AGE11_REVIEW_READY = "0";
  ok(await send(env, g.id));
  env.AGE11_REVIEW_READY = "1";
  const cookie = await session(env, g);
  const [o] = ok(await as(env, cookie, "GET", "/presentation/options")).options;
  assert.equal(o.listing.summary, "Changed after the approval"); // AGE-12's live view, not the older approved snapshot
  assert.equal("availability_confirmed_at" in o.listing, false);
  // And a second "I have sent it" answers as AGE-12 does, not "Review and approve".
  const again = await send(env, g.id);
  assert.equal(again.status, 409);
  assert.equal(again.data.error, "This link was already recorded as sent, or was revoked. Reload.");
});

test("an answer is written only while the home is still presentable, checked inside the write", async () => {
  const { env, a } = await world();
  const g = await link(env, a), mine = matchOf(env, a, HOME);
  await approved(env, g.id);
  ok(await send(env, g.id));
  const cookie = await session(env, g);
  beforeBatch(env, "UPDATE presentation_options", () => unknownNow(env, HOME));
  const r = await as(env, cookie, "POST", "/presentation/respond", { match_id: mine, choice: "interested" });
  assert.equal(r.status, 409);
  assert.deepEqual(rows(env, "SELECT choice FROM presentation_options"), [{ choice: null }]);
  assert.equal(rows(env, "SELECT COUNT(*) AS n FROM events WHERE type = 'applicant.presentation_answered'")[0].n, 0);
});

test("a search gets one private proposal to review, with available fresh photos and no duplicate or automatic link", async () => {
  const { pendingPresentationSearches } = await import("../../server/presentation-access.js");
  const { env, a } = await world();
  const panel = async () => ok(await req(env, "GET", `/admin/applicants/${a}/presentations`));
  const pending = () => pendingPresentationSearches(env);
  const fresh = new Date(Date.now() - 3600000).toISOString();
  await confirm(env, HOME, "available", fresh);
  const before = await panel();
  assert.deepEqual(before.suggested, [matchOf(env, a, HOME)], "the older confirmation is left for a person to recheck");
  const head = env.MEDIA.head;
  env.MEDIA.head = () => { throw new Error("no storage reads to count pending reviews"); };
  assert.deepEqual(await pending(), [a]);
  env.MEDIA.head = head;
  for (const stage of ["paused", "agreed", "offer", "lost", "completed"]) {
    run(env, "UPDATE applicants SET stage=? WHERE id=?", stage, a);
    assert.deepEqual(await pending(), [], stage);
    assert.deepEqual((await panel()).suggested, [], stage);
  }
  run(env, "UPDATE applicants SET stage='searching' WHERE id=?", a);
  assert.deepEqual(before.grants, []);
  assert.equal(rows(env, "SELECT id FROM presentation_grants").length, 0);
  const g = await link(env, a);
  assert.deepEqual((await panel()).suggested, [], "a dormant selection must not be suggested a second time");
  assert.deepEqual(await pending(), [a]);
  assert.equal((await send(env, g.id)).status, 409);
  await approved(env, g.id);
  assert.deepEqual(await pending(), []);
  ok(await send(env, g.id));
  assert.deepEqual(await pending(), []);
  assert.deepEqual((await panel()).suggested, []);
  await confirm(env, OTHER, "available", fresh);
  assert.deepEqual((await panel()).suggested, [matchOf(env, a, OTHER)]);
  assert.deepEqual(await pending(), [a]);
  assert.equal(rows(env, "SELECT ref FROM outbound").length, 0);
  run(env, "UPDATE matches SET client_email_ref='new' WHERE listing_id=?", OTHER);
  assert.deepEqual(await pending(), []);
  run(env, "UPDATE matches SET client_email_ref=NULL WHERE listing_id=?", OTHER);
  const q = rows(env, "SELECT id FROM property_capture_assets WHERE media_id='Q1' ORDER BY id DESC")[0].id;
  ok(await req(env, "POST", "/admin/photo-permissions", { asset_id: q, version: 1, status: "revoked" }));
  assert.deepEqual(await pending(), []);
  assert.deepEqual((await panel()).suggested, []);
});

test("private proposal discovery is off without human review and tolerates missing migrations", async () => {
  const { pendingPresentationSearches } = await import("../../server/presentation-access.js");
  for (const through of [63, 86, 115]) {
    const env = Object.assign(makeEnv({ through }), { EST16_AVAILABILITY_READY: "1", SPR03_CAPTURE_READY: "1",
      AGE10_PHOTOS_READY: "1", AGE12_PRESENTATIONS_READY: "1", AGE11_REVIEW_READY: "1" });
    assert.deepEqual(await pendingPresentationSearches(env), []);
  }
  const { env, a } = await world({ review: false });
  await link(env, a);
  assert.deepEqual(await pendingPresentationSearches(env), []);
});

test("Work, Telegram and the panel count one selection without exposing the private grant", async () => {
  const { env, a } = await world();
  Object.assign(env, { HERMES_TRIAGE_READY: "1", HERMES_KEY: "h".repeat(40), HERMES_WORK_KEY: "w".repeat(40) });
  await confirm(env, HOME, "available", new Date(Date.now()-60000).toISOString());
  const work = () => call(env, "POST", "/hermes/work/next", { body: {}, bearer: env.HERMES_WORK_KEY, origin: null });
  const status = async () => ok(await call(env, "GET", "/hermes/status", { bearer: env.HERMES_KEY, origin: null }));
  const panel = async () => ok(await req(env, "GET", "/admin/triage"));
  assert.deepEqual(ok(await work()), { task: null });
  assert.deepEqual((await panel()).proposals.map(p => p.id), [a]);
  assert.equal(rows(env, "SELECT id FROM events WHERE type='hermes.proposal_prepared'").length, 1);
  assert.equal(rows(env, "SELECT id FROM presentation_grants").length, 0);
  assert.equal((await status()).counts.proposals_pending, 1);
  const g = await link(env, a);
  const summary = await status();
  assert.match(summary.summary, /1 private proposal pending approval\nhttps:.*#\/triage\/proposals/);
  assert.doesNotMatch(JSON.stringify(summary), /presentation\/|applicants\/\d|grant_id|private@example/);
  assert.equal((await panel()).proposals.length, 1);
  await approved(env, g.id);
  assert.equal((await status()).counts.proposals_pending, 0);
  assert.equal((await panel()).proposals.length, 0);
  assert.equal(rows(env, "SELECT ref FROM outbound").length, 0);
});

test("the protected queue holds the link until approval, returns a changed draft and retains older pending cases", async () => {
  const { env, a } = await world();
  env.HERMES_TRIAGE_READY = "1";
  const panel = async () => ok(await req(env, "GET", "/admin/triage"));
  const links = async () => ok(await req(env, "GET", `/admin/applicants/${a}/presentations`));
  const g = await link(env, a);
  assert.equal(g.link, undefined);
  assert.equal((await send(env, g.id)).status, 409);
  assert.deepEqual((await panel()).proposals.map(x => x.id), [a]);
  const first = await approved(env, g.id);
  assert.match(first.link, /\/presentation#[A-Za-z0-9_-]{43}$/);
  assert.doesNotMatch(JSON.stringify(await links()), /token_hash|presentation#/);
  assert.equal((await panel()).proposals.length, 0);
  const head = env.MEDIA.head;
  env.MEDIA.head = async () => { throw new Error("storage unavailable"); };
  assert.deepEqual((await panel()).proposals.map(x => x.id), [a], "keep unverified drafts on hold");
  assert.equal((await links()).grants.find(x=>x.id===g.id).needs_review, true);
  env.MEDIA.head = head;
  run(env, "UPDATE listings SET summary='Fixture price changed' WHERE id=?",HOME);
  assert.equal((await send(env,g.id)).status,409);
  assert.deepEqual((await panel()).proposals.map(x => x.id), [a]);
  assert.equal((await links()).grants.find(x=>x.id===g.id).needs_review, true);
  assert.equal((await approved(env,g.id)).link, undefined, "reapproval preserves the existing link");
  assert.deepEqual((await panel()).proposals, []);
  ok(await send(env,g.id));
  await session(env,first);
  const pending = await link(env,a,[OTHER]);
  for (let i=0;i<22;i++) run(env, `INSERT INTO presentation_grants(applicant_id,token_hash,created_at,created_by,revoked_at,revoked_by)
    VALUES(?,lower(hex(randomblob(32))),?,'fixture',?,'fixture')`,a,T0,T0);
  assert.ok((await links()).grants.some(x=>x.id===pending.id));
  assert.equal(rows(env,"SELECT ref FROM outbound").length,0);
});
