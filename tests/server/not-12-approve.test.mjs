// NOT-12: Approve on a website applicant's notice moves its search to Searching, gives it to the Inbox's default person
// (a team setting, chosen among the panel users; none is valid) and closes the notice, as a manual save would. Unassigned
// open notices show as that person's when read; nothing stored is rewritten. An approval made while AUT-25's welcome is
// still on its way waits for it, so the email still goes. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, adminCookie, captured, plan, T0 } from "./helpers.mjs";
import { claimForHermes, settleForHermes } from "../../server/email.js";
import { welcomePass, welcomeSettlePass, welcomeWaitingSql } from "../../server/applicant-welcome.js";
import { approvalsPass } from "../../server/applicant-approve.js";

const ADMIN = "admin@example.test", OTHER = "colleague@example.test", SETTING = "/admin/inbox-default-person";
const run = (env, sql, ...a) => env.DB.raw.prepare(sql).run(...a);
const rows = (env, sql, ...a) => env.DB.raw.prepare(sql).all(...a).map(r => ({ ...r }));
const row = (env, sql, ...a) => rows(env, sql, ...a)[0];
const search = (env, id) => row(env, "SELECT stage, assigned_to, updated_by, updated_at, archived_at FROM applicants WHERE id = ?", id);
const events = (env, id, type) => rows(env, "SELECT actor, data FROM events WHERE entity_type = 'applicant' AND entity_id = ? AND type = ? ORDER BY id",
  String(id), type).map(e => ({ actor: e.actor, data: JSON.parse(e.data) }));
const moves = (env, id) => events(env, id, "applicant.stage_changed");
const stored = (env, id) => row(env, "SELECT resolved_at, resolved_by, closed_by_source, assigned_to, revision FROM notifications WHERE id = ?", id);
const later = () => new Date(Date.now() + 1000).toISOString();

let people = 0;
// A website registration as the website leaves it: a New search and its New applicant notice. → { id, notice, contact }
function registered(env, { at = T0, email = `not12-${++people}@example.test` } = {}) {
  const contact = Number(run(env, `INSERT INTO contacts (name, email, phone, last_activity_at, created_at, updated_at)
    VALUES ('Fixture Person', ?, ?, ?, ?, ?)`, email, `+4477009${String(++people).padStart(5, "0")}`, at, at, at).lastInsertRowid);
  const id = Number(run(env, `INSERT INTO applicants (contact_id, operation, stage, source, budget_max, bedrooms_min, bedrooms_max,
    parishes_wanted, move_in_date, housing_status, household_adults, household_children, household_total, created_at, updated_at)
    VALUES (?, 'rent', 'new', 'web', 2000, 2, 3, '["St Helier"]', '2027-01-15', 'entitled', 2, 1, 3, ?, ?)`, contact, at, at).lastInsertRowid);
  const e = Number(run(env, `INSERT INTO events (at, actor, entity_type, entity_id, type, data)
    VALUES (?, 'public', 'applicant', ?, 'applicant.created', '{"operation":"rent","source":"web"}')`, at, String(id)).lastInsertRowid);
  const notice = Number(run(env, `INSERT INTO notifications (event_id, category, title, action_required, created_at)
    VALUES (?, 'new_applicant', 'New applicant: Fixture Person · To Let', 1, ?)`, e, at).lastInsertRowid);
  return { id, notice, contact };
}
const inbox = async (env, email = ADMIN, box = "action") =>
  (await call(env, "GET", `/admin/notifications?box=${box}`, { cookie: await adminCookie(email) })).data;
const read = async (env, id, email) => (await inbox(env, email)).notifications.find(n => n.id === id);
const choose = async (env, email, revision = 0) =>
  call(env, "PUT", SETTING, { cookie: await adminCookie(), body: { email, revision } });
const approve = async (env, id, { revision, email = ADMIN, cookie } = {}) => call(env, "PUT", `/admin/notification-tasks/${id}`, {
  cookie: cookie === undefined ? await adminCookie(email) : cookie,
  body: { operation_id: crypto.randomUUID(), revision: revision ?? stored(env, id).revision, action: "approve" } });
// The panel's two users, the colleague with a display name, chosen as the default person.
async function team(env = makeEnv()) {
  run(env, "UPDATE admins SET name = 'Fixture Colleague' WHERE email = ?", OTHER);
  assert.equal((await choose(env, OTHER)).status, 200);
  return env;
}

