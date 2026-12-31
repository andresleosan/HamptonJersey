import { evaluate, archiveRefreshReady } from "../matching.js";
import { areaPreferenceRank, petPolicy } from "../requirements.js";
import { CRITERIA, hasAnswer, hasHouseholdPets, parsePriorities } from "../../site/requirements.js";
// Reviewing a match (B6), the keyboard review queue (spec §5 Review) and "Recalculate all" (B12).
import { json, fail, readJson, now } from "../http.js";
import { listingEventStatements, derivedListingFields } from "../listing-events.js";
import { activeSql, isActive, REJECT_REASONS } from "../applicants.js";
import { extractFeatures } from "../listing-features.js";
import { afterSave, closeMatchedNoticeIfEmpty, candidateSql } from "../match-store.js";
import { recomputeForApplicant } from "../search-state.js"; // EST-01: the same recompute, its run recorded
import { COVER_ID, HAS_PUBLIC_PHOTO } from "./listings.js";
import { candidateState, unknownMusts } from "../candidate-state.js";
import availabilityRoutes, { confirmationReader } from "../availability-confirmations.js";
import { notConfirmedUnavailable } from "../property-facts.js";
import consultationRoutes, { enquiryReader } from "../consultations.js";
import evidenceRoutes from "../consultation-evidence.js";
import { journeyReader, journeyRoutes } from "../match-journey.js";
import { callOn, callReader, callRoutes, liveDeal, undoBlocked, DEAL_LIVE } from "../match-call.js";
import { acceptEmailReady, acceptEmailNote } from "../accept-email-check.js";
import { agencyEnquiryReady, clientLinkReady, acceptAgencyNote } from "../accept-agency-check.js";

const REASONS = REJECT_REASONS.map(([v]) => v);
// The reviews a match in each status may get; back to found is Undo.
const NEXT = { found: ["shortlisted", "rejected"], shortlisted: ["found"], rejected: ["found"] };
const STALE = "Someone else reviewed this match. Reload to see it.";

const object = (alias, keys, extra = []) => `json_object(${[...keys.map(k => `'${k}', ${alias}.${k}`), ...extra].join(", ")})`;
// A match as its card shows it (spec §5), with its listing; from matches m JOIN listings l.
const EVAL_APPLICANT = object("a", ["match_ranking_version", "operation", "budget_min", "budget_max", "budget_stretch", "bedrooms_min", "bedrooms_max", "bedrooms_ideal", "bathrooms_min", "parking_spaces", "property_types", "outdoor", "furnished", "pets", "area_answer", "preferred_parish", "parishes_wanted", "parishes_excluded", "housing_status", "buyer_position", "requirement_priorities", "household_children", "household_children_status", "move_in_date", "lease_term_months", "near", "requirements",
  "search_category", "search_operation", "commercial_kind", "commercial_use", "area_min", "area_max", "area_unit", "commercial_purchase", "commercial_rent",
  "commercial_rent_period", "commercial_premium", "commercial_expenses"]);
const EVAL_LISTING = object("l", ["operation", "availability", "sale_price", "rent", "rent_period", "currency", "bedrooms", "bathrooms", "parish", "published", "archived_at", "feat_parking", "feat_pets", "feat_outdoor", "feat_furnished", "feat_type", "feat_evidence", "tenure_type", "housing_category", "restriction",
  "use", "premium", "interior_area_sqft", "property_type"]);
// EST-13: an event of this match's search (events_entity) recorded on the search and the property as they are now.
const LISTING_VERSION = "COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id = m.listing_id), 0)";
const OF_MATCH = `e.entity_type = 'applicant' AND e.entity_id = CAST(m.applicant_id AS TEXT) AND json_extract(e.data, '$.listing_id') = m.listing_id`;
const AS_NOW = `json_extract(e.data, '$.search_version') = a.match_inputs_revision AND json_extract(e.data, '$.listing_version') = ${LISTING_VERSION}`;
// BUS-15: the reviewer's own match.reviewed event covers both versions; a status nobody decided has none.
const DECIDED_NOW = `EXISTS (SELECT 1 FROM events e WHERE ${OF_MATCH} AND e.type = 'match.reviewed' AND e.at = m.reviewed_at
  AND e.actor = m.reviewed_by AND json_extract(e.data, '$.to') = 'shortlisted' AND ${AS_NOW})`;
// The clarification approved for this match, while its last word is an approval of both versions: who, when, about
// what. Newest first in events_entity's own order, so no sort.
const CLARIFICATION = `(SELECT CASE WHEN json_extract(e.data, '$.approved') AND ${AS_NOW}
  THEN json_object('by', e.actor, 'at', e.at, 'keys', json(json_extract(e.data, '$.keys'))) END
  FROM events e WHERE ${OF_MATCH} AND e.type = 'match.clarification' ORDER BY e.at DESC, e.id DESC LIMIT 1)`;
