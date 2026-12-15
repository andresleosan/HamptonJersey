import { json, fail, readJson, now } from "../http.js";
import { validateLandlord, validateRental, validateRepair, validateSupplier, suppliersReady, COMPLIANCE, CALENDAR, ONE_OFF, TENANT, REPAIR_NEXT, addMonths,
  complianceStatus } from "../rentals.js";
import { fields, result } from "../sales.js";
import { LOCK } from "./applicants.js";
import { jerseyToday, plusDays, realDate } from "../viewings.js";
import { readLegal, legalLabel, calendarReady, tenancyLaw, rentReviewReady } from "../legal-terms.js";
import { rentalEmailsReady, rentalEmailTable } from "../rental-email-check.js";

export const fieldErrors = errors => json({ error: "Please check the highlighted fields", fields: errors }, 400);
export const asObject = body => (body && typeof body === "object" && !Array.isArray(body) ? body : fail(400, "Invalid format"));
const STALE = "Someone else saved changes here. Reload to see them (your changes were not saved).";
// A tenancy still running: no end, or a planned move-out still ahead (R24). Binds today.
export const ACTIVE = "(ended_on IS NULL OR ended_on > ?)";

// R18: one rental_events row. newest: {key: table} for rows inserted earlier in the same batch, read as the table's
// MAX(id) (like logEvent): rental_id and tenancy_id fill those columns, and every key also lands in data.
export function rentalEvent(env, { rental_id = null, tenancy_id = null, actor, type, data = null }, newest = {}) {
  const col = (k, v) => (newest[k] ? [`(SELECT MAX(id) FROM ${newest[k]})`, []] : ["?", [v]]);
  const [r, rb] = col("rental_id", rental_id), [t, tb] = col("tenancy_id", tenancy_id);
  const ids = Object.entries(newest).map(([k, table]) => `, '$.${k}', (SELECT MAX(id) FROM ${table})`).join("");
  return env.DB.prepare(`INSERT INTO rental_events (rental_id, tenancy_id, at, actor, type, data)
    VALUES (${r}, ${t}, ?, ?, ?, ${ids ? `json_set(?${ids})` : "?"})`)
    .bind(...rb, ...tb, now(), actor, type, ids || data != null ? JSON.stringify(data ?? {}) : null);
}

// Fails the whole batch (NOT NULL) when the statement just before changed no row, like ensureChanged in sales.js.
export const ensureChanged = env => env.DB.prepare("INSERT INTO landlords (name) SELECT NULL WHERE changes() = 0");

const RENTAL_SQL = `SELECT r.*, l.name AS landlord_name, l.email AS landlord_email, l.phone AS landlord_phone,
  l.approval_limit FROM rentals r JOIN landlords l ON l.id = r.landlord_id WHERE r.id = ?`;
const loadRental = async (env, id) =>
  (await env.DB.prepare(RENTAL_SQL).bind(Number(id)).first()) ?? fail(404, "Property not found");
const loadLandlord = async (env, id) =>
  (await env.DB.prepare("SELECT * FROM landlords WHERE id = ?").bind(Number(id)).first()) ?? fail(404, "Landlord not found");
const openLandlord = async (env, id) =>
  !!(await env.DB.prepare("SELECT 1 FROM landlords WHERE id = ? AND archived_at IS NULL").bind(id).first());
const NO_LANDLORD = { landlord_id: "Choose a landlord" };
// Inside a batch: fails it (NOT NULL) unless the landlord exists and is not archived.
const guardLandlord = (env, id) => env.DB.prepare(`INSERT INTO landlords (name) SELECT NULL
  WHERE NOT EXISTS (SELECT 1 FROM landlords WHERE id = ? AND archived_at IS NULL)`).bind(id);

// A form save (§3): the row must still be the one the form read (409 otherwise), only the changed keys are written,
// and extra(keys, of) adds the event and the rest to the same batch. LOCK fails it all if a save lands meanwhile.
// Returns false when nothing changed.
export async function save(env, admin, table, cur, body, value, extra) {
  if (typeof body.updated_at !== "string") fail(400, "Missing updated_at: reload the page");
  if (body.updated_at !== cur.updated_at) fail(409, STALE);
  const keys = Object.keys(value).filter(k => value[k] !== cur[k]);
  if (!keys.length) return false;
  const of = row => Object.fromEntries(keys.map(k => [k, row[k]]));
  try {
    await env.DB.batch([
      env.DB.prepare(`UPDATE ${table} SET ${keys.map(k => `${k} = ?`).join(", ")}, updated_by = ?, ${LOCK} WHERE id = ?`)
        .bind(...keys.map(k => value[k]), admin, body.updated_at, now(), cur.id),
      ...extra(keys, of),
    ]);
  } catch (e) {
    const row = await env.DB.prepare(`SELECT updated_at FROM ${table} WHERE id = ?`).bind(cur.id).first();
    if (row.updated_at !== body.updated_at) fail(409, STALE);
    throw e;
  }
  return true;
}

