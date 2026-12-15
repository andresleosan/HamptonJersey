// AGE-19 (docs/roadmap/work/AGE-19/decisiones.md): «Deal agreed» records the deal an accepted match ends in, with the
// logic the team already uses, and only then marks the match. A sale: the offer at the agreed price, accepted as Sales
// accepts one (the sale with its nine milestones, the listing under offer, the buyer at Agreed), its fees and the match's
// deal in that same batch. A let: a managed property (one there, or a new one with its landlord), then one batch with
// the listing Let agreed, New tenancy's own statements, the tenancy's origin (ADM-06, which EST-14 reads as Agreed), the
// applicant at Agreed and the match's deal. Everything is checked before anything is written. Sends nothing.
import { json, fail, readJson, now } from "./http.js";
import { isActive } from "./applicants.js";
import { validateOffer, validateSale } from "./sales.js";
import { recordOffer, acceptOffer, eligible, stageTo, availabilityTo } from "./routes/sales.js";
import { callOn, liveDeal } from "./match-call.js";
import { validateLandlord, validateRental, validateTenancy } from "./rentals.js";
import { insertLandlord, insertRental, rentalEvent } from "./routes/rentals.js";
import { tenancyPlan } from "./routes/rent.js";
import { originReady } from "./tenancy-origins.js";
import { afterSave, recomputeForListing } from "./match-store.js";
import { recomputeForApplicant } from "./search-state.js";
import { storedMark } from "./applicant-ready.js";
import { jerseyToday } from "./viewings.js";

const STALE = "Someone changed this match meanwhile. Reload to see it.";
const fieldErrors = errors => json({ error: "Please check the highlighted fields", fields: errors }, 400);

// The match as the deal needs it, with the guards every deal shares.
async function dealMatch(env, id, from) {
  const m = await env.DB.prepare(`SELECT m.id, m.applicant_id, m.listing_id, m.status, m.call_status, a.archived_at, a.search_state,
      a.operation AS applicant_operation, l.operation AS listing_operation, l.availability, ${liveDeal(env)} AS live
    FROM matches m JOIN applicants a ON a.id = m.applicant_id JOIN listings l ON l.id = m.listing_id WHERE m.id = ?`).bind(Number(id)).first();
  if (!m) fail(404, "Match not found");
  if (m.archived_at) fail(409, "Restore this search to change its matches");
  if (!isActive(m)) fail(409, "Reopen this search to change its matches.");
  if (m.status !== "shortlisted") fail(409, m.status === "found" ? "Accept the match first." : STALE);
  if (m.call_status === "deal_agreed") fail(409, "This match already has its deal.");
  if ((m.call_status ?? "contact_agency") !== (from ?? "contact_agency")) fail(409, STALE);
  return m;
}