test("the default person is a team setting: empty until someone chooses one of the panel users, and empty again is valid", async () => {
  const env = makeEnv(), cookie = await adminCookie();
  assert.deepEqual((await call(env, "GET", SETTING, { cookie })).data, { email: null, revision: 0 });
  const saved = await choose(env, ` ${OTHER.toUpperCase()} `);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data, { email: OTHER, revision: 1 });
  // Read by another panel user: one setting for the team.
  assert.deepEqual((await call(env, "GET", SETTING, { cookie: await adminCookie(OTHER) })).data, { email: OTHER, revision: 1 });
  assert.deepEqual(row(env, "SELECT updated_by, json_extract(value, '$.email') AS email FROM app_settings WHERE key = 'inbox_default_person'"),
    { updated_by: ADMIN, email: OTHER });
  // A form opened before that change, someone without access to the panel, or anything that is not an email: nothing is saved.
  assert.equal((await choose(env, ADMIN, 0)).status, 409);
  assert.equal((await choose(env, "stranger@example.test", 1)).status, 400);
  for (const email of [7, {}, [OTHER]]) assert.equal((await choose(env, email, 1)).status, 400);
  assert.equal((await call(env, "PUT", SETTING, { cookie, body: { email: OTHER } })).status, 400);
  assert.deepEqual((await call(env, "GET", SETTING, { cookie })).data, { email: OTHER, revision: 1 });
  const cleared = await choose(env, null, 1);
  assert.deepEqual([cleared.status, cleared.data], [200, { email: null, revision: 2 }]);
});

test("only a signed-in panel user reads or changes the default person", async () => {
  const env = makeEnv(), gone = await adminCookie("former@example.test");
  assert.equal((await call(env, "GET", SETTING)).status, 401);
  assert.equal((await call(env, "PUT", SETTING, { body: { email: OTHER, revision: 0 } })).status, 401);
  assert.equal((await call(env, "PUT", SETTING, { cookie: gone, body: { email: OTHER, revision: 0 } })).status, 401);
  assert.equal(rows(env, "SELECT 1 FROM app_settings WHERE key = 'inbox_default_person'").length, 0);
});

test("open unassigned notices show as the default person's when read; nothing stored changes and everyone still sees them", async () => {
  const env = makeEnv(), { notice } = registered(env), before = stored(env, notice);
  assert.equal("default_person" in await read(env, notice), false); // no default person: as before
  await team(env);
  for (const email of [ADMIN, OTHER]) {
    const n = await read(env, notice, email);
    assert.deepEqual([n.default_person, n.assigned_to, n.assigned_name], ["Fixture Colleague", null, null]);
  }
  const one = await call(env, "GET", `/admin/notification-tasks/${notice}`, { cookie: await adminCookie() });
  assert.equal(one.data.task.default_person, "Fixture Colleague");
  // No backfill: the open notice is exactly as it was stored.
  assert.deepEqual(stored(env, notice), before);
  assert.equal(row(env, "SELECT COUNT(*) AS n FROM notifications WHERE assigned_to IS NOT NULL").n, 0);
  // Without a display name the email stands in; a notice with its own owner, or done, shows no default person.
  run(env, "UPDATE admins SET name = NULL WHERE email = ?", OTHER);
  assert.equal((await read(env, notice)).default_person, OTHER);
  const viewing = Number(run(env, `INSERT INTO viewing_requests (kind, date, time, name, email, phone, created_at)
    VALUES ('In person', '2027-01-20', '11:30', 'Fixture Visitor', 'visitor@example.test', '07700 900999', ?)`, T0).lastInsertRowid);
  const ev = Number(run(env, "INSERT INTO events (at, actor, entity_type, entity_id, type) VALUES (?, 'public', 'viewing', ?, 'viewing.requested')",
    T0, String(viewing)).lastInsertRowid);
  const other = Number(run(env, `INSERT INTO notifications (event_id, category, title, action_required, created_at)
    VALUES (?, 'viewing', 'Viewing request: Fixture Visitor', 1, ?)`, ev, T0).lastInsertRowid);
  assert.equal((await read(env, other)).default_person, OTHER);
  const claimed = await call(env, "PUT", `/admin/notification-tasks/${other}`, { cookie: await adminCookie(),
    body: { operation_id: crypto.randomUUID(), revision: 1, action: "claim" } });
  assert.equal(claimed.status, 200);
  assert.deepEqual([claimed.data.task.assigned_to, "default_person" in claimed.data.task], [ADMIN, false]);
  const done = await call(env, "PUT", `/admin/notification-tasks/${other}`, { cookie: await adminCookie(),
    body: { operation_id: crypto.randomUUID(), revision: claimed.data.task.revision, action: "done" } });
  assert.equal("default_person" in done.data.task, false);
  // Someone who lost their access is nobody's default.
  run(env, "DELETE FROM admins WHERE email = ?", OTHER);
  assert.equal("default_person" in await read(env, notice), false);
});