// D9, R19: archive or restore when nothing in `blocks` ([SQL over the row, binds, 409 message]) is in the way: checked
// first for the answer, and again in the UPDATE itself, so a change meanwhile fails the batch instead of slipping by.
async function setArchived(env, admin, table, id, archive, blocks, event) {
  const why = env.DB.prepare(`SELECT CASE ${blocks.map((b, i) => `WHEN ${b[0]} THEN ${i}`).join(" ")} END AS why
    FROM ${table} WHERE id = ?`).bind(...blocks.flatMap(b => b[1]), id);
  const check = async () => {
    const row = await why.first();
    if (row?.why != null) fail(409, blocks[row.why][2]);
  };
  await check();
  const ts = now();
  try {
    await env.DB.batch([
      env.DB.prepare(`UPDATE ${table} SET archived_at = ?, updated_at = ?, updated_by = ? WHERE id = ?
        AND NOT (${blocks.map(b => b[0]).join(" OR ")})`).bind(archive ? ts : null, ts, admin, id, ...blocks.flatMap(b => b[1])),
      ensureChanged(env),
      event,
    ]);
  } catch (e) {
    await check();
    throw e;
  }
}

// Landlords (R3), the archived ones last, with how many properties they have that are not archived. service=full: only
// those with a full management property not archived (the Statement's choices, P26).
async function listLandlords({ request, env }) {
  const service = new URL(request.url).searchParams.get("service");
  if (service !== null && service !== "full") fail(400, "Invalid service");
  const { results } = await env.DB.prepare(`SELECT l.*, (SELECT COUNT(*) FROM rentals r WHERE r.landlord_id = l.id
    AND r.archived_at IS NULL) AS active_rentals FROM landlords l
    ${service ? "WHERE EXISTS (SELECT 1 FROM rentals r WHERE r.landlord_id = l.id AND r.archived_at IS NULL AND r.service = 'full')" : ""}
    ORDER BY l.archived_at IS NOT NULL, l.name COLLATE NOCASE, l.id`).all();
  return json({ landlords: results });
}

async function getLandlord({ env, params: [id] }) {
  const landlord = await loadLandlord(env, id);
  const { results } = await env.DB.prepare(`SELECT id, address, parish, service, archived_at FROM rentals WHERE landlord_id = ?
    ORDER BY archived_at IS NOT NULL, address COLLATE NOCASE, id`).bind(landlord.id).all();
  return json({ landlord, rentals: results });
}

