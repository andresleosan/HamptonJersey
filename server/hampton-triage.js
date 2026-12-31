// AUT-13. The existing Work poll wakes this pass inside Hampton. No case data or
// instructions are returned to the service. It cannot send, approve or close tasks.
// The panel and the pass use the same rules. Draft text is rendered from live
// facts, so a real contact, a pause or a withdrawn home takes effect on refresh.
import { fail, json, now } from "./http.js";
import { activeSql } from "./applicants.js";
import { QUIET, quietCutoff } from "./routes/applicants.js";
import { categorySql, inboxActionsReady, snoozedSql } from "./notification-query.js";
import { pendingPresentationSearches } from "./presentation-access.js";
const setting = "hermes_triage";
const enabled = env => env.HERMES_TRIAGE_READY === "1";
export const proposalIds = env => enabled(env) ? pendingPresentationSearches(env) : [];
const lastRun = async env => (await env.DB.prepare("SELECT updated_at FROM app_settings WHERE key=?").bind(setting).first())?.updated_at ?? null;
const order = ["urgent", "overdue", "review", "routine"];
const kinds = new Map([
  ["applicant.duplicate_submitted", "duplicate"], ["applicant.created", "registration"],
  ["applicant.matched", "matches"], ["applicant.market_matched", "market"],
  ["applicant.rejected_price_drop", "price"], ["applicant.search_review", "search_review"],
  ["market.sweep_review", "sweep"], ["listing.housing_category_proposed", "housing"],
]);
const open = on => `n.action_required=1 AND n.resolved_at IS NULL${on ? ` AND NOT ${snoozedSql()}` : ""}`;
function classify(n, ts) {
  const kind = n.target_kind === "rental" ? "rental" : kinds.get(n.type) ?? n.category;
  const priority = n.urgency === "urgent" ? "urgent" : n.due_at && n.due_at <= ts ? "overdue"
    : ["new_applicant", "viewing", "matched", "agency_reply", "message", "compliance"].includes(n.category)
      || kind === "rental" ? "review" : "routine";
  return { id: n.id, revision: n.revision, priority, kind, due: !!n.due_at, date: n.due_at ?? n.created_at,
    ...(n.title !== undefined && { title: n.title }) };
}

async function notices(env, ts, panel) {
  const on = inboxActionsReady(env);
  const { results } = await env.DB.prepare(`SELECT n.id,n.revision,${categorySql(on)} AS category,n.urgency,n.due_at,
    n.created_at,n.target_kind,e.type${panel ? ",n.title" : ""} FROM notifications n JOIN events e ON e.id=n.event_id
    WHERE ${open(on)} AND n.target_deleted=0`).all();
  return results.map(n => classify(n, ts)).sort((a, b) => order.indexOf(a.priority) - order.indexOf(b.priority)
    || a.date.localeCompare(b.date) || a.id - b.id);
}

const followup = {
  rent: "Are you still looking for a property to rent in Jersey? Please let us know if your preferred areas, monthly budget or move date have changed.",
  buy: "Are you still looking for a property to buy in Jersey? Please let us know if your preferred areas, budget or timing have changed.",
  transfer: "Are you still looking for a business in Jersey? Please let us know if your requirements or timing have changed.",
  multiple: "Are you still looking in Jersey? Please let us know which searches you would like us to keep open and whether your requirements have changed.",
};
const greeting = text => `Hello,\n\n${text}\n\nKind regards,\nHampton Estates`;
async function quietGroups(env, panel) {
  // One service follow-up per contact, even for someone renting and buying.
  // No suggestion to contact on a paused search or one already at offer/agreed.
  const { results } = await env.DB.prepare(`SELECT a.id, a.contact_id, a.stage,
    COALESCE(a.search_operation,a.operation) AS operation, COALESCE(c.last_contact_at,c.created_at) AS since
    ${panel ? ",c.name" : ""} FROM applicants a JOIN contacts c ON c.id=a.contact_id
    WHERE ${QUIET} ORDER BY since,a.id`).bind(quietCutoff()).all();
  const groups = new Map();
  for (const r of results) {
    if (!groups.has(r.contact_id)) groups.set(r.contact_id, { contact: r.contact_id, name: r.name, since: r.since, searches: [] });
    groups.get(r.contact_id).searches.push({ id: r.id, operation: r.operation, stage: r.stage });
  }
  return Array.from(groups.values(), group => {
    const current = group.searches.every(s => ["searching", "new"].includes(s.stage));
    const key = current ? group.searches.length > 1 ? "multiple" : group.searches[0].operation : null;
    return { ...group, template: key, draft: followup[key] ? greeting(followup[key]) : null };
  });
}

