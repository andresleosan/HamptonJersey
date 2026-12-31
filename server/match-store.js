// Recomputes and stores the matches of an applicant or of a listing (spec §4 «Recálculo», B2, B11, B14).
// evaluate() decides every rule; this file only gates the candidates, stores all passing candidates,
// with the applicant.matched event and the applicant's matched Inbox notice, in one batch.
import { now, fail, HttpError } from "./http.js";
import { activeSql, isActive } from "./applicants.js";
import { evaluate, archiveRefreshReady } from "./matching.js";
import { areaPreferenceRank } from "./requirements.js";
import {searchProgressEnabled,beginFullCheck,fullCheckGuard,fullCheckSuccessStatement,finishFullCheckFailure} from './search-progress.js';
import { notConfirmedUnavailable } from "./property-facts.js";
import { readMarketCandidates } from "./market-identity.js";
import { asList, hasAnswer, hasHouseholdPets, parsePriorities } from "../site/requirements.js";

// Listings that may be offered: archived listings are excluded. The applicant's operation is evaluate()'s first filter.
const candidates = (use, operations) => `archived_at IS NULL AND matchable = 1 AND use = '${use}' AND availability IN ('for_sale','to_let','lease')
  AND operation IN (${operations}) AND (country IS NULL OR country = 'Jersey') AND (currency IS NULL OR currency IN ('GBP','EUR'))`;
export const CANDIDATES_SQL = candidates('residential', "'sale','rent'");
export const LISTING_OPERATION = { rent: "rent", buy: "sale" };
// BUS-12: a commercial search is offered commercial listings only; a business transfer, businesses only.
export const COMMERCIAL_SQL = candidates('commercial', "'sale','rent','business'");
const commercial = a => a.search_category === 'commercial';
// EST-15: a listing whose confirmation in force says not available is not offered either, for the operation it
// covers. Nothing here lifts that: only a person's newer confirmation does, and its recompute proposes it again.
// Confirmations do not advance listing_match_inputs. Recheck them in the event count and match writes too.
const candidatesFor = (env, a) => (commercial(a) ? COMMERCIAL_SQL : CANDIDATES_SQL) + notConfirmedUnavailable(env);
export const operationFor = a => (commercial(a) && a.search_operation === 'transfer' ? 'business' : LISTING_OPERATION[a.operation]);

// BUS-01: with BUS01_MARKET_MATCHING_READY (and BUS10's identity, which decides what one home is), a search also crosses
// the homes of the common market inventory of its own kind (BUS-12: commercial ones for a commercial search), after its listings and apart from them: nothing of the market
// can stop, undo or delay saving the listings' matches or the search's record (EST-01). Off, nothing of it is read.
export const marketMatchingEnabled = env => env?.BUS01_MARKET_MATCHING_READY === '1' && env?.BUS10_IDENTITY_READY === '1';
// At most this many homes are evaluated per search, the best fitting first (readMarketCandidates); more leaves the
// market part 'incomplete'. It also bounds the rows a run writes: changed results plus withdrawn ones, each ≤ this.
export const MARKET_HOMES_LIMIT = 50;
// The check each fact answers, to say which ones the adverts disagree on.
const FACT_CHECK = { parish: 'area', bedrooms: 'bedrooms', bathrooms: 'bathrooms', price: 'budget', pets: 'pets', parking: 'parking',
  area_sqft: 'floor_area' };