export const CARD = `${EVAL_APPLICANT} AS eval_applicant, ${EVAL_LISTING} AS eval_listing, ${DECIDED_NOW} AS decision_current,
  CASE WHEN m.status <> 'rejected' THEN ${CLARIFICATION} END AS clarification, m.id, m.applicant_id, m.status, m.score, m.checks, m.requirements_rank, m.area_preference_rank, m.reject_reason, m.reviewed_by, m.reviewed_at, m.created_at, ${object("l", ["id", "title",
  "operation", "availability", "price_text", "sale_price", "rent", "rent_period", "premium", "currency", "parish", "bedrooms", "bathrooms",
  "published", "archived_at", "updated_at"], [`'cover_id', ${COVER_ID}`, `'has_public_photo', ${HAS_PUBLIC_PHOTO}`])} AS listing`;
export const MATCHES_SQL = `SELECT ${CARD} FROM matches m JOIN listings l ON l.id = m.listing_id JOIN applicants a ON a.id = m.applicant_id`;
// confirmationOf (EST-16): the confirmed availability in force for a listing, if any; matchCards supplies it.
// enquiriesOf (AGE-03): the enquiries a match joined; absent while AGE-03 is off.
// journeyOf (EST-14): the match's journey; absent while EST-14 is off.
// BUS-28: gate is {housingGate} as the recompute reads it, so a card shows what was stored.
export const matchCard = (m, confirmationOf = () => undefined, enquiriesOf, journeyOf, gate) => {
  const {eval_applicant,eval_listing,area_preference_rank,decision_current,clarification:asked,...card} = m;
  const a = JSON.parse(eval_applicant), listing = JSON.parse(eval_listing), r = evaluate(a,listing,gate);
  card.ranking_version=a.match_ranking_version;
  card.listing=JSON.parse(card.listing);
  // EST-13: the candidate's four states, each from its own facts; the clarification still standing, if any.
  // EST-16: availability comes from the confirmation's own record (date, source, channel, scope), shown with it.
  const clarification = asked ? JSON.parse(asked) : undefined, confirmation = confirmationOf(card.listing);
  // AGE-03: the enquiry that covers this match now. A general one counts while the approval stands, a clarification
  // while its own approval does; an enquiry joined under an approval that no longer stands says nothing of the match.
  const joined = enquiriesOf?.(card.id), approved = card.status === 'shortlisted' && !!decision_current;
  const consultation = joined?.find(c => c.kind === 'general' && approved) ?? joined?.find(c => c.kind === 'clarification' && clarification);
  const journey = journeyOf?.(card.id);
  const states = requirements_status => ({states:candidateState({status:card.status,requirements_status,decision_current,clarification,confirmation,consultation,journey}),
    ...(clarification ? {clarification} : {}), ...(confirmation ? {availability:confirmation} : {}), ...(joined ? {enquiry:consultation ?? null} : {}),
    ...(journey ? {journey} : {})});
  if(card.status==='rejected'){
    const requirements_status=['meets','pending','alternative','excluded'][card.requirements_rank];
    return {...card,checks:JSON.parse(card.checks),requirements_status,...states(requirements_status)};
  }
  const current = a.search_category === 'commercial' || !!parsePriorities(a.requirement_priorities);
  const petsRefused = hasAnswer('pets',a) && hasHouseholdPets(a) && petPolicy(listing) === 'no';
  const refresh = current && (r.requirements_rank !== card.requirements_rank || r.score !== card.score || JSON.stringify(r.checks) !== card.checks
    || areaPreferenceRank(a,listing) !== area_preference_rank);
  const legacyChecks = () => JSON.parse(card.checks).map(c => Object.hasOwn(CRITERIA,c.key) || c.key === 'outdoor'
    ? {...c,...(c.key === 'budget' ? {evidence:r.checks.find(check => check.key === 'budget')?.evidence ?? null} : {}),
      result:'unknown',priority:'unknown',reason:'Confirm the saved requirement and property details'} : c);
  // EST-13: whether the listing is still offered is its availability, never its evaluation. A listing that left the
  // offer keeps its order (rank) and says how it meets the requirements.
  const requirements_status = r.requirements_status !== 'excluded' ? r.requirements_status
    : evaluate(a,{...listing,archived_at:null,availability:null},gate).requirements_status;
  return {...card, ...(petsRefused ? {pets_refused:true} : {}), score:card.score, checks:current ? r.checks : legacyChecks(),
    requirements_status, requirements_rank:r.requirements_rank, ...states(requirements_status),
    ...(refresh ? {requirements_refresh_needed:true} : {})};
};
// The cards of these rows, each with the confirmation in force for its listing and the enquiries it joined: one read
// of each for all of them, and none while EST-16 or AGE-03 is off. EST-14: and their journeys, none while it is off.
export async function matchCards(env, rows) {
  const [confirmationOf, enquiriesOf, journeyOf, callOf] = await Promise.all([confirmationReader(env, rows.map(row => JSON.parse(row.listing).id)),
    enquiryReader(env, rows.map(row => row.id)), journeyReader(env, rows.map(row => row.id)), callReader(env, rows)]);
  const note = { ...acceptEmailNote(env), ...acceptAgencyNote(env) }; // AGE-16, AGE-17
  return rows.map(row => {
    const card = { ...matchCard(row, confirmationOf, enquiriesOf, journeyOf, { housingGate: archiveRefreshReady(env) }), ...note };
    return callOf ? { ...card, ...callOf(card) } : card; // AGE-19: where it stands after the call, and the agency's contact
  });
}