// With NOT-09's quick actions switched on (as in production) or off: Approve does not depend on that switch.
for (const quick of [true, false]) test(`Approve moves a new website search to Searching with the default person and closes its notice, as a manual save does (NOT0809 ${quick ? "on" : "off"})`, async () => {
  const env = await team(Object.assign(makeEnv(), quick && { NOT0809_INBOX_READY: "1" })), a = registered(env), b = registered(env), cookie = await adminCookie();
  const n = await read(env, a.notice);
  assert.equal(n.can_approve, true);
  assert.equal(n.quick, quick ? null : undefined);
  const r = await approve(env, a.notice, { revision: n.revision });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.approval, { waiting: false, person: "Fixture Colleague" });
  assert.ok(r.data.task.resolved_at);
  assert.equal("can_approve" in r.data.task, false);
  // The same search, saved by hand in the applicant's record.
  const manual = await call(env, "PUT", `/admin/applicants/${b.id}`, { cookie,
    body: { updated_at: search(env, b.id).updated_at, stage: "searching", assigned_to: OTHER } });
  assert.equal(manual.status, 200, JSON.stringify(manual.data));
  const { updated_at: at, ...approved } = search(env, a.id), { updated_at: _, ...saved } = search(env, b.id);
  assert.deepEqual(approved, { stage: "searching", assigned_to: OTHER, updated_by: ADMIN, archived_at: null });
  assert.deepEqual(approved, saved);
  assert.ok(at > T0);
  const expected = [{ actor: ADMIN, data: { before: { stage: "new", assigned_to: null }, after: { stage: "searching", assigned_to: OTHER } } }];
  assert.deepEqual(moves(env, a.id), expected);
  assert.deepEqual(moves(env, b.id), expected);
  for (const x of [a, b]) {
    const { resolved_at, revision, ...closed } = stored(env, x.notice);
    assert.ok(resolved_at);
    assert.deepEqual(closed, { resolved_by: ADMIN, closed_by_source: 1, assigned_to: null });
    assert.ok(row(env, "SELECT last_activity_at FROM contacts WHERE id = ?", x.contact).last_activity_at > T0);
  }
  // The notice says who approved it, and the click is in the search's history as every task action is.
  assert.deepEqual(row(env, "SELECT actor, action FROM notification_task_history WHERE task_id = ? ORDER BY revision DESC", a.notice),
    { actor: ADMIN, action: "approve" });
  assert.deepEqual(events(env, a.id, "task.approve").map(e => [e.actor, e.data.task_id]), [[ADMIN, a.notice]]);
  const after = await inbox(env);
  assert.equal(after.counts.new_applicant, 0);
  assert.deepEqual((await inbox(env, ADMIN, "feed")).notifications.filter(x => x.id === a.notice).map(x => x.can_reopen), [false]);
});

test("with no default person, Approve only moves the search and closes the notice", async () => {
  const env = makeEnv(), a = registered(env);
  const r = await approve(env, a.notice);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.approval, { waiting: false, person: null });
  assert.deepEqual([search(env, a.id).stage, search(env, a.id).assigned_to], ["searching", null]);
  assert.deepEqual(moves(env, a.id), [{ actor: ADMIN, data: { before: { stage: "new" }, after: { stage: "searching" } } }]);
  assert.ok(stored(env, a.notice).resolved_at);
  // A default person who lost their access is no default person.
  const gone = await team(), b = registered(gone);
  run(gone, "DELETE FROM admins WHERE email = ?", OTHER);
  assert.deepEqual((await approve(gone, b.notice)).data.approval, { waiting: false, person: null });
  assert.deepEqual([search(gone, b.id).stage, search(gone, b.id).assigned_to], ["searching", null]);
});

test("a second click is a no-op", async () => {
  const env = await team(), a = registered(env), n = await read(env, a.notice);
  const first = await approve(env, a.notice, { revision: n.revision }), was = search(env, a.id);
  const count = () => row(env, "SELECT COUNT(*) AS n FROM events").n, written = count();
  // The same click again (the notice as it was read), and a click on the notice as it is now.
  for (const revision of [n.revision, first.data.task.revision]) {
    const again = await approve(env, a.notice, { revision });
    assert.equal(again.status, 200, JSON.stringify(again.data));
    assert.equal(again.data.replayed, true);
    assert.equal("approval" in again.data, false);
    assert.equal(again.data.task.resolved_at, first.data.task.resolved_at);
  }
  assert.deepEqual(search(env, a.id), was);
  assert.equal(count(), written);
  // Two clicks at once: one approval.
  const b = registered(env), both = await Promise.all([approve(env, b.notice), approve(env, b.notice, { email: OTHER })]);
  assert.deepEqual(both.map(r => r.status), [200, 200]);
  assert.equal(moves(env, b.id).length, 1);
  assert.equal(events(env, b.id, "task.approve").length, 1);
});

