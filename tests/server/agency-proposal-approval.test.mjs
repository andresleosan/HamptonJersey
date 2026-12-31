import test from "node:test";
import assert from "node:assert/strict";
import { makeEnv, seedListing, seedMedia, call, adminCookie, ORIGIN, T0 } from "./helpers.mjs";
import { recomputeForApplicant } from "../../server/match-store.js";
import { snapshotOf, suitablePhotos } from "../../server/private-presentations.js";
import { sha256 } from "../../server/http.js";
import { approveAgencyDraft } from "../../server/agency-proposal-approval.js";

const admin = "admin@example.test", other = "colleague@example.test", listing = "HE-R001";
const request = new Request(ORIGIN + "/api/admin/agency-proposal", { method: "POST" });
const once = (env, sql, ...args) => env.DB.raw.prepare(sql).get(...args);
const run = (env, sql, ...args) => env.DB.raw.prepare(sql).run(...args);
const sign = ({ env, d }, by = admin) => approveAgencyDraft(env, by, d, request);
const at = minutes => new Date(Date.now() + minutes * 60000).toISOString();
const inbound = (env, key, time) => run(env, `INSERT INTO email_inbound
  (dedupe_key,sender,header_from,text,html_only,truncated,outbound_id,received_at,reply_kind)
  VALUES (?,'desk@agency.example.test','desk@agency.example.test','Fixture reply',0,0,10,?,'human')`, key, time);

async function setup(t) {
  const env = Object.assign(makeEnv(), { EST16_AVAILABILITY_READY: "1", SPR03_CAPTURE_READY: "1",
    AGE10_PHOTOS_READY: "1", AGE11_REVIEW_READY: "1", AGE12_PRESENTATIONS_READY: "1",
    AGE16_ACCEPT_EMAIL_READY: "1", AGE17_AGENCY_ENQUIRY_READY: "1", AGE17_CLIENT_LINK_EMAIL_READY: "0" });
  seedListing(env, { id: listing, operation: "rent", availability: "to_let", matchable: 1, published: 0,
    sale_price: null, rent: 1250, rent_period: "month", housing_category: "registered", summary: "Fixture flat" });
  seedMedia(env, { id: "P1", listing_id: listing, r2_key: "uploads/P1.png", origin: "upload", created_by: admin, public: 0 });
  env.MEDIA.store.set("uploads/P1.png", { body: new Uint8Array([1,2,3,4]), type: "image/png" });
  const cookie = await adminCookie(), confirmed_at = at(-5);
  const confirmation = await call(env, "POST", `/admin/listings/${listing}/availability`, { cookie,
    body: { status: "available", confirmed_at, source: "agency", channel: "email", evidence_ref: "fixture", scope: "property" } });
  assert.equal(confirmation.status, 201, confirmation.text);
  const asset = once(env, "SELECT id FROM property_capture_assets WHERE media_id='P1'");
  const photo = await call(env, "POST", "/admin/photo-permissions", { cookie,
    body: { asset_id: asset.id, version: 0, status: "private_approved", basis: "own" } });
  assert.equal(photo.status, 200, photo.text);
  run(env, `INSERT INTO contacts(id,name,email,last_activity_at,created_at,updated_at)
    VALUES(4,'Fixture applicant','person@example.test',?1,?1,?1)`, T0);
  run(env, `INSERT INTO applicants(id,contact_id,operation,stage,source,budget_max,bedrooms_min,
    pets,created_at,updated_at,requirement_priorities) VALUES(3,4,'rent','searching','web',2000,2,'[{"kind":"none"}]',?1,?1,?2)`,
    T0, JSON.stringify({ version: 1, values: { bedrooms: "must", budget: "must" }, unknown: [] }));
  await recomputeForApplicant(env, 3, "system");
  run(env, `INSERT INTO outbound(id,ref,dedupe_key,template,entity_id,version,recipient,recipient_hash,status,
    approved_at,created_at,updated_at) VALUES(10,'ref','out','agency_check','13',1,'desk@agency.example.test',
    'fixture','accepted',?1,?1,?1)`, at(-8));
  run(env,"INSERT INTO bus28_checks(listing_id,url,state,checked_at) VALUES(?,'https://agency.example.test/1','listed',?)",listing,at(-3));
  inbound(env, "original", at(-6));
  const sourceEvent = run(env, `INSERT INTO events(at,actor,entity_type,entity_id,type,data)
    VALUES(?,'hermes:agency','applicant','3','hermes.agency_proposal_ready','{"source":10,"reply":1,"listing":"HE-R001"}')`, at(-1));
  run(env, `INSERT INTO notifications(id,event_id,category,title,action_required,created_at,task_key,target_kind,target_id,assigned_to)
    VALUES(81,?,'task','Review the selection',1,?,'hermes:proposal:fixture','applicant','3',?)`,
    sourceEvent.lastInsertRowid, at(-1), admin);
  const d = { applicant: 3, listing, notice: 81, source: 10, reply: 1, confirmed_at,
    ...once(env, `SELECT m.id AS match,a.match_inputs_revision AS inputs,a.matches_revision AS revision,
      COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=m.listing_id),0) AS stock
      FROM matches m JOIN applicants a ON a.id=m.applicant_id WHERE m.applicant_id=3`),
    photos: await suitablePhotos(env, listing),
    home: once(env, "SELECT title,location,bedrooms,bathrooms,operation,sale_price,rent,rent_period,currency,summary FROM listings") };
  assert.equal(d.photos.length, 1);
  assert.ok(d.match);
  t.after(() => env.DB.raw.close());
  return { env, d };
}

