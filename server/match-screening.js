// AUT-13. Compare the open Inbox cases again without invoking the human Accept
// operation. Only the staff panel receives selections. Work gets no case data.
import { reviewAgencyReplies } from "./agency-replies.js";
import { requestAgencyChecks } from "./agency-checks.js";
import { fail, json, sha256 } from "./http.js";
import { jerseyToday } from "./viewings.js";
import { activeSql } from "./applicants.js";
import { APPLICANT, offeredListing, operationFor } from "./match-store.js";
import { archiveRefreshReady, evaluate } from "./matching.js";
import { areaPreferenceRank, compareRequirements } from "./requirements.js";
import { enquiryText } from "./consultations.js";
import { IN_FORCE } from "./match-pages.js";
import { FRESH_DAYS } from "./accept-agency-check.js";
import { PRIVATE_PHOTO } from "./presentation-access.js";
import { inboxActionsReady, snoozedSql } from "./notification-query.js";

export const screeningReady = env => env.HERMES_MATCH_SCREENING_READY === "1";
const open = env => `n.category='matched' AND n.action_required=1 AND n.resolved_at IS NULL AND n.target_deleted=0
  AND ${activeSql("a")}${inboxActionsReady(env) ? ` AND NOT ${snoozedSql()}` : ""}`;
const links = `JOIN events e ON e.entity_type='applicant' AND e.entity_id=CAST(a.id AS TEXT)
  JOIN notifications n ON n.event_id=e.id`;
const dateOf = `(SELECT max(f.confirmed_at) FROM availability_confirmations f WHERE f.listing_id=l.id
  AND (f.operation IS NULL OR f.operation=l.operation))`;
const recent = (at, ms, days) => !!at && Date.parse(at) <= ms && Date.parse(at) >= ms - days*86400000;
const hold = (a, today) => !["new", "searching", "viewing"].includes(a.stage) ? "stage" : a.held ? "contact"
  : a.move_in_date && a.move_in_date < today ? "move_date" : null;
const validSource = h => h.availability==="confirmed" || ["listed","hampton"].includes(h.source);
const fitOrder = ["match", "preferences", "clarify", "excluded"];

function assess(env, a, l, m, ms) {
  const result = evaluate(a, l, { housingGate: archiveRefreshReady(env) });
  const checks = result.checks;
  const questions = checks.filter(c => c.confirmation_required || c.priority === "unknown" ||
    (c.result === "unknown" && (c.priority === "must" || ["pets","housing","budget"].includes(c.key)))).map(c=>c.key);
  const conflicts = checks.filter(c => c.result === "fails").map(c => c.key);
  const details = checks.filter(c => c.result === "unknown" && !questions.includes(c.key)).map(c=>c.key);
  const rank = Math.max(m.requirements_rank, result.requirements_rank);
  // A newer adverse page observation blocks a pick, but a live advert never
  // constitutes a human confirmation. A stale URL must not clear a withdrawal.
  const negative = ["gone","withdrawn","sold","let"].includes(m.page_state);
  const source = negative ? "closed" : m.page_state === "listed" ? (recent(m.checked_at, ms, 1) ? "listed" : "old")
    : m.page_state ? "unreadable" : l.published ? "hampton" : "unknown";
  const withdrawn = !l.candidate || l.operation !== operationFor(a) || l.use !== a.search_category ||
    m.status_now === "unavailable" || (negative && (!m.confirmed_at || m.checked_at >= m.confirmed_at));
  const availability = withdrawn ? "withdrawn" : m.confirmed_at && !m.status_now ? "conflict"
    : m.status_now !== "available" ? "unconfirmed" : recent(m.confirmed_at, ms, FRESH_DAYS) ? "confirmed" : "stale";
  const fit = withdrawn || !result.pass || rank >= 2 ? "excluded" : rank > 0 || questions.length ? "clarify"
    : conflicts.length ? "preferences" : "match";
  return {
    id: l.id, match_id:m.match_id, stock_version:l.match_inputs_revision, title: m.title, operation:l.operation, tenure_type:l.tenure_type, bedrooms:l.bedrooms, parish:l.parish, rent:l.rent,
    rent_period:l.rent_period, sale_price:l.sale_price, premium:l.premium, currency:l.currency,
    fit, score:result.score, requirements_rank:rank, area_preference_rank:areaPreferenceRank(a,l),
    questions, conflicts, details, availability, confirmed_at:m.confirmed_at, source, checked_at:m.checked_at,
    photos:!!m.photos, enquiry:m.enquiry, agency_contacted:!!m.agency_contacted, previously_shared:!!m.already_used,
  };
}