test("only an open notice of a website applicant whose search is still New offers Approve", async () => {
  const env = await team(), cookie = await adminCookie(), put = (id, revision) => approve(env, id, { revision });
  // The team's own entry is a Feed fact, and a repeat registration belongs to the contact: neither is approved.
  const fact = registered(env);
  run(env, "UPDATE notifications SET action_required = 0 WHERE id = ?", fact.notice);
  const again = Number(run(env, `INSERT INTO events (at, actor, entity_type, entity_id, type, data)
    VALUES (?, 'public', 'contact', ?, 'applicant.duplicate_submitted', '{"operation":"rent"}')`, T0, String(fact.contact)).lastInsertRowid);
  const repeat = Number(run(env, `INSERT INTO notifications (event_id, category, title, action_required, created_at)
    VALUES (?, 'new_applicant', 'Fixture Person registered again', 1, ?)`, again, T0).lastInsertRowid);
  assert.equal("can_approve" in (await call(env, "GET", `/admin/notification-tasks/${fact.notice}`, { cookie })).data.task, false);
  assert.equal("can_approve" in await read(env, repeat), false);
  for (const id of [fact.notice, repeat]) assert.equal((await put(id)).status, 400);
  assert.equal((await put(999, 1)).status, 404);
  // A search someone already moved on, with its notice still open: the record decides, not the notice.
  const moved = registered(env);
  run(env, "UPDATE applicants SET stage = 'offer' WHERE id = ?", moved.id);
  assert.equal("can_approve" in await read(env, moved.notice), false);
  assert.equal((await put(moved.notice)).status, 409);
  // A notice that changed since it was read asks for a reload, as every task action does.
  const stale = registered(env);
  const claimed = await call(env, "PUT", `/admin/notification-tasks/${stale.notice}`, { cookie,
    body: { operation_id: crypto.randomUUID(), revision: 1, action: "claim" } });
  assert.equal(claimed.status, 200);
  assert.equal((await put(stale.notice, 1)).status, 409);
  for (const body of [{ revision: 2, action: "approve" }, { operation_id: crypto.randomUUID(), action: "approve" },
    { operation_id: crypto.randomUUID(), revision: 2, action: "approve", assigned_to: OTHER }])
    assert.equal((await call(env, "PUT", `/admin/notification-tasks/${stale.notice}`, { cookie, body })).status, 400);
  for (const x of [fact, moved, stale]) assert.equal(moves(env, x.id).length, 0);
  assert.deepEqual([search(env, moved.id).stage, search(env, stale.id).stage], ["offer", "new"]);
  // Approved on the version read now: the search goes to the default person, whoever holds the notice.
  assert.equal((await put(stale.notice, 2)).status, 200);
  assert.deepEqual([search(env, stale.id).stage, search(env, stale.id).assigned_to], ["searching", OTHER]);
});

test("someone who may not edit the search cannot approve it", async () => {
  const env = await team(), a = registered(env), was = search(env, a.id);
  // Not signed in, or no longer a panel user.
  assert.equal((await approve(env, a.notice, { cookie: null })).status, 401);
  assert.equal((await approve(env, a.notice, { email: "former@example.test" })).status, 401);
  // An archived search is read only for everyone, as in its record.
  const b = registered(env);
  run(env, "UPDATE applicants SET archived_at = ? WHERE id = ?", T0, b.id);
  const refused = await approve(env, b.notice);
  assert.deepEqual([refused.status, refused.data.error], [409, "Restore this search to edit it"]);
  assert.equal("can_approve" in await read(env, b.notice), false);
  for (const x of [a, b]) {
    assert.equal(stored(env, x.notice).resolved_at, null);
    assert.equal(row(env, "SELECT COUNT(*) AS n FROM events WHERE entity_id = ? AND type <> 'applicant.created'", String(x.id)).n, 0);
  }
  assert.deepEqual(search(env, a.id), was);
});

test("AUT-18: Approve takes a Ready for the team mark off, as any stage change does", async () => {
  const env = await team(), a = registered(env);
  run(env, "INSERT INTO applicant_team_ready (applicant_id, marked_at, marked_by, revision) VALUES (?, ?, ?, 0)", a.id, T0, ADMIN);
  assert.equal((await approve(env, a.notice)).status, 200);
  assert.equal(rows(env, "SELECT 1 FROM applicant_team_ready WHERE applicant_id = ?", a.id).length, 0);
  assert.deepEqual(events(env, a.id, "applicant.team_ready_cleared"), [{ actor: ADMIN, data: { reason: "stage_changed" } }]);
});

// AUT-25: the welcome goes only to a search that is still New and with nobody, so an approval made before it has gone waits.
async function welcoming({ person = true } = {}) {
  const env = person ? await team() : makeEnv();
  Object.assign(env, { HERMES_MAIL_READY: "1", AUT25_APPLICANT_WELCOME_READY: "1" });
  run(env, "INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('email', ?, ?, ?)",
    JSON.stringify({ enabled: true, summary: false, recipients: [], revision: 1, approved_by: ADMIN, approved_at: T0 }), T0, ADMIN);
  await welcomePass(env); // the switch first seen on now: later registrations are welcomed
  return env;
}
const welcome = (env, id) => row(env, "SELECT status FROM outbound WHERE template = 'applicant_welcome' AND entity_id = ?", String(id))?.status;
const sent = async env => {
  const c = await claimForHermes(env, "0");
  assert.ok(c, "the welcome is still claimed");
  assert.equal(await settleForHermes(env, c.ref, c.token, "sent", `msg-${c.ref}`, `thread-${c.ref}`), "ok");
};