function untouched(env) {
  assert.equal(once(env, "SELECT count(*) n FROM outbound").n, 1);
  assert.equal(once(env, "SELECT count(*) n FROM consultations").n, 0);
  assert.equal(once(env, "SELECT count(*) n FROM presentation_sends").n, 0);
  assert.equal(once(env, "SELECT count(*) n FROM notifications WHERE category='matched' AND resolved_at IS NULL").n, 1);
}
function unsigned(env) {
  untouched(env);
  assert.equal(once(env, "SELECT status FROM matches").status, "found");
  assert.equal(once(env, "SELECT count(*) n FROM presentation_reviews").n, 0);
  assert.equal(once(env, `SELECT count(*) n FROM events WHERE type IN
    ('match.reviewed','applicant.presentation_approved','hermes.agency_proposal_signed')`).n, 0);
}
function atWrite(env, change) {
  const batch = env.DB.batch.bind(env.DB);
  let done = false;
  env.DB.batch = statements => {
    if (!done && statements.some(s => /INSERT INTO presentation_grants/i.test(s.sql))) {
      done = true;
      change(env);
    }
    return batch(statements);
  };
  return () => assert.ok(done, "interleaving ran before the write");
}

test("one staff approval signs exactly the preview, without the Accept emails, delivery or task closure", async t => {
  const input = await setup(t), { env, d } = input;
  const { grant_id, link } = await sign(input);
  assert.match(link, /^https:\/\/hampton\.test\/presentation#[\w-]{43}$/);
  const token = new URL(link).hash.slice(1), grant = once(env, "SELECT * FROM presentation_grants");
  assert.equal(grant.id, grant_id);
  assert.equal(grant.created_by, admin);
  assert.equal(grant.token_hash, await sha256(token));
  assert.equal(grant.sent_at, null);
  assert.equal(grant.revoked_at, null);
  assert.equal((await call(env, "POST", "/presentation/session", { body: { token } })).status, 404);
  const review = once(env, "SELECT * FROM presentation_reviews WHERE grant_id=?", grant_id);
  const current = await snapshotOf(env, grant_id);
  assert.deepEqual(current.blockers, []);
  assert.equal(review.approved_by, admin);
  assert.equal(review.snapshot_hash, current.snapshot_hash);
  assert.deepEqual(JSON.parse(review.snapshot).homes, [{ match_id: d.match, listing_id: listing,
    ...d.home, availability_confirmed_at: d.confirmed_at, photos: d.photos }]);
  const match = once(env, "SELECT * FROM matches");
  assert.equal(match.status, "shortlisted");
  assert.equal(match.reviewed_by, admin);
  assert.equal(match.client_email_ref, null);
  assert.equal(match.agency_email_ref, null);
  assert.equal(once(env, "SELECT first_reviewed_at FROM applicants").first_reviewed_at, match.reviewed_at);
  const audit = once(env, "SELECT actor,data FROM events WHERE type='hermes.agency_proposal_signed'");
  assert.equal(audit.actor, admin);
  assert.deepEqual(JSON.parse(audit.data), { version: 1, grant_id, notice: d.notice, match_id: d.match,
    listing_id: d.listing, source: d.source, reply: d.reply, inputs: d.inputs, stock: d.stock });
  assert.ok(once(env, "SELECT 1 FROM events WHERE actor=? AND type='applicant.presentation_approved'", admin));
  assert.equal(once(env, "SELECT count(*) n FROM events WHERE instr(data,?)>0", token).n, 0);
  assert.equal(once(env, "SELECT resolved_at FROM notifications WHERE id=81").resolved_at, null);
  untouched(env);
});

test("any current administrator can sign and competing administrators create only one grant", async t => {
  const input = await setup(t), { env } = input;
  for (const who of ["removed@example.test", "hermes:agency"]) await assert.rejects(sign(input, who), { status: 409 });
  unsigned(env);
  const results = await Promise.allSettled([sign(input), sign(input, other)]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(results.find(r => r.status === "rejected").reason.status, 409);
  for (const table of ["presentation_grants","presentation_reviews","presentation_options"])
    assert.equal(once(env, "SELECT COUNT(*) n FROM " + table).n, 1);
  untouched(env);
});

test("changes after preview are rechecked in the signing transaction, including reply ties and photo rights", async t => {
  for (const sql of [
    "DELETE FROM admins WHERE email='admin@example.test'",
    "UPDATE notifications SET resolved_at='closed' WHERE id=81",
    "UPDATE bus28_checks SET state='gone'",
    "UPDATE notifications SET task_key='manual' WHERE id=81",
    "UPDATE applicants SET matches_revision=matches_revision+1",
    "UPDATE applicants SET stage='paused'",
    "UPDATE listings SET summary='A different description'",
    "UPDATE listings SET rent=1750",
    "UPDATE matches SET client_email_ref='new'",
    "UPDATE property_capture_assets SET state='failed'",
    `INSERT INTO image_permissions(listing_id,media_id,version,status,capture_id,asset_id,original_etag,original_bytes,source,reviewed_by,reviewed_at)
      SELECT listing_id,media_id,2,'revoked',capture_id,asset_id,original_etag,original_bytes,source,reviewed_by,reviewed_at FROM image_permissions`,
    `INSERT INTO email_inbound(dedupe_key,html_only,truncated,outbound_id,received_at)
      SELECT 'second',0,0,outbound_id,received_at FROM email_inbound`,
    `INSERT INTO availability_confirmations(listing_id,status,confirmed_at,source,channel,evidence_ref,recorded_at,recorded_by)
      SELECT listing_id,'unknown',confirmed_at,source,channel,'conflicting',recorded_at,recorded_by FROM availability_confirmations`,
  ]) {
    const input = await setup(t), { env } = input;
    const ran = atWrite(env, e => run(e, sql));
    await assert.rejects(sign(input), { status: 409 }, sql);
    ran();
    unsigned(env);
    assert.equal(once(env, "SELECT count(*) n FROM presentation_grants").n, 0, sql);
  }
});

test("a missing stored photo or different preview cannot be silently substituted", async t => {
  for (const modify of [
    ({ env }) => env.MEDIA.store.clear(),
    ({ d }) => { d.home.title = "Different preview"; },
    ({ d }) => { d.photos[0].label = "Different label"; },
    ({ d }) => { d.confirmed_at = at(-12); },
    ({ d }) => { d.inputs++; },
    ({ d }) => { d.stock++; },
    ({ d }) => { d.photos = []; },
  ]) {
    const input = await setup(t);
    modify(input);
    await assert.rejects(sign(input), { status: 409 });
    unsigned(input.env);
    assert.equal(once(input.env, "SELECT count(*) n FROM presentation_grants").n, 0);
  }
});

test("another draft or a competing grant id never leaves a partial decision", async t => {
  for (const same of [true, false]) {
    const input = await setup(t), { env, d } = input;
    const ran = atWrite(env, e => {
      run(e, "INSERT INTO presentation_grants(applicant_id,token_hash,created_by,created_at) VALUES(3,?,?,?)", "x".repeat(64), other, T0);
      if (same) run(e, "INSERT INTO presentation_options(grant_id,match_id,listing_id,position) VALUES(1,?,?,0)", d.match, listing);
    });
    await assert.rejects(sign(input), { status: 409 });
    ran();
    unsigned(env);
    assert.equal(once(env, "SELECT count(*) n FROM presentation_grants").n, 1);
  }
});

test("if the native review cannot be saved the rest rolls back too", async t => {
  const input = await setup(t), { env } = input;
  env.DB.raw.exec("CREATE TRIGGER blocked BEFORE INSERT ON presentation_reviews BEGIN SELECT RAISE(ABORT,'fixture'); END");
  await assert.rejects(sign(input), /fixture/);
  unsigned(env);
  assert.equal(once(env, "SELECT count(*) n FROM presentation_grants").n, 0);
});

test("the link is withheld if storage changes immediately after the signature", async t => {
  const input = await setup(t), { env } = input;
  const batch = env.DB.batch.bind(env.DB);
  const photo = env.MEDIA.store.get("uploads/P1.png");
  env.DB.batch = async statements => {
    const result = await batch(statements);
    if (statements.some(s => /INSERT INTO presentation_reviews/i.test(s.sql))) env.MEDIA.store.clear();
    return result;
  };
  await assert.rejects(sign(input), { status: 409 });
  assert.equal(once(env, "SELECT sent_at FROM presentation_grants").sent_at, null);
  assert.ok(once(env, "SELECT revoked_at FROM presentation_grants").revoked_at);
  assert.equal(once(env, "SELECT status FROM matches").status, "found");
  assert.equal(once(env,"SELECT COUNT(*) n FROM events WHERE type='hermes.agency_proposal_withheld'").n,1);
  untouched(env);
  env.DB.batch=batch;
  env.MEDIA.store.set("uploads/P1.png",photo);
  // A new preview reads the match list revision after the status changes.
  input.d.revision=once(env,'SELECT matches_revision FROM applicants WHERE id=3').matches_revision;
  assert.ok((await sign(input)).link);
  assert.equal(once(env,"SELECT COUNT(*) n FROM presentation_grants WHERE revoked_at IS NULL").n,1);
});

test("a missing provenance event must never leave an ordinary unsigned grant", async t => {
  const input = await setup(t), { env } = input;
  env.DB.raw.exec(`CREATE TRIGGER missing_provenance BEFORE INSERT ON events
    WHEN NEW.type='hermes.agency_proposal_signed' BEGIN SELECT RAISE(IGNORE); END`);
  await assert.rejects(sign(input), { status: 409 });
  unsigned(env);
  assert.equal(once(env, "SELECT count(*) n FROM presentation_grants").n, 0);
});