function compare(a,b) {
  const availabilityRank = h => h.availability==="confirmed" ? 0 : h.availability==="conflict" ? 3
    : ["listed","hampton"].includes(h.source) ? 1 : 2;
  return fitOrder.indexOf(a.fit)-fitOrder.indexOf(b.fit)
    || availabilityRank(a)-availabilityRank(b) || compareRequirements(a,b);
}

// Read searches, pairs and unique listing facts in a single D1 snapshot.
// No email addresses, submission text or contact details leave this module.
export async function screenMatches(env, contactHold, ms, ids=null) {
  const notice = ids ? JSON.stringify(ids) : null;
  const today = jerseyToday();
  const scope = `${open(env)} AND (?1 IS NULL OR n.id IN (SELECT value FROM json_each(?1)))`;
  const media = env.AGE10_PHOTOS_READY==="1" && env.SPR03_CAPTURE_READY==="1";
  const [searches,pairs,stock] = (await env.DB.batch([
    env.DB.prepare(`SELECT n.id AS notice,n.revision AS notice_revision,${contactHold} AS held,
      ${APPLICANT} ${links} WHERE ${open(env)} AND (?2 IS NULL OR n.id IN (SELECT value FROM json_each(?2))) ORDER BY n.created_at,n.id`).bind(today,notice),
    env.DB.prepare(`SELECT n.id notice,m.id match_id,m.listing_id,m.requirements_rank,l.title,
      ${IN_FORCE} AS status_now, ${dateOf} AS confirmed_at,
      ${media ? PRIVATE_PHOTO : "0"} AS photos, b.state AS page_state,b.checked_at,
      (SELECT v.status FROM consultations v WHERE v.listing_id=l.id AND v.operation=l.operation
        AND v.status NOT IN ('answered','cancelled') ORDER BY v.id DESC LIMIT 1) AS enquiry,
      m.agency_email_ref IS NOT NULL AS agency_contacted,
      (m.client_email_ref IS NOT NULL OR m.client_emailed_hash IS NOT NULL OR EXISTS(
        SELECT 1 FROM presentation_options o JOIN presentation_grants g ON g.id=o.grant_id
        WHERE o.match_id=m.id AND g.revoked_at IS NULL)) AS already_used
      FROM matches m JOIN applicants a ON a.id=m.applicant_id ${links}
      JOIN listings l ON l.id=m.listing_id LEFT JOIN bus28_checks b ON b.listing_id=l.id
      WHERE m.status='found' AND ${scope} ORDER BY n.id,m.id`).bind(notice),
    env.DB.prepare(`SELECT ${offeredListing(env)} FROM listings WHERE id IN
      (SELECT m.listing_id FROM matches m JOIN applicants a ON a.id=m.applicant_id ${links}
       WHERE m.status='found' AND ${scope})`).bind(notice),
  ])).map(x=>x.results);
  const byId=new Map(stock.map(l=>[l.id,l])), byNotice=new Map();
  for(const m of pairs){
    if(!byNotice.has(m.notice))byNotice.set(m.notice,[]);
    byNotice.get(m.notice).push(m);
  }
  return searches.map(a=>{
    const homes=(byNotice.get(a.notice)??[]).map(m=>assess(env,a,byId.get(m.listing_id),m,ms)).sort(compare);
    const reason=hold(a,today);
    const picks=reason ? [] : homes.filter(h=>h.fit==="match" && h.availability!=="conflict" && validSource(h) && !h.agency_contacted && !h.previously_shared)
      .slice(0,3).map(h=>h.id);
    if (env.AGE03_ENQUIRIES_READY==="1") {
      for (const h of homes) if (picks.includes(h.id) && !h.enquiry && h.availability!=="confirmed") {
        h.draft=enquiryText({listing:h});
      }
    }
    return {notice:a.notice, revision:a.notice_revision, id:a.id, version:a.matches_revision,
      inputs:a.match_inputs_revision, operation:a.search_operation??a.operation, hold:reason, picks, homes};
  }).sort((a,b)=>Number(!!a.hold)-Number(!!b.hold) || b.picks.length-a.picks.length);
}

