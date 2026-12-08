// SAP-12 (SAP12_NINETY_DAYS_READY, in both wrangler.toml; Luis, 8-dic-2026: "A los 90 días el cliente recibe un correo.
// La búsqueda sigue activa. Sin respuesta en 14 días, tarea en el Inbox. Si confirma, los 90 días vuelven a empezar.
// Nunca se cierra sola").
// The 90 days of a search count from its registration, or from the client's last confirmation. Then the clock writes one
// fixed-text email to the approved queue (outbound, server/email.js), which Hermes's carrier sends verbatim from
// Hampton's Gmail: the switch is the approval, as AUT-25's welcome. One email per cycle; its date is kept on the search
// (migration 0131), never read back from the queue. With no address to write to (none, or suppressed) there is no
// email: the team's task to call the client opens at once. 14 days after the email with no confirmation recorded, that
// same task opens, one per cycle, naming the client only through its link to the search (as AUT-25's).
// Only searches that are active and still looking (server/ninety-days-check.js). When one stops being so, its open task
// closes by itself and an email still queued is taken back; nothing else of its cycle changes, so once active again
// the days count as if nothing had happened (and an email taken back is not written again in that cycle).
// A confirmation is what a person records: with the page's action, or by saving criteria the client agreed to
// (server/routes/applicants.js). It starts the 90 days again, closes the open task and takes back an email still queued.
// Nothing here changes a search's stage or state.
import { sha256 } from "./http.js";
import { emailAddress } from "./email.js";
import { logEvent } from "./events.js";
import { taskStatements } from "./notification-tasks.js";
import { ninetyReady, lookingSql, ninetyClaimSql, NINETY, NINETY_DAYS, NOTICE_HOURS } from "./ninety-days-check.js";

const DAY = 86400e3, ANSWER_DAYS = 14, NOTICES_PER_TICK = 5; // ponytail: five a tick, so switching on late sends no burst
const iso = t => new Date(t).toISOString();
// Over applicants a: when its 90 days started.
const SINCE = "COALESCE(a.ninety_confirmed_at, a.created_at)";
// What the clock has to do now, in one statement: each branch through its own index of migration 0131.
//   notice     90 days in, with no email in this cycle yet: oldest first, a few a tick;
//   task       14 days after the email, with no confirmation recorded;
//   close      no longer checked, with its task still marked open;
//   take_back  no longer checked, with an email written less than a day ago, which may still be queued.
// Bind: 90 days ago, 14 days ago, a day ago.
const DUE = `SELECT * FROM (SELECT a.id, 'notice' AS step, ${SINCE} AS since, a.ninety_notice_at AS notice_at,
      (SELECT lower(trim(c.email)) FROM contacts c WHERE c.id = a.contact_id) AS email
    FROM applicants a WHERE ${lookingSql("a")} AND a.ninety_notice_at IS NULL AND a.ninety_task_at IS NULL AND ${SINCE} <= ?1
    ORDER BY ${SINCE} LIMIT ${NOTICES_PER_TICK})
  UNION ALL SELECT a.id, 'task', ${SINCE}, a.ninety_notice_at, NULL FROM applicants a
    WHERE ${lookingSql("a")} AND a.ninety_notice_at <= ?2 AND a.ninety_task_at IS NULL
  UNION ALL SELECT a.id, 'close', ${SINCE}, a.ninety_notice_at, NULL FROM applicants a
    WHERE a.ninety_task_at IS NOT NULL AND NOT (${lookingSql("a")})
  UNION ALL SELECT a.id, 'take_back', ${SINCE}, a.ninety_notice_at, NULL FROM applicants a
    WHERE a.ninety_notice_at > ?3 AND a.ninety_task_at IS NULL AND NOT (${lookingSql("a")})`;

// The email: the same text for everyone, with nothing about the person or their search. It promises only what a
// person does on reading the reply (server/hermes-mail.js brings it back to the panel's Email page).
export const ninetyEmail = () => ({ subject: "Your property search with Hampton Estates: are you still looking?", text: [
  "Hello,", "",
  "Every 90 days we check that the property searches we hold are still up to date. Yours is still open with us, and we "
    + "would like to make sure it is still right for you.", "",
  "Please reply to this email with whichever applies:",
  "- You are still looking and nothing has changed.",
  "- You are still looking and something has changed: tell us what, so we can update your search.",
  "- You have found a property: tell us, so we can close your search.", "",
  "Until we hear from you, your search stays open and we carry on looking for properties that fit it.",
  "", "Kind regards,", "Hampton Estates", "42 Bath Street, St Helier, Jersey JE2 4ST"].join("\n") });