// BUS-25: what Review serves of a search, by the summary the match was stored with: met (0) or to confirm (1). A match
// that fails a must-have (2) or is outside the search (3) is not served; it stays in the search's Matches tab.
// A withdrawal may predate its recompute. Apply the matcher's offer rules to Review and to the Accept write itself.
const stillCandidate = (env, m) => `EXISTS (SELECT 1 FROM listings WHERE id=${m}.listing_id
  AND EXISTS (SELECT 1 FROM applicants s WHERE s.id=${m}.applicant_id AND s.search_category=listings.use
    AND listings.operation=CASE COALESCE(s.search_operation,s.operation)
      WHEN 'transfer' THEN 'business' WHEN 'rent' THEN 'rent' WHEN 'buy' THEN 'sale' END)
  AND ${candidateSql(env)})`;
const REVIEWABLE = (env, m) => `${m}.status = 'found' AND ${m}.requirements_rank < 2 AND ${stillCandidate(env, m)}`;
// The review queue: those matches of active searches (spec §5), from matches m JOIN applicants a.
const QUEUED = env => `${REVIEWABLE(env, "m")} AND ${activeSql("a")}`;
// BUS-15 (M04): the only matches an enquiry (AGE-03) may start from. Shortlisted is not enough: the reviewer's own
// match.reviewed event must cover the search and the property as they are now, so a material change after the
// review, or a status nobody decided, approves nothing. From matches m JOIN applicants a.
export const APPROVED = `m.status = 'shortlisted' AND ${activeSql("a")} AND ${DECIDED_NOW}`;
// EST-13 (M06): the only matches a clarification enquiry may be sent for (AGE-03), whatever their review says: one
// approval is never read as the other. From matches m JOIN applicants a.
// A property that left the offer (archived, let, sold, under offer) is not asked about; from matches m.
const STILL_OFFERED = `EXISTS (SELECT 1 FROM listings o WHERE o.id = m.listing_id AND o.archived_at IS NULL
  AND o.availability IN ('for_sale','to_let','lease'))`;
export const CLARIFICATION_APPROVED = `m.status <> 'rejected' AND ${activeSql("a")} AND ${STILL_OFFERED} AND ${CLARIFICATION} IS NOT NULL`;
// EST-15: a property whose confirmation in force says not available is not asked about, whatever its match says.
// Appended to APPROVED and CLARIFICATION_APPROVED wherever they are read ("" while EST15_UNAVAILABILITY_READY is off). From matches m.
export const availableToAsk = env => notConfirmedUnavailable(env, "m.listing_id", "(SELECT operation FROM listings WHERE id = m.listing_id)");
// AGE-03: what each kind of enquiry may start from, join and go out for. An approval given before the property left the
// offer approves no enquiry about it.
export const ENQUIRY_GATES = { general: `${APPROVED} AND ${STILL_OFFERED}`, clarification: CLARIFICATION_APPROVED, asked: CLARIFICATION,
  card: async (env, id) => {
    const row = await env.DB.prepare(`${MATCHES_SQL} WHERE m.id = ?`).bind(id).first();
    return row ? (await matchCards(env, [row]))[0] : null;
  } };
const QUEUE_COUNT_SQL = env => `SELECT COUNT(*) AS n FROM matches m JOIN applicants a ON a.id = m.applicant_id WHERE ${QUEUED(env)}`;
// The search shown next to the match, its JSON lists as lists; from applicants a JOIN contacts c.
const LISTS = ["requirement_priorities", "household_children_ages", "property_types", "outdoor", "pets", "parishes_wanted", "parishes_excluded"];
const APPLICANT = object("a", ["id", "operation", "stage", "search_state", "budget_min", "budget_max", "budget_stretch", "bedrooms_min",
  "bedrooms_ideal", "bathrooms_min", "parking_spaces", "furnished", "household_children", "household_ages_at", "area_answer", "preferred_parish", "matches_revision"],
  ["'name', c.name", ...LISTS.map(k => `'${k}', json(a.${k})`)]);