test("approving before the clock has queued the welcome does not cancel it: the email goes, then the approval lands", async () => {
  const env = await welcoming(), at = later(), a = registered(env, { at });
  const active = () => row(env, "SELECT last_activity_at FROM contacts WHERE id = ?", a.contact).last_activity_at;
  const r = await approve(env, a.notice);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.approval, { waiting: true, person: "Fixture Colleague" });
  // The notice is done; the search waits as the welcome needs it, New and with nobody, and so does its contact's activity.
  assert.ok(stored(env, a.notice).resolved_at);
  assert.deepEqual([search(env, a.id).stage, search(env, a.id).assigned_to, moves(env, a.id).length, active()], ["new", null, 0, at]);
  await welcomePass(env);
  assert.equal(welcome(env, a.id), "queued");
  await welcomeSettlePass(env);
  assert.equal(welcome(env, a.id), "queued", "not taken back");
  assert.equal(search(env, a.id).stage, "new");
  await sent(env);
  await welcomeSettlePass(env);
  await welcomeSettlePass(env);
  assert.equal(welcome(env, a.id), "accepted");
  assert.deepEqual([search(env, a.id).stage, search(env, a.id).assigned_to, search(env, a.id).updated_by], ["searching", OTHER, ADMIN]);
  // One move, the approver's, with the stage and the person together: the clock adds none of its own.
  assert.deepEqual(moves(env, a.id), [{ actor: ADMIN,
    data: { before: { stage: "new", assigned_to: null }, after: { stage: "searching", assigned_to: OTHER } } }]);
  assert.notEqual(active(), at, "the move is the contact's activity, as a save is");
});

test("approving while the welcome waits in the queue does not cancel it either", async () => {
  const env = await welcoming({ person: false }), a = registered(env, { at: later() });
  await welcomePass(env);
  assert.equal(welcome(env, a.id), "queued");
  assert.deepEqual((await approve(env, a.notice)).data.approval, { waiting: true, person: null });
  await welcomeSettlePass(env);
  assert.deepEqual([welcome(env, a.id), search(env, a.id).stage], ["queued", "new"]);
  await sent(env);
  await welcomeSettlePass(env);
  assert.deepEqual([welcome(env, a.id), search(env, a.id).stage, search(env, a.id).assigned_to], ["accepted", "searching", null]);
  assert.deepEqual(moves(env, a.id), [{ actor: ADMIN, data: { before: { stage: "new" }, after: { stage: "searching" } } }]);
});

// NOT-12 (Luis, 10-dic): the welcome's own move from New to Searching gives the search to the default person, as Approve does.
const accepted = async (env, a) => { await welcomePass(env); await sent(env); await welcomeSettlePass(env); return moves(env, a.id); };

test("a welcome Gmail took moves the search to Searching and gives it to the default person, in one logged move", async () => {
  const env = await welcoming(), a = registered(env, { at: later() });
  assert.deepEqual(await accepted(env, a), [{ actor: "automation", data: { before: { stage: "new", assigned_to: null },
    after: { stage: "searching", assigned_to: OTHER }, reason: "welcome_sent" } }]);
  assert.deepEqual([search(env, a.id).stage, search(env, a.id).assigned_to, search(env, a.id).updated_by], ["searching", OTHER, "automation"]);
  await welcomeSettlePass(env);
  assert.equal(moves(env, a.id).length, 1);
});

test("without a default person, or with one who lost their access, the welcome moves the search and nobody gets it", async () => {
  const env = await welcoming({ person: false }), a = registered(env, { at: later() });
  assert.deepEqual(await accepted(env, a), [{ actor: "automation", data: { before: { stage: "new" }, after: { stage: "searching" }, reason: "welcome_sent" } }]);
  assert.deepEqual([search(env, a.id).stage, search(env, a.id).assigned_to], ["searching", null]);
  const gone = await welcoming(), b = registered(gone, { at: later() });
  run(gone, "DELETE FROM admins WHERE email = ?", OTHER);
  assert.deepEqual((await accepted(gone, b))[0].data.after, { stage: "searching" });
  assert.deepEqual([search(gone, b.id).stage, search(gone, b.id).assigned_to], ["searching", null]);
});

