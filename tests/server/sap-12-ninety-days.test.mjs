// SAP-12: an active search gets one fixed-text email 90 days after it was registered, or after the client last
// confirmed; with no confirmation recorded 14 days on, the team gets one Inbox task to call them. A confirmation restarts
// the 90 days. The search is never paused, closed or archived by this, and matching goes on. Off, nothing changes.
// Every date comes from this run's own clock. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { makeEnv, call, adminCookie, seedListing, captured, plan } from "./helpers.mjs";
import { sha256 } from "../../server/http.js";
import { claimForHermes } from "../../server/email.js";
import { ninetyEmail, ninetyDaysPass } from "../../server/ninety-days.js";
import { lookingSql } from "../../server/ninety-days-check.js";
import worker from "../../server/jobs.js";

const read = file => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const DAY = 864e5, NOW = Date.now(), at = days => new Date(NOW + days * DAY).toISOString();
const run = (env, sql, ...a) => env.DB.raw.prepare(sql).run(...a);
const rows = (env, sql, ...a) => env.DB.raw.prepare(sql).all(...a).map(r => ({ ...r }));
const row = (env, sql, ...a) => rows(env, sql, ...a)[0];
const outbound = env => rows(env, "SELECT * FROM outbound WHERE template = 'search_ninety_days' ORDER BY id");
const state = (env, id) => row(env, "SELECT ninety_notice_at AS notice, ninety_confirmed_at AS confirmed, ninety_task_at AS task FROM applicants WHERE id = ?", id);
const history = (env, id) => rows(env, "SELECT type, actor FROM events WHERE entity_type = 'applicant' AND entity_id = ? ORDER BY id", String(id));
const tasks = (env, id) => rows(env, `SELECT task_key, category, title, task_reason, action_required, resolved_at, resolved_by, closed_by_source
  FROM notifications WHERE target_kind = 'applicant' AND target_id = ? AND task_key GLOB 'ninety-days:*' ORDER BY id`, String(id));
// The task as the Inbox shows it to the team.
const inbox = async (env, box = "action") => (await call(env, "GET", `/admin/notifications?box=${box}`, { cookie: await adminCookie() })).data.notifications;
const ADMIN = "admin@example.test";
const version = (env, id) => row(env, "SELECT updated_at FROM applicants WHERE id = ?", id).updated_at;
const detail = async (env, id) => (await call(env, "GET", `/admin/applicants/${id}`, { cookie: await adminCookie() })).data;
// The search page's one action, on the version the person is looking at.
const confirm = async (env, id, { updated_at = version(env, id), cookie } = {}) => call(env, "POST", `/admin/applicants/${id}/still-searching`,
  { cookie: cookie === undefined ? await adminCookie() : cookie, body: { updated_at } });
// A save of the search's criteria from its page, with the tick that the client agreed.
const saveCriteria = async (env, id, change, confirmed = true) => call(env, "PUT", `/admin/applicants/${id}`, { cookie: await adminCookie(),
  body: { ...change, updated_at: version(env, id), ...(confirmed && { criteria_confirmation: { confirmed: true } }) } });
// What a person does on the search's page: resolve it or make it active again, and move its stage.
const setSearch = async (env, id, to) => call(env, "POST", `/admin/applicants/${id}/search`, { cookie: await adminCookie(),
  body: { state: to, reason: to === "resolved" ? "Found a property" : "Looking again", updated_at: version(env, id) } });
const setStage = async (env, id, stage) => call(env, "PUT", `/admin/applicants/${id}`, { cookie: await adminCookie(),
  body: { stage, ...(stage === "lost" && { lost_reason: "Stopped answering" }), updated_at: version(env, id) } });
const ok = r => { assert.equal(r.status, 200, r.text); return r.data; };
// Hermes's mail carrier at its door, with a key of this run only.
const KEY = "sap12-mail-key-sap12-mail-key-0123456789";
const carrier = env => Object.assign(env, { HERMES_KEY: "sap12-door-key-sap12-door-key-0123456789", HERMES_MAIL_KEY: KEY });
const door = (env, path, body) => call(env, "POST", `/hermes${path}`, { body, bearer: KEY, origin: null });
// The clock's pass as the tick of that day would run it: `day` days from now.
const tick = (env, day = 0) => ninetyDaysPass(env, NOW + day * DAY);