// Queue order: the oldest search first, then its best matches, ties by id. One search's found matches are read at a
// time (matches_status), never the whole queue. Each query takes the match to resume after (0 = from the start).
const QUEUE_ROW = `SELECT ${CARD}, ${APPLICANT} AS applicant FROM matches m JOIN listings l ON l.id = m.listing_id
  JOIN applicants a ON a.id = m.applicant_id JOIN contacts c ON c.id = a.contact_id`;
export const MATCH_ORDER = "ORDER BY m.requirements_rank ASC, m.score DESC, m.area_preference_rank ASC, m.listing_id COLLATE BINARY ASC, m.id ASC";
const BEST = `${MATCH_ORDER} LIMIT 1`;
// The rest of that match's search. Bind: the match, twice.
const SAME_SEARCH = env => `${QUEUE_ROW} WHERE ${QUEUED(env)} AND m.applicant_id = (SELECT applicant_id FROM matches WHERE id = ?)
  AND (m.requirements_rank, -m.score, m.area_preference_rank, m.listing_id COLLATE BINARY, m.id) > (SELECT requirements_rank, -score, area_preference_rank, listing_id COLLATE BINARY, id FROM matches WHERE id = ?) ${BEST}`;
// The best match of the next search with any to review, walking the active searches oldest first (applicants_queue) from
// that match's search; from the first one when the match is 0 or no longer exists. Bind: the match.
const NEXT_SEARCH = env => `${QUEUE_ROW} WHERE ${REVIEWABLE(env, "m")} AND m.applicant_id = (SELECT q.id FROM applicants q
  WHERE ${activeSql("q")} AND EXISTS (SELECT 1 FROM matches f WHERE ${REVIEWABLE(env, "f")} AND f.applicant_id = q.id)
  AND (q.created_at, q.id) > (SELECT COALESCE(MAX(pa.created_at), ''), COALESCE(MAX(pa.id), 0)
    FROM matches pm JOIN applicants pa ON pa.id = pm.applicant_id WHERE pm.id = ?)
  ORDER BY q.created_at, q.id LIMIT 1) ${BEST}`;