const ON_ADVERT = 'Stated on the advert';
// A home as readMarketCandidates/readMarketHomesPage aggregate it, as evaluate() reads a listing. Nothing the adverts do
// not state is assumed: housing category, tenure, type, outdoor space, furniture and availability stay unknown, and an
// advert is never a confirmation that the home is available (EST-16 covers listings only).
export function marketHomeFacts(h) {
  const price = h.price ? JSON.parse(h.price) : null;
  const facts = { parish: h.parish === '?' ? null : h.parish ?? null, bedrooms: h.bedrooms ?? null, bathrooms: h.bathrooms ?? null,
    price: price && { amount_minor: price[0], currency: price[1], period: price[2] },
    pets: h.pets == null ? null : !!h.pets, parking: h.parking == null ? null : !!h.parking };
  const disagree = Object.keys(FACT_CHECK).filter(f => h[`${f}_disagree`]);
  const { pets, parking } = facts, rent = h.operation === 'rent' && facts.price;
  const policy = { ...(pets != null && { pets: pets ? 'yes' : 'no' }),
    ...(parking != null && { parking: parking ? { kind: 'minimum', value: 1 } : { kind: 'exact', value: 0 } }) };
  return { disagree, facts, row: { id: h.home, operation: h.operation, candidate: 1, use: h.commercial ? 'commercial' : 'residential', archived_at: null,
    availability: null, parish: facts.parish, bedrooms: facts.bedrooms, bathrooms: facts.bathrooms,
    sale_price: h.operation === 'sale' && price ? price[0] / 100 : null, rent: rent ? price[0] / 100 : null,
    rent_period: rent ? price[2] : null, currency: price?.[1] ?? null,
    feat_pets: policy.pets ?? null, feat_parking: parking == null ? null : parking ? 1 : 0,
    feat_evidence: JSON.stringify({ ...Object.fromEntries(Object.keys(policy).map(k => [k, ON_ADVERT])), _requirements: { version: 1, ...policy } }),
    feat_furnished: null, feat_outdoor: null, feat_type: null, tenure_type: null, housing_category: null, restriction: null,
    premium: null, interior_area_sqft: h.area_sqft ?? null, property_type: null } };
}
// One search against one market home, as market_matches keeps it (checks as their JSON text, compared as such).
function marketResult(a, h) {
  const { row, disagree } = marketHomeFacts(h), r = evaluate(a, row), unsure = new Set(disagree.map(f => FACT_CHECK[f]));
  return { k: h.home, o: h.operation, r: r.requirements_status, s: r.score, q: r.requirements_rank, t: h.observed_at ?? null,
    c: JSON.stringify(r.checks.map(c => unsure.has(c.key) && c.result === 'unknown' ? { ...c, evidence: 'The adverts disagree' } : c)) };
}
const pairKey = (home, operation) => JSON.stringify([home, operation]);
// The market part of a search's full run, once its listings are saved. Only results other than excluded are kept, and
// only those that changed are written; a result is withdrawn when its home was evaluated again and fits no more, or is
// gone or no longer among the best fitting (all of them when no source is open). Any failure, the table missing
// included, writes nothing and reads 'failed'.
// ponytail: the adverts are not fenced like listings are; an advert read meanwhile is evaluated by the next full run.
async function matchMarket(env, a) {
  try {
    const priorities = parsePriorities(a.requirement_priorities), wanted = asList(a.parishes_wanted), shop = commercial(a);
    const petsRule = !shop && hasHouseholdPets(a) && (!!priorities || hasAnswer('pets', a)); // when evaluate() checks pets at all
    // A commercial search: its rent (monthly) or purchase limit and its floor area in sq ft only order the offices, so the
    // limit keeps those that fit best; BUS-12's evaluate() judges each of them.
    const sqft = v => v == null ? null : a.area_unit === 'sqft' ? v : a.area_unit === 'sqm' ? v / 0.09290304 : null;
    const fit = shop ? { top: a.operation === 'buy' ? a.commercial_purchase
        : a.commercial_rent == null ? null : a.commercial_rent / (a.commercial_rent_period === 'year' ? 12 : 1),
      floor_min: sqft(a.area_min), floor_max: sqft(a.area_max), wanted, excluded: asList(a.parishes_excluded),
      area: wanted.length > 0, must: ['budget', 'floor', 'area'] }
      : { top: a.budget_stretch ?? a.budget_max, bedrooms_min: a.bedrooms_min, bedrooms_max: a.bedrooms_max,
        bathrooms_min: a.bathrooms_min, parking_spaces: a.parking_spaces, wanted, excluded: asList(a.parishes_excluded),
        area: wanted.length > 0 && !['unknown', 'any'].includes(a.area_answer), pets: petsRule,
        must: [...Object.entries(priorities?.values ?? {}).filter(([, v]) => v === 'must').map(([k]) => k), ...(petsRule ? ['pets'] : [])] };
    const [{ homes, open_sources }, { results: stored }] = await Promise.all([
      readMarketCandidates(env, { operation: operationFor(a), commercial: shop, legacy: !shop && !priorities, fit,
        limit: MARKET_HOMES_LIMIT + 1 }),
      env.DB.prepare('SELECT home_key,operation,result,score,requirements_rank,checks,observed_at FROM market_matches WHERE applicant_id=?')
        .bind(a.id).all()]);
    const capped = homes.length > MARKET_HOMES_LIMIT, evaluated = homes.slice(0, MARKET_HOMES_LIMIT).map(h => marketResult(a, h));
    const kept = evaluated.filter(r => r.r !== 'excluded');
    const before = new Map(stored.map(m => [pairKey(m.home_key, m.operation), m])), fits = new Set(kept.map(r => pairKey(r.k, r.o)));
    const changed = kept.filter(r => { const m = before.get(pairKey(r.k, r.o));
      return !m || m.result !== r.r || m.score !== r.s || m.requirements_rank !== r.q || m.checks !== r.c || m.observed_at !== r.t; });
    // What is kept is exactly this run's best fitting results, so at most the limit stays stored.
    const gone = stored.filter(m => !fits.has(pairKey(m.home_key, m.operation))).map(m => [m.home_key, m.operation]);
    const search = `EXISTS (SELECT 1 FROM applicants x WHERE x.id=? AND x.updated_at=? AND x.match_inputs_revision=? AND ${activeSql('x')})`;
    const guard = [a.id, a.updated_at, a.match_inputs_revision];
    const writes = [
      ...(changed.length ? [env.DB.prepare(`INSERT INTO market_matches(applicant_id,home_key,operation,result,score,requirements_rank,
          checks,observed_at,changed_at)
        SELECT ?,json_extract(value,'$.k'),json_extract(value,'$.o'),json_extract(value,'$.r'),json_extract(value,'$.s'),
          json_extract(value,'$.q'),json_extract(value,'$.c'),json_extract(value,'$.t'),? FROM json_each(?) WHERE ${search}
        ON CONFLICT(applicant_id,home_key,operation) DO UPDATE SET result=excluded.result,score=excluded.score,
          requirements_rank=excluded.requirements_rank,checks=excluded.checks,observed_at=excluded.observed_at,changed_at=excluded.changed_at`)
        .bind(a.id, now(), JSON.stringify(changed), ...guard)] : []),
      ...(gone.length ? [env.DB.prepare(`DELETE FROM market_matches WHERE applicant_id=? AND (home_key,operation) IN
          (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?)) AND ${search}`)
        .bind(a.id, JSON.stringify(gone), ...guard)] : [])];
    if (writes.length) await env.DB.batch(writes);
    // read: each evaluated home's price and adverts, for BUS-04 (market-rematch.js), so it reads the inventory no further.
    return { state: !open_sources ? 'no_source' : capped ? 'incomplete' : 'searched', homes: evaluated.length,
      read: homes.slice(0, MARKET_HOMES_LIMIT).map(h => ({ k: h.home, o: h.operation, price: h.price ?? null, members: h.members ?? null })) };
  } catch { console.error('Market matching not recorded'); return { state: 'failed', homes: 0 }; }
}