async function createLandlord({ request, env, admin }) {
  const r = validateLandlord(asObject(await readJson(request)));
  if (r.errors) return fieldErrors(r.errors);
  return json({ landlord: await loadLandlord(env, await insertLandlord(env, admin, r.value)) }, 201);
}
// A validated landlord (AGE-19's deal adds one too). → its id
export async function insertLandlord(env, admin, value) {
  const ts = now(), row = { ...value, created_at: ts, created_by: admin, updated_at: ts, updated_by: admin };
  const [res] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO landlords (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`)
      .bind(...Object.values(row)),
    rentalEvent(env, { actor: admin, type: "landlord.created", data: value }, { landlord_id: "landlords" }),
  ]);
  return res.meta.last_row_id;
}

async function updateLandlord({ request, env, admin, params: [id] }) {
  const body = asObject(await readJson(request));
  const r = validateLandlord(body, { partial: true });
  if (r.errors) return fieldErrors(r.errors);
  const cur = await loadLandlord(env, id);
  await save(env, admin, "landlords", cur, body, r.value, (keys, of) => [rentalEvent(env, { actor: admin,
    type: "landlord.updated", data: { landlord_id: cur.id, before: of(cur), after: of(r.value) } })]);
  return json({ landlord: await loadLandlord(env, cur.id) });
}

// A landlord is archived only once all their properties are.
async function landlordState({ env, admin, params: [id, action] }) {
  const cur = await loadLandlord(env, id), archive = action === "archive";
  await setArchived(env, admin, "landlords", cur.id, archive, archive
    ? [["landlords.archived_at IS NOT NULL", [], "This landlord is already archived"],
      ["EXISTS (SELECT 1 FROM rentals r WHERE r.landlord_id = landlords.id AND r.archived_at IS NULL)", [],
        "Archive their properties first"]]
    : [["landlords.archived_at IS NULL", [], "This landlord isn't archived"]],
  rentalEvent(env, { actor: admin, type: `landlord.${archive ? "archived" : "restored"}`, data: { landlord_id: cur.id } }));
  return json({ landlord: await loadLandlord(env, cur.id) });
}

// R10, R11: the property's checks in COMPLIANCE order (gas only when it may have gas), each with its status today.
// years: how long one lasts, from the periods in force (ADM-17). ADM-11, with its switch: the calendar's kinds after
// them; those of TENANT only while a tenancy runs, and the deposit's only once one has its deposit.
const kindsOf = env => (calendarReady(env) ? [...COMPLIANCE, ...CALENDAR] : COMPLIANCE);
// running: its tenancies not ended, read only with that switch.
const checks = (env, rental, rows, today, periods, running = []) => kindsOf(env)
  .filter(([k]) => (k !== "gas" || rental.has_gas !== 0) && (!TENANT.includes(k)
    || running.some(t => k !== "deposit_info" || t.deposit_received_on)))
  .map(c => item(c, rows.find(i => i.kind === c[0]), today, periods));
// ADM-11: the TENANT checks follow the tenancy in place: the earliest still running (for the deposit's, the earliest
// with its deposit received). A copy is due copyDays after the later of that tenancy's start and its licence's or
// EICR's date; the deposit's information, depositDays after the deposit. One given stays given unless it is older than
// that licence or EICR or than the last move-out; anything else is dated again. So a tenancy entered ahead changes
// nothing while the tenant before is still in, and takes the points over once they have left. rentalId: one property
// (in the batch that changed it), or null for all (Rentals and the clock's pass, with ensureChecks).
export const syncTenantChecks = (env, periods, today, rentalId = null) => env.DB.prepare(`UPDATE compliance_items
  SET done_on = NULL, note = NULL, expires_on = x.due FROM (SELECT c.rental_id, c.kind,
      date(CASE c.kind WHEN 'deposit_info' THEN t.deposit_received_on ELSE MAX(t.start_on, COALESCE(p.done_on, t.start_on)) END,
        '+' || CASE c.kind WHEN 'deposit_info' THEN ?2 ELSE ?3 END || ' days') AS due,
      c.done_on >= COALESCE(p.done_on, '') AND c.done_on >= COALESCE((SELECT MAX(e.ended_on) FROM tenancies e
        WHERE e.rental_id = c.rental_id AND e.ended_on <= ?1), '') AS given
    FROM compliance_items c JOIN tenancies t ON t.id = (SELECT n.id FROM tenancies n WHERE n.rental_id = c.rental_id
        AND (n.ended_on IS NULL OR n.ended_on > ?1) AND (c.kind <> 'deposit_info' OR n.deposit_received_on IS NOT NULL)
        ORDER BY n.start_on, n.id LIMIT 1)
      LEFT JOIN compliance_items p ON p.rental_id = c.rental_id AND p.kind || '_copy' = c.kind
    WHERE c.kind IN (${TENANT.map(k => `'${k}'`).join(", ")}) AND (?4 IS NULL OR c.rental_id = ?4)) x
  WHERE compliance_items.rental_id = x.rental_id AND compliance_items.kind = x.kind AND x.given IS NOT 1
    AND (compliance_items.done_on IS NOT NULL OR compliance_items.expires_on IS NOT x.due)`)
  .bind(today, periods.depositDays, periods.copyDays, rentalId);
const item = ([kind, label], row, today, periods) => ({ kind, label, years: periods[`${kind}Years`], days: periods[ONE_OFF[kind]],
  done_on: row?.done_on ?? null,
  expires_on: row?.expires_on ?? null, note: row?.note ?? null, updated_at: row?.updated_at ?? null,
  updated_by: row?.updated_by ?? null, status: complianceStatus(row ?? {}, today) });

// The property page (P14): its data, its checks, its repairs (open ones first, then the newest), its tenancies (newest
// first; charges and payments are on the tenancy's own GET) and its last 100 events.
async function getRental({ env, params: [id] }) {
  const q = sql => env.DB.prepare(sql).bind(Number(id)), legal = await readLegal(env), today = jerseyToday();
  const [[rental], rows, repairs, tenancies, events, ...rest] = (await env.DB.batch([q(RENTAL_SQL),
    q("SELECT * FROM compliance_items WHERE rental_id = ?"),
    q("SELECT * FROM repairs WHERE rental_id = ? ORDER BY status IN ('done', 'cancelled'), id DESC"),
    q(`SELECT id, payment_ref, tenant_name, kind, regime, start_on, end_on, ended_on, rent, collect_from, notice_given_on,
      notice_by FROM tenancies WHERE rental_id = ? ORDER BY start_on DESC, id DESC`),
    q("SELECT id, tenancy_id, at, actor, type, data FROM rental_events WHERE rental_id = ? ORDER BY at DESC, id DESC LIMIT 100"),
    ...(calendarReady(env) ? [env.DB.prepare(`SELECT deposit_received_on FROM tenancies WHERE rental_id = ? AND ${ACTIVE}`)
      .bind(Number(id), today)] : []),
    ...(suppliersReady(env) ? [env.DB.prepare(SUPPLIERS_SQL)] : []), // ADM-12: the repair form's choices, archived ones too
  ])).map(r => r.results);
  if (!rental) fail(404, "Property not found");
  const law = await tenancyLaw(env, legal); // ADM-20: what New tenancy checks its dates and sums against
  const running = calendarReady(env) ? rest[0] : undefined, suppliers = suppliersReady(env) ? rest.at(-1) : null;
  return json({ rental, compliance: checks(env, rental, rows, today, legal.periods, running), repairs, tenancies,
    events: events.map(e => ({ ...e, data: e.data == null ? null : JSON.parse(e.data) })), ...legalLabel(legal),
    ...(law ? { law } : {}), ...(suppliers ? { suppliers } : {}),
    // AUT-24: the tenant's documents may be emailed from Checks (server/rental-emails.js).
    ...(calendarReady(env) && rentalEmailsReady(env) && await rentalEmailTable(env) ? { tenant_emails: true } : {}) });
}

// R3, R11: the property and its empty checks ("Not recorded") in one batch, for a landlord not archived.
async function createRental({ request, env, admin }) {
  const r = validateRental(asObject(await readJson(request)));
  if (r.errors) return fieldErrors(r.errors);
  const id = await insertRental(env, admin, r.value);
  return id == null ? fieldErrors(NO_LANDLORD) : json({ rental: await loadRental(env, id) }, 201);
}
// A validated property for a landlord not archived (AGE-19's deal adds one too). → its id, or null without that landlord
export async function insertRental(env, admin, value) {
  if (!(await openLandlord(env, value.landlord_id))) return null;
  const ts = now(), row = { ...value, created_at: ts, created_by: admin, updated_at: ts, updated_by: admin };
  const kinds = kindsOf(env).map(([k]) => k).filter(k => k !== "gas" || row.has_gas !== 0);
  let res;
  try {
    [res] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO rentals (${Object.keys(row).join(", ")}) SELECT ${Object.keys(row).map(() => "?").join(", ")}
        FROM landlords WHERE id = ? AND archived_at IS NULL`).bind(...Object.values(row), row.landlord_id),
      ensureChanged(env),
      env.DB.prepare("INSERT INTO compliance_items (rental_id, kind) SELECT (SELECT MAX(id) FROM rentals), value FROM json_each(?)")
        .bind(JSON.stringify(kinds)),
      rentalEvent(env, { actor: admin, type: "rental.created", data: value }, { rental_id: "rentals" }),
    ]);
  } catch (e) {
    if (!(await openLandlord(env, row.landlord_id))) return null;
    throw e;
  }
  return res.meta.last_row_id;
}