export async function screeningView({env,params:[ref]},contactHold) {
  if(!screeningReady(env)) fail(404,"Not found");
  const id=ref ? Number(ref) : null;
  if(ref && (!Number.isSafeInteger(id)||id<1)) fail(404,"Invalid notice");
  const cases=await screenMatches(env,contactHold,Date.now(),id ? [id] : null);
  if(id && !cases.length)fail(404,"This match notice is no longer open.");
  return json({cases});
}

// Log the counts and a fingerprint of the decision, never the draft, names,
// preference details, URLs or property references. A new observation of the
// same state must not duplicate the review. Recheck open status and versions.
export async function recordScreenings(env, contactHold, ts, items, cursor) {
  // Rotate by notification id, so an unresolved case never crowds out a later arrival.
  const ids=items.filter(x=>x.kind==="matches" || x.kind==="matched").map(x=>x.id).sort((a,b)=>a-b);
  if (!ids.length) return 0;
  const limit=20;
  const batch=ids.filter(id=>id>cursor).concat(ids.filter(id=>id<=cursor)).slice(0,limit);
  const next=ids.length>limit ? batch.at(-1) : 0;
  const cases=await screenMatches(env,contactHold,Date.parse(ts),batch);
  if(!cases.length)return next;
  const rows=await Promise.all(cases.map(async c=>{
    const facts=c.homes.map(h=>[h.id,h.fit,h.score,h.availability,h.photos,h.source,h.confirmed_at,
      h.enquiry,h.agency_contacted,h.previously_shared,h.questions,h.conflicts,h.details,
      h.operation,h.tenure_type,h.rent,h.rent_period,h.sale_price,h.premium,h.currency]);
    return {notice:c.notice,revision:c.revision,applicant:c.id,version:c.version,inputs:c.inputs,
      total:c.homes.length,picks:c.picks.length,confirmed:c.homes.filter(h=>h.fit==="match"&&h.availability==="confirmed").length,
      fingerprint:await sha256(JSON.stringify([c.hold,c.picks,facts]))};
  }));
  await env.DB.prepare(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
      SELECT ?1,'hermes:work','applicant',CAST(a.id AS TEXT),'hermes.matches_screened',j.value
      FROM json_each(?2) j JOIN notifications n ON n.id=json_extract(j.value,'$.notice')
      JOIN events e ON e.id=n.event_id AND e.entity_type='applicant'
      JOIN applicants a ON a.id=json_extract(j.value,'$.applicant') AND e.entity_id=CAST(a.id AS TEXT)
      WHERE ${open(env)} AND n.revision=json_extract(j.value,'$.revision')
        AND a.matches_revision=json_extract(j.value,'$.version') AND a.match_inputs_revision=json_extract(j.value,'$.inputs')
        AND NOT EXISTS(SELECT 1 FROM events x WHERE x.entity_type='applicant' AND x.entity_id=CAST(a.id AS TEXT)
          AND x.type='hermes.matches_screened' AND x.data=j.value)`).bind(ts,JSON.stringify(rows)).run();
  await requestAgencyChecks(env,cases,rows,ts);
  await reviewAgencyReplies(env,cases,ts);
  return next;
}