// Keep each JSON binding below D1's 2,000,000-byte string limit, including the larger event payload form.
export const MATCH_SNAPSHOT_MAX_BYTES = 1900000;
export const MATCH_SNAPSHOT_LIMIT_MESSAGE = "The comparison exceeds the safe processing limit. Contact support.";
export const MATCH_SNAPSHOT_INVALID_MESSAGE = "The comparison inputs could not be verified. Contact support.";
export const MATCH_INCOMPLETE_MESSAGE = "The recalculation could not be confirmed. Refresh before trying again.";
export const MATCH_RESULT_UNKNOWN_MESSAGE = "The recalculation outcome is unknown; it may have completed. Refresh before trying again.";
const snapshotEncoder = new TextEncoder();
export function encodeMatchSnapshot(listings, maxBytes=MATCH_SNAPSHOT_MAX_BYTES) {
  if(!Number.isSafeInteger(maxBytes)||maxBytes<2||maxBytes>MATCH_SNAPSHOT_MAX_BYTES) throw new RangeError('Invalid snapshot limit');
  const parts=[]; let bytes=2,eventBytes=2;
  for(const listing of listings) {
    if(typeof listing.id!=='string'||!listing.id.length||!Number.isSafeInteger(listing.match_inputs_revision)||listing.match_inputs_revision<0)
      return {issue:'snapshot_invalid'};
    const part=JSON.stringify({id:listing.id,version:listing.match_inputs_revision});
    const size=snapshotEncoder.encode(part).byteLength+(parts.length?1:0);
    bytes+=size; eventBytes+=size+8; // "listing_id" is eight ASCII bytes longer than "id".
    if(bytes>maxBytes||eventBytes>maxBytes)return {issue:'snapshot_too_large'};
    parts.push(part);
  }
  return {json:`[${parts.join(',')}]`};
}

export const matchSnapshotMessage = reason => reason==='snapshot_too_large'
  ? MATCH_SNAPSHOT_LIMIT_MESSAGE : MATCH_SNAPSHOT_INVALID_MESSAGE;