// The stored row and the body are checked together, never left to the database's CHECKs. R22: going from let only to
// full with a tenancy running asks from when Hampton collects its rent, saved on that tenancy in the same batch. P24:
// going from full to let only removes the rent charges not yet due and not corrected by hand, counted on the event.
async function updateRental({ request, env, admin, params: [id] }) {
  const body = asObject(await readJson(request));
  const r = validateRental(body, { partial: true });
  if (r.errors) return fieldErrors(r.errors);
  const cur = await loadRental(env, id), next = { ...cur, ...r.value }, today = jerseyToday();
  if (next.service === "full" && next.fee_percent == null) return fieldErrors({ fee_percent: "Enter the management fee" });
  if (next.landlord_id !== cur.landlord_id && !(await openLandlord(env, next.landlord_id))) return fieldErrors(NO_LANDLORD);
  const running = cur.service === "let_only" && next.service === "full" ? (await env.DB.prepare(
    `SELECT id, start_on FROM tenancies WHERE rental_id = ? AND ${ACTIVE}`).bind(cur.id, today).all()).results : [];
  const errors = {}, collect_from = running.length ? fields(body, errors).date("collect_from") : null;
  if (running.length && !collect_from) errors.collect_from ??= "Enter the date Hampton starts collecting the rent";
  if (running.some(t => collect_from < t.start_on)) errors.collect_from = "Collect from the start of the tenancy or later";
  if (Object.keys(errors).length) return fieldErrors(errors);
  const ids = running.map(t => t.id), ts = now(), moving = next.landlord_id !== cur.landlord_id;
  const leaving = cur.service === "full" && next.service === "let_only";
  const FUTURE = `FROM charges WHERE kind = 'rent' AND edited = 0 AND due_on > ?
    AND tenancy_id IN (SELECT id FROM tenancies WHERE rental_id = ?)`;
  await save(env, admin, "rentals", cur, body, r.value, (keys, of) => [
    // The landlord read above may be archived meanwhile: checked again in the write.
    ...(moving ? [guardLandlord(env, next.landlord_id)] : []),
    rentalEvent(env, { rental_id: cur.id, actor: admin, type: "rental.updated",
      data: { before: of(cur), after: of(next), ...(ids.length ? { collect_from, tenancy_ids: ids } : {}) } }),
    ...(leaving ? [env.DB.prepare(`UPDATE rental_events SET data = json_set(data, '$.removed', (SELECT json_object('count',
      COUNT(*), 'amount', COALESCE(SUM(amount), 0)) ${FUTURE})) WHERE id = (SELECT MAX(id) FROM rental_events)`).bind(today, cur.id),
    env.DB.prepare(`DELETE ${FUTURE}`).bind(today, cur.id)] : []),
    // R11: a property that may have gas gets its gas check row back.
    ...(keys.includes("has_gas") && next.has_gas !== 0
      ? [env.DB.prepare("INSERT OR IGNORE INTO compliance_items (rental_id, kind) VALUES (?, 'gas')").bind(cur.id)] : []),
    // updated_at moves too, so an open tenancy form gets 409 instead of writing over collect_from.
    ...(ids.length ? [env.DB.prepare(`UPDATE tenancies SET collect_from = ?, updated_at = ?, updated_by = ?
      WHERE id IN (${ids.map(() => "?").join(", ")})`).bind(collect_from, ts, admin, ...ids)] : []),
  ]).catch(async e => {
    if (moving && !(await openLandlord(env, next.landlord_id))) fail(409, "That landlord was archived meanwhile. Choose another");
    throw e;
  });
  return json({ rental: await loadRental(env, cur.id) });
}