// The app's email as production has it: sent by Hermes's carrier from Hampton's Gmail, switched on in Settings.
function world({ on = true } = {}) {
  const env = Object.assign(makeEnv(), { HERMES_MAIL_READY: "1" }, on && { SAP12_NINETY_DAYS_READY: "1" });
  run(env, "INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('email', ?, ?, 'admin@example.test')",
    JSON.stringify({ enabled: true, summary: false, recipients: [], revision: 1, approved_by: "admin@example.test", approved_at: at(-200) }), at(-200));
  return env;
}
let people = 0;
// A search registered `days` days ago, as the panel leaves it. → its id
// contact_id: another search of a contact that already has one.
function search(env, { days = 90, email = `sap12-${++people}@example.test`, phone = null, stage = "searching", contact_id, ...over } = {}) {
  const made = at(-days);
  const contact = contact_id ?? Number(run(env, "INSERT INTO contacts (name, email, phone, last_activity_at, created_at, updated_at) VALUES ('Test Client', ?, ?, ?, ?, ?)",
    email, phone ?? `+44${String(++people).padStart(10, "0")}`, made, made, made).lastInsertRowid);
  const a = { contact_id: contact, operation: "rent", stage, source: "phone", budget_max: 2000, bedrooms_min: 2, created_at: made, updated_at: made, ...over };
  const cols = Object.keys(a);
  return Number(run(env, `INSERT INTO applicants (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...Object.values(a)).lastInsertRowid);
}

// Luis switched it on on 10-dic-2026.
test("the website and the clock carry the same SAP12_NINETY_DAYS_READY, as the owner left it", () => {
  const flag = file => read(file).match(/^SAP12_NINETY_DAYS_READY = "(.*)"$/m)?.[1];
  assert.equal(flag("wrangler.toml"), "1");
  assert.equal(flag("jobs/wrangler.toml"), "1");
});

test("the email is one fixed text: it asks for one of three answers and holds nothing about the person or the search", () => {
  const { subject, text } = ninetyEmail();
  assert.deepEqual(ninetyEmail(), { subject, text }, "the same for everyone");
  // AUT-25's welcome: same greeting, sign-off and address line, plain text.
  assert.ok(text.startsWith("Hello,\n\n"));
  assert.ok(text.endsWith("\n\nKind regards,\nHampton Estates\n42 Bath Street, St Helier, Jersey JE2 4ST"));
  for (const ask of ["still looking", "has changed", "have found"]) assert.ok(text.includes(ask), ask);
  assert.equal(text.split("\n").filter(line => line.startsWith("- ")).length, 3, "three answers to choose from");
  assert.ok(/reply to this email/.test(text));
  // Nothing the app does not do: no link, no form, no date and no promise of a call.
  for (const never of ["http", "www.", "@", "£", "call you", "telephone"]) assert.ok(!(subject + text).includes(never), never);
  assert.ok(subject.length <= 100 && !/[\r\n]/.test(subject));
});

// The owner reads the exact text before switching on. SAP12_WRITE_DOC=1 writes the file again from the template.
test("docs/roadmap/work/SAP-12/correo.md is the email as it is sent, word for word", () => {
  const { subject, text } = ninetyEmail(), file = "docs/roadmap/work/SAP-12/correo.md";
  const doc = ["# SAP-12 · El correo de los 90 días, tal como sale", "",
    "Este archivo se genera de la plantilla real (`ninetyEmail` en `server/ninety-days.js`). Una prueba falla si dejan de coincidir.", "",
    "El texto es fijo y es el mismo para todos los clientes: no lleva nombre, ni datos de la búsqueda, ni enlaces, así que no hay "
      + "ninguna parte variable que rellenar. Sale en texto sin formato desde el Gmail de Hampton. Al asunto se le añade al final una "
      + "referencia entre corchetes, `[HE-OUT-…]`, como a todos los correos de la aplicación.", "",
    "Dice «property» y no «home» porque también lo reciben las búsquedas comerciales.", "",
    "## Asunto", "", "```text", subject, "```", "", "## Texto", "", "```text", text, "```", ""].join("\n");
  if (process.env.SAP12_WRITE_DOC === "1") writeFileSync(new URL(`../../${file}`, import.meta.url), doc);
  assert.equal(read(file), doc);
});

test("day 89: nothing; day 90: one email to the client's address, approved by the switch, and the search stays as it was", async () => {
  const env = world(), id = search(env, { days: 89, email: "day89@example.test" });
  const before = row(env, "SELECT * FROM applicants WHERE id = ?", id);
  await tick(env);
  assert.equal(outbound(env).length, 0);
  assert.deepEqual(state(env, id), { notice: null, confirmed: null, task: null });
  await tick(env, 1); // its 90th day
  const [o, ...more] = outbound(env);
  assert.equal(more.length, 0);
  assert.deepEqual([o.entity_id, o.recipient, o.status, o.approved_by, o.subject, o.text],
    [String(id), "day89@example.test", "queued", "automation", ninetyEmail().subject, ninetyEmail().text]);
  assert.deepEqual(state(env, id), { notice: at(1), confirmed: null, task: null });
  assert.deepEqual(history(env, id), [{ type: "applicant.ninety_days_notice", actor: "system" }]);
  // Only the notice's date is written on the search: its stage, state and version are untouched.
  assert.deepEqual({ ...row(env, "SELECT * FROM applicants WHERE id = ?", id), ninety_notice_at: null }, before);
  assert.equal(rows(env, "SELECT 1 FROM notifications").length, 0, "no task yet");
});

test("one email per cycle: later ticks send no second one", async () => {
  const env = world(), id = search(env);
  for (const day of [0, 0, 1, 13]) await tick(env, day);
  assert.equal(outbound(env).length, 1);
  assert.equal(history(env, id).filter(e => e.type === "applicant.ninety_days_notice").length, 1);
});

test("a contact with two active searches gets the email once for each, at each one's own 90 days", async () => {
  const env = world(), rent = search(env, { days: 100, email: "both@example.test" });
  const buy = search(env, { days: 90, operation: "buy", budget_max: 650000, contact_id: row(env, "SELECT contact_id FROM applicants WHERE id = ?", rent).contact_id });
  await tick(env, -1);
  assert.deepEqual(outbound(env).map(o => [Number(o.entity_id), o.recipient]), [[rent, "both@example.test"]]);
  await tick(env);
  assert.deepEqual(outbound(env).map(o => [Number(o.entity_id), o.recipient, o.text]),
    [[rent, "both@example.test", ninetyEmail().text], [buy, "both@example.test", ninetyEmail().text]]);
  // A confirmation is recorded on one search and leaves the other's cycle as it was.
  ok(await confirm(env, rent));
  assert.deepEqual(state(env, buy), { notice: at(0), confirmed: null, task: null });
});

test("oldest first and five a tick, so switching on late sends no burst", async () => {
  const env = world(), ids = [95, 120, 91, 200, 99, 150, 93].map(days => search(env, { days }));
  await tick(env);
  const sent = () => outbound(env).map(o => Number(o.entity_id));
  assert.deepEqual(sent(), [ids[3], ids[5], ids[1], ids[4], ids[0]]);
  await tick(env);
  assert.deepEqual(sent().slice(5), [ids[6], ids[2]]);
  await tick(env);
  assert.equal(sent().length, 7);
});

const CALL = "Call the client about their search";

test("no usable email address (none, not an address, or suppressed): no email, and the call task opens straight away", async () => {
  const env = world();
  run(env, "INSERT INTO email_suppressions VALUES (?, ?, 'team')", await sha256("suppressed@example.test"), at(-1));
  const none = search(env, { email: null }), bad = search(env, { email: "not-an-email" }), held = search(env, { email: "suppressed@example.test" });
  await tick(env);
  await tick(env);
  assert.equal(outbound(env).length, 0);
  for (const id of [none, bad, held]) {
    assert.deepEqual(state(env, id), { notice: null, confirmed: null, task: at(0) });
    assert.deepEqual(history(env, id), [{ type: "applicant.ninety_days_no_email", actor: "system" }]);
    const [t, ...more] = tasks(env, id);
    assert.equal(more.length, 0);
    assert.deepEqual([t.category, t.title, t.action_required, t.resolved_at], ["task", CALL, 1, null]);
    // True for all three: no address on the contact, or one the app must not write to.
    assert.ok(t.task_reason.startsWith("This search has been open for 90 days, and the 90-day email was not written: the contact has "
      + "no email address, or sending to it has been stopped. Call the client, "), t.task_reason);
  }
  // In the Inbox it names the client by name only, and leads to the search.
  const shown = (await inbox(env)).filter(n => n.title === CALL);
  assert.equal(shown.length, 3);
  for (const n of shown) {
    assert.deepEqual([n.context_label, n.category], ["Test Client", "task"]);
    assert.match(n.link, /^#\/applicants\/\d+$/);
    assert.ok(!/@|\+44|example/.test(JSON.stringify([n.title, n.task_reason])), "no address or number in the task");
  }
});

test("day 104 with no answer: one Inbox task to call the client, and the search is still active", async () => {
  const env = world(), id = search(env, { email: "quiet@example.test" });
  await tick(env);
  run(env, "UPDATE outbound SET status = 'accepted'"); // Gmail took it: a queued one is taken back after a day (see the review fixes below)
  await tick(env, 13); // 13 days after the email
  assert.deepEqual(tasks(env, id), []);
  await tick(env, 14);
  await tick(env, 14);
  await tick(env, 40);
  const [t, ...more] = tasks(env, id);
  assert.equal(more.length, 0, "one task, whatever the ticks");
  assert.deepEqual([t.category, t.title, t.action_required, t.resolved_at], ["task", CALL, 1, null]);
  // It says what the app knows, a date and no confirmation: not that the email arrived, nor that the client did not answer.
  assert.ok(t.task_reason.startsWith("No confirmation has been recorded in the 14 days since this search's 90-day email was queued. "
    + "Email › Outgoing shows whether it was sent. Call the client, "), t.task_reason);
  assert.ok(!/@|\+44|quiet/.test(t.title + t.task_reason));
  assert.deepEqual(state(env, id), { notice: at(0), confirmed: null, task: at(14) });
  assert.deepEqual(history(env, id).map(e => e.type), ["applicant.ninety_days_notice", "applicant.ninety_days_no_answer"]);
  assert.equal(outbound(env).length, 1, "no second email");
  assert.deepEqual(row(env, "SELECT stage, search_state, archived_at FROM applicants WHERE id = ?", id), { stage: "searching", search_state: "active", archived_at: null });
  const [n] = (await inbox(env)).filter(x => x.title === CALL);
  assert.deepEqual([n.context_label, n.link], ["Test Client", `#/applicants/${id}`]);
});

test("a confirmation recorded on the search's page restarts the 90 days, closes the call task and is in its history with who recorded it", async () => {
  const env = world(), id = search(env);
  await tick(env);
  await tick(env, 14);
  assert.equal(tasks(env, id)[0].resolved_at, null);
  const before = version(env, id), r = await confirm(env, id);
  assert.equal(r.status, 200, r.text);
  const s = state(env, id);
  assert.deepEqual([s.notice, s.task, s.confirmed], [null, null, version(env, id)]);
  assert.ok(s.confirmed > before && Date.parse(s.confirmed) >= NOW);
  assert.deepEqual([r.data.applicant.ninety_confirmed_at, r.data.applicant.updated_by, r.data.applicant.stage], [s.confirmed, ADMIN, "searching"]);
  const [t] = tasks(env, id);
  assert.ok(t.resolved_at);
  assert.deepEqual([t.resolved_by, t.closed_by_source], [ADMIN, 1]);
  assert.deepEqual(history(env, id).at(-1), { type: "applicant.search_confirmed", actor: ADMIN });
  // The 90 days count again from that moment: nothing before, then a new cycle with its own email and task.
  await tick(env, 89.99);
  assert.equal(outbound(env).length, 1);
  await tick(env, 90.01);
  assert.equal(outbound(env).length, 2);
  await tick(env, 104.02);
  assert.deepEqual(tasks(env, id).map(x => x.resolved_at === null), [false, true], "the new cycle's own task");
});

test("a call task marked Done by hand, with no confirmation recorded, is not opened again: the cycle waits for a confirmation", async () => {
  const env = world(), id = search(env);
  await tick(env);
  await tick(env, 14);
  const [n] = (await inbox(env)).filter(x => x.title === CALL);
  ok(await call(env, "PUT", `/admin/notification-tasks/${n.id}`, { cookie: await adminCookie(),
    body: { operation_id: crypto.randomUUID(), revision: n.revision, action: "done" } }));
  const [done] = tasks(env, id), parked = state(env, id);
  assert.deepEqual([done.resolved_by, done.closed_by_source], [ADMIN, 0]);
  await tick(env, 15);
  await tick(env, 200);
  assert.deepEqual([state(env, id), outbound(env).length, tasks(env, id).map(t => t.resolved_at === null)], [parked, 1, [false]]);
  assert.deepEqual(row(env, "SELECT stage, search_state FROM applicants WHERE id = ?", id), { stage: "searching", search_state: "active" });
  // The page's action is still there for it, and starts the next 90 days.
  assert.equal((await confirm(env, id)).status, 200);
  await tick(env, 90.01);
  assert.equal(outbound(env).length, 2);
});

test("the action needs the switch, a session, the version on screen and a search that is being checked", async () => {
  const off = world({ on: false }), a = search(off);
  assert.equal((await confirm(off, a)).status, 404);
  assert.deepEqual(state(off, a), { notice: null, confirmed: null, task: null });
  const env = world(), id = search(env, { days: 10 }), paused = search(env, { stage: "paused" });
  assert.equal((await confirm(env, id, { cookie: null })).status, 401);
  assert.equal((await confirm(env, id, { updated_at: at(-300) })).status, 409);
  assert.equal((await confirm(env, paused)).status, 409);
  assert.equal((await confirm(env, 999999, { updated_at: at(0) })).status, 404);
  assert.deepEqual(state(env, id), { notice: null, confirmed: null, task: null });
  assert.equal(history(env, id).length, 0);
  // With nothing pending it is still a confirmation: the 90 days count from it.
  assert.equal((await confirm(env, id)).status, 200);
  await tick(env, 85);
  assert.equal(outbound(env).length, 0, "its 95th day, 85 after the confirmation");
  await tick(env, 90.01);
  assert.equal(outbound(env).length, 1);
});

test("a confirmation recorded while the email is still in the queue takes it back", async () => {
  const env = world(), id = search(env);
  await tick(env);
  assert.equal(outbound(env)[0].status, "queued");
  assert.equal((await confirm(env, id)).status, 200);
  assert.equal(outbound(env)[0].status, "cancelled");
  assert.equal(await claimForHermes(env, "0"), null);
});

test("saving the criteria with the client's agreement is a confirmation too; any other save is not", async () => {
  const env = world(), id = search(env);
  await tick(env);
  await tick(env, 14);
  // The owner, or the stage, changes: no confirmation.
  const moved = await call(env, "PUT", `/admin/applicants/${id}`, { cookie: await adminCookie(), body: { stage: "offer", assigned_to: ADMIN, updated_at: version(env, id) } });
  assert.equal(moved.status, 200, moved.text);
  assert.equal(state(env, id).confirmed, null);
  // Criteria without the tick are refused, as before.
  assert.equal((await saveCriteria(env, id, { budget_max: 2500 }, false)).status, 400);
  assert.equal(state(env, id).confirmed, null);
  const saved = await saveCriteria(env, id, { budget_max: 2500 });
  assert.equal(saved.status, 200, saved.text);
  const s = state(env, id);
  assert.deepEqual([s.notice, s.task, s.confirmed], [null, null, version(env, id)]);
  assert.ok(tasks(env, id)[0].resolved_at);
  assert.deepEqual(history(env, id).slice(-2), [{ type: "applicant.updated", actor: ADMIN }, { type: "applicant.search_confirmed", actor: ADMIN }]);
  assert.equal(row(env, "SELECT budget_max FROM applicants WHERE id = ?", id).budget_max, 2500);
});

test("confirming criteria changes that waited as a proposal is the same confirmation", async () => {
  const env = Object.assign(world(), { AUT19_CRITERIA_PROPOSALS_READY: "1" }), id = search(env), cookie = await adminCookie();
  await tick(env);
  const proposed = await call(env, "POST", `/admin/applicants/${id}/criteria-proposals`, { cookie, body: { changes: { budget_max: 2500 }, note: "Call with the client" } });
  assert.equal(proposed.status, 201, proposed.text);
  assert.equal(state(env, id).confirmed, null, "a proposal alone confirms nothing");
  ok(await call(env, "POST", `/admin/applicants/${id}/criteria-proposals/${proposed.data.proposal.id}/confirm`, { cookie, body: { updated_at: version(env, id) } }));
  const s = state(env, id);
  assert.deepEqual([s.notice, s.task, s.confirmed], [null, null, version(env, id)]);
  assert.deepEqual(history(env, id).slice(-2).map(e => e.type), ["applicant.updated", "applicant.search_confirmed"]);
});

test("switched off, a criteria save writes what it always did and nothing of the 90 days", async () => {
  const saveIn = async env => {
    const id = search(env);
    assert.equal((await saveCriteria(env, id, { budget_max: 2500 })).status, 200);
    return { state: state(env, id), events: rows(env, "SELECT type, actor, json_remove(data, '$.criteria_confirmation.at') AS data FROM events WHERE entity_id = ? ORDER BY id", String(id)) };
  };
  const off = await saveIn(world({ on: false })), on = await saveIn(world());
  assert.deepEqual(off.state, { notice: null, confirmed: null, task: null });
  assert.deepEqual(off.events.map(e => e.type), ["applicant.updated"]);
  assert.ok(on.state.confirmed);
  // The save's own event is the same either way.
  assert.deepEqual(on.events[0], off.events[0]);
});

test("the search's page is told the check is on only while it is", async () => {
  const off = world({ on: false }), env = world();
  assert.equal("ninety_days" in await detail(off, search(off)), false);
  assert.equal((await detail(env, search(env))).ninety_days, true);
});

const RESOLVED = { search_state: "resolved", resolved_by: ADMIN, resolution_reason: "Found a property" };

test("a search that is paused, lost, agreed, completed, resolved, awaiting review or archived gets nothing", async () => {
  const env = world(), since = at(-100);
  const out = [...["paused", "lost", "agreed", "completed"].map(stage => search(env, { days: 100, stage })),
    search(env, { days: 100, ...RESOLVED, resolved_at: since }), search(env, { days: 100, search_state: "needs_review" }),
    search(env, { days: 100, ...RESOLVED, resolved_at: since, archived_at: since })];
  const asked = ["new", "searching", "viewing", "offer"].map(stage => search(env, { days: 100, stage }));
  await tick(env);
  await tick(env, 14);
  assert.deepEqual(outbound(env).map(o => Number(o.entity_id)).sort((a, b) => a - b), asked);
  for (const id of out) {
    assert.deepEqual(state(env, id), { notice: null, confirmed: null, task: null });
    assert.deepEqual([tasks(env, id), history(env, id)], [[], []]);
  }
});

test("an email still queued when its search is resolved or paused is never sent and is taken back", async () => {
  for (const stop of [(env, id) => setSearch(env, id, "resolved"), (env, id) => setStage(env, id, "paused")]) {
    const env = world(), id = search(env), other = search(env, { days: 95 });
    await tick(env);
    assert.deepEqual(outbound(env).map(o => o.status), ["queued", "queued"]);
    ok(await stop(env, id));
    const claimed = await claimForHermes(env, "0");
    assert.equal(claimed.to, outbound(env).find(o => o.entity_id === String(other)).recipient, "only the other search's email goes");
    assert.equal(await claimForHermes(env, "0"), null);
    await tick(env, 0.01);
    assert.deepEqual(outbound(env).map(o => [Number(o.entity_id), o.status]).sort(), [[id, "cancelled"], [other, "sending"]]);
    // Taken back, it is not written again in this cycle, and nothing more happens while the search is not active.
    await tick(env, 20);
    assert.equal(outbound(env).length, 2);
    assert.deepEqual(tasks(env, id), []);
  }
});

test("the call task closes by itself when the search stops being active", async () => {
  for (const stop of [(env, id) => setSearch(env, id, "resolved"), (env, id) => setStage(env, id, "lost")]) {
    const env = world(), id = search(env);
    await tick(env);
    await tick(env, 14);
    assert.equal(tasks(env, id)[0].resolved_at, null);
    ok(await stop(env, id));
    await tick(env, 14.01);
    const [t] = tasks(env, id);
    assert.ok(t.resolved_at);
    assert.deepEqual([t.resolved_by, t.closed_by_source], ["system", 1]);
    assert.deepEqual(state(env, id), { notice: at(0), confirmed: null, task: null });
    assert.equal(tasks(env, id).length, 1);
  }
});

test("active again, the 90 days are counted as if nothing had happened", async () => {
  const env = world();
  // Paused before its 90 days and made active after them: the email goes on the next tick.
  const late = search(env, { days: 150, stage: "paused" });
  await tick(env);
  assert.equal(outbound(env).length, 0);
  ok(await setStage(env, late, "searching"));
  await tick(env, 0.01);
  assert.deepEqual(outbound(env).map(o => Number(o.entity_id)), [late]);
  // Resolved with its task open and reopened later, still with no confirmation: the same task opens again, and
  // there is no second email in that cycle.
  const quiet = search(env);
  await tick(env, 0.02);
  await tick(env, 14.02);
  ok(await setSearch(env, quiet, "resolved"));
  await tick(env, 15);
  assert.ok(tasks(env, quiet)[0].resolved_at);
  ok(await setSearch(env, quiet, "active"));
  await tick(env, 30);
  assert.deepEqual(tasks(env, quiet).map(t => t.resolved_at), [null]);
  assert.equal(outbound(env).filter(o => o.entity_id === String(quiet)).length, 1);
  assert.deepEqual(state(env, quiet), { notice: at(0.02), confirmed: null, task: at(30) });
});

test("the check never pauses, closes or archives a search or moves its stage, and matching goes on throughout", async () => {
  const env = world(), id = search(env, { email: "steady@example.test" });
  const whole = () => ({ ...row(env, "SELECT * FROM applicants WHERE id = ?", id), ninety_notice_at: null, ninety_task_at: null });
  // A tick may write the check's own two dates on the search and nothing else of it.
  const ticked = async day => { const before = whole(); await tick(env, day); assert.deepEqual(whole(), before, `day ${90 + day}`); };
  // A home that fits comes to the market: the search is still matched against it, as any active search is.
  const matched = async ref => {
    seedListing(env, { id: ref, title: `Test home ${ref}`, operation: "rent", availability: "to_let", rent: 1800, rent_period: "month",
      sale_price: null, bedrooms: 2, matchable: 1, location: "St Helier" });
    assert.deepEqual(ok(await call(env, "POST", `/admin/applicants/${id}/matches/recalculate`, { cookie: await adminCookie(), body: {} })), { created: 1 }, ref);
  };
  await matched("HE-R101");
  await ticked(0);
  assert.equal(outbound(env).length, 1);
  await matched("HE-R102"); // while the answer is awaited
  await ticked(14);
  assert.equal(tasks(env, id).length, 1);
  await matched("HE-R103"); // with the call task open
  await ticked(200);
  assert.deepEqual(row(env, "SELECT stage, search_state, archived_at, resolved_at FROM applicants WHERE id = ?", id),
    { stage: "searching", search_state: "active", archived_at: null, resolved_at: null });
  assert.equal(row(env, "SELECT COUNT(*) AS n FROM matches WHERE applicant_id = ? AND status = 'found'", id).n, 3);
  assert.deepEqual(history(env, id).filter(e => /stage|resolved|archived|reopened/.test(e.type)), []);
});

test("switched off: nothing is queued, opened or written, and an email queued while on is never claimed and is taken back", async () => {
  const env = world({ on: false }), id = search(env, { days: 200 }), bare = search(env, { days: 200, email: null });
  await tick(env);
  await tick(env, 14);
  assert.deepEqual([outbound(env), rows(env, "SELECT 1 FROM notifications"), rows(env, "SELECT 1 FROM events")], [[], [], []]);
  for (const x of [id, bare]) assert.deepEqual(state(env, x), { notice: null, confirmed: null, task: null });
  env.SAP12_NINETY_DAYS_READY = "1";
  await tick(env);
  assert.deepEqual([outbound(env).map(o => o.status), tasks(env, bare).length], [["queued"], 1]);
  env.SAP12_NINETY_DAYS_READY = "0";
  assert.equal(await claimForHermes(env, "0"), null);
  await tick(env, 0.01);
  assert.equal(outbound(env)[0].status, "cancelled");
  // Off leaves the rest as it was: the open task stays with the team, and no task opens for the email taken back.
  await tick(env, 20);
  assert.deepEqual([tasks(env, bare)[0].resolved_at, tasks(env, id).length, state(env, id).notice], [null, 0, at(0)]);
  // On again, that cycle gets no second email: its 14 days have passed, so the call task opens.
  env.SAP12_NINETY_DAYS_READY = "1";
  await tick(env, 20.01);
  assert.deepEqual([outbound(env).length, tasks(env, id).length], [1, 1]);
});

test("the email leaves by the approved queue as AUT-25's welcome does, and the client's reply comes back to the team the same way", async () => {
  // PRE-10 on, as deployed: only a template registered as transactional goes without a marketing preference.
  const env = carrier(Object.assign(world(), { PRE10_PURPOSE_READY: "1" })), id = search(env, { email: "reply@example.test" });
  await tick(env);
  const { email } = ok(await door(env, "/mail/outbound/next"));
  assert.deepEqual([email.to, email.text], ["reply@example.test", ninetyEmail().text]);
  assert.ok(email.subject.startsWith(ninetyEmail().subject));
  ok(await door(env, `/mail/outbound/${email.ref}/result`, { token: email.token, outcome: "sent", message_id: "m90", thread_id: "t90" }));
  const [o] = outbound(env);
  assert.deepEqual([o.status, o.gmail_thread_id], ["accepted", "t90"]);
  // Its thread is one the carrier reads, and what the client answers there is stored linked to the email.
  assert.deepEqual(ok(await door(env, "/mail/threads")).threads.map(t => t.id), ["t90"]);
  assert.deepEqual(ok(await door(env, "/mail/replies", { thread_id: "t90", messages: [{ id: "g90", at: new Date(Date.now() + 1000).toISOString(),
    from: "Test Client <reply@example.test>", subject: `Re: ${email.subject}`, text: "Yes, we are still looking." }] })), { stored: 1 });
  assert.deepEqual(row(env, "SELECT sender, outbound_id, reply_kind, text FROM email_inbound"),
    { sender: "reply@example.test", outbound_id: o.id, reply_kind: "human", text: "Yes, we are still looking." });
  // The team finds it on the panel's Email page, with its link to the email it answers.
  const [shown] = ok(await call(env, "GET", "/admin/email?box=inbound", { cookie: await adminCookie() })).items;
  assert.deepEqual([shown.sender, shown.outbound_id], ["reply@example.test", o.id]);
  // The reply itself restarts nothing: a person reads it and records the confirmation, or the task to call opens.
  assert.deepEqual(state(env, id), { notice: at(0), confirmed: null, task: null });
  await tick(env, 14);
  assert.equal(tasks(env, id).length, 1);
});

test("the claim is refused once the email is a day old, the address changed or sending is paused; what is a day old is taken back with the task", async () => {
  for (const change of [
    (env, id) => run(env, "UPDATE contacts SET email = 'other@example.test' WHERE id = (SELECT contact_id FROM applicants WHERE id = ?)", id),
    env => run(env, "INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('outbound', '{\"paused\":1}', ?, 'admin@example.test')", at(0)),
  ]) {
    const env = world(), id = search(env);
    await tick(env);
    change(env, id);
    assert.equal(await claimForHermes(env, "0"), null);
  }
  const env = world(), id = search(env, { days: 92 });
  await tick(env, -25 / 24); // written 25 hours ago, and held since
  assert.equal(outbound(env)[0].created_at, at(-25 / 24));
  assert.equal(await claimForHermes(env, "0"), null);
  await tick(env, 13); // 14 days after it
  assert.deepEqual([outbound(env)[0].status, tasks(env, id).length], ["cancelled", 1]);
});

// The clock runs this pass every ten minutes, used or not, so what it reads is pinned here.
test("switched off with nothing queued, the pass is one statement that reads only the email queue's own index", async () => {
  const env = world({ on: false });
  for (const days of [10, 95, 300]) search(env, { days });
  const seen = captured(env, /^/);
  await tick(env);
  assert.equal(seen.length, 1);
  assert.match(seen[0].sql, /^UPDATE outbound SET status = 'cancelled'/);
  assert.doesNotMatch(seen[0].sql, /applicants|events|notifications/);
  assert.equal(plan(env, seen[0]), "SCAN outbound USING INDEX outbound_queue", "the queued emails only");
});

test("switched on with no search due, the pass is one query through its own indexes: no scan, no email queue, no history", async () => {
  const env = world();
  // Searches in every state that needs nothing now.
  search(env, { days: 30 });
  const asked = search(env, { days: 100 }), called = search(env, { days: 100 }), sure = search(env, { days: 200 });
  search(env, { days: 100, stage: "paused" });
  search(env, { days: 100, ...RESOLVED, resolved_at: at(-5) });
  run(env, "UPDATE applicants SET ninety_notice_at = ? WHERE id = ?", at(-3), asked);
  run(env, "UPDATE applicants SET ninety_notice_at = ?, ninety_task_at = ? WHERE id = ?", at(-20), at(-6), called);
  run(env, "UPDATE applicants SET ninety_confirmed_at = ? WHERE id = ?", at(-40), sure);
  const seen = captured(env, /^/);
  await tick(env);
  // The read of what is due, then the take-back of a queued email that may no longer go: it reads the queued emails only, and
  // there are none.
  assert.equal(seen.length, 2);
  assert.doesNotMatch(seen[0].sql, /\b(outbound|events|notifications)\b/);
  assert.match(seen[1].sql, /^UPDATE outbound SET status = 'cancelled'/);
  assert.match(plan(env, seen[1]), /^SCAN outbound USING INDEX outbound_queue/);
  const steps = plan(env, seen[0]);
  for (const index of ["applicants_ninety_due", "applicants_ninety_asked", "applicants_ninety_left_task", "applicants_ninety_left_asked"])
    assert.match(steps, new RegExp(`SEARCH a USING INDEX ${index} \\(`), `${index}\n${steps}`);
  assert.doesNotMatch(steps, /SCAN (a|c)\b/, steps);
  assert.deepEqual([outbound(env), rows(env, "SELECT 1 FROM notifications")], [[], []]);
});

test("the clock runs the pass on its tick, and a failure in it does not stop the rest of the tick", async t => {
  const env = world(), id = search(env);
  const beat = () => worker.scheduled({ cron: "*/10 * * * *", scheduledTime: Date.now() }, env, { waitUntil() {} });
  await beat();
  assert.deepEqual(outbound(env).map(o => [o.entity_id, o.status]), [[String(id), "queued"]]);
  const errors = t.mock.method(console, "error", () => {}), prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = sql => { if (/ninety_notice_at/.test(sql)) throw new Error("fixture failure"); return prepare(sql); };
  run(env, "DELETE FROM app_settings WHERE key = 'email_worker'");
  await beat();
  assert.ok(errors.mock.calls.some(c => c.arguments[0] === "Search 90-day pass failed"), JSON.stringify(errors.mock.calls.map(c => c.arguments)));
  assert.ok(row(env, "SELECT 1 AS ran FROM app_settings WHERE key = 'email_worker'"), "the email pass still ran");
});

// What is read in production before the switch goes on: every search the pass would take today (not five a tick), and
// how many of them have an address to write to. Read-only. The searches it counts are the pass's own (lookingSql).
const COUNT_SQL = `SELECT COUNT(*) AS due, COUNT(c.email) AS with_email FROM applicants a JOIN contacts c ON c.id = a.contact_id WHERE ${lookingSql("a")}`
  + " AND a.ninety_notice_at IS NULL AND a.ninety_task_at IS NULL AND COALESCE(a.ninety_confirmed_at, a.created_at) <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-90 days')";
test("the count to read before switching on is what the pass would notify today, and the card carries it word for word", async () => {
  const env = world({ on: false });
  const due = [search(env, { days: 91 }), search(env, { days: 150 }), search(env, { days: 400, stage: "new" })];
  const bare = [search(env, { days: 91, email: null }), search(env, { days: 120, email: null })];
  search(env, { days: 89 });
  search(env, { days: 150, stage: "paused" });
  search(env, { days: 150, ...RESOLVED, resolved_at: at(-5) });
  assert.match(COUNT_SQL, /^SELECT [^;\n]+$/, "one read-only line");
  assert.deepEqual(row(env, COUNT_SQL), { due: 5, with_email: 3 });
  env.SAP12_NINETY_DAYS_READY = "1";
  await tick(env);
  assert.deepEqual([outbound(env).map(o => Number(o.entity_id)).sort((a, b) => a - b), bare.map(id => tasks(env, id).length)], [due, [1, 1]]);
  assert.deepEqual(row(env, COUNT_SQL), { due: 0, with_email: 0 }, "none left once they are notified");
  // Before migration 0131 the same count, without the three columns it adds: nothing has a cycle yet.
  const before = COUNT_SQL.replace(" AND a.ninety_notice_at IS NULL AND a.ninety_task_at IS NULL", "")
    .replace("COALESCE(a.ninety_confirmed_at, a.created_at)", "a.created_at");
  const old = makeEnv({ through: 130 });
  search(old, { days: 91 });
  search(old, { days: 91, email: null });
  search(old, { days: 30 });
  assert.deepEqual(row(old, before), { due: 2, with_email: 1 });
  const { evidencia } = JSON.parse(read("docs/roadmap/tasks/SAP-12.json"));
  for (const sql of [COUNT_SQL, before]) assert.ok(evidencia.some(line => line.includes(sql)), sql);
});

// ---- Review fixes (8-dic-2026).
test("a tick with nothing due still takes back a queued email whose address changed or that is over a day old", async () => {
  const env = world(), moved = search(env, { email: "before@example.test" }), old = search(env, { days: 92 });
  await tick(env, -25 / 24); // the old one is written 25 hours ago
  await tick(env); // the other one is written now; the first is already past its day, so one tick has it taken back
  assert.deepEqual(outbound(env).map(o => [Number(o.entity_id), o.status]), [[old, "cancelled"], [moved, "queued"]]);
  run(env, "UPDATE contacts SET email = 'after@example.test' WHERE id = (SELECT contact_id FROM applicants WHERE id = ?)", moved);
  const seen = captured(env, /^/);
  await tick(env, 0.01); // nothing is due: no search at 90 days, none at 14 days after
  assert.deepEqual(outbound(env).map(o => o.status), ["cancelled", "cancelled"]);
  assert.equal(seen.length, 2, "the read of what is due, and the one statement that takes back");
  assert.match(seen[1].sql, /^UPDATE outbound SET status = 'cancelled'/);
  assert.match(plan(env, seen[1]), /^SCAN outbound USING INDEX outbound_queue/, "reads the queued emails only");
});

test("the search_ninety_days emails take at most NINETY_DAILY_LIMIT of a Jersey day's sends, so the others still go", async () => {
  const { NINETY_DAILY_LIMIT, DAILY_LIMIT } = await import("../../server/email.js");
  assert.ok(NINETY_DAILY_LIMIT > 0 && NINETY_DAILY_LIMIT < DAILY_LIMIT / 2, `${NINETY_DAILY_LIMIT} of ${DAILY_LIMIT}`);
  const env = world();
  for (let i = 0; i < NINETY_DAILY_LIMIT + 3; i++) search(env, { days: 100 + i });
  for (let i = 0; i < 6; i++) await tick(env); // five a tick
  assert.equal(outbound(env).length, NINETY_DAILY_LIMIT + 3);
  // Another template, queued after all of them: it must still be claimable once the 90-day ones have used their share.
  run(env, `INSERT INTO outbound (ref, dedupe_key, template, entity_id, version, recipient, recipient_hash, subject, text, status, approved_by,
    approved_at, created_at, updated_at) VALUES ('other', 'other', 'saved_search_confirm', '1', 1, 'other@example.test', 'h', 's', 't', 'queued',
    'automation', ?1, ?1, ?1)`, at(0));
  let claimed = 0;
  while (await claimForHermes(env, "0")) claimed++;
  assert.equal(rows(env, "SELECT 1 FROM outbound WHERE status = 'sending' AND template = 'search_ninety_days'").length, NINETY_DAILY_LIMIT);
  assert.equal(rows(env, "SELECT 1 FROM outbound WHERE status = 'sending' AND template = 'saved_search_confirm'").length, 1);
  assert.equal(claimed, NINETY_DAILY_LIMIT + 1);
  assert.equal(rows(env, "SELECT 1 FROM outbound WHERE status = 'queued' AND template = 'search_ninety_days'").length, 3, "the rest wait for tomorrow");
});

test("a 90-day email that was never sent (taken back or refused) opens a call task that says so, never the 'no confirmation recorded' one", async () => {
  for (const [how, end] of [["taken back", env => run(env, "UPDATE outbound SET status = 'cancelled'")],
    ["refused by Gmail", env => run(env, "UPDATE outbound SET status = 'failed', error_code = 'E_DELIVERY_FAILED'")],
    ["removed", env => run(env, "DELETE FROM outbound")]]) {
    const env = world(), id = search(env);
    await tick(env);
    end(env);
    await tick(env, 14);
    const [t, ...more] = tasks(env, id);
    assert.equal(more.length, 0, how);
    assert.ok(t.task_reason.startsWith("This search has been open for 90 days, and its 90-day email was not sent. "), `${how}: ${t.task_reason}`);
    assert.ok(!/No confirmation has been recorded/.test(t.task_reason), how);
    assert.deepEqual(history(env, id).map(e => e.type), ["applicant.ninety_days_notice", "applicant.ninety_days_not_sent"], how);
    assert.equal(state(env, id).task, at(14));
  }
  // One that Gmail took, or whose fate nobody knows, is a client who may have been emailed: the usual task.
  for (const status of ["accepted", "unknown"]) {
    const env = world(), id = search(env);
    await tick(env);
    run(env, "UPDATE outbound SET status = ?", status);
    await tick(env, 14);
    assert.ok(tasks(env, id)[0].task_reason.startsWith("No confirmation has been recorded"), status);
  }
  const panel = read("admin/src/ApplicantDetail.jsx");
  assert.ok(panel.includes('"applicant.ninety_days_not_sent": "'), "the search's history has a plain label for it");
});