// Only the columns evaluate() reads (never the listing's text: B10), plus whether the listing is a candidate.
export const candidateSql = env => `(((${CANDIDATES_SQL}) OR (${COMMERCIAL_SQL}))${notConfirmedUnavailable(env)})`;
export const offeredListing = env => `COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=listings.id),0) AS match_inputs_revision, id, operation, availability, archived_at, bedrooms, bathrooms, parish, published, sale_price, rent, rent_period, currency,
  feat_pets, feat_parking, feat_furnished, feat_outdoor, feat_type, feat_evidence, tenure_type, housing_category, restriction,
  use, premium, interior_area_sqft, property_type, ${candidateSql(env)} AS candidate`;
export const LISTING = offeredListing(); // as before EST-15: what the listing itself says
// The applicant's search as evaluate() reads it, whether it is active, and the contact's name for the notice.
export const APPLICANT = `a.match_inputs_revision, a.matches_revision, a.requirement_priorities, a.household_children, a.household_children_status, a.move_in_date, a.lease_term_months, a.near, a.requirements, a.id, a.archived_at, a.stage, a.search_state, a.search_category, a.updated_at, a.operation, a.budget_min, a.budget_max, a.budget_stretch,
  a.property_types, a.bedrooms_min, a.bedrooms_max, a.bedrooms_ideal, a.bathrooms_min, a.parking_spaces, a.outdoor, a.furnished, a.pets,
  a.area_answer, a.preferred_parish, a.parishes_wanted, a.parishes_excluded, a.housing_status, a.buyer_position,
  a.search_operation, a.commercial_kind, a.commercial_use, a.area_min, a.area_max, a.area_unit, a.commercial_purchase, a.commercial_rent,
  a.commercial_rent_period, a.commercial_premium, a.commercial_expenses, c.name FROM applicants a JOIN contacts c ON c.id = a.contact_id`;

// The applicant's open matched notice; notices find their applicant through their event, so the lookup starts from the
// applicant's events (events_entity, then notifications_event), never from every open notice: CROSS JOIN keeps that
// order in SQLite, which would otherwise start from notifications_open. Bind: the applicant id.
const matchedNotice = condition => `id IN (SELECT n.id FROM events e CROSS JOIN notifications n ON n.event_id = e.id
  WHERE e.entity_type = 'applicant' AND e.entity_id = ? AND n.category = 'matched' AND ${condition})`;
const OPEN_NOTICE = matchedNotice('n.resolved_at IS NULL');
const SOURCE_CLOSABLE_NOTICE = matchedNotice('(n.resolved_at IS NULL OR n.closed_by_source = 0)');
// "<N> new matches for <name>" with N the found matches stored now (B14). Bind: the applicant id, the name.
const TITLE = `(SELECT COUNT(*) || CASE WHEN COUNT(*) = 1 THEN ' new match for ' ELSE ' new matches for ' END
  FROM matches WHERE applicant_id = ? AND status = 'found') || ?`;

// Resolves the applicant's open matched notice once none of its matches is found any more (B14).
export const closeMatchedNoticeIfEmpty = (env, applicantId, by) => env.DB.prepare(
  `UPDATE notifications SET resolved_at = COALESCE(resolved_at, ?), resolved_by = COALESCE(resolved_by, ?),
    closed_by_source = 1, task_actor = ?, task_action = 'source_resolved' WHERE ${SOURCE_CLOSABLE_NOTICE}
   AND NOT EXISTS (SELECT 1 FROM matches WHERE applicant_id = ? AND status = 'found')`)
  .bind(now(), by, by, String(applicantId), applicantId);