// R19: no archive while a tenancy runs or a repair is open; no restore under an archived landlord.
async function rentalState({ env, admin, params: [id, action] }) {
  const cur = await loadRental(env, id), archive = action === "archive";
  await setArchived(env, admin, "rentals", cur.id, archive, archive
    ? [["rentals.archived_at IS NOT NULL", [], "This property is already archived"],
      [`EXISTS (SELECT 1 FROM tenancies t WHERE t.rental_id = rentals.id AND ${ACTIVE})`, [jerseyToday()], "End its tenancy first"],
      ["EXISTS (SELECT 1 FROM repairs p WHERE p.rental_id = rentals.id AND p.status NOT IN ('done', 'cancelled'))", [],
        "Close its repairs first"]]
    : [["rentals.archived_at IS NULL", [], "This property isn't archived"],
      ["EXISTS (SELECT 1 FROM landlords l WHERE l.id = rentals.landlord_id AND l.archived_at IS NOT NULL)", [],
        "Restore its landlord first"]],
  rentalEvent(env, { rental_id: cur.id, actor: admin, type: `rental.${archive ? "archived" : "restored"}` }));
  return json({ rental: await loadRental(env, cur.id) });
}

// R10, R11: a check done on done_on (not after today); without expires_on it lasts its COMPLIANCE period. ADM-11: the
// hazards check has no period, so it needs the date of its next review; a one-off done has nothing more due; and a
// licence change (changed_on, without done_on) starts the days to notify it.
async function updateCompliance({ request, env, admin, params: [id, kind] }) {
  const c = kindsOf(env).find(([k]) => k === kind) ?? fail(404, "Check not found");
  const errors = {}, f = fields(asObject(await readJson(request)), errors), today = jerseyToday(), days = ONE_OFF[kind];
  const done_on = f.date("done_on"), given = days ? null : f.date("expires_on"), note = f.text("note", 300);
  const changed_on = kind === "licence_change" && !done_on ? f.date("changed_on") : null;
  if (changed_on > today) f.err("changed_on", "Use today or an earlier date");
  if (!done_on && !changed_on) f.err("done_on", "Enter the date it was done");
  else if (done_on > today) f.err("done_on", "Use today or an earlier date");
  if (done_on && given && given <= done_on) f.err("expires_on", "The expiry must be after the date it was done");
  if (kind === "hazards" && !given) errors.expires_on ??= "Enter the date of the next review";
  if (Object.keys(errors).length) return fieldErrors(errors);
  const rental = await loadRental(env, id);
  if (kind === "gas" && rental.has_gas === 0) fail(400, "This property has no gas: change that first");
  const before = await env.DB.prepare("SELECT done_on, expires_on, note FROM compliance_items WHERE rental_id = ? AND kind = ?")
    .bind(rental.id, kind).first();
  // ADM-11: what syncTenantChecks would not keep as given is refused here, not undone later.
  const from = done_on && TENANT.includes(kind) && (await env.DB.prepare(`SELECT MAX(COALESCE((SELECT done_on FROM compliance_items
    WHERE rental_id = ?1 AND kind || '_copy' = ?2), ''), COALESCE((SELECT MAX(ended_on) FROM tenancies
    WHERE rental_id = ?1 AND ended_on <= ?3), '')) AS d`).bind(rental.id, kind, today).first()).d;
  if (from > done_on) return fieldErrors({ done_on: `Use ${from} or later: not before the last move-out${
    kind.endsWith("_copy") ? " or the date of what it copies" : ""}` });
  const { periods } = await readLegal(env);
  const after = { done_on, expires_on: changed_on ? plusDays(changed_on, periods[days])
    : days ? null : given ?? addMonths(done_on, periods[`${kind}Years`] * 12), note }, ts = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO compliance_items (rental_id, kind, done_on, expires_on, note, updated_at, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (rental_id, kind) DO UPDATE SET done_on = excluded.done_on,
      expires_on = excluded.expires_on, note = excluded.note, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(rental.id, kind, after.done_on, after.expires_on, after.note, ts, admin),
    rentalEvent(env, { rental_id: rental.id, actor: admin, type: "compliance.updated", data: { kind, before, after } }),
    // ADM-11: a licence or EICR newer than the copy given starts the days to give the tenant its copy again.
    ...(calendarReady(env) && ["licence", "eicr"].includes(kind) ? [syncTenantChecks(env, periods, today, rental.id)] : []),
  ]);
  return json({ item: item(c, { ...after, updated_at: ts, updated_by: admin }, today, periods) });
}

const loadRepair = async (env, id) =>
  (await env.DB.prepare("SELECT * FROM repairs WHERE id = ?").bind(Number(id)).first()) ?? fail(404, "Repair not found");

