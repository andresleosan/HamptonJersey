// PUB-21 (spec 2026-11-05): Properties Queue, the panel's side and Hermes's side of a Drive import.
import test from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, adminCookie, seedListing, seedMedia } from "./listing-client.mjs";
import { fakeDrive, HOUSE } from "./fake-drive.mjs";

const KEY = "k".repeat(40);
const LINK = "https://drive.google.com/drive/u/5/folders/F_HOUSE00001?usp=sharing";
async function setup(t) {
  const d = await fakeDrive(t, HOUSE);
  return { d, env: { ...makeEnv(), ...d.env, HERMES_KEY: KEY } };
}
const admin = async (env, method, path, body) => call(env, method, path, { body, cookie: await adminCookie() });
const hermes = (env, method, path, body) => call(env, method, path, { body, bearer: KEY, origin: null });
const row = (env, id) => env.DB.raw.prepare("SELECT * FROM drive_imports WHERE id = ?").get(id);
const PROPOSAL = { property_txt: "Title: 27 Example Road\nOperation: Sale\nPrice: £675,000\nParish: St Helier",
  sources: { price: "Details.docx" }, conflicts: [{ field: "price", values: [{ value: "£675,000", document: "Details.docx" },
    { value: "£650,000", document: "Old/old.pdf" }] }], photos_folder: null };

const BODY = { title: "27 Example Road", use: "residential", operation: "sale", availability: "for_sale", country: "Jersey" };
const draft = async (env, id, body = BODY) => admin(env, "POST", `/admin/queue/${id}/draft`, body);
async function ready(env) {
  const { data } = await admin(env, "POST", "/admin/queue", { link: LINK, note: "Price from the Word" });
  await hermes(env, "POST", "/hermes/imports/next");
  assert.equal((await hermes(env, "POST", `/hermes/imports/${data.item.id}/proposal`, PROPOSAL)).status, 200);
  return data.item.id;
}