test("a search a person took meanwhile is never given to the default person", async () => {
  const env = await welcoming(), a = registered(env, { at: later() }), prepare = env.DB.prepare.bind(env.DB);
  await welcomePass(env);
  await sent(env);
  let late = true;
  // The person takes it just after the clock read it as nobody's, before its move is written.
  env.DB.prepare = sql => {
    const st = prepare(sql);
    if (sql.includes("status = 'accepted'") && sql.includes("LIMIT 50")) { const all = st.bind; st.bind = (...x) => { const b = all(...x), q = b.all;
      b.all = async () => { const r = await q(); if (late) { late = false; run(env, "UPDATE applicants SET assigned_to = ? WHERE id = ?", ADMIN, a.id); } return r; };
      return b; }; }
    return st;
  };
  await welcomeSettlePass(env);
  assert.equal(late, false);
  assert.deepEqual([search(env, a.id).stage, stored(env, a.notice).resolved_at], ["new", null], "skipped: the notice stays open too");
  await welcomeSettlePass(env); // next tick: it moves, and keeps their person
  assert.ok(stored(env, a.notice).resolved_at);
  assert.deepEqual([search(env, a.id).stage, search(env, a.id).assigned_to], ["searching", ADMIN]);
  assert.deepEqual(moves(env, a.id).map(m => m.data.after), [{ stage: "searching" }]);
});

test("an archived search the welcome was accepted for is neither moved nor given to the default person", async () => {
  const env = await welcoming(), a = registered(env, { at: later() });
  await welcomePass(env);
  await sent(env);
  run(env, "UPDATE applicants SET archived_at = ? WHERE id = ?", T0, a.id);
  await welcomeSettlePass(env);
  assert.deepEqual([search(env, a.id).stage, search(env, a.id).assigned_to, moves(env, a.id).length, stored(env, a.notice).resolved_at],
    ["new", null, 0, null]);
});

test("with the AUT-25 switch off the welcome does nothing and nobody gets the search", async () => {
  const env = await team(), a = registered(env, { at: later() });
  await welcomePass(env);
  await welcomeSettlePass(env);
  assert.deepEqual([search(env, a.id).stage, search(env, a.id).assigned_to, moves(env, a.id).length, welcome(env, a.id)], ["new", null, 0, undefined]);
});

test("a welcome Gmail takes while the clock is settling does not cost the approval its person", async () => {
  const env = await welcoming(), a = registered(env, { at: later() });
  await welcomePass(env);
  assert.equal((await approve(env, a.notice)).data.approval.waiting, true);
  const claim = await claimForHermes(env, "0"), prepare = env.DB.prepare.bind(env.DB);
  let late = true;
  // Gmail's answer arrives just after the clock asked whether the clicked search's welcome was still on its way (the
  // pass's statement over json_each), before it moves the welcomed searches.
  env.DB.prepare = sql => {
    const st = prepare(sql), bind = st.bind;
    if (sql.includes("json_each")) st.bind = (...args) => {
      const asked = bind(...args), all = asked.all;
      asked.all = async () => {
        const r = await all();
        if (late) { late = false; assert.equal(await settleForHermes(env, claim.ref, claim.token, "sent", "msg-late", "thread-late"), "ok"); }
        return r;
      };
      return asked;
    };
    return st;
  };
  await welcomeSettlePass(env);
  await welcomeSettlePass(env);
  assert.equal(late, false);
  assert.deepEqual([welcome(env, a.id), search(env, a.id).stage, search(env, a.id).assigned_to, moves(env, a.id).map(m => m.actor)],
    ["accepted", "searching", OTHER, [ADMIN]]);
});

test("an approval that waited lands when the welcome will not go: no address, taken back, or a result nobody knows", async () => {
  const landed = (env, id) => assert.deepEqual([search(env, id).stage, search(env, id).assigned_to, moves(env, id).map(m => m.actor)],
    ["searching", OTHER, [ADMIN]]);
  // No address to welcome: nothing is queued, so the next tick applies it.
  const env = await welcoming(), a = registered(env, { at: later(), email: "not-an-email" });
  assert.equal((await approve(env, a.notice)).data.approval.waiting, true);
  await welcomePass(env);
  assert.equal(welcome(env, a.id), undefined);
  await welcomeSettlePass(env);
  landed(env, a.id);
  // Queued for more than a day (sending paused, the carrier down): taken back, and the approval lands in that same pass.
  const b = registered(env, { at: later() });
  await welcomePass(env);
  assert.equal((await approve(env, b.notice)).data.approval.waiting, true);
  run(env, "UPDATE outbound SET created_at = ? WHERE entity_id = ?", new Date(Date.now() - 25 * 3600e3).toISOString(), String(b.id));
  await welcomeSettlePass(env);
  assert.equal(welcome(env, b.id), "cancelled");
  landed(env, b.id);
  // Claimed, and Gmail's answer never came back: it waits for a person in Settings and is never sent again.
  const c = registered(env, { at: later() });
  await welcomePass(env);
  assert.equal((await approve(env, c.notice)).data.approval.waiting, true);
  const claim = await claimForHermes(env, "0");
  await welcomeSettlePass(env);
  assert.deepEqual([welcome(env, c.id), search(env, c.id).stage], ["sending", "new"], "still being sent");
  assert.equal(await settleForHermes(env, claim.ref, claim.token, "unknown", null, null), "ok");
  await welcomeSettlePass(env);
  assert.equal(welcome(env, c.id), "unknown");
  landed(env, c.id);
  // Claimed and never settled (the carrier stopped mid-send): the claim expires five minutes later, at the next
  // dispatch (server/email.js), so the wait always ends.
  const e = registered(env, { at: later() });
  await welcomePass(env);
  assert.equal((await approve(env, e.notice)).data.approval.waiting, true);
  assert.ok(await claimForHermes(env, "0"));
  await welcomeSettlePass(env);
  assert.deepEqual([welcome(env, e.id), search(env, e.id).stage], ["sending", "new"]);
  run(env, "UPDATE outbound SET claimed_at = ? WHERE entity_id = ?", new Date(Date.now() - 6 * 60e3).toISOString(), String(e.id));
  assert.equal(await claimForHermes(env, "0"), null);
  await welcomeSettlePass(env);
  assert.equal(welcome(env, e.id), "unknown");
  landed(env, e.id);
  // The welcome switched off meanwhile: nothing left to wait for.
  const d = registered(env, { at: later() });
  assert.equal((await approve(env, d.notice)).data.approval.waiting, true);
  env.AUT25_APPLICANT_WELCOME_READY = "0";
  await welcomeSettlePass(env);
  landed(env, d.id);
});

