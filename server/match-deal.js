// AGE-19 (docs/roadmap/work/AGE-19/decisiones.md): «Deal agreed» records the deal an accepted match ends in, with the
// logic the team already uses, and only then marks the match. A sale: the offer at the agreed price, accepted as Sales
// accepts one (the sale with its nine milestones, the listing under offer, the buyer at Agreed), its fees and the match's
// deal in that same batch. Everything is checked before anything is written. Sends nothing.
import { json, fail, readJson, now } from "./http.js";
import { isActive } from "./applicants.js";
import { validateOffer, validateSale } from "./sales.js";
import { recordOffer, acceptOffer, eligible } from "./routes/sales.js";
import { callOn, liveDeal } from "./match-call.js";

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
  if ((m.call_status ?? null) !== (from ?? null)) fail(409, STALE);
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

// POST /admin/matches/:id/deal { from, ...the sale's or the tenancy's fields }.
async function deal({ request, env, admin, params: [id] }) {
  if (!(await callOn(env))) fail(404, "Not found");
  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b)) fail(400, "Invalid format");
  const m = await dealMatch(env, id, b.from);
  if (m.applicant_operation === "buy" && m.listing_operation === "sale") return dealSale(env, admin, m, b);
  fail(400, "A deal is recorded for a home to buy or to let that matches the search");
}

export const dealRoutes = [["POST", /^\/admin\/matches\/(\d+)\/deal$/, deal, true]];
