// PRE-12 (PRE12_COPY_EMAIL_READY, with PRE12_REQUESTS_READY and migration 0120; no migration of its own): the reviewed copy of
// an access or portability request, emailed to the contact's current address. Same pattern as ADM-10's statement email
// (server/statement-emails.js): a team member approves exactly the copy they reviewed (POST /delivery, method approved_email),
// which queues exactly one email in the app's approved queue (outbound, template 'privacy_copy', server/email.js) that Hermes's
// carrier sends verbatim from Hampton's Gmail (AUT-17). The claim asks server/privacy-copy-email-check.js again. The clock
// writes back what became of it (privacyCopyEmailPass) as an appended privacy_request_deliveries row, with the email's
// reference as evidence and no address; it never closes the request. Unknown is never sent again by the app: a person checks
// Gmail's Sent folder and records a handover. The address is the contact's, never one from the body. There are no
// attachments: the text is the reviewed JSON copy, whole or not at all (over the queue's size, 413: a handover by hand).
// C3 (ID documents, bank statements, income, references, arrears and disputes, bank details) never passes through Hermes:
// only the sections of the copy listed in SECTIONS go, and text that looks like bank details is held back (c3Block).
import { fail, now, sha256 } from "./http.js";
import { emailAddress } from "./email.js";
import { emailStop } from "./consultations.js";
import { bankDetails } from "./rental-emails.js";
import { COPY_TEMPLATE, COPY_QUEUE_LIMIT, COPY_CLAIMABLE, copyEmailReady } from "./privacy-copy-email-check.js";

const ACTIVE = ["queued", "sending", "accepted", "unknown"];
const SUBJECT = "Your personal data copy";
const MAX_TEXT = 50000; // outbound.text (migration 0023)
// The sections of the copy that went through the classification of 17-nov-2026 (identity, contact, search, offer, match,
// marketing, viewing, tenancy identity/address/dates, application rent/status/dates, alerts): none holds C3. A section
// added later is held back until someone classifies it.
const SECTIONS = ["schema_version", "controller", "request_id", "contact", "searches", "offers", "matches", "marketing_preferences",
  "viewing_requests", "tenancies", "rental_applications", "property_alerts", "not_included"];
const strings = v => typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];
// null when the copy may go by email, else why not (for a handover by hand). The request's own id is not scanned.
export function c3Block(copy) {
  const extra = Object.keys(copy).filter(k => !SECTIONS.includes(k));
  if (extra.length) return `This copy has a section (${extra.join(", ")}) that the app does not email. Hand it over by hand and record the handover.`;
  const { request_id, ...rest } = copy;
  return strings(rest).some(bankDetails) ? "The copy looks like it holds bank details, which the app does not email. Hand it over by hand and record the handover." : null;
}
export const copyEmailText = document => ["Hello,",
  "As you asked, here is the copy of the personal data Hampton Estates holds about you. It is the copy our team reviewed before sending it.",
  document, "If anything is wrong or missing, simply reply to this email.", "Kind regards,\nHampton Estates"].join("\n\n");

const latest = (env, id) => env.DB.prepare(`SELECT ref, status, approved_by, approved_at FROM outbound WHERE template = ?
  AND substr(entity_id, 1, 36) = ? ORDER BY id DESC LIMIT 1`).bind(COPY_TEMPLATE, id).first();

// What would go and why it may not: { to, text } or { stop: [status, message] }, read now.
async function plan(env, r, built) {
  const to = emailAddress((await env.DB.prepare("SELECT email FROM contacts WHERE id = ?").bind(r.contact_id).first())?.email);
  if (!to) return { stop: [409, "This contact has no valid email address. Hand the copy over by hand and record the handover."] };
  const held = c3Block(built.copy);
  if (held) return { stop: [409, held] };
  const text = copyEmailText(built.document);
  if (text.length > MAX_TEXT) return { stop: [413, "This copy is too long to send by email, and the app never cuts a copy. Hand it over by hand and record the handover."] };
  const stop = await emailStop(env);
  if (stop) return { stop: [409, stop] };
  if (await env.DB.prepare("SELECT 1 FROM email_suppressions WHERE address_hash = ?").bind(await sha256(to)).first())
    return { stop: [409, "This address is on the email suppression list, so the app does not write to it. Hand the copy over by hand and record the handover."] };
  const mail = await latest(env, r.id);
  if (mail && ACTIVE.includes(mail.status)) return { stop: [409, `This request already has an email (${mail.status}). Reload to see it.`] };
  return { to, text };
}

// For the request page (only with the switch on): whether the email method is available now, why not, and the last email.
export async function copyEmailInfo(env, r, build) {
  const mail = await latest(env, r.id), email = mail && { status: mail.status, approved_by: mail.approved_by, approved_at: mail.approved_at };
  let reason = null;
  if (r.state !== "open") reason = "This request is closed.";
  else if (!r.copy_hash) reason = "Review the copy first.";
  else {
    const built = await build();
    reason = built.sha256 !== r.copy_hash ? "The data changed after the review. Review the copy again." : (await plan(env, r, built)).stop?.[1] ?? null;
  }
  return { available: reason === null, reason, email };
}