async function review({ request, env, admin, params: [id] }) {
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Invalid format");
  const { status, from } = body;
  const expected = body.matches_revision;
  if (expected !== undefined && (!Number.isSafeInteger(expected) || expected < 0)) fail(400, "Invalid match revision");
  if (!Object.hasOwn(NEXT, from ?? "") || !NEXT[from].includes(status)) fail(400, "This match can't be moved there. Reload to see it.");
  const reason = status === "rejected" ? body.reject_reason : null;
  if (status === "rejected" && !REASONS.includes(reason)) fail(400, "Choose why the match is rejected");

  const m = await env.DB.prepare(`SELECT m.id, m.applicant_id, m.listing_id, m.status, a.archived_at, a.stage, a.search_state,
    a.updated_at AS applicant_updated_at, a.matches_revision, a.match_inputs_revision,
    COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id = m.listing_id),0) AS listing_revision
    FROM matches m JOIN applicants a ON a.id = m.applicant_id WHERE m.id = ?`).bind(Number(id)).first();
  if (!m) fail(404, "Match not found");
  // Closed/legacy searches preserve their matches without further review until a human reopens them.
  if (m.archived_at) fail(409, "Restore this search to review its matches");
  if (!isActive(m)) fail(409, "Reopen this search to review its matches.");
  if (m.status !== from) fail(409, STALE);
  if (from === "shortlisted" && await undoBlocked(env, m.id)) fail(409, DEAL_LIVE); // AGE-19: its sale or tenancy stands
  if (expected !== undefined && expected !== m.matches_revision) fail(409, "The search changed. Reload to see it.");
  const revision = expected ?? m.matches_revision;
  if (status === "shortlisted") {
    // Re-evaluate current facts: a previously found match may now explicitly forbid the household's pets.
    // Listing changes advance matches_revision, so the guarded update below also catches a concurrent edit.
    const current = await env.DB.prepare(`SELECT a.pets, l.feat_pets, l.feat_evidence FROM matches m
      JOIN applicants a ON a.id=m.applicant_id JOIN listings l ON l.id=m.listing_id WHERE m.id=?`).bind(Number(id)).first();
    if (!current) fail(409, "The property changed. Reload to see the current matches.");
    if (hasAnswer("pets",current) && hasHouseholdPets(current) && petPolicy(current) === "no")
      fail(409, "Pets are not allowed at this property. Recalculate matches.");
  }

  const ts = now(), reviewed = status !== "found";
  // AGE-16: only while switched on, and for an Accept or its Undo, is anything of it loaded, prepared or run.
  const emailing = acceptEmailReady(env) && (status === "shortlisted" || from === "shortlisted") ? await import("../accept-email.js") : null;
  // AGE-17: likewise, for an Accept of a home that is not on the website (its enquiry, its link) and for the Undo of one.
  const agency = (status === "shortlisted" ? agencyEnquiryReady(env) || clientLinkReady(env) : from === "shortlisted" && clientLinkReady(env))
    ? await import("../accept-agency.js") : null;
  const listingGuard = status === "shortlisted"
    ? `AND COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=matches.listing_id),0) = ? AND ${stillCandidate(env, "matches")}` : "";
  // AGE-19: an Undo landing just after a deal is recorded fails the batch too, not only the check above.
  const dealGuard = from === "shortlisted" && await callOn(env)
    ? `AND NOT (matches.call_status = 'deal_agreed' AND ${liveDeal(env, "matches")})` : "";
  // Written only while the match is in its new status: a found match a recompute removed after our read is not reviewed
  // (hence the event's own INSERT, not logEvent's).
  const ifThere = "EXISTS (SELECT 1 FROM matches WHERE id = ? AND status = ?)";
  let results;
  try {
    results = await env.DB.batch([
      // The status the client saw, checked inside the batch: a review landing after our read sets status to NULL, the
      // NOT NULL constraint fails and the whole batch rolls back.
      env.DB.prepare(`UPDATE matches SET status = CASE WHEN status = ? AND EXISTS (SELECT 1 FROM applicants a
        WHERE a.id = matches.applicant_id AND a.updated_at = ? AND a.matches_revision = ? AND ${activeSql("a")}) ${listingGuard} ${dealGuard} THEN ? END, reject_reason = ?, reviewed_by = ?,
        reviewed_at = ?, updated_at = ? WHERE id = ?`)
        .bind(from, m.applicant_updated_at, revision, ...(status === "shortlisted" ? [m.listing_revision] : []), status, reason, reviewed ? admin : null, reviewed ? ts : null, ts, m.id),
      // B13: the applicant's first review is kept, Undo included.
      ...(reviewed ? [env.DB.prepare(`UPDATE applicants SET first_reviewed_at = ? WHERE id = ? AND first_reviewed_at IS NULL
        AND ${ifThere}`).bind(ts, m.applicant_id, m.id, status)] : []),
      env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data)
        SELECT ?, ?, 'applicant', ?, 'match.reviewed', ? WHERE ${ifThere}`)
        .bind(ts, admin, String(m.applicant_id), JSON.stringify({ listing_id: m.listing_id, from, to: status, reason,
          // BUS-15: the versions reviewed; the guards of the UPDATE above keep both current in this batch.
          search_version: m.match_inputs_revision, listing_version: m.listing_revision }), m.id, status),
      closeMatchedNoticeIfEmpty(env, m.applicant_id, admin),
      ...(emailing && status === "shortlisted" ? emailing.acceptStatements(env, m.id, ts) : []), // AGE-16: marked for its email with its Accept
      ...(agency && status === "shortlisted" ? agency.markStatements(env, ts) : []), // AGE-17: when each switch was first seen on
      env.DB.prepare("SELECT matches_revision FROM applicants WHERE id = ?").bind(m.applicant_id),
    ]);
  } catch (e) {
    const a = await env.DB.prepare("SELECT search_state, archived_at, updated_at, matches_revision FROM applicants WHERE id = ?").bind(m.applicant_id).first();
    const cur = await env.DB.prepare("SELECT status FROM matches WHERE id = ?").bind(m.id).first();
    if (cur && cur.status !== from) fail(409, STALE);
    if (dealGuard && await undoBlocked(env, m.id)) fail(409, DEAL_LIVE);
    if (!a || !isActive(a) || a.updated_at !== m.applicant_updated_at || a.matches_revision !== revision) fail(409, "The search changed. Reload to see it.");
    if (status === "shortlisted") {
      const listing = await env.DB.prepare(`SELECT COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=m.listing_id),0) AS version
        FROM matches m WHERE m.id=? AND ${stillCandidate(env, "m")}`).bind(m.id).first();
      if (!listing || listing.version !== m.listing_revision) fail(409, "The property changed. Reload to see the current matches.");
    }
    throw e;
  }
  if (!results[0].meta.changes) fail(409, "This match is no longer proposed. Reload to see the current matches.");
  // AGE-16: the Accept's email is queued, or the undone one's taken back, at once. If that fails the review stays saved
  // and the clock does it; an undone home is never claimed meanwhile (server/accept-email.js claimSql).
  if (emailing) try { await emailing.reconcile(env, m.applicant_id, { actor: admin }); } catch { console.error("Accept email not prepared"); }
  // AGE-17: after that, so a home on the website is only AGE-16's. An Accept asks the agency and, if the home is already confirmed,
  // makes its link; an Undo takes back a link not yet sent. A failure leaves the review saved; the manual path is today's.
  if (agency) try { await (status === "shortlisted" ? agency.afterAccept(env, m.id, admin) : agency.agencyLinkPass(env)); } catch { console.error("Agency step not prepared"); }
  // Undo puts the match back as found; the recompute then decides whether it still is one (listing archived or no longer
  // offered, today's checks), as for any other found match. Its failure leaves the review done.
  if (!reviewed) await afterSave(recomputeForApplicant, env, m.applicant_id, admin);
  // match null: the match is no longer proposed.
  // Undo may race with a search edit during recomputation: return its summary and revision from the same snapshot as the card.
  const row = await env.DB.prepare(`${QUEUE_ROW} WHERE m.id = ?`).bind(m.id).first();
  const { applicant: applicantJson, ...card } = row ? (await matchCards(env, [row]))[0] : {};
  const applicant = applicantJson ? JSON.parse(applicantJson) : null;
  const finalRevision = reviewed ? results.at(-1).results[0].matches_revision
    : applicant?.matches_revision ?? (await env.DB.prepare("SELECT matches_revision FROM applicants WHERE id = ?").bind(m.applicant_id).first())?.matches_revision;
  return json({ match: row ? card : null, revision: finalRevision, ...(!reviewed && applicant ? { applicant } : {}) });
}

// EST-13 (M06): the employee's express approval to ask about the must-haves a property does not answer, or its
// withdrawal. A decision of its own, recorded with who and on which versions: the match stays as it was reviewed (or
// not), nothing is sent (AGE-03 sends) and no must-have is waived.
async function clarification({ request, env, admin, params: [id] }) {
  const body = await readJson(request);
  if (typeof body?.approved !== "boolean") fail(400, "Invalid format");
  const read = () => env.DB.prepare(`SELECT ${CARD}, m.listing_id, a.archived_at, a.stage, a.search_state, a.match_inputs_revision AS search_version,
    ${LISTING_VERSION} AS listing_version FROM matches m JOIN listings l ON l.id = m.listing_id
    JOIN applicants a ON a.id = m.applicant_id WHERE m.id = ?`).bind(Number(id)).first();
  const own = ({ listing_id, archived_at, stage, search_state, search_version, listing_version, ...row }) => row;
  const card = row => matchCard(own(row), undefined, undefined, undefined, { housingGate: archiveRefreshReady(env) });
  const m = await read();
  if (!m) fail(404, "Match not found");
  if (m.archived_at) fail(409, "Restore this search to review its matches");
  if (!isActive(m)) fail(409, "Reopen this search to review its matches.");
  if (m.status === "rejected") fail(409, "This match is rejected. Move it back to Found to ask about it.");
  const offer = JSON.parse(m.listing);
  if (body.approved && (offer.archived_at || !["for_sale", "to_let", "lease"].includes(offer.availability)))
    fail(409, "This property is no longer offered, so there is nothing to ask about.");
  const keys = body.approved ? unknownMusts(card(m).checks) : [];
  if (body.approved && !keys.length) fail(409, "No must-have is unknown for this property, so there is nothing to clarify.");
  if (!body.approved && !m.clarification) fail(409, "There is no approved clarification to withdraw. Reload to see it.");
  // Written only while the search and the property are the versions just read and the match can still be reviewed.
  const { meta } = await env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data)
    SELECT ?, ?, 'applicant', CAST(m.applicant_id AS TEXT), 'match.clarification', ? FROM matches m
    JOIN applicants a ON a.id = m.applicant_id WHERE m.id = ? AND m.status <> 'rejected' AND ${activeSql("a")}
    AND a.match_inputs_revision = ? AND ${LISTING_VERSION} = ?${body.approved ? ` AND ${STILL_OFFERED}` : ""}`)
    .bind(now(), admin, JSON.stringify({ listing_id: m.listing_id, approved: body.approved, keys,
      search_version: m.search_version, listing_version: m.listing_version }), m.id, m.search_version, m.listing_version).run();
  if (!meta.changes) fail(409, "The search or the property changed. Reload to see it.");
  const after = await read();
  return json({ match: after ? (await matchCards(env, [own(after)]))[0] : null });
}

