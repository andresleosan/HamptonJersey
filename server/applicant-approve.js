// NOT-12 (Luis, 8-dic-2026): Approve on a website applicant's notice moves its search from New to Searching, gives it to
// the Inbox's default person and closes the notice, in one batch and with the records a manual save leaves: one
// applicant.stage_changed with the stage and the person together, the contact's activity, AUT-18's mark off.
// The default person is a team setting (app_settings DEFAULT_PERSON {email, revision}) chosen among the panel users;
// none is valid, and someone who lost their access counts as none. Whoever is signed in may change it, as they may
// manage the panel's users (the panel has no roles).
// While something still needs the search New and with nobody (waiting: AUT-25's welcome, server/applicant-welcome.js)
// the approval waits: the notice closes and the click stays in the search's history (task.approve, as every task
// action), and the clock applies it once that is over. The first stage change, archive or resolution after the click
// uses it up, so nothing a person does later is undone.
import { fail, now } from "./http.js";
import { activeSql } from "./applicants.js";
import { logEvent } from "./events.js";
import { storedMark, clearMark } from "./applicant-ready.js";
import { getTask, operationInput } from "./notification-tasks.js";
import { DEFAULT_PERSON } from "./notification-query.js";

const REVISION = `COALESCE((SELECT json_extract(value, '$.revision') FROM app_settings WHERE key = '${DEFAULT_PERSON}'), 0)`;
export async function readDefaultPerson(env) {
  const s = await env.DB.prepare(`SELECT json_extract(value, '$.email') AS email, json_extract(value, '$.revision') AS revision
    FROM app_settings WHERE key = '${DEFAULT_PERSON}'`).first();
  return { email: s?.email ?? null, revision: s?.revision ?? 0 };
}
// Compare-and-set on its revision in one statement: a form opened before someone else's change is a 409, nothing written.
export async function saveDefaultPerson(env, body, admin) {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => !["email", "revision"].includes(k))
    || !Number.isSafeInteger(body.revision) || body.revision < 0 || (body.email !== null && typeof body.email !== "string"))
    fail(400, "Send the default person's email, or null, and the revision you read");
  const email = body.email?.trim().toLowerCase() || null;
  if (email && !(await env.DB.prepare("SELECT 1 FROM admins WHERE email = ?").bind(email).first()))
    fail(400, "Choose someone with access to the panel");
  const { meta } = await env.DB.prepare(`INSERT INTO app_settings (key, value, updated_at, updated_by)
    SELECT '${DEFAULT_PERSON}', json_object('email', ?1, 'revision', CAST(?2 AS INTEGER) + 1), ?3, ?4 WHERE ${REVISION} = ?2
    ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .bind(email, body.revision, now(), admin).run();
  if (!meta.changes) fail(409, "Someone else changed the default person meanwhile. Reload to see it.");
  return { email, revision: body.revision + 1 };
}
// The person a search goes to: { email, label }, null when none is set or they are no longer a panel user.
export const defaultPerson = env => env.DB.prepare(`SELECT ad.email, COALESCE(ad.name, ad.email) AS label FROM app_settings s
  JOIN admins ad ON ad.email = json_extract(s.value, '$.email') WHERE s.key = '${DEFAULT_PERSON}'`).first();

// The statements that take search a ({ id, contact_id, assigned_to }, read as New) to Searching in actor's name, as a
// manual save of the stage would; person (an email or null) takes it when nobody has it. waiting: SQL over applicants a,
// true while the search must stay as it is; gate: what else the UPDATE must meet. Nothing is written unless it moves.
async function searching(env, a, actor, person, waiting, gate = "") {
  const ts = now(), owner = a.assigned_to ?? person, given = owner !== a.assigned_to;
  return [
    env.DB.prepare(`UPDATE applicants AS a SET stage = 'searching', assigned_to = ?,
        updated_at = MAX(?, strftime('%Y-%m-%dT%H:%M:%fZ', a.updated_at, '+0.001 seconds')), updated_by = ?
      WHERE a.id = ? AND a.stage = 'new' AND a.assigned_to IS ? AND ${activeSql("a")}${gate} AND NOT (${waiting})`)
      .bind(owner, ts, actor, a.id, a.assigned_to),
    ...logEvent(env, { actor, entity_type: "applicant", entity_id: String(a.id), type: "applicant.stage_changed",
      data: { before: { stage: "new", ...(given && { assigned_to: null }) }, after: { stage: "searching", ...(given && { assigned_to: owner }) } } },
      null, { ifInserted: true }),
    // The contact's activity, as a save moves it (touch, server/routes/applicants.js); here only with the move just logged.
    env.DB.prepare("UPDATE contacts SET last_activity_at = ? WHERE id = ? AND changes() = 1").bind(ts, a.contact_id),
    // AUT-18: a stage change takes a Ready for the team mark off; here only once the search did move.
    ...(await storedMark(env, a.id) ? clearMark(env, a.id, actor, "stage_changed", "searching") : []),
  ];
}

// PUT /admin/notification-tasks/:id { operation_id, revision, action: "approve" }: the panel's task action. A notice
// already closed answers as it is (a second click, or a retry of a click whose answer was lost, changes nothing), so
// the operation ID needs no record of its own.
export async function approveNotice(env, id, admin, body, waiting) {
  operationInput(body, ["operation_id", "revision", "action"]);
  if (!Number.isSafeInteger(body.revision) || body.revision < 1) fail(400, "Send the task revision you reviewed");
  // The notice with its website registration's search (a: null columns for any other notice).
  const n = await env.DB.prepare(`SELECT n.category, n.action_required, n.revision, n.resolved_at, e.type, a.id AS search, a.contact_id,
      a.stage, a.assigned_to, a.archived_at, a.search_state FROM notifications n JOIN events e ON e.id = n.event_id
    LEFT JOIN applicants a ON e.entity_type = 'applicant' AND a.id = e.entity_id WHERE n.id = ?`).bind(id).first();
  if (!n) fail(404, "Task not found");
  if (n.category !== "new_applicant" || n.type !== "applicant.created" || !n.action_required)
    fail(400, "Only the notice of a new website applicant can be approved");
  if (n.resolved_at != null) return { task: await getTask(env, id, admin), replayed: true };
  if (n.revision !== body.revision) fail(409, "This task changed. Reload before approving it.");
  // Who may not edit the search may not approve it: an archived one is read only, as in its record.
  if (n.archived_at) fail(409, "Restore this search to edit it");
  if (n.stage !== "new" || n.search_state !== "active")
    fail(409, "Only a search that is still New and active can be approved. Open the applicant to change it.");
  const a = { id: n.search, contact_id: n.contact_id, assigned_to: n.assigned_to };
  const person = a.assigned_to ? null : await defaultPerson(env), ts = now();
  const [closed] = await env.DB.batch([
    // The click, once: only an open notice at the revision read, of a search still New, is approved.
    env.DB.prepare(`UPDATE notifications SET resolved_at = ?, resolved_by = ?, task_actor = ?, task_action = 'approve'
      WHERE id = ? AND revision = ? AND resolved_at IS NULL AND EXISTS (SELECT 1 FROM applicants a WHERE a.id = ?
        AND a.stage = 'new' AND ${activeSql("a")})`).bind(ts, admin, admin, id, body.revision, a.id),
    env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data)
      SELECT ?, ?, 'applicant', ?, 'task.approve', json_object('version', 2, 'task_id', id, 'task_revision', revision, 'operation_id', ?)
      FROM notifications WHERE id = ? AND changes() = 1`).bind(ts, admin, String(a.id), body.operation_id, id),
    ...await searching(env, a, admin, person?.email ?? null, waiting, " AND changes() = 1"),
  ]);
  const task = await getTask(env, id, admin);
  if (!closed.meta.changes) {
    if (task.resolved_at != null) return { task, replayed: true }; // approved a moment ago in another tab
    fail(409, "This task or its search changed. Reload before trying again.");
  }
  // Still New: it waits (the clock applies it, approvalsPass).
  const after = await env.DB.prepare("SELECT stage FROM applicants WHERE id = ?").bind(a.id).first();
  return { task, replayed: false, approval: { waiting: after?.stage === "new", person: person?.label ?? null } };
}