// The reviewed, unchanged copy of an open request (checked by the caller), queued once: the same write checks the revision,
// the review and the contact's address, and another email still active, so two clicks make one.
export async function queueCopyEmail(env, r, built, admin, revision) {
  const p = await plan(env, r, built);
  if (p.stop) fail(...p.stop);
  const ts = now(), ref = crypto.randomUUID().replaceAll("-", ""), entity = `${r.id}:${r.copy_hash}`;
  const [u] = await env.DB.batch([
    env.DB.prepare(`UPDATE privacy_requests SET revision = revision + 1, updated_by = ?, updated_at = ?
      WHERE id = ? AND revision = ? AND state = 'open' AND copy_hash = ? AND contact_id = ?
        AND EXISTS (SELECT 1 FROM contacts c WHERE c.id = privacy_requests.contact_id AND lower(trim(c.email)) = ?)
        AND NOT EXISTS (SELECT 1 FROM outbound WHERE template = ? AND substr(entity_id, 1, 36) = privacy_requests.id
          AND status IN ('queued', 'sending', 'accepted', 'unknown'))`)
      .bind(admin, ts, r.id, revision, r.copy_hash, r.contact_id, p.to, COPY_TEMPLATE),
    env.DB.prepare(`INSERT INTO outbound (ref, dedupe_key, template, entity_id, version, recipient, recipient_hash, subject, text,
        status, approved_by, approved_at, created_at, updated_at)
      SELECT ?, ?, ?, ?, 1, ?, ?, ?, ?, 'queued', ?, ?, ?, ? WHERE changes() = 1 ON CONFLICT (dedupe_key) DO NOTHING`)
      .bind(ref, await sha256(`${COPY_TEMPLATE}\0${entity}\0${ref}`), COPY_TEMPLATE, entity, p.to, await sha256(p.to), SUBJECT, p.text,
        admin, ts, ts, ts),
  ]);
  if (!u.meta.changes) {
    const cur = await env.DB.prepare("SELECT state, revision FROM privacy_requests WHERE id = ?").bind(r.id).first();
    fail(409, cur.state === "closed" ? "This request is closed." : cur.revision !== revision
      ? "Someone else changed this request. Reload it before continuing." : "This request's copy, contact or email changed. Reload it before continuing.");
  }
}

// The clock's part, after the email pass (server/jobs.js), switched on or off, as ADM-10's: once migrations 0101 and 0120
// exist. Written back once per email and result: Gmail took it (accepted), refused it (failed) or it is not known (unknown;
// a later result is another row). The request is open or closed as the team left it, and its revision moves while it is
// open so a page loaded earlier reloads. A queued email the claim would no longer take, older than a day, or left when the
// switch was turned off, is taken out unsent so the team can queue again. Safety does not rest on this pass: the claim asks
// the same check itself. ponytail: 50 a pass.
export async function privacyCopyEmailPass(env) {
  try {
    const has = name => env.DB.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").bind(name).first();
    if (!(await has("privacy_requests")) || !(await has("privacy_request_deliveries"))) return;
    const { results } = await env.DB.prepare(`SELECT ref, status, entity_id, approved_by, ${COPY_CLAIMABLE} AS claimable,
        created_at <= ${COPY_QUEUE_LIMIT} AS expired FROM outbound WHERE template = ?
      AND (status = 'queued' OR (status IN ('accepted', 'unknown', 'failed') AND NOT EXISTS (SELECT 1 FROM privacy_request_deliveries d
        WHERE d.evidence_ref = outbound.ref AND d.result = outbound.status))) ORDER BY id LIMIT 50`).bind(COPY_TEMPLATE).all();
    for (const e of results) {
      try {
        const ts = now();
        if (e.status === "queued") {
          if (e.expired || !e.claimable || !copyEmailReady(env)) await env.DB.prepare("UPDATE outbound SET status = 'cancelled', updated_at = ? WHERE ref = ? AND status = 'queued'").bind(ts, e.ref).run();
          continue;
        }
        const id = e.entity_id.slice(0, 36), once = "NOT EXISTS (SELECT 1 FROM privacy_request_deliveries WHERE evidence_ref = ? AND result = ?)";
        await env.DB.batch([
          env.DB.prepare(`UPDATE privacy_requests SET revision = revision + 1, updated_by = ?, updated_at = ? WHERE id = ? AND state = 'open' AND ${once}`)
            .bind(e.approved_by, ts, id, e.ref, e.status),
          env.DB.prepare(`INSERT INTO privacy_request_deliveries (request_id, revision, method, copy_hash, evidence_ref, result, actor, at)
            SELECT id, revision, 'approved_email', ?, ?, ?, ?, ? FROM privacy_requests WHERE id = ? AND ${once}`)
            .bind(e.entity_id.slice(37), e.ref, e.status, e.approved_by, ts, id, e.ref, e.status),
        ]);
      } catch { console.error("Privacy copy email write-back failed"); } // never the person, the address or the text
    }
  } catch { console.error("Privacy copy email pass failed"); }
}