// The next found match of the queue after `after` (a match id), with its search and listing. remaining (the whole queue)
// is counted on a first call and when the queue has nothing after `after`; between, the page counts down by itself. A
// pass that skipped some ends with match null and remaining above 0.
async function next({ request, env }) {
  const query = new URL(request.url).searchParams, p = query.get("after"), version = query.get("revision");
  if (p != null && !/^\d{1,15}$/.test(p)) fail(400, "Invalid match");
  if (version != null && (p == null || !/^\d{1,15}$/.test(version) || !Number.isSafeInteger(Number(version)))) fail(400, "Invalid match revision");
  const after = p == null ? 0 : Number(p);
  const data = (await env.DB.batch([
    env.DB.prepare(SAME_SEARCH(env)).bind(after, after),
    env.DB.prepare(NEXT_SEARCH(env)).bind(after),
    ...(p == null ? [env.DB.prepare(QUEUE_COUNT_SQL(env))] : []),
    ...(version != null ? [env.DB.prepare("SELECT a.matches_revision FROM matches m JOIN applicants a ON a.id=m.applicant_id WHERE m.id=?").bind(after)] : []),
  ])).map(r => r.results);
  const [[same], [first]] = data, count = p == null ? data[2] : null;
  if (version != null && (!data.at(-1)[0] || data.at(-1)[0].matches_revision !== Number(version)))
    fail(409, "Matches changed. Start the review again.");
  const row = same ?? first;
  let remaining = count?.[0].n;
  if (!row && remaining === undefined) remaining = (await env.DB.prepare(QUEUE_COUNT_SQL(env)).first()).n;
  if (!row) return json({ match: null, remaining, ...acceptEmailNote(env), ...acceptAgencyNote(env) }); // AGE-16, AGE-17: also with nothing to review
  const { listing, applicant, ...match } = (await matchCards(env, [row]))[0];
  return json({ match, applicant: JSON.parse(applicant), listing, remaining, ...acceptEmailNote(env), ...acceptAgencyNote(env) });
}