test("an approval that waited is applied once and never comes back", async () => {
  const env = await welcoming(), cookie = await adminCookie();
  const save = (id, body) => call(env, "PUT", `/admin/applicants/${id}`, { cookie, body: { updated_at: search(env, id).updated_at, ...body } });
  const a = registered(env, { at: later() });
  assert.equal((await approve(env, a.notice)).data.approval.waiting, true);
  await welcomePass(env);
  run(env, "UPDATE outbound SET created_at = ? WHERE entity_id = ?", new Date(Date.now() - 25 * 3600e3).toISOString(), String(a.id));
  await welcomeSettlePass(env);
  await welcomeSettlePass(env);
  assert.deepEqual([welcome(env, a.id), search(env, a.id).stage, moves(env, a.id).length], ["cancelled", "searching", 1]);
  // Moved back to New by hand afterwards: it stays where the person left it.
  assert.equal((await save(a.id, { stage: "new", assigned_to: null })).status, 200);
  await welcomeSettlePass(env);
  assert.deepEqual([search(env, a.id).stage, search(env, a.id).assigned_to, moves(env, a.id).length], ["new", null, 2]);
  // Someone who took the search by hand while the approval waited keeps it; it still moves to Searching.
  const b = registered(env, { at: later() });
  assert.equal((await approve(env, b.notice)).data.approval.waiting, true);
  assert.equal((await save(b.id, { assigned_to: ADMIN })).status, 200);
  await welcomePass(env);
  await welcomeSettlePass(env);
  assert.deepEqual([search(env, b.id).stage, search(env, b.id).assigned_to], ["searching", ADMIN]);
  assert.deepEqual(moves(env, b.id).map(m => m.data), [{ before: { stage: "new" }, after: { stage: "searching" } }]);
  // Archived, or its search resolved, while it waited: the approval is dropped, also once restored or reopened.
  const c = registered(env, { at: later(), email: "not-an-email" }), d = registered(env, { at: later(), email: "nor-this-one" });
  for (const x of [c, d]) assert.equal((await approve(env, x.notice)).data.approval.waiting, true);
  const post = (path, body) => call(env, "POST", path, { cookie, body });
  assert.equal((await post(`/admin/applicants/${d.id}/search`, { state: "resolved", reason: "Fixture", updated_at: search(env, d.id).updated_at })).status, 200);
  assert.equal((await post(`/admin/applicants/${c.id}/search`, { state: "resolved", reason: "Fixture", updated_at: search(env, c.id).updated_at })).status, 200);
  assert.equal((await post(`/admin/applicants/${c.id}/archive`)).status, 200);
  await welcomePass(env);
  await welcomeSettlePass(env);
  assert.equal((await post(`/admin/applicants/${c.id}/restore`)).status, 200);
  for (const x of [c, d]) assert.equal((await post(`/admin/applicants/${x.id}/search`,
    { state: "active", reason: "Fixture", updated_at: search(env, x.id).updated_at })).status, 200);
  await welcomeSettlePass(env);
  for (const x of [c, d]) assert.deepEqual([search(env, x.id).stage, search(env, x.id).assigned_to, moves(env, x.id).length], ["new", null, 0]);
});