// R14, on the merged row (never the database's CHECK): done needs its date and cost (400); the status moves only as
// REPAIR_NEXT allows, and a quote or cost (the larger) above the landlord's approval_limit goes ahead only once they
// approved it (409). The approval is stamped on awaiting_approval → approved, and dropped when asked again or when the
// quote goes up; it goes with all its details, also those left by ADM-12's switch.
// ADM-12, only with its switch (suppliers): the approval records the amount agreed, where it is on record and the day,
// given on that step; a quote within that amount keeps it, another supplier from the directory drops it (the
// contractor's free text does not), and a final cost above it, when it needs approval, records the landlord's new
// approval in the same step. An emergency skips none of this.
const APPROVAL = { approved_amount: "Enter the amount the landlord approved", approval_ref: "Say where their approval is on record",
  approved_on: "Enter the date they approved it" };
const top = p => Math.max(p.quote ?? 0, p.cost ?? 0);
const GOING = ["approved", "in_progress", "done"];
function repairRules(cur, next, limit, ts, suppliers) {
  const errors = {};
  if (next.status === "done" && !next.done_on) errors.done_on = "Enter the date it was done";
  if (next.status === "done" && next.cost == null) errors.cost = "Enter the final cost";
  const from = cur?.status ?? "reported", amount = suppliers && cur?.approved_at ? cur.approved_amount : null;
  const approving = from === "awaiting_approval" && next.status === "approved";
  const recording = suppliers && (approving || (amount != null
    && GOING.includes(next.status) && (next.cost ?? 0) > amount && limit != null && top(next) > limit));
  if (suppliers) for (const [k, msg] of Object.entries(APPROVAL)) {
    if (!recording) next[k] = cur?.[k] ?? null;
    else if (next[k] == null) errors[k] ??= msg;
  }
  if (recording && next.approved_amount != null && top(next) > next.approved_amount)
    errors.approved_amount ??= "The landlord approved less than the quote or cost";
  if (Object.keys(errors).length) return fieldErrors(errors);
  if (next.status !== from && !REPAIR_NEXT[from].includes(next.status))
    fail(409, `A repair can't go from ${from.replace("_", " ")} to ${next.status.replace("_", " ")}`);
  if (!recording && (next.status === "awaiting_approval" || (cur && next.quote > (amount ?? cur.quote))
    || (suppliers && cur?.approved_at && next.supplier_id !== cur.supplier_id))) {
    next.approved_at = null;
    for (const k in APPROVAL) if (cur ? k in cur : suppliers) next[k] = null;
  }
  if (approving || recording) next.approved_at = ts;
  if (GOING.includes(next.status) && limit != null && top(next) > limit && !next.approved_at)
    fail(409, `The quote or cost is above the landlord's approval limit of £${limit}: mark it Awaiting approval first`);
  return null;
}
// ADM-12: a supplier newly chosen must be in the directory and not archived.
const badSupplier = async (env, value, cur) => value.supplier_id != null && value.supplier_id !== cur?.supplier_id
  && !(await env.DB.prepare("SELECT 1 FROM suppliers WHERE id = ? AND archived_at IS NULL").bind(value.supplier_id).first())
  && fieldErrors({ supplier_id: "Choose a supplier from the list" });
// Inside the batch: fails it unless the supplier newly chosen is still in the directory, not archived.
const supplierGuard = (env, value, cur) => value.supplier_id != null && value.supplier_id !== cur?.supplier_id
  ? [env.DB.prepare(`INSERT INTO landlords (name) SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM suppliers
    WHERE id = ? AND archived_at IS NULL)`).bind(value.supplier_id)] : [];
// ADM-12 switched on before migration 0089: the request runs again as switched off (nothing was written, every
// statement that names the new columns or table runs in one batch or before it).
const until0089 = handler => async ctx => {
  const copy = ctx.request.clone();
  try { return await handler(ctx); } catch (e) {
    if (!suppliersReady(ctx.env) || !/no such (column|table)|has no column named/i.test(String(e?.message))) throw e;
    return handler({ ...ctx, request: copy, env: { ...ctx.env, ADM12_SUPPLIERS_READY: "0" } });
  }
};