// AGE-20 (docs/roadmap/work/AGE-20/plan.md): Clients › Shortlisted. The accepted matches of every active search, in the
// group AGE-19's call left them in (none yet reads as Need to contact the agency; a deal agreed has left both), the one
// accepted longest ago first, 25 at a time from the cursor "<accepted at>_<match id>". Each card is the one the search's
// Matches tab shows, with who it is for: the matches_revision an Undo needs and what Deal agreed prefills for a let.
// Read only, and a 404 while AGE-19 is off, as its routes.
const SHORTLIST_GROUPS = ["contact_agency", "awaiting_viewing"];
const SHORTLIST_AFTER = /^((?:\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z)?)_(\d{1,15})$/;
const SHORTLISTED = `m.status = 'shortlisted' AND ${activeSql("a")}`;
const SHORTLIST_ROW = `SELECT ${CARD}, json_object('id', a.id, 'name', c.name, 'email', c.email, 'phone', c.phone,
    'move_in_date', a.move_in_date, 'matches_revision', a.matches_revision) AS applicant
  FROM matches m JOIN listings l ON l.id = m.listing_id JOIN applicants a ON a.id = m.applicant_id JOIN contacts c ON c.id = a.contact_id
  WHERE ${SHORTLISTED} AND COALESCE(m.call_status, 'contact_agency') = ? AND (COALESCE(m.reviewed_at, ''), m.id) > (?, ?)
  ORDER BY COALESCE(m.reviewed_at, ''), m.id LIMIT 26`;
async function shortlisted({ request, env }) {
  if (!(await callOn(env))) fail(404, "Not found");
  const q = new URL(request.url).searchParams, status = q.get("status"), after = q.get("after");
  const cursor = after == null ? ["", "0"] : after.match(SHORTLIST_AFTER)?.slice(1);
  if ([...q.keys()].some(k => k !== "status" && k !== "after") || q.getAll("status").length !== 1 || q.getAll("after").length > 1
    || !SHORTLIST_GROUPS.includes(status) || !cursor) fail(400, "Invalid shortlist page options");
  const [page, counts] = (await env.DB.batch([
    env.DB.prepare(SHORTLIST_ROW).bind(status, cursor[0], Number(cursor[1])),
    env.DB.prepare(`SELECT COALESCE(m.call_status, 'contact_agency') AS status, COUNT(*) AS n FROM matches m
      JOIN applicants a ON a.id = m.applicant_id WHERE ${SHORTLISTED} GROUP BY 1`),
  ])).map(r => r.results);
  const rows = page.slice(0, 25), last = page.length > 25 ? rows.at(-1) : null;
  const cards = await matchCards(env, rows);
  return json({ matches: cards.map((card, i) => ({ ...card, applicant: JSON.parse(rows[i].applicant) })),
    next: last && `${last.reviewed_at ?? ""}_${last.id}`,
    counts: Object.fromEntries(SHORTLIST_GROUPS.map(g => [g, counts.find(c => c.status === g)?.n ?? 0])),
    ...acceptEmailNote(env), ...acceptAgencyNote(env) });
}