// The match's own part of the deal's batch: its state (only as it was read; otherwise the NOT NULL of
// landlords.name fails the whole batch) and its history.
export const dealStatements = (env, admin, m, ts, data) => [
  env.DB.prepare(`UPDATE matches SET call_status = 'deal_agreed', call_reason = NULL, call_changed_at = ?, call_changed_by = ?
    WHERE id = ? AND status = 'shortlisted' AND call_status IS ?`).bind(ts, admin, m.id, m.call_status),
  env.DB.prepare("INSERT INTO landlords (name) SELECT NULL WHERE changes() = 0"),
  env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) VALUES (?, ?, 'applicant', ?, 'match.call_status_changed', ?)`)
    .bind(ts, admin, String(m.applicant_id), JSON.stringify({ listing_id: m.listing_id, match_id: m.id, from: m.call_status ?? "contact_agency",
      to: "deal_agreed", reason: null, ...data })),
];

// { price, fee?, shared_agency?, shared_fee? } in whole pounds.
async function dealSale(env, admin, m, b) {
  const errors = {}, offer = validateOffer({ amount: b.price, conditions: null });
  if (offer.errors?.amount) errors.price = offer.errors.amount;
  const fees = validateSale({ fee: b.fee, shared_agency: b.shared_agency, shared_fee: b.shared_fee });
  Object.assign(errors, fees.errors ?? {});
  if (Object.keys(errors).length) return fieldErrors(errors);
  // What accepting will check, before the offer is recorded: a listing for sale, a residential buyer, no sale in progress.
  await eligible(env, m.listing_id, m.applicant_id);
  const busy = await env.DB.prepare(`SELECT listing_id = ? AS same FROM sales WHERE status = 'in_progress' AND (listing_id = ? OR applicant_id = ?)
    ORDER BY same DESC LIMIT 1`).bind(m.listing_id, m.listing_id, m.applicant_id).first();
  if (busy) fail(409, busy.same ? "This listing already has a sale in progress" : "This buyer already has a sale in progress");
  // ponytail: two batches, as Sales has them (record, then accept); a race between them leaves an open offer, shown in Sales.
  const { offer: recorded } = await recordOffer(env, admin, { listing_id: m.listing_id, applicant_id: m.applicant_id, amount: offer.value.amount });
  const { fee = null, shared_agency = null, shared_fee = null } = fees.value;
  const out = await acceptOffer(env, admin, recorded.id, (o, ctx) => [
    env.DB.prepare("UPDATE sales SET fee = ?, shared_agency = ?, shared_fee = ? WHERE offer_id = ?").bind(fee, shared_agency, shared_fee, o.id),
    ...dealStatements(env, admin, m, ctx.ts, { offer_id: o.id }),
  ]);
  return json({ match_id: m.id, call: "deal_agreed", sale_id: out.sale_id }, 201);
}

const prefixed = (p, errors) => Object.fromEntries(Object.entries(errors).map(([k, v]) => [`${p}.${k}`, v]));
const asObj = v => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

// { rental_id } or { new_rental: { landlord_id | new_landlord: {...}, address, parish, service, fee_percent?, has_gas? } },
// and tenancy: New tenancy's fields. Errors come back keyed landlord.*, rental.* and tenancy.*.
async function dealRent(env, admin, m, b) {
  if (!originReady(env)) fail(409, "A tenancy from a match needs tenancies from a Let agreed listing (ADM-06) switched on.");
  const [listing, applicant] = await Promise.all([env.DB.prepare("SELECT * FROM listings WHERE id = ?").bind(m.listing_id).first(),
    env.DB.prepare("SELECT * FROM applicants WHERE id = ?").bind(m.applicant_id).first()]);
  if (listing.archived_at || !["to_let", "let_agreed"].includes(listing.availability)) fail(400, "This listing is not to let");
  const errors = {}, tenancy = asObj(b.tenancy), nr = asObj(b.new_rental);
  let rental = null, newRental = null, newLandlord = null;
  if (b.rental_id != null) {
    rental = await env.DB.prepare("SELECT id, service, archived_at FROM rentals WHERE id = ?").bind(Number(b.rental_id) || 0).first();
    if (!rental || rental.archived_at) errors["rental.rental_id"] = "Choose a managed property that is not archived";
  } else {
    if (nr.landlord_id == null) {
      const l = validateLandlord(asObj(nr.new_landlord));
      if (l.errors) Object.assign(errors, prefixed("landlord", l.errors)); else newLandlord = l.value;
    }
    // The landlord's id is checked when the property is added; a new one has none yet.
    const r = validateRental({ landlord_id: nr.landlord_id ?? 1, address: nr.address, parish: nr.parish, service: nr.service,
      fee_percent: nr.fee_percent, has_gas: nr.has_gas ?? null });
    if (r.errors) Object.assign(errors, prefixed("rental", r.errors)); else newRental = r.value;
  }
  const tv = validateTenancy(tenancy);
  if (tv.errors) Object.assign(errors, prefixed("tenancy", tv.errors));
  // New tenancy's rule, asked before anything is added: full service from before this month says from when Hampton collects.
  const service = rental?.service ?? newRental?.service;
  if (!tv.errors && service === "full" && !tv.value.collect_from && tv.value.start_on < `${jerseyToday().slice(0, 8)}01`)
    errors["tenancy.collect_from"] = "Say from when Hampton collects the rent";
  if (Object.keys(errors).length) return fieldErrors(errors);
  // The landlord and the property, when new. A failure after this answers rental_id, so the form saves again on it.
  let rid = rental?.id;
  if (rid == null) {
    rid = await insertRental(env, admin, { ...newRental, landlord_id: nr.landlord_id ?? await insertLandlord(env, admin, newLandlord) });
    if (rid == null) return fieldErrors({ "rental.landlord_id": "Choose a landlord that is not archived" });
  }
  const p = await tenancyPlan(env, admin, rid, tenancy);
  if (p.errors) return json({ error: "Please check the highlighted fields", fields: prefixed("tenancy", p.errors), rental_id: rid }, 400);
  const ts = now(), ctx = { admin, ts, data: { listing_id: listing.id }, newest: {} }, NEW = "(SELECT MAX(id) FROM tenancies)";
  applicant.team_marked = !!(await storedMark(env, applicant.id)); // AUT-18, as Sales reads it
  const listingMove = availabilityTo(env, ctx, listing, "let_agreed", ["to_let"], applicant.id);
  const stageMove = stageTo(env, ctx, applicant, "agreed", ["new", "searching", "viewing", "offer", "paused", "lost"]);
  try {
    await env.DB.batch([
      ...listingMove,
      ...p.stmts,
      env.DB.prepare(`INSERT INTO tenancy_origins (tenancy_id, operation_id, rental_id, listing_id, applicant_id, listing_updated_at,
        applicant_updated_at, created_at, created_by) VALUES (${NEW}, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(crypto.randomUUID(), rid, listing.id, applicant.id, listing.updated_at, applicant.updated_at, ts, admin),
      rentalEvent(env, { rental_id: rid, actor: admin, type: "tenancy.origin_linked", data: { listing_id: listing.id, applicant_id: applicant.id } },
        { tenancy_id: "tenancies" }),
      ...stageMove,
      ...dealStatements(env, admin, m, ts, { rental_id: rid }),
    ]);
  } catch (e) {
    await p.recheck();
    const cur = await env.DB.prepare("SELECT status, call_status FROM matches WHERE id = ?").bind(m.id).first();
    if (!cur || cur.status !== "shortlisted" || (cur.call_status ?? null) !== (m.call_status ?? null)) fail(409, STALE);
    throw e;
  }
  if (listingMove.length) await afterSave(recomputeForListing, env, listing.id, admin);
  if (stageMove.length) await afterSave(recomputeForApplicant, env, applicant.id, admin);
  const { tenancy_id } = await env.DB.prepare(`SELECT tenancy_id FROM tenancy_origins WHERE listing_id = ? AND applicant_id = ?
    ORDER BY tenancy_id DESC LIMIT 1`).bind(listing.id, applicant.id).first();
  return json({ match_id: m.id, call: "deal_agreed", rental_id: rid, tenancy_id }, 201);
}

// POST /admin/matches/:id/deal { from, ...the sale's or the tenancy's fields }.
export async function deal({ request, env, admin, params: [id] }) {
  if (!(await callOn(env))) fail(404, "Not found");
  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b)) fail(400, "Invalid format");
  const m = await dealMatch(env, id, b.from);
  if (m.applicant_operation === "buy" && m.listing_operation === "sale") return dealSale(env, admin, m, b);
  if (m.applicant_operation === "rent" && m.listing_operation === "rent") return dealRent(env, admin, m, b);
  fail(400, "A deal is recorded for a home to buy or to let that matches the search");
}