// R14: a repair on a property not archived, on its running tenancy if it has one.
async function createRepair({ request, env, admin, params: [id] }) {
  const suppliers = suppliersReady(env), r = validateRepair(asObject(await readJson(request)), { suppliers });
  if (r.errors) return fieldErrors(r.errors);
  const state = () => env.DB.prepare(`SELECT r.id, r.archived_at, l.approval_limit, (SELECT t.id FROM tenancies t
    WHERE t.rental_id = r.id AND ${ACTIVE} ORDER BY t.start_on, t.id LIMIT 1) AS tenancy_id
    FROM rentals r JOIN landlords l ON l.id = r.landlord_id WHERE r.id = ?`).bind(jerseyToday(), Number(id)).first();
  const s = (await state()) ?? fail(404, "Property not found");
  const archived = st => { if (st.archived_at) fail(409, "This property is archived"); };
  archived(s);
  const ts = now(), value = { status: "reported", ...r.value };
  const bad = repairRules(null, value, s.approval_limit, ts, suppliers) || await badSupplier(env, value);
  if (bad) return bad;
  const row = { ...value, rental_id: s.id, tenancy_id: s.tenancy_id, created_at: ts, created_by: admin, updated_at: ts,
    updated_by: admin };
  let res;
  try {
    [res] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO repairs (${Object.keys(row).join(", ")}) SELECT ${Object.keys(row).map(() => "?").join(", ")}
        FROM rentals WHERE id = ? AND archived_at IS NULL`).bind(...Object.values(row), s.id),
      ensureChanged(env),
      ...supplierGuard(env, value),
      rentalEvent(env, { rental_id: s.id, tenancy_id: s.tenancy_id, actor: admin, type: "repair.created", data: value },
        { repair_id: "repairs" }),
    ]);
  } catch (e) {
    archived(await state());
    if (suppliers) { const gone = await badSupplier(env, value); if (gone) return gone; }
    throw e;
  }
  return json({ repair: await loadRepair(env, res.meta.last_row_id) }, 201);
}

// R14: a form save (lock), so a status change meanwhile is a 409; each change is one repair.updated event.
async function updateRepair({ request, env, admin, params: [id] }) {
  const body = asObject(await readJson(request));
  let suppliers = suppliersReady(env);
  const r = validateRepair(body, { partial: true, suppliers });
  if (r.errors) return fieldErrors(r.errors);
  const cur = await env.DB.prepare(`SELECT p.*, l.approval_limit FROM repairs p JOIN rentals r ON r.id = p.rental_id
    JOIN landlords l ON l.id = r.landlord_id WHERE p.id = ?`).bind(Number(id)).first() ?? fail(404, "Repair not found");
  const { approval_limit, ...stored } = cur;
  if (suppliers && !("approved_amount" in stored)) { // switched on before 0089: as switched off
    suppliers = false;
    for (const k of ["supplier_id", ...Object.keys(APPROVAL)]) delete r.value[k];
  }
  // A new approval's details come only from this request, never from the one before.
  const next = { ...stored, ...(suppliers ? Object.fromEntries(Object.keys(APPROVAL).map(k => [k, null])) : {}), ...r.value };
  const bad = repairRules(stored, next, approval_limit, now(), suppliers) || await badSupplier(env, r.value, stored);
  if (bad) return bad;
  // The approval's details go wherever their columns are (0089), so dropping it never leaves an old amount behind.
  const value = { ...r.value, approved_at: next.approved_at,
    ...Object.fromEntries(Object.keys(APPROVAL).filter(k => k in stored).map(k => [k, next[k]])) };
  try {
    await save(env, admin, "repairs", stored, body, value, (keys, of) => [...supplierGuard(env, r.value, stored),
      rentalEvent(env, { rental_id: cur.rental_id, tenancy_id: cur.tenancy_id, actor: admin, type: "repair.updated",
        data: { repair_id: cur.id, before: of(stored), after: of(value) } })]);
  } catch (e) {
    const gone = suppliers && await badSupplier(env, r.value, stored);
    if (gone) return gone;
    throw e;
  }
  return json({ repair: await loadRepair(env, cur.id) });
}

// ADM-12: the supplier directory (its switch), by name; a supplier is archived, never deleted.
const SUPPLIERS_SQL = "SELECT id, name, trade, phone, email, archived_at FROM suppliers ORDER BY name COLLATE NOCASE, id";
const loadSupplier = async (env, id) =>
  (await env.DB.prepare("SELECT * FROM suppliers WHERE id = ?").bind(Number(id)).first()) ?? fail(404, "Supplier not found");
const supplierOn = handler => ctx => (suppliersReady(ctx.env) ? handler(ctx) : fail(404, "Not found"));
async function listSuppliers({ env }) {
  const { results } = await env.DB.prepare(SUPPLIERS_SQL.replace("ORDER BY", "ORDER BY archived_at IS NOT NULL,")).all();
  return json({ suppliers: results });
}
async function createSupplier({ request, env, admin }) {
  const r = validateSupplier(asObject(await readJson(request)));
  if (r.errors) return fieldErrors(r.errors);
  const { archived, ...value } = r.value, ts = now();
  const row = { ...value, archived_at: archived ? ts : null, created_at: ts, created_by: admin, updated_at: ts, updated_by: admin };
  const [res] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO suppliers (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`)
      .bind(...Object.values(row)),
    rentalEvent(env, { actor: admin, type: "supplier.created", data: value }, { supplier_id: "suppliers" }),
  ]);
  return json({ supplier: await loadSupplier(env, res.meta.last_row_id) }, 201);
}
async function updateSupplier({ request, env, admin, params: [id] }) {
  const body = asObject(await readJson(request)), r = validateSupplier(body, { partial: true });
  if (r.errors) return fieldErrors(r.errors);
  const cur = await loadSupplier(env, id), { archived, ...value } = r.value;
  if (archived != null) value.archived_at = archived ? cur.archived_at ?? now() : null;
  await save(env, admin, "suppliers", cur, body, value, (keys, of) => [rentalEvent(env, { actor: admin,
    type: "supplier.updated", data: { supplier_id: cur.id, before: of(cur), after: of(value) } })]);
  return json({ supplier: await loadSupplier(env, cur.id) });
}