test("a search the welcome does not cover, or already welcomed, is approved at once; one nobody approved gets the default person from the welcome's move", async () => {
  const env = await welcoming();
  // Registered before the welcome was switched on: the team welcomes them, nothing to wait for.
  const old = registered(env, { at: T0 });
  assert.deepEqual((await approve(env, old.notice)).data.approval, { waiting: false, person: "Fixture Colleague" });
  assert.equal(search(env, old.id).stage, "searching");
  // Switched on and the clock has never run (no date to be registered after): nothing is on its way.
  const fresh = Object.assign(await team(), { AUT25_APPLICANT_WELCOME_READY: "1" }), f = registered(fresh, { at: later() });
  assert.equal((await approve(fresh, f.notice)).data.approval.waiting, false);
  // Gmail took the welcome and the clock has not moved the search yet: approved now, and the clock adds nothing.
  const a = registered(env, { at: later() });
  await welcomePass(env);
  await sent(env);
  assert.deepEqual((await approve(env, a.notice)).data.approval, { waiting: false, person: "Fixture Colleague" });
  await welcomeSettlePass(env);
  assert.deepEqual([search(env, a.id).stage, search(env, a.id).assigned_to, moves(env, a.id).map(m => m.actor)], ["searching", OTHER, [ADMIN]]);
  // Nobody clicked: AUT-25 moves the search itself and, since 10-dic, gives it to the default person.
  const b = registered(env, { at: later() });
  await welcomePass(env);
  await sent(env);
  await welcomeSettlePass(env);
  assert.deepEqual([search(env, b.id).stage, search(env, b.id).assigned_to, moves(env, b.id).map(m => m.actor)], ["searching", OTHER, ["automation"]]);
  assert.equal(events(env, b.id, "task.approve").length, 0);
});

// The clock runs approvalsPass every ten minutes, used or not, so what it reads is pinned here. The welcome's queue
// (outbound) has no index for the welcome test: it is read for the searches somebody approved, never for every New one.
test("with no approval pending, the clock's pass reads the clicks through the events index and nothing of the email queue", async () => {
  const env = await welcoming();
  for (let i = 0; i < 4; i++) registered(env, { at: later() });
  await welcomePass(env);
  assert.equal(row(env, "SELECT COUNT(*) AS n FROM outbound WHERE status = 'queued'").n, 4);
  const seen = captured(env, /^/);
  await approvalsPass(env, welcomeWaitingSql(env));
  assert.deepEqual(seen.filter(q => /\boutbound\b/.test(q.sql)).map(q => q.sql), []);
  assert.equal(seen.length, 1);
  assert.doesNotMatch(plan(env, seen[0]), /SCAN (t|x)\b/, plan(env, seen[0]));
});

test("with an approval pending among other New searches, the welcome test is asked for that search alone", async () => {
  const env = await welcoming(), rest = [1, 2, 3].map(() => registered(env, { at: later() })), a = registered(env, { at: later() });
  await welcomePass(env);
  assert.equal((await approve(env, a.notice)).data.approval.waiting, true);
  // A stand-in for the welcome test that notes the searches it is asked about, and holds them.
  const asked = new Set();
  env.DB.raw.function("asked", id => { asked.add(Number(id)); return 1; });
  await approvalsPass(env, "asked(a.id)");
  assert.deepEqual([...asked], [a.id]);
  // The real test, with the four welcomes queued: one statement reads the queue, and it reaches the search by its key.
  const seen = captured(env, /\boutbound\b/), keyed = q => assert.doesNotMatch(plan(env, q), /SCAN a\b/, plan(env, q));
  await approvalsPass(env, welcomeWaitingSql(env));
  assert.equal(seen.length, 1);
  seen.forEach(keyed);
  assert.equal(search(env, a.id).stage, "new", "its welcome is still queued");
  // Gmail takes the welcomes: the next pass asks again and moves that search, by its key too. The others stay.
  for (let i = 0; i < 4; i++) await sent(env);
  const before = seen.length;
  await approvalsPass(env, welcomeWaitingSql(env));
  assert.equal(seen.length - before, 2);
  seen.slice(before).forEach(keyed);
  assert.deepEqual([a, ...rest].map(x => search(env, x.id).stage), ["searching", "new", "new", "new"]);
  assert.deepEqual(moves(env, a.id).map(m => m.actor), [ADMIN]);
});

test("the clock applies 50 approvals a tick, oldest click first, and one that still waits takes none of those places", async () => {
  const env = await welcoming(), all = [];
  for (let i = 0; i < 53; i++) {
    all.push(registered(env, { at: later() }));
    assert.equal((await approve(env, all[i].notice)).data.approval.waiting, true);
  }
  // A stand-in for the welcome test: the two oldest clicks still wait.
  const held = new Set(all.slice(0, 2).map(a => a.id)), stages = () => all.map(a => search(env, a.id).stage);
  env.DB.raw.function("held", id => (held.has(Number(id)) ? 1 : 0));
  await approvalsPass(env, "held(a.id)");
  assert.deepEqual(stages(), [...Array(2).fill("new"), ...Array(50).fill("searching"), "new"]);
  held.clear();
  await approvalsPass(env, "held(a.id)");
  assert.deepEqual(stages(), Array(53).fill("searching"));
});