// An event of the search written by the clock, only when the statement just before changed a row.
const event = (env, ts, id, type) => env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type)
  SELECT ?, 'system', 'applicant', ?, ? WHERE changes() = 1`).bind(ts, id, type);
// The cycle's task, bound to the event written just before it. since: when the cycle's 90 days started.
const taskKey = (id, since) => `ninety-days:${id}:${Date.parse(since) || 0}`;
// no_answer says what is known here: when the email was queued and that nobody recorded a confirmation, not that it arrived.
const WHY = { no_answer: "No confirmation has been recorded in the 14 days since this search's 90-day email was queued. "
    + "Email › Outgoing shows whether it was sent.",
  not_sent: "This search has been open for 90 days, and its 90-day email was not sent. Email › Outgoing shows what happened to it.",
  no_email: "This search has been open for 90 days, and the 90-day email was not written: the contact has no email address, "
    + "or sending to it has been stopped." };
const callTask = (env, id, since, why) => taskStatements(env, { taskKey: taskKey(id, since), eventId: null, category: "task",
  title: "Call the client about their search", target: { kind: "applicant", id }, reopen: true,
  reason: `${WHY[why]} Call the client, then record their answer on the search with "Client confirmed still searching", `
    + "or resolve the search if they have found a property. The search stays active meanwhile." }, { ifInserted: true });

// Its open task, closed by its source: by whoever recorded the confirmation, or by the clock (only: after the statement
// just before changed a row) when the search is no longer checked.
const closeTask = (env, key, by, ts, only = "") => env.DB.prepare(`UPDATE notifications SET resolved_at = COALESCE(resolved_at, ?1),
    resolved_by = COALESCE(resolved_by, ?2), closed_by_source = 1, task_actor = ?2, task_action = 'source_resolved'
  WHERE task_key = ?3 AND (resolved_at IS NULL OR closed_by_source = 0)${only}`).bind(ts, by, key);

// A confirmation, for the batch that saves the search. RESTART goes in its UPDATE of applicants (bind: the moment);
// the statements follow it. cur: the search as read, before that save.
export const RESTART = "ninety_confirmed_at = ?, ninety_notice_at = NULL, ninety_task_at = NULL";
export const confirmStatements = (env, cur, admin, ts) => [
  ...logEvent(env, { actor: admin, entity_type: "applicant", entity_id: String(cur.id), type: "applicant.search_confirmed" }),
  closeTask(env, taskKey(cur.id, cur.ninety_confirmed_at ?? cur.created_at), admin, ts),
  env.DB.prepare(`UPDATE outbound SET status = 'cancelled', updated_at = ? WHERE status = 'queued' AND template = '${NINETY}'
    AND entity_id = ?`).bind(ts, String(cur.id))];

// The clock (server/jobs.js), before the email pass. Switched off, it only takes back what is still queued. t: ms, for the tests.
export async function ninetyDaysPass(env, t = Date.now()) {
  const ts = iso(t);
  if (ninetyReady(env)) {
    const { results } = await env.DB.prepare(DUE).bind(iso(t - NINETY_DAYS * DAY), iso(t - ANSWER_DAYS * DAY), iso(t - NOTICE_HOURS * 3600e3)).all();
    const { subject, text } = ninetyEmail();
    // Each write is made only on the search as it was read, so a tick repeated, or a change meanwhile, writes nothing.
    const waiting = `id = ? AND ${lookingSql("applicants")} AND ninety_task_at IS NULL`;
    const unasked = `${waiting} AND ninety_notice_at IS NULL AND COALESCE(ninety_confirmed_at, created_at) = ?`;
    for (const r of results) { // with nothing due, the take-back below still runs
      const id = String(r.id), opened = why => [event(env, ts, id, `applicant.ninety_days_${why}`), ...callTask(env, id, r.since, why)];
      if (r.step === "task") {
        // The task asks about an email the client may have had. One that was never sent (taken back, refused, or not even
        // written) says so instead, so the call is not made as if the client had been emailed and had not answered.
        const sent = await env.DB.prepare("SELECT status FROM outbound WHERE dedupe_key = ?").bind(await sha256(`${NINETY}\0${id}\0${r.since}`)).first();
        await env.DB.batch([env.DB.prepare(`UPDATE applicants SET ninety_task_at = ? WHERE ${waiting} AND ninety_notice_at = ?`).bind(ts, r.id, r.notice_at),
          ...opened(!sent || ["cancelled", "failed"].includes(sent.status) ? "not_sent" : "no_answer")]);
      }
      // Its mark goes with the task, so the task opens again if the search comes back with no confirmation.
      if (r.step === "close") await env.DB.batch([env.DB.prepare(`UPDATE applicants SET ninety_task_at = NULL WHERE id = ?
        AND ninety_task_at IS NOT NULL AND NOT (${lookingSql("applicants")})`).bind(r.id),
        closeTask(env, taskKey(id, r.since), "system", ts, " AND changes() = 1")]);
      if (r.step !== "notice") continue; // take_back: the statement after this loop
      const to = emailAddress(r.email), hash = to && await sha256(to);
      if (!to || await env.DB.prepare("SELECT 1 FROM email_suppressions WHERE address_hash = ?").bind(hash).first()) {
        await env.DB.batch([env.DB.prepare(`UPDATE applicants SET ninety_task_at = ? WHERE ${unasked}`).bind(ts, r.id, r.since),
          ...opened("no_email")]);
        continue;
      }
      // The date first; the email follows it, so a cycle never has two.
      await env.DB.batch([
        env.DB.prepare(`UPDATE applicants SET ninety_notice_at = ? WHERE ${unasked}`).bind(ts, r.id, r.since),
        env.DB.prepare(`INSERT INTO outbound (ref, dedupe_key, template, entity_id, version, recipient, recipient_hash, subject, text,
            status, approved_by, approved_at, created_at, updated_at)
          SELECT ?, ?, '${NINETY}', ?, 1, ?, ?, ?, ?, 'queued', 'automation', ?, ?, ? WHERE changes() = 1
            AND NOT EXISTS (SELECT 1 FROM email_suppressions WHERE address_hash = ?)
          ON CONFLICT (dedupe_key) DO NOTHING`).bind(crypto.randomUUID().replaceAll("-", ""),
          await sha256(`${NINETY}\0${id}\0${r.since}`), id, to, hash, subject, text, ts, ts, ts, hash),
        event(env, ts, id, "applicant.ninety_days_notice"),
      ]);
    }
  }
  // An email still queued that may no longer go (ninetyClaimSql; off: any) is taken back.
  await env.DB.prepare(`UPDATE outbound SET status = 'cancelled', updated_at = ? WHERE status = 'queued' AND template = '${NINETY}'
    AND NOT ${ninetyClaimSql(env, t)}`).bind(ts).run();
}