async function proposalCases(env, ids) {
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(`SELECT a.id,c.name,COALESCE(a.search_operation,a.operation) AS operation,
    a.stage FROM applicants a JOIN contacts c ON c.id=a.contact_id
    WHERE ${activeSql("a")} AND a.id IN (SELECT value FROM json_each(?)) ORDER BY a.created_at,a.id`)
    .bind(JSON.stringify(ids)).all();
  return results.map(({ stage, ...r }) => ({ ...r,
    draft: ["new", "searching", "viewing"].includes(stage) ? greeting("We have prepared a private selection for your search in Jersey. Please review the properties using your personal link and let us know which you would like to view.") : null }));
}

export async function triage({ env }) {
  if (!enabled(env)) fail(404, "Not found");
  const [items, groups, ids, at] = await Promise.all([notices(env, now(), true), quietGroups(env, true),
    proposalIds(env), lastRun(env)]);
  return json({ notices: items, followups: groups.map(({ contact, template, ...f }) => f),
    proposals: await proposalCases(env, ids), lastRun: at });
}

// Only references, version and fixed codes in the audit trail. A single INSERT/SELECT
// per group rechecks the source and suppresses a concurrent or repeated Work poll.
function recordNotices(env, items, ts) {
  const codes = items.map(({ id, revision, kind, priority }) => ({ id, revision, kind, priority }));
  return env.DB.prepare(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
    SELECT ?1,'hermes:work','collection','triage:notice:'||n.id,'hermes.triaged',j.value
    FROM json_each(?2) j JOIN notifications n ON n.id=json_extract(j.value,'$.id')
    WHERE ${open(inboxActionsReady(env))} AND n.target_deleted=0 AND n.revision=json_extract(j.value,'$.revision')
      AND NOT EXISTS(SELECT 1 FROM events x WHERE x.entity_type='collection' AND x.entity_id='triage:notice:'||n.id
        AND x.type='hermes.triaged' AND x.data=j.value)`).bind(ts, JSON.stringify(codes));
}
function recordFollowups(env, groups, ts) {
  const drafts = groups.filter(g => g.draft).map(({ contact, since, template }) => ({ contact, since, template }));
  return env.DB.prepare(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
    SELECT ?1,'hermes:work','contact',CAST(c.id AS TEXT),'hermes.followup_prepared',
      json_object('version',1,'template',json_extract(j.value,'$.template'))
    FROM json_each(?2) j JOIN contacts c ON c.id=json_extract(j.value,'$.contact')
    WHERE COALESCE(c.last_contact_at,c.created_at)=json_extract(j.value,'$.since')
      AND EXISTS(SELECT 1 FROM applicants a WHERE a.contact_id=c.id AND ${activeSql("a")})
      AND NOT EXISTS(SELECT 1 FROM events x WHERE x.entity_type='contact' AND x.entity_id=CAST(c.id AS TEXT)
        AND x.type='hermes.followup_prepared' AND x.at>=COALESCE(c.last_contact_at,c.created_at)
        AND json_extract(x.data,'$.template')=json_extract(j.value,'$.template'))`).bind(ts, JSON.stringify(drafts));
}
function recordProposals(env, ids, ts) {
  return env.DB.prepare(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
    SELECT ?1,'hermes:work','applicant',CAST(a.id AS TEXT),'hermes.proposal_prepared',
      json_object('revision',a.matches_revision)
    FROM applicants a WHERE ${activeSql("a")} AND a.id IN (SELECT value FROM json_each(?2))
      AND NOT EXISTS(SELECT 1 FROM events x WHERE x.entity_type='applicant' AND x.entity_id=CAST(a.id AS TEXT)
        AND x.type='hermes.proposal_prepared' AND json_extract(x.data,'$.revision')=a.matches_revision)`)
    .bind(ts, JSON.stringify(ids));
}
export async function triagePass(env, ms) {
  if (!enabled(env)) return;
  const last = await lastRun(env);
  if (last && ms - Date.parse(last) < 5 * 60000) return;
  const ts = new Date(ms).toISOString();
  const [items, groups, ids] = await Promise.all([notices(env, ts, false), quietGroups(env, false), proposalIds(env)]);
  const counts = { notices: items.length, urgent: items.filter(n => n.priority === "urgent").length,
    overdue: items.filter(n => n.priority === "overdue").length, proposals: ids.length,
    followups: groups.filter(g => g.draft).length };
  await env.DB.batch([recordNotices(env, items, ts), recordFollowups(env, groups, ts), recordProposals(env, ids, ts),
    env.DB.prepare(`INSERT INTO app_settings(key,value,updated_at,updated_by) VALUES (?,?,?,'hermes:work')
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by
      WHERE app_settings.updated_at<excluded.updated_at`).bind(setting, JSON.stringify(counts), ts)]);
}