// The clock (welcomeSettlePass): each approval that waited, once nothing needs its search New, in the approver's name
// and with the default person as set by then. Pending while the search is still New and active and no stage change,
// archive or resolution came after the click (event ids, not times: they are written by two clocks).
// ponytail: 50 a tick, oldest click first; past that, a welcomed search could be moved first, by 'automation' and with nobody.
// Two statements, as this runs every tick whether or not anybody approved anything: the clicks first, through the
// events' index, and waiting only for the searches that have one. waiting reads tables with no index for it (outbound),
// and in one statement SQLite asked it of every New search before looking for its click.
export async function approvalsPass(env, waiting) {
  const { results: clicks } = await env.DB.prepare(`SELECT a.id, a.contact_id, a.assigned_to, t.actor FROM applicants a
    JOIN events t ON t.entity_type = 'applicant' AND t.entity_id = CAST(a.id AS TEXT) AND t.type = 'task.approve'
    WHERE a.stage = 'new' AND ${activeSql("a")} AND NOT EXISTS (SELECT 1 FROM events x
      WHERE x.entity_type = 'applicant' AND x.entity_id = t.entity_id AND x.id > t.id
        AND x.type IN ('applicant.stage_changed', 'applicant.archived', 'applicant.search_resolved'))
    ORDER BY t.id`).all();
  if (!clicks.length) return;
  // Those that still wait are left out before the 50 are counted, so none of them takes the place of one that is ready.
  const { results: held } = await env.DB.prepare(`SELECT a.id FROM applicants a WHERE a.id IN (SELECT value FROM json_each(?))
    AND (${waiting})`).bind(JSON.stringify(clicks.map(c => c.id))).all();
  const wait = new Set(held.map(h => h.id)), ready = clicks.filter(c => !wait.has(c.id)).slice(0, 50);
  if (!ready.length) return;
  const person = (await defaultPerson(env))?.email ?? null;
  for (const a of ready) await env.DB.batch(await searching(env, a, a.actor, person, waiting));
}