// "Recalculate all" (B12), one batch per call; the page calls again with `after: next` until next is null, listings
// first, and shows its progress from count (how many this call handled). Sized for the Workers free plan's 10 ms of CPU:
// reading 50 listings' text takes about 2 ms; recomputing one applicant against ~300 listings about 1 ms, so 5 per call.
export const RECALC_BATCH = { listings: 50, applicants: 5 };

// listings: reads the features and parish of every listing, offered or not (B10); a parish already set is never
// replaced (B3), and a listing saved meanwhile keeps what its own save read. updated_at is left alone: no false 409s.
async function recalcListings(env, after) {
  const [page, [{ n }]] = (await env.DB.batch([
    env.DB.prepare(`SELECT id, updated_at, location, road_name, specs, summary, description, property_type, title, feature_overrides
      FROM listings WHERE id > ? ORDER BY id LIMIT ?`).bind(after ?? "", RECALC_BATCH.listings),
    env.DB.prepare("SELECT COUNT(*) AS n FROM listings"),
  ])).map(r => r.results);
  const ts = now();
  if (page.length) await env.DB.batch(page.flatMap(l => {
    const { parish, ...features } = extractFeatures(l), cols = Object.keys(features);
    return listingEventStatements(env, l.id, { actor: 'system', source: 'recalculate', action: 'recalculated',
      derivedFields: derivedListingFields({ parish, ...features }) }, [env.DB.prepare(
      `UPDATE listings SET parish = COALESCE(parish, ?), ${cols.map(c => `${c} = ?`).join(", ")},
      features_at = ? WHERE id = ? AND updated_at = ?`).bind(parish, ...cols.map(c => features[c]), ts, l.id, l.updated_at)]);
  }));
  return { next: page.length === RECALC_BATCH.listings ? page.at(-1).id : null, count: page.length, total: n };
}

// applicants: recomputes every active search against the listings as they are now; like any batch, as 'system'.
async function recalcApplicants(env, after) {
  const active = activeSql("a");
  const [page, [{ n }]] = (await env.DB.batch([
    env.DB.prepare(`SELECT a.id FROM applicants a WHERE ${active} AND a.id > ? ORDER BY a.id LIMIT ?`)
      .bind(after ?? 0, RECALC_BATCH.applicants),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM applicants a WHERE ${active}`),
  ])).map(r => r.results);
  for (const { id } of page) await recomputeForApplicant(env, id, "system");
  return { next: page.length === RECALC_BATCH.applicants ? page.at(-1).id : null, count: page.length, total: n };
}

async function recalculate({ request, env }) {
  const body = await readJson(request);
  const { phase, after = null } = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  if (phase === "listings" && (after === null || typeof after === "string"))
    return json({ phase, ...(await recalcListings(env, after)) });
  if (phase === "applicants" && (after === null || Number.isSafeInteger(after)))
    return json({ phase, ...(await recalcApplicants(env, after)) });
  fail(400, "Send phase: listings or applicants, and after: the next value of the previous call");
}

export default [
  ["PUT", /^\/admin\/matches\/(\d+)$/, review, true],
  ["PUT", /^\/admin\/matches\/(\d+)\/clarification$/, clarification, true],
  ["POST", /^\/admin\/matches\/recalculate$/, recalculate, true],
  ["GET", /^\/admin\/review$/, next, true],
  ["GET", /^\/admin\/shortlisted$/, shortlisted, true], // AGE-20
  ...availabilityRoutes, // EST-16: they answer { enabled: false } or 404 until EST16_AVAILABILITY_READY and migration 0072
  ...consultationRoutes(ENQUIRY_GATES), // AGE-03: { enabled: false } or 404 until AGE03_ENQUIRIES_READY and migration 0077
  ...evidenceRoutes, // AGE-09: 404 until AGE09_EVIDENCE_READY, with AGE-03
  ...journeyRoutes, // EST-14: 404 until EST14_JOURNEY_READY and migration 0116
  ...callRoutes, // AGE-19: 404 until AGE19_MATCH_STATUS_READY and migration 0135
  // AGE-19: Deal agreed, the same 404. Loaded when used: it reaches Sales and Rentals, which lead back here.
  ["POST", /^\/admin\/matches\/(\d+)\/deal$/, async ctx => (await import("../match-deal.js")).deal(ctx), true],
];