test("sending a folder: a queued row with Drive's name; bad links, long notes and unshared folders refused", async t => {
  const { env } = await setup(t);
  const r = await admin(env, "POST", "/admin/queue", { link: LINK, note: "Use the Word" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.deepEqual([r.data.item.folder_name, r.data.item.status, r.data.duplicate], ["27 Example Road", "queued", null]);
  for (const body of [{ link: "https://example.com/x" }, { link: LINK, note: "x".repeat(2001) },
    { link: "https://drive.google.com/drive/folders/F_MISSING001" }]) {
    const bad = await admin(env, "POST", "/admin/queue", body);
    assert.equal(bad.status, 400, JSON.stringify(body));
  }
  assert.match((await admin(env, "POST", "/admin/queue", { link: "F_MISSING001" })).data.error, /can't open this folder/);
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM drive_imports").get().n, 1);
  const list = await admin(env, "GET", "/admin/queue");
  assert.deepEqual(list.data.items.map(i => i.folder_name), ["27 Example Road"]);
  assert.equal(list.data.items[0].documents, undefined, "Hermes's file list stays on the server");
});

test("the same folder again is flagged, not refused", async t => {
  const { env } = await setup(t);
  await admin(env, "POST", "/admin/queue", { link: LINK });
  assert.deepEqual((await admin(env, "POST", "/admin/queue", { link: LINK })).data.duplicate, { import_id: 1 });
  seedListing(env, { id: "HE-R009", drive_folder_id: "F_HOUSE00001" });
  const r = await admin(env, "POST", "/admin/queue", { link: "F_HOUSE00001" });
  assert.equal(r.status, 201);
  assert.deepEqual(r.data.duplicate, { listing_id: "HE-R009" });
});

test("Hermes: claims once, gets the documents without Records, reads only its own files", async t => {
  const { env, d } = await setup(t);
  assert.deepEqual((await hermes(env, "POST", "/hermes/imports/next")).data, { import: null });
  await admin(env, "POST", "/admin/queue", { link: LINK, note: "Price from the Word" });
  const r = await hermes(env, "POST", "/hermes/imports/next");
  assert.equal(r.data.import.note, "Price from the Word");
  assert.deepEqual(r.data.import.documents.map(x => x.path), ["Details.docx", "Notes", "Old/old.pdf"]);
  assert.equal(r.data.import.requested_by, undefined, "never who sent it");
  assert.deepEqual((await hermes(env, "POST", "/hermes/imports/next")).data, { import: null });
  const f = await hermes(env, "GET", "/hermes/imports/1/files/D_DETAILS001");
  assert.equal(f.status, 200);
  assert.equal(f.text, "Asking price £675,000");
  const before = d.calls.length;
  for (const id of ["P_A000000001", "D_SECRET0001", "D_UNKNOWN001"])
    assert.equal((await hermes(env, "GET", `/hermes/imports/1/files/${id}`)).status, 404, id);
  assert.equal(d.calls.length, before, "nothing asked of Drive for a file outside the list");
  assert.equal((await call(env, "POST", "/hermes/imports/next", { origin: null })).status, 401);
});

test("Hermes's proposal: the Edited photos chosen by the app, warnings kept", async t => {
  const { env } = await setup(t);
  await admin(env, "POST", "/admin/queue", { link: LINK });
  assert.equal((await hermes(env, "POST", "/hermes/imports/1/proposal", PROPOSAL)).status, 409, "not claimed yet");
  await hermes(env, "POST", "/hermes/imports/next");
  assert.equal((await hermes(env, "POST", "/hermes/imports/1/proposal", { ...PROPOSAL, property_txt: "x".repeat(100 * 1024 + 1) })).status, 400);
  assert.equal((await hermes(env, "POST", "/hermes/imports/1/proposal", { ...PROPOSAL, conflicts: "no" })).status, 400);
  assert.equal((await hermes(env, "POST", "/hermes/imports/1/proposal", PROPOSAL)).status, 200);
  const r = row(env, 1), result = JSON.parse(r.result);
  assert.equal(r.status, "ready");
  assert.deepEqual(result.photos.map(p => p.name), ["a.jpg", "b.png", "c.heic"]);
  assert.equal(result.photos_folder, "Edited");
  assert.ok(result.warnings.some(w => /Several "Edited" folders/.test(w)));
  assert.equal(result.conflicts[0].values.length, 2);
  // The note named the other Edited folder.
  await admin(env, "POST", "/admin/queue", { link: LINK });
  await hermes(env, "POST", "/hermes/imports/next");
  await hermes(env, "POST", "/hermes/imports/2/proposal", { ...PROPOSAL, photos_folder: "Edited Photos" });
  assert.deepEqual(JSON.parse(row(env, 2).result).photos.map(p => p.name), ["old.jpg"]);
});

test("PUB-21: the documents the reader couldn't read are stored with the proposal and reach the panel; none is as before", async t => {
  const { env } = await setup(t);
  const claim = async () => { await admin(env, "POST", "/admin/queue", { link: LINK }); await hermes(env, "POST", "/hermes/imports/next"); };
  await claim();
  const unread = [{ name: "Scans/lease.pdf", reason: "no_text" }, { name: "Floor plan.dwg", reason: "unsupported_type" }];
  assert.equal((await hermes(env, "POST", "/hermes/imports/1/proposal", { ...PROPOSAL, unread })).status, 200);
  assert.deepEqual(JSON.parse(row(env, 1).result).unread, unread);
  const { data } = await admin(env, "GET", "/admin/queue");
  assert.deepEqual(data.items.find(i => i.id === 1).result.unread, unread);
  await claim(); // a proposal without the list behaves as today
  assert.equal((await hermes(env, "POST", "/hermes/imports/2/proposal", PROPOSAL)).status, 200);
  assert.equal(JSON.parse(row(env, 2).result).unread, undefined);
  assert.equal((await hermes(env, "POST", "/hermes/imports/2/proposal", PROPOSAL)).status, 409, "already ready");
});

test("PUB-21: an oversized or unknown unread list is refused with a 400 and nothing is stored", async t => {
  const { env } = await setup(t);
  await admin(env, "POST", "/admin/queue", { link: LINK });
  await hermes(env, "POST", "/hermes/imports/next");
  const doc = { name: "a.pdf", reason: "no_text" };
  const bad = [Array.from({ length: 51 }, () => doc), [{ name: "x".repeat(201), reason: "no_text" }], [{ name: "", reason: "no_text" }],
    [{ name: "a.pdf", reason: "because" }], [{ name: "a.pdf" }], [{ name: 5, reason: "no_text" }], [null], "no_text", { 0: doc },
    [{ name: "a.pdf", reason: "constructor" }], [{ name: "a.pdf", reason: ["no_text"] }]];
  for (const unread of bad) assert.equal((await hermes(env, "POST", "/hermes/imports/1/proposal", { ...PROPOSAL, unread })).status, 400, JSON.stringify(unread).slice(0, 60));
  assert.equal(row(env, 1).status, "working");
  assert.equal(row(env, 1).result, null);
  const fifty = Array.from({ length: 50 }, (_, i) => ({ name: "x".repeat(200), reason: "download_failed", i }));
  assert.equal((await hermes(env, "POST", "/hermes/imports/1/proposal", { ...PROPOSAL, unread: fifty })).status, 200, "50 of 200 characters is the limit");
  assert.deepEqual(JSON.parse(row(env, 1).result).unread[0], { name: "x".repeat(200), reason: "download_failed" }, "only name and reason are kept");
});

test("a claim not finished in 5 minutes is taken again; the third fails", async t => {
  const { env } = await setup(t);
  await admin(env, "POST", "/admin/queue", { link: LINK });
  const back = () => env.DB.raw.prepare("UPDATE drive_imports SET claimed_at = '2026-01-01T00:00:00.000Z'").run();
  for (let i = 0; i < 3; i++) { assert.ok((await hermes(env, "POST", "/hermes/imports/next")).data.import); back(); }
  assert.deepEqual((await hermes(env, "POST", "/hermes/imports/next")).data, { import: null });
  assert.equal(row(env, 1).status, "failed");
  assert.match(row(env, 1).error, /didn't finish in 15 minutes/);
  assert.equal((await admin(env, "POST", "/admin/queue/1/retry")).status, 200);
  assert.deepEqual([row(env, 1).status, row(env, 1).attempts], ["queued", 0]);
  assert.equal((await admin(env, "POST", "/admin/queue/1/retry")).status, 409, "only a failed one");
});

test("review: one draft per row, made and linked by the server; the photo proxy serves only its photos", async t => {
  const { env, d } = await setup(t);
  const id = await ready(env);
  const p = await admin(env, "GET", `/admin/queue/${id}/photo/P_A000000001`);
  assert.equal(p.status, 200);
  assert.equal(p.text, "bytes P_A000000001");
  assert.equal((await admin(env, "GET", `/admin/queue/${id}/photo/P_C000000001`)).text, "thumb P_C000000001 4000");
  const before = d.calls.length;
  for (const f of ["P_LOOSE00001", "P_RAW0000001", "D_DETAILS001"])
    assert.equal((await admin(env, "GET", `/admin/queue/${id}/photo/${f}`)).status, 404, f);
  assert.equal(d.calls.length, before);
  const r = await draft(env, id);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const lid = r.data.id;
  assert.deepEqual([row(env, id).status, row(env, id).listing_id], ["review", lid]);
  assert.equal(env.DB.raw.prepare("SELECT drive_folder_id FROM listings WHERE id = ?").get(lid).drive_folder_id, "F_HOUSE00001");
  const again = await draft(env, id);
  assert.equal(again.status, 409);
  assert.equal(again.data.listing_id, lid, "the second person is sent to the first one's draft");
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM listings").get().n, 1, "no second listing");
  assert.deepEqual((await admin(env, "GET", `/admin/listings/${lid}`)).data.queue, { id, status: "review" });
  assert.equal((await admin(env, "POST", `/admin/queue/${id}/listing`, { listing_id: "HE-R050" })).status, 404,
    "no route to tie another listing to a row");
});

test("a draft the server refuses leaves the row ready for the same person to try again", async t => {
  const { env } = await setup(t);
  const id = await ready(env);
  const bad = await draft(env, id, { ...BODY, title: "" });
  assert.equal(bad.status, 400);
  assert.equal(row(env, id).status, "ready");
  assert.equal((await draft(env, id)).status, 201);
});

test("Approve and publish: the minimum, then the website; the plain Publish is closed meanwhile", async t => {
  const { env } = await setup(t);
  const id = await ready(env);
  const lid = (await draft(env, id, { ...BODY, parish: "St Helier", description: "A period town house.", sale_price: 675000, currency: "GBP" })).data.id;
  assert.equal(lid, "HE-R001");
  assert.equal((await admin(env, "POST", "/admin/listings/HE-R001/publish")).status, 409);
  const no = await admin(env, "POST", `/admin/queue/${id}/approve`);
  assert.equal(no.status, 400);
  assert.deepEqual(no.data.missing, ["A photo"]);
  seedMedia(env, { id: "A00050", listing_id: "HE-R001", origin: "upload" });
  const ok = await admin(env, "POST", `/admin/queue/${id}/approve`);
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(env.DB.raw.prepare("SELECT published FROM listings WHERE id = 'HE-R001'").get().published, 1);
  assert.equal(row(env, id).status, "published");
  assert.equal((await admin(env, "POST", `/admin/queue/${id}/approve`)).status, 409);
  assert.equal((await admin(env, "POST", `/admin/queue/${id}/discard`)).status, 409, "a published one stays");
});

test("the minimum lists everything missing", async t => {
  const { env } = await setup(t);
  const id = await ready(env);
  await draft(env, id, { ...BODY, location: null });
  assert.deepEqual((await admin(env, "POST", `/admin/queue/${id}/approve`)).data.missing, ["Price", "Parish", "A photo", "Description"]);
});

test("an international listing publishes without a parish: only Jersey has parishes", async t => {
  const { env } = await setup(t);
  const id = await ready(env);
  const lid = (await draft(env, id, { ...BODY, country: "France", description: "A stone presbytery.", sale_price: 450000, currency: "EUR" })).data.id;
  seedMedia(env, { id: "A00051", listing_id: lid, origin: "upload" });
  const ok = await admin(env, "POST", `/admin/queue/${id}/approve`);
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(env.DB.raw.prepare("SELECT published FROM listings WHERE id = ?").get(lid).published, 1);
});

test("Discard removes the unpublished draft and its photos", async t => {
  const { env } = await setup(t);
  const id = await ready(env);
  const lid = (await draft(env, id)).data.id;
  seedMedia(env, { id: "A00052", listing_id: lid, origin: "upload", r2_key: "media/x.jpg", thumb_key: "thumbs/x.jpg" });
  env.MEDIA.store.set("media/x.jpg", { body: "x" });
  assert.equal((await admin(env, "POST", `/admin/queue/${id}/discard`)).status, 200);
  assert.equal(row(env, id).status, "discarded");
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM listings WHERE id = ?").get(lid).n, 0);
  assert.equal(env.MEDIA.store.has("media/x.jpg"), false);
});

test("Records in any spelling is never read, nor sent as the folder itself; a null body is a 400", async t => {
  const { env } = await setup(t);
  const d2 = await fakeDrive(t, { ...HOUSE, F_OLDREC0001: { name: "Old records", parent: "F_HOUSE00001" },
    D_INOLDREC01: { name: "lease.pdf", mimeType: "application/pdf", parent: "F_OLDREC0001" },
    D_RECFILE001: { name: "Records 2024.pdf", mimeType: "application/pdf", parent: "F_HOUSE00001" },
    F_INRECORDS1: { name: "Contracts", parent: "F_RECORDS001" } });
  const env2 = { ...env, ...d2.env };
  const sent = await admin(env2, "POST", "/admin/queue", { link: "F_RECORDS001" });
  assert.equal(sent.status, 400);
  assert.match(sent.data.error, /Records/);
  const inside = await admin(env2, "POST", "/admin/queue", { link: "F_INRECORDS1" });
  assert.equal(inside.status, 400, "a folder inside Records is refused too");
  assert.match(inside.data.error, /Records/);
  await admin(env2, "POST", "/admin/queue", { link: LINK });
  const docs = (await hermes(env2, "POST", "/hermes/imports/next")).data.import.documents.map(x => x.path);
  assert.deepEqual(docs, ["Details.docx", "Notes", "Old/old.pdf"]);
  assert.ok(!d2.calls.some(c => c.includes("F_OLDREC0001")), "Old records is never opened");
  assert.equal((await call(env2, "POST", "/admin/queue", { body: null, cookie: await adminCookie() })).status, 400);
});

test("an Internal folder is never read, nor sent as the folder itself or from inside it", async t => {
  const { env } = await setup(t);
  const d2 = await fakeDrive(t, { ...HOUSE, F_INTERNAL01: { name: "Internal Data (Don't Advertise)", parent: "F_HOUSE00001" },
    D_ININTERN01: { name: "rents.pdf", mimeType: "application/pdf", parent: "F_INTERNAL01" },
    F_ININTERN02: { name: "Plans", parent: "F_INTERNAL01" } });
  const env2 = { ...env, ...d2.env };
  for (const link of ["F_INTERNAL01", "F_ININTERN02"]) {
    const sent = await admin(env2, "POST", "/admin/queue", { link });
    assert.equal(sent.status, 400, link);
    assert.match(sent.data.error, /Internal/);
  }
  await admin(env2, "POST", "/admin/queue", { link: LINK });
  const imp = (await hermes(env2, "POST", "/hermes/imports/next")).data.import;
  assert.deepEqual(imp.documents.map(x => x.path), ["Details.docx", "Notes", "Old/old.pdf"]);
  assert.ok(imp.skipped.some(s => /^Folders not read: .*Internal Data/.test(s)), imp.skipped.join("|"));
});

test("a Drive failure while Hermes claims is kept as the reason when the row fails", async t => {
  const { env } = await setup(t);
  await admin(env, "POST", "/admin/queue", { link: LINK });
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init) => (String(input).includes("in+parents") || String(input).includes("in%20parents")
    ? new Response("busy", { status: 503 }) : real(input, init));
  assert.equal((await hermes(env, "POST", "/hermes/imports/next")).status, 502);
  globalThis.fetch = real;
  assert.match(row(env, 1).error, /Google Drive/);
  env.DB.raw.prepare("UPDATE drive_imports SET claimed_at = '2026-01-01T00:00:00.000Z', attempts = 3").run();
  await hermes(env, "POST", "/hermes/imports/next");
  assert.equal(row(env, 1).status, "failed");
  assert.match(row(env, 1).error, /Google Drive/);
});

// Master plan (10-Nov-2026): the Drive connection is postponed. Without PUB21_DRIVE_READY=1 no folder goes to Hermes,
// while the imports already here can still be reviewed.
test("paused without its switch: nothing is sent to or read by Hermes, the review side stays", async t => {
  const { env } = await setup(t);
  const id = await ready(env), at = new Date().toISOString(); // within the queue's 14 days, whatever the day
  env.DB.raw.prepare("INSERT INTO drive_imports (folder_id, folder_name, note, requested_by, created_at, status) VALUES ('F_X', 'Queued house', '', 'a@example.test', ?, 'queued')").run(at);
  env.DB.raw.prepare("INSERT INTO drive_imports (folder_id, folder_name, note, requested_by, created_at, status, error) VALUES ('F_Y', 'Failed house', '', 'a@example.test', ?, 'failed', 'x')").run(at);
  delete env.PUB21_DRIVE_READY;
  const list = await admin(env, "GET", "/admin/queue");
  assert.equal(list.status, 200);
  assert.equal(list.data.paused, true);
  assert.equal(list.data.items.length, 3);
  assert.equal((await admin(env, "POST", "/admin/queue", { link: LINK, note: "" })).status, 503);
  assert.equal((await admin(env, "POST", `/admin/queue/${id + 2}/retry`)).status, 503);
  assert.deepEqual((await hermes(env, "POST", "/hermes/imports/next")).data, { import: null });
  assert.equal(row(env, id + 1).status, "queued");
  assert.equal((await hermes(env, "GET", `/hermes/imports/${id}/files/F_DOC0000001`)).status, 503);
  assert.equal((await hermes(env, "POST", `/hermes/imports/${id}/proposal`, PROPOSAL)).status, 503);
  assert.equal((await draft(env, id)).status, 201, "an import already proposed can still become a draft");
  env.PUB21_DRIVE_READY = "1";
  assert.equal((await admin(env, "GET", "/admin/queue")).data.paused, false);
});
