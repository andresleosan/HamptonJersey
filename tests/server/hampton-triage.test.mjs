import test from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, adminCookie, T0 } from "./helpers.mjs";

const KEY = "work-only-012345678901234567890123456789";
const poll = env => call(env, "POST", "/hermes/work/next", { body: {}, bearer: KEY, origin: null });
const queue = async env => call(env, "GET", "/admin/triage", { cookie: await adminCookie() });
const time = Date.parse("2026-12-31T09:00:00.000Z");
const cases = (env, type) => env.DB.raw.prepare("SELECT * FROM events WHERE type=? ORDER BY id").all(type);
const clear = env => env.DB.raw.prepare("SELECT COUNT(*) AS n FROM outbound").get().n === 0
  && env.DB.raw.prepare("SELECT COUNT(*) AS n FROM notifications WHERE resolved_at IS NOT NULL").get().n === 1;
function setup(t) {
  t.mock.timers.enable({ apis: ["Date"], now: time });
  const env = { ...makeEnv(), HERMES_WORK_KEY: KEY, HERMES_TRIAGE_READY: "1", NOT0809_INBOX_READY: "1" };
  env.DB.raw.exec(`
    INSERT INTO contacts(id,name,email,last_activity_at,created_at,updated_at) VALUES
      (1,'Jules Private','secretemail@example.test','${T0}','${T0}','${T0}'),
      (2,'Another Person','two@example.test','${T0}','${T0}','${T0}');
    INSERT INTO applicants(id,contact_id,operation,source,stage,created_at,updated_at) VALUES
      (1,1,'rent','web','searching','${T0}','${T0}'), (2,1,'buy','web','searching','${T0}','${T0}'),
      (3,2,'rent','web','paused','${T0}','${T0}');
    INSERT INTO events(id,at,actor,entity_type,entity_id,type,data) VALUES
      (1,'${T0}','public','contact','1','applicant.duplicate_submitted','{"operation":"rent"}'),
      (2,'${T0}','system','applicant','1','applicant.matched',NULL),
      (3,'${T0}','system','applicant','2','applicant.search_review',NULL),
      (4,'${T0}','system','applicant','1','applicant.market_matched',NULL),
      (5,'${T0}','system','applicant','1','applicant.matched',NULL);
    INSERT INTO notifications(id,event_id,category,title,action_required,created_at,urgency,due_at) VALUES
      (11,1,'new_applicant','Jules Private',1,'${T0}','normal',NULL),
      (12,2,'matched','Review matches',1,'${T0}','normal','2026-12-30T10:00:00.000Z'),
      (13,3,'task','Review the search',1,'${T0}','urgent',NULL),
      (14,4,'task','Snoozed',1,'${T0}','normal',NULL),
      (15,5,'matched','Resolved',1,'${T0}','normal',NULL);
    UPDATE notifications SET snoozed_until='2999-01-01T12:00:00.000Z',snoozed_revision=revision+1 WHERE id=14;
    UPDATE notifications SET resolved_at='${T0}',resolved_by='staff' WHERE id=15;
  `);
  return env;
}
test("only the panel sees the prioritised cases, grouped follow-ups and next actions", async t => {
  const env = setup(t);
  assert.equal((await call(env, "GET", "/admin/triage")).status, 401);
  assert.equal((await call(env, "GET", "/admin/triage", { bearer: KEY, origin: null })).status, 401);
  const r = await queue(env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(r.data.notices.map(n => [n.id, n.priority, n.kind]), [
    [13, "urgent", "search_review"], [12, "overdue", "matches"], [11, "review", "duplicate"]]);
  assert.equal(r.data.followups.length, 2);
  const group = r.data.followups.find(x => x.name === "Jules Private");
  assert.equal(group.searches.length, 2);
  assert.match(group.draft, /still looking/i);
  assert.equal(r.data.followups.find(x => x.name === "Another Person").draft, null, "paused");
  assert.deepEqual(r.data.proposals, []);
  assert.equal(cases(env, "hermes.triaged").length, 0, "reading does not run the worker");
  assert.ok(clear(env));
});
test("Work prepares once per revision within Hampton without returning contacts, delivering or closing", async t => {
  const env = setup(t);
  await Promise.all([poll(env), poll(env)]).then(rs => rs.forEach(r => assert.deepEqual(r.data, { task: null })));
  const rows = cases(env, "hermes.triaged");
  assert.equal(rows.length, 3);
  assert.equal(cases(env, "hermes.followup_prepared").length, 1);
  assert.doesNotMatch(JSON.stringify([...rows,...cases(env, "hermes.followup_prepared")]), /Jules|Private|secretemail|still looking/);
  assert.equal((await queue(env)).data.lastRun, new Date(time).toISOString());
  t.mock.timers.tick(6*60*1000);
  await poll(env);
  assert.equal(cases(env, "hermes.triaged").length, 3);
  assert.equal(cases(env, "hermes.followup_prepared").length, 1);
  env.DB.raw.exec("UPDATE notifications SET urgency='urgent' WHERE id=11");
  env.DB.raw.prepare("UPDATE contacts SET last_contact_at=? WHERE id=1").run(new Date(time).toISOString());
  t.mock.timers.tick(6*60*1000);
  await poll(env);
  assert.equal(cases(env, "hermes.triaged").length, 4);
  assert.equal((await queue(env)).data.followups.length, 1, "real contact removes the draft");
  assert.ok(clear(env));
});
test("the triage switch stops the pass and failed work authentication never triggers it", async t => {
  const env = setup(t);
  assert.equal((await call(env,"POST","/hermes/work/next",{body:{},bearer:"x".repeat(40),origin:null})).status,401);
  assert.equal(cases(env,"hermes.triaged").length,0);
  env.HERMES_TRIAGE_READY = "0";
  await poll(env);
  assert.equal((await queue(env)).data.running,false, "staff can still review the cases");
  assert.equal(cases(env,"hermes.triaged").length,0);
});

test("an objection, open privacy request or retention review holds a follow-up for the team", async t => {
  const env = Object.assign(setup(t), { PRE10_PURPOSE_READY: "1", PRE12_REQUESTS_READY: "1" });
  const draft = async () => (await queue(env)).data.followups.find(x=>x.name==="Jules Private").draft;
  assert.ok(await draft());
  env.DB.raw.exec(`INSERT INTO marketing_preferences(contact_id,purpose,channel,value,source,revision,updated_by,updated_at)
    VALUES(1,'property_alerts','email','objected','email',1,'team','${T0}')`);
  assert.equal(await draft(),null);
  env.DB.raw.exec(`DELETE FROM marketing_preferences;
    INSERT INTO privacy_requests(id,kind,received_on,received_via,reference,contact_id,created_by,created_at,updated_by,updated_at)
    VALUES('00000000-0000-4000-8000-000000000001','erasure','2026-12-30','phone','fixture',1,'team','${T0}','team','${T0}')`);
  assert.equal(await draft(),null);
  env.DB.raw.exec("DELETE FROM privacy_requests; UPDATE contacts SET last_activity_at='2025-01-01' WHERE id=1");
  assert.equal(await draft(),null);
  await poll(env);
  assert.equal(cases(env, "hermes.followup_prepared").length, 0);
  assert.ok(clear(env));
});