// R12, R29: a percentage from 0 to 30 with up to two decimals.
function percent(b, errors) {
  const n = typeof b.percent === "string" && b.percent.trim() ? Number(b.percent) : b.percent;
  return typeof n === "number" && n >= 0 && n <= 30 && Math.abs(Math.round(n * 100) - n * 100) < 1e-6 ? Math.round(n * 100) / 100
    : (errors.percent = "Enter a percentage from 0 to 30, with up to two decimals", null);
}
// R9: a column of the bank file, by position (headers may repeat).
const column = (b, k, errors) => (Number.isInteger(b[k]) && b[k] >= 0 && b[k] < 1000 ? b[k] : (errors[k] = "Choose a column", null));

// [app_settings key for the request, check(body, env) → {value} | {errors}, the answer for a stored value (null if none)].
const SETTINGS = {
  rpi: [() => "rpi", (b, env) => {
    const errors = {}, value = { percent: percent(b, errors), as_of: realDate(b.as_of) ? b.as_of : null };
    if (!value.as_of) errors.as_of = "Enter a date as YYYY-MM-DD";
    // ADM-15: the figure is kept with where it was published and when, so a limit can be traced to it.
    if (rentReviewReady(env)) {
      value.source = typeof b.source === "string" && b.source.trim().length <= 200 ? b.source.trim() || null : null;
      if (!value.source) errors.source = "Enter where the figure was published, in up to 200 characters";
      if (value.as_of > jerseyToday()) errors.as_of = "Enter the date it was published, today or earlier";
    }
    return result(value, errors);
  }, v => ({ rpi: v })],
  gst: [() => "gst_percent", b => { const errors = {}, p = percent(b, errors); return result(p, errors); },
    v => ({ percent: v ?? 0 })],
  // R9: the client's SHA-256 of the header row, in hex.
  "csv-map": [request => {
    const h = (new URL(request.url).searchParams.get("header") ?? "").toLowerCase();
    return /^[0-9a-f]{64}$/.test(h) ? `csv_map:${h}` : fail(400, "Missing or invalid header fingerprint");
  }, b => {
    const errors = {}, value = { date: column(b, "date", errors), amount: column(b, "amount", errors),
      description: column(b, "description", errors), date_format: ["DMY", "ISO"].includes(b.date_format) ? b.date_format : null };
    if (!value.date_format) errors.date_format = "Choose DD/MM/YYYY or YYYY-MM-DD";
    return result(value, errors);
  }, v => ({ map: v })],
};

async function getSetting({ request, env, params: [name] }) {
  const [key, , answer] = SETTINGS[name];
  const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = ?").bind(key(request)).first();
  return json(answer(row ? JSON.parse(row.value) : null));
}

async function putSetting({ request, env, admin, params: [name] }) {
  const [key, check, answer] = SETTINGS[name], k = key(request);
  const r = check(asObject(await readJson(request)), env);
  if (r.errors) return fieldErrors(r.errors);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
      ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(k, JSON.stringify(r.value), now(), admin),
    rentalEvent(env, { actor: admin, type: "settings.updated", data: { key: k, value: r.value } }),
  ]);
  return json(answer(r.value));
}

export default [
  ["GET", /^\/admin\/landlords$/, listLandlords, true],
  ["POST", /^\/admin\/landlords$/, createLandlord, true],
  ["GET", /^\/admin\/landlords\/(\d+)$/, getLandlord, true],
  ["PUT", /^\/admin\/landlords\/(\d+)$/, updateLandlord, true],
  ["POST", /^\/admin\/landlords\/(\d+)\/(archive|restore)$/, landlordState, true],
  ["POST", /^\/admin\/rentals$/, createRental, true],
  ["GET", /^\/admin\/rentals\/(\d+)$/, until0089(getRental), true],
  ["PUT", /^\/admin\/rentals\/(\d+)$/, updateRental, true],
  ["POST", /^\/admin\/rentals\/(\d+)\/(archive|restore)$/, rentalState, true],
  ["PUT", /^\/admin\/rentals\/(\d+)\/compliance\/([a-z_]+)$/, updateCompliance, true],
  ["POST", /^\/admin\/rentals\/(\d+)\/repairs$/, until0089(createRepair), true],
  ["PUT", /^\/admin\/repairs\/(\d+)$/, until0089(updateRepair), true],
  ["GET", /^\/admin\/suppliers$/, until0089(supplierOn(listSuppliers)), true],
  ["POST", /^\/admin\/suppliers$/, until0089(supplierOn(createSupplier)), true],
  ["PUT", /^\/admin\/suppliers\/(\d+)$/, until0089(supplierOn(updateSupplier)), true],
  ["GET", /^\/admin\/settings\/(rpi|gst|csv-map)$/, getSetting, true],
  ["PUT", /^\/admin\/settings\/(rpi|gst|csv-map)$/, putSetting, true],
];