// Every mutation rechecks the search inputs and the evaluated property's input revision inside the transaction.
function writesFor(env, a, results, stored, actor, ts, requireEffects=false) {
  const search = `EXISTS (SELECT 1 FROM applicants a WHERE a.id = ? AND a.updated_at = ?
    AND a.match_inputs_revision = ? AND ${activeSql("a")})`;
  const guarded = (sql, ...args) => env.DB.prepare(sql).bind(...args,a.id,a.updated_at,a.match_inputs_revision);
  // A newer confirmation may either withdraw a home or bring it back before this batch.
  // Test the candidacy we read in both directions so a stale deletion cannot close its review.
  const validListing = candidate => `EXISTS (SELECT 1 FROM listings WHERE id = ?
    AND COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=listings.id),0) = ?
    AND ${candidateSql(env)} IS ${candidate ? "" : "NOT "}TRUE)`;
  const stmts=[];
  const requireOne=()=>env.DB.prepare('UPDATE applicants SET updated_at=NULL WHERE id=? AND changes()<>1').bind(a.id);
  const matchWrite=statement=>{stmts.push(statement);if(requireEffects)stmts.push(requireOne());};
  let newEventIndex=null;
  const fresh=results.filter(r=>r.passing&&!stored.has(r.listing_id));
  if(fresh.length) {
    // Count absent pairs in SQL, before inserting them. A second serialized transaction sees zero, even when
    // both callers evaluated the same absent pairs. Triggers preserve changes() for the immediately following notice.
    const missing=`(SELECT COUNT(*) FROM json_each(?) r JOIN listings l ON l.id=json_extract(r.value,'$.listing_id')
      AND COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=l.id),0)=json_extract(r.value,'$.version')
      ${notConfirmedUnavailable(env, "l.id", "l.operation")} WHERE NOT EXISTS
      (SELECT 1 FROM matches WHERE applicant_id=? AND listing_id=l.id))`;
    const payload=JSON.stringify(fresh.map(r=>({listing_id:r.listing_id,version:r.version})));
    newEventIndex=stmts.length;
    stmts.push(guarded(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
      SELECT ?,?,'applicant',?,'applicant.matched',json_object('new',${missing}) WHERE ${missing}>0 AND ${search}`,
      ts,actor,String(a.id),payload,a.id,payload,a.id));
    if(requireEffects)stmts.push(requireOne());
    stmts.push(guarded(`INSERT INTO notifications(event_id,category,title,action_required,created_at)
      SELECT last_insert_rowid(),'matched',${TITLE},1,? WHERE ${requireEffects?'1=1':'changes()>0'}
      AND NOT EXISTS(SELECT 1 FROM notifications WHERE ${OPEN_NOTICE}) AND ${search}`,a.id,a.name,ts,String(a.id)));
    if(requireEffects)stmts.push(env.DB.prepare(`UPDATE applicants SET updated_at=NULL WHERE id=?
      AND NOT EXISTS(SELECT 1 FROM notifications WHERE ${OPEN_NOTICE})`).bind(a.id,String(a.id)));
  }
  for(const r of results) {
    const m=stored.get(r.listing_id);
    if(m?.status==='rejected')continue;
    const guard=`${validListing(r.candidate)} AND ${search}`;
    const args=[r.listing_id,r.version];
    if(m?.status==='shortlisted'||(m&&r.passing)) {
      if(m.score!==r.score||m.checks!==r.checks||m.requirements_rank!==r.requirements_rank||m.area_preference_rank!==r.area_preference_rank)
        matchWrite(guarded(`UPDATE matches SET score=?,checks=?,requirements_rank=?,area_preference_rank=?,updated_at=?
          WHERE id=? AND status<>'rejected' AND ${guard}`,r.score,r.checks,r.requirements_rank,r.area_preference_rank,ts,m.id,...args));
    } else if(m) {
      matchWrite(guarded(`DELETE FROM matches WHERE id=? AND status='found' AND ${guard}`,m.id,...args));
    } else if(r.passing) {
      matchWrite(guarded(`INSERT INTO matches(applicant_id,listing_id,score,checks,requirements_rank,area_preference_rank,status,created_at,updated_at)
        SELECT ?,?,?,?,?,?,'found',?,? WHERE ${guard}
        ON CONFLICT(applicant_id,listing_id) DO NOTHING`,
        a.id,r.listing_id,r.score,r.checks,r.requirements_rank,r.area_preference_rank,ts,ts,...args));
    }
  }
  if(!fresh.length&&!results.some(r=>!r.passing&&stored.get(r.listing_id)?.status==='found'))return {stmts,search,guarded,newEventIndex};
  stmts.push(guarded(`UPDATE notifications SET title=${TITLE} WHERE ${OPEN_NOTICE}
    AND EXISTS(SELECT 1 FROM matches WHERE applicant_id=? AND status='found') AND ${search}`,a.id,a.name,String(a.id),a.id),
    guarded(`UPDATE notifications SET resolved_at=COALESCE(resolved_at,?),resolved_by=COALESCE(resolved_by,?),
    closed_by_source=1,task_actor=?,task_action='source_resolved' WHERE ${SOURCE_CLOSABLE_NOTICE}
    AND NOT EXISTS(SELECT 1 FROM matches WHERE applicant_id=? AND status='found') AND ${search}`,ts,actor,actor,String(a.id),a.id));
  if(requireEffects) {
    // Confirm final notice state, including statements silently ignored by a trigger.
    stmts.push(env.DB.prepare(`UPDATE applicants SET updated_at=NULL WHERE id=? AND (
      (EXISTS(SELECT 1 FROM matches WHERE applicant_id=? AND status='found') AND EXISTS
        (SELECT 1 FROM notifications WHERE ${OPEN_NOTICE} AND title IS NOT ${TITLE})) OR
      (NOT EXISTS(SELECT 1 FROM matches WHERE applicant_id=? AND status='found') AND EXISTS
        (SELECT 1 FROM notifications WHERE ${SOURCE_CLOSABLE_NOTICE})))`)
      .bind(a.id,a.id,String(a.id),a.id,a.name,a.id,String(a.id)));
  }
  return {stmts,search,guarded,newEventIndex};
}

// A listing row (with its candidate flag) against an applicant.
// BUS-28: gate: with its switch on, a listing with no housing category is not offered to Entitled for Work Only or Registered status.
function result(a, l, gate) {
  const r = evaluate(a, l, { housingGate: gate });
  return { listing_id: l.id, version:l.match_inputs_revision, candidate:l.candidate, score: r.score, requirements_rank:r.requirements_rank, area_preference_rank:areaPreferenceRank(a,l), checks: JSON.stringify(r.checks),
    passing: l.candidate === 1 && (l.use === 'commercial') === commercial(a) && r.pass };
}

const byListing = list => new Map(list.map(m => [m.listing_id, m]));

// Runs a recompute once its save has committed. A failure is logged and leaves the save saved and its answer as
// usual: the next save, or "Recalculate all", repairs the matches.
export async function afterSave(recompute, ...args) {
  try { await recompute(...args); } catch (e) {
    if(searchProgressEnabled(args[0]))console.error('Match recompute failed');
    else console.error("Match recompute failed", e);
  }
}

// After an applicant is saved. actor: an admin email, 'public' or 'system'.
export async function recomputeForApplicantWithStatus(env, applicantId, actor, restoreNotice = false) {
  const enabled=searchProgressEnabled(env);let a;
  try {a=await env.DB.prepare(`SELECT ${APPLICANT} WHERE a.id = ?`).bind(applicantId).first();}
  catch(error){if(enabled)fail(503,'The search check status could not be verified. Refresh before trying again.');throw error;}
  if (!a || !isActive(a)) return { created: 0, completed: false, reason: 'not_applicable' };
  if (!Number.isSafeInteger(a.matches_revision) || a.matches_revision < 0)
    return { created: 0, completed: false, reason: 'snapshot_invalid' };
  let ticket=null;
  const tracked=enabled && !commercial(a); // the search check record (EST-01) covers residential searches only
  if(tracked)try {ticket=await beginFullCheck(env,a,{nowIso:now()});}
  catch {fail(503,'The search check status could not be verified. Refresh before trying again.');}
  if(tracked && !ticket) {
    let current;
    try {current=await env.DB.prepare('SELECT archived_at,search_state,search_category FROM applicants WHERE id=?').bind(applicantId).first();}
    catch {fail(503,'The search check status could not be verified. Refresh before trying again.');}
    return !current || !isActive(current) || current.search_category!=='residential'
      ? {created:0,completed:false,reason:'not_applicable'} : {created:0,completed:false};
  }
  const recordFailure=async()=>{
    if(!ticket)return;
    try {await finishFullCheckFailure(env,ticket);} catch {console.error('Search check failure not recorded');}
  };
  try {
    const outcome=await recomputeApplicantSnapshot(env,a,actor,restoreNotice,ticket);
    if(!outcome.completed)await recordFailure();
    // BUS-01: only once the listings are saved, in its own batch; matchMarket never throws. A business transfer has no
    // market part: market_matches (0083) holds sales and lets only.
    else if(marketMatchingEnabled(env)&&operationFor(a)!=='business')outcome.market=await matchMarket(env,a);
    return outcome;
  } catch(error) {
    await recordFailure();
    if(ticket && !(error instanceof HttpError))fail(500,'The search check could not be completed. Please try again.');
    throw error;
  }
}

async function recomputeApplicantSnapshot(env,a,actor,restoreNotice,ticket) {
  // The candidates, and the shortlisted ones that left them (their checks still show what fails now).
  const [listings, stored] = (await env.DB.batch([
    env.DB.prepare(`SELECT ${offeredListing(env)} FROM listings WHERE (${candidatesFor(env, a)} AND operation = ?)
      OR id IN (SELECT listing_id FROM matches WHERE applicant_id = ? AND status <> 'rejected')`)
      .bind(operationFor(a), a.id),
    env.DB.prepare("SELECT id, listing_id, status, score, checks, requirements_rank, area_preference_rank FROM matches WHERE applicant_id = ?").bind(a.id),
  ])).map(r => r.results);
  const encoded=encodeMatchSnapshot(listings);
  if(encoded.issue)return {created:0,completed:false,reason:encoded.issue};
  const versions=encoded.json;
  const { stmts, search, guarded, newEventIndex } = writesFor(env, a, listings.map(l => result(a, l, archiveRefreshReady(env))), byListing(stored), actor, now(),!!ticket);
  // The event's count is computed inside this transaction before the corresponding inserts. Read it directly:
  // D1's metadata can include trigger writes, and a SELECT preserves changes() for the following notice statement.
  let createdIndex=null;
  if(newEventIndex!==null) {
    createdIndex=newEventIndex+1;
    stmts.splice(createdIndex,0,env.DB.prepare(`SELECT CASE WHEN changes()=1 THEN
      COALESCE((SELECT json_extract(data,'$.new') FROM events WHERE id=last_insert_rowid()),0) ELSE 0 END AS created`));
  }
  // A full run must cover the current candidate set, not only the rows that happened to be read. A guard at the
  // start of the batch prevents partial matches and notices if that set or an evaluated input has changed.
  const snapshot = `NOT EXISTS
    (SELECT 1 FROM json_each(?) v LEFT JOIN listings l ON l.id=json_extract(v.value,'$.id')
    WHERE l.id IS NULL OR COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=l.id),0)<>json_extract(v.value,'$.version'))
    AND NOT EXISTS (SELECT id FROM listings WHERE ${candidatesFor(env, a)} AND operation=?
      EXCEPT SELECT json_extract(value,'$.id') FROM json_each(?))`;
  const ticketFence=ticket?fullCheckGuard(ticket):null;
  const initialSearch = `${search} AND (SELECT matches_revision FROM applicants WHERE id=?) = ?${ticketFence?` AND ${ticketFence.sql}`:''}`;
  const snapshotArgs=[versions,operationFor(a),versions,a.id,a.updated_at,a.match_inputs_revision,a.id,a.matches_revision,...(ticketFence?.args??[])];
  // The existing NOT NULL constraint is an atomic rollback barrier, not a progress record or a timestamp update.
  // Match writes advance matches_revision, so compare it only at this initial barrier.
  stmts.unshift(env.DB.prepare(`UPDATE applicants SET updated_at=CASE WHEN ${snapshot} AND ${initialSearch} THEN updated_at END WHERE id=?`)
    .bind(...snapshotArgs,a.id));
  if(createdIndex!==null)createdIndex++;
  stmts.push(guarded(`UPDATE applicants SET match_ranking_version=1 WHERE id=? AND NOT EXISTS
    (SELECT 1 FROM json_each(?) v LEFT JOIN listings l ON l.id=json_extract(v.value,'$.id')
    WHERE l.id IS NULL OR COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=l.id),0)<>json_extract(v.value,'$.version')) AND ${search}`,a.id,versions));
  // A ranking trigger may add to D1 meta.changes; SQLite changes() reports this statement's direct row count.
  const completion=stmts.length;
  stmts.push(env.DB.prepare('SELECT changes() AS direct_changes'));
  // A successful ticket needs a direct ranking write in this same batch; 0 aborts before success.
  if(ticket)stmts.push(env.DB.prepare('UPDATE applicants SET updated_at=NULL WHERE id=? AND changes()<>1').bind(a.id));
  // Reopening may retain exactly the same Found matches. Give that decision its own Inbox notice even when
  // recalculation creates nothing, leaving the old resolved notice and its event intact.
  if (restoreNotice) stmts.push(env.DB.prepare(`INSERT INTO notifications (event_id, category, title, action_required, created_at)
    SELECT e.id, 'matched', ${TITLE}, 1, ? FROM events e
    WHERE e.entity_type = 'applicant' AND e.entity_id = ? AND e.type = 'applicant.search_reopened' ${ticket?'':'AND changes() = 1'}
      AND EXISTS (SELECT 1 FROM applicants a WHERE a.id = ? AND a.updated_at = ? AND a.match_inputs_revision = ? AND ${activeSql("a")})
      AND EXISTS (SELECT 1 FROM matches WHERE applicant_id = ? AND status = 'found')
      AND NOT EXISTS (SELECT 1 FROM notifications WHERE ${OPEN_NOTICE})
    ORDER BY e.id DESC LIMIT 1`).bind(a.id, a.name, now(), String(a.id), a.id, a.updated_at, a.match_inputs_revision, a.id, String(a.id)));
  if(ticket && restoreNotice) stmts.push(env.DB.prepare(`UPDATE applicants SET updated_at=NULL WHERE id=?
    AND EXISTS(SELECT 1 FROM matches WHERE applicant_id=? AND status='found')
    AND EXISTS(SELECT 1 FROM events WHERE entity_type='applicant' AND entity_id=? AND type='applicant.search_reopened')
    AND NOT EXISTS(SELECT 1 FROM notifications WHERE ${OPEN_NOTICE})`).bind(a.id,a.id,String(a.id),String(a.id)));
  if(ticket){
    const checkedCount=listings.filter(l=>l.candidate===1 && l.operation===operationFor(a)).length;
    stmts.push(fullCheckSuccessStatement(env,ticket,{checkedCount}));
    // A superseded or invalid ticket must roll the entire batch back, not leave matches without progress.
    stmts.push(env.DB.prepare('UPDATE applicants SET updated_at=NULL WHERE id=? AND changes()<>1').bind(a.id));
  }
  let written;
  try { written = await env.DB.batch(stmts); }
  catch (error) {
    if (/NOT NULL constraint failed: applicants\.updated_at/i.test(String(error?.message))) {
      // A later unrelated constraint can have the same message. Only classify a conflict when the saved snapshot
      // is still demonstrably stale; otherwise preserve the original error.
      let state=null;
      try { state=await env.DB.prepare(`SELECT CASE WHEN ${snapshot} AND ${initialSearch} THEN 1 ELSE 0 END AS valid,
        EXISTS(SELECT 1 FROM applicants a WHERE a.id=? AND ${activeSql("a")}) AS applicable`)
        .bind(...snapshotArgs,a.id).first(); } catch { /* preserve the original batch failure */ }
      if (state?.valid===0) return state.applicable===0 ? {created:0,completed:false,reason:'not_applicable'} : {created:0,completed:false};
    }
    // A transport failure may happen after the database committed; never claim it rolled back.
    for (let cause=error, depth=0; cause && depth<4; cause=cause.cause, depth++)
      if (cause.name === 'AbortError' || ['UND_ERR_SOCKET','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','ECONNRESET','ETIMEDOUT'].includes(cause.code))
        fail(503,MATCH_RESULT_UNKNOWN_MESSAGE);
    throw error;
  }
  const created=createdIndex===null ? 0 : written?.[createdIndex]?.results?.[0]?.created;
  if(!Number.isSafeInteger(created)||created<0) fail(503,`Match insertion count unavailable. ${MATCH_RESULT_UNKNOWN_MESSAGE}`);
  const direct=written?.[completion]?.results?.[0]?.direct_changes;
  if (!Number.isSafeInteger(direct) || (direct !== 0 && direct !== 1)) fail(503,MATCH_RESULT_UNKNOWN_MESSAGE);
  return {created,completed:direct===1};
}

export async function recomputeForApplicant(env, applicantId, actor, restoreNotice = false) {
  const {created,completed,reason,market}=await recomputeForApplicantWithStatus(env, applicantId, actor, restoreNotice);
  if(reason==='not_applicable')return {created:0};
  if(reason)fail(409,matchSnapshotMessage(reason));
  if(!completed)fail(409,MATCH_INCOMPLETE_MESSAGE);
  return {created,...(market&&{market})};
}

// After a listing is saved, archived or restored: its pair with every active applicant, in one batch.
export async function recomputeForListing(env, listingId, actor) {
  const l = await env.DB.prepare(`SELECT ${offeredListing(env)} FROM listings WHERE id = ?`).bind(listingId).first();
  if (!l) return;
  // A listing that is not offered only concerns the applicants already matched with it.
  const [applicants, stored] = (await env.DB.batch([
    env.DB.prepare(`SELECT ${APPLICANT} WHERE ${activeSql("a")} AND (${l.candidate ? "a.search_category = ? OR " : ""}
      a.id IN (SELECT applicant_id FROM matches WHERE listing_id = ?))`)
      .bind(...(l.candidate ? [l.use] : []), listingId),
    env.DB.prepare("SELECT id, applicant_id, listing_id, status, score, checks, requirements_rank, area_preference_rank FROM matches WHERE listing_id = ?")
      .bind(listingId),
  ])).map(r => r.results);
  const mine = new Map(stored.map(m => [m.applicant_id, m]));
  const results = new Map(applicants.map(a => [a.id, result(a, l, archiveRefreshReady(env))]));
  // Only the evaluated pair is affected; there is no global Found quota.
  const ts = now(), stmts = [];
  for (const a of applicants) {
    const m = mine.get(a.id);
    stmts.push(...writesFor(env, a, [results.get(a.id)], byListing(m ? [m] : []), actor, ts).stmts);
  }
  if (stmts.length) await env.DB.batch(stmts);
}
