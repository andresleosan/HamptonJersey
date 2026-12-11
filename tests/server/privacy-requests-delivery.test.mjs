import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeEnv, call, adminCookie } from './helpers.mjs';
import { configure } from './email-helpers.mjs';
import { sha256 } from '../../server/http.js';
import { claimForHermes, settleForHermes } from '../../server/email.js';
import { privacyCopyEmailPass, c3Block } from '../../server/privacy-copy-emails.js';

// PRE-12 (spec 2026-11-08, «POST sufijo /delivery»): a team member records that the reviewed copy was handed over outside
// the app (manual_handoff). Nothing is sent and the request stays open. Synthetic people only.
const T = '2026-11-10T09:00:00.000Z';
const BASE = '/admin/privacy-requests';
const EVIDENCE = 'Posted recorded delivery, receipt RD-SYNTH-0001';
const on = (schema = {}) => ({ ...makeEnv(schema), PRE12_REQUESTS_READY: '1' });

let n = 0;
function person(env) {
  const db = env.DB.raw, k = String(++n).padStart(2, '0');
  const id = Number(db.prepare(`INSERT INTO contacts (name,email,phone,last_activity_at,created_at,updated_at)
    VALUES ('Synthetic Person',?,?,?,?,?)`).run(`pre12-handover-${k}@example.test`, `+4477009001${k}`, T, T, T).lastInsertRowid);
  const applicant = Number(db.prepare(`INSERT INTO applicants (contact_id,operation,source,search_state,requirements,created_at,updated_at)
    VALUES (?,'buy','phone','active','Near a school',?,?)`).run(id, T, T).lastInsertRowid);
  return { id, applicant };
}
// An access request with its contact linked, the identity checked and, unless reviewed is false, the copy reviewed.
async function ready(env, cookie, { kind = 'access', reviewed = true } = {}) {
  const p = person(env);
  const made = await call(env, 'POST', BASE, { cookie, body: { id: randomUUID(), kind, received_on: '2026-11-12',
    received_via: 'email', reference: 'Email to the office' } });
  const id = made.data.request.id;
  let r = await call(env, 'POST', `${BASE}/${id}/contact`, { cookie, body: { revision: 1, contact_id: p.id } });
  r = await call(env, 'POST', `${BASE}/${id}/identity`, { cookie, body: { revision: r.data.request.revision, method: 'photo_id' } });
  assert.equal(r.status, 200, r.text);
  if (reviewed) {
    const { sha256 } = (await call(env, 'GET', `${BASE}/${id}/copy`, { cookie })).data;
    r = await call(env, 'POST', `${BASE}/${id}/copy-review`, { cookie, body: { revision: r.data.request.revision, sha256 } });
    assert.equal(r.status, 200, r.text);
  }
  return { p, request: r.data.request };
}
const deliver = (env, cookie, request, over = {}) => call(env, 'POST', `${BASE}/${request.id}/delivery`, { cookie,
  body: { revision: request.revision, method: 'manual_handoff', result: 'accepted', evidence_ref: EVIDENCE, ...over } });
const rows = env => env.DB.raw.prepare('SELECT * FROM privacy_request_deliveries ORDER BY id').all();
const row = (env, id) => env.DB.raw.prepare('SELECT * FROM privacy_requests WHERE id=?').get(id);

test('a handover is recorded with its evidence and result; nothing is sent and the request stays open', async () => {
  const env = on(), cookie = await adminCookie(), { request } = await ready(env, cookie);
  const r = await deliver(env, cookie, request, { evidence_ref: `  ${EVIDENCE}  `, result: 'unknown',
    actor: 'someone@else.test' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.data.request.state, 'open', 'a handover never closes the request');
  assert.equal(r.data.request.result, null);
  assert.equal(r.data.request.revision, request.revision + 1);
  const [d] = rows(env);
  assert.deepEqual({ ...d, id: undefined, at: undefined }, { id: undefined, request_id: request.id, revision: request.revision + 1,
    method: 'manual_handoff', copy_hash: request.copy_review.sha256, evidence_ref: EVIDENCE, result: 'unknown',
    actor: 'admin@example.test', at: undefined });
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM outbound').get().n, 0, 'nothing queued to send');
  // The request page lists it, with the copy it was for.
  const detail = await call(env, 'GET', `${BASE}/${request.id}`, { cookie });
  assert.deepEqual(detail.data.deliveries.map(x => [x.method, x.result, x.evidence_ref, x.actor, x.copy_hash]),
    [['manual_handoff', 'unknown', EVIDENCE, 'admin@example.test', request.copy_review.sha256]]);
  // A second record (for example once the person confirms receipt) is added, never replacing the first.
  const again = await deliver(env, cookie, r.data.request, { result: 'accepted', evidence_ref: 'Person confirmed by phone' });
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(rows(env).map(x => x.result), ['unknown', 'accepted']);
  assert.equal(again.data.request.state, 'open');
  assert.throws(() => env.DB.raw.prepare("UPDATE privacy_request_deliveries SET result='accepted'").run(), /append-only/);
});

test('missing or invalid fields are refused with the field, and nothing is written', async () => {
  const env = on(), cookie = await adminCookie(), { request } = await ready(env, cookie);
  for (const [over, field] of [[{ evidence_ref: undefined }, 'evidence_ref'], [{ evidence_ref: '   ' }, 'evidence_ref'],
    [{ evidence_ref: 'x'.repeat(201) }, 'evidence_ref'], [{ result: 'delivered' }, 'result'], [{ result: undefined }, 'result'],
    [{ method: 'approved_email' }, 'method'], [{ method: undefined }, 'method']]) {
    const r = await deliver(env, cookie, request, over);
    assert.equal(r.status, 400, JSON.stringify(over));
    assert.ok(r.data.fields?.[field], `${field}: ${r.text}`);
  }
  assert.equal((await deliver(env, cookie, request, { revision: undefined })).status, 400);
  assert.equal(rows(env).length, 0);
});

test('a stale revision is refused with 409 and writes nothing', async () => {
  const env = on(), cookie = await adminCookie(), { request } = await ready(env, cookie);
  const r = await deliver(env, cookie, request, { revision: request.revision - 1 });
  assert.equal(r.status, 409);
  assert.match(r.data.error, /Someone else changed this request/);
  assert.equal(rows(env).length, 0);
  assert.equal(env.DB.raw.prepare('SELECT revision FROM privacy_requests WHERE id=?').get(request.id).revision, request.revision);
});

test('refused without a reviewed copy, with a copy whose data changed, for a kind with no copy, and once closed', async () => {
  const env = on(), cookie = await adminCookie();
  const unreviewed = (await ready(env, cookie, { reviewed: false })).request;
  const none = await deliver(env, cookie, unreviewed);
  assert.equal(none.status, 409, none.text);
  assert.match(none.data.error, /Review the copy/);

  const { p, request } = await ready(env, cookie);
  env.DB.raw.prepare("UPDATE applicants SET requirements='Near the sea' WHERE id=?").run(p.applicant);
  const stale = await deliver(env, cookie, request);
  assert.equal(stale.status, 409, stale.text);
  assert.match(stale.data.error, /data changed after the review/);

  const erasure = (await ready(env, cookie, { kind: 'erasure', reviewed: false })).request;
  assert.equal((await deliver(env, cookie, erasure)).status, 400);

  const fresh = (await ready(env, cookie)).request;
  const closed = await call(env, 'POST', `${BASE}/${fresh.id}/close`, { cookie, body: { revision: fresh.revision, result: 'withdrawn' } });
  assert.equal(closed.status, 200, closed.text);
  const late = await deliver(env, cookie, closed.data.request);
  assert.equal(late.status, 409);
  assert.match(late.data.error, /closed/);
  assert.equal(rows(env).length, 0);
});

test('a review cleared meanwhile refuses the record in the same write', async () => {
  const env = on(), cookie = await adminCookie(), { request } = await ready(env, cookie);
  // A viewing decision clears the review without moving the revision (server/privacy-requests.js decideViewing).
  env.DB.raw.prepare('UPDATE privacy_requests SET copy_hash=NULL, copy_reviewed_by=NULL, copy_reviewed_at=NULL WHERE id=?').run(request.id);
  const r = await deliver(env, cookie, request);
  assert.equal(r.status, 409);
  assert.equal(rows(env).length, 0);
});

test('the evidence stays out of the audit, the events and the logs; the audit keeps ids and actions', async () => {
  const env = on(), cookie = await adminCookie(), { request } = await ready(env, cookie);
  const logged = [], keep = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(keep)) console[k] = (...a) => { logged.push(a.map(String).join(' ')); };
  let r;
  try { r = await deliver(env, cookie, request); } finally { Object.assign(console, keep); }
  assert.equal(r.status, 200, r.text);
  const audit = env.DB.raw.prepare('SELECT * FROM privacy_request_audit WHERE request_id=? ORDER BY id').all(request.id);
  const events = env.DB.raw.prepare('SELECT * FROM events').all();
  for (const where of [JSON.stringify(audit), JSON.stringify(events), logged.join('\n')])
    for (const secret of ['RD-SYNTH', 'Posted recorded', 'pre12-handover', 'Synthetic']) assert.equal(where.includes(secret), false, secret);
  const detail = await call(env, 'GET', `${BASE}/${request.id}`, { cookie });
  assert.equal(JSON.stringify(detail.data.audit).includes('RD-SYNTH'), false);
});

test('only signed-in team members, from this site', async () => {
  const env = on(), cookie = await adminCookie(), { request } = await ready(env, cookie);
  assert.equal((await deliver(env, undefined, request)).status, 401);
  assert.equal((await deliver(env, await adminCookie('outsider@example.test'), request)).status, 401);
  assert.equal((await call(env, 'POST', `${BASE}/${request.id}/delivery`, { cookie, origin: 'https://evil.test',
    body: { revision: request.revision, method: 'manual_handoff', result: 'accepted', evidence_ref: EVIDENCE } })).status, 403);
  assert.equal(rows(env).length, 0);
});

test('switched off, the route does not answer', async () => {
  const env = on(), cookie = await adminCookie(), { request } = await ready(env, cookie);
  env.PRE12_REQUESTS_READY = '0';
  assert.equal((await deliver(env, cookie, request)).status, 404);
  assert.equal(rows(env).length, 0);
});

test('without migration 0120 the route is 404 and the request page lists no handovers', async () => {
  const env = on({ skip: [120] }), cookie = await adminCookie(), { request } = await ready(env, cookie);
  const r = await deliver(env, cookie, request);
  assert.equal(r.status, 404, r.text);
  const detail = await call(env, 'GET', `${BASE}/${request.id}`, { cookie });
  assert.equal(detail.status, 200);
  assert.equal('deliveries' in detail.data, false);
  assert.equal(env.DB.raw.prepare('SELECT revision FROM privacy_requests WHERE id=?').get(request.id).revision, request.revision);
});

// PRE-12 (PRE12_COPY_EMAIL_READY): the reviewed copy goes to the contact's current email through the app's approved queue
// (outbound, template privacy_copy) that Hermes's carrier sends from Hampton's Gmail; the clock writes back what happened.
const SWITCH = 'PRE12_COPY_EMAIL_READY';
// copyEmail: this task's switch. The carrier (AUT-17) is seen just now, with the clock running for it, as in ADM-10's tests.
function mailing({ copyEmail = true, ...over } = {}) {
  const env = Object.assign(on(), { HERMES_MAIL_READY: '1', ...(copyEmail && { [SWITCH]: '1' }), ...over });
  configure(env, { summary: false, recipients: [] });
  const at = new Date().toISOString();
  env.DB.raw.prepare("INSERT INTO app_settings VALUES ('email_worker', ?, ?, 'system')").run(JSON.stringify({ at, ready: false, hermes: true }), at);
  env.DB.raw.prepare("INSERT INTO app_settings VALUES ('hermes_mail_seen', ?, ?, 'hermes')").run(JSON.stringify({ at }), at);
  return env;
}
// The copy read and marked reviewed again (its data may have changed since).
async function review(env, cookie, request) {
  const { sha256: hash } = (await call(env, 'GET', `${BASE}/${request.id}/copy`, { cookie })).data;
  const r = await call(env, 'POST', `${BASE}/${request.id}/copy-review`, { cookie, body: { revision: request.revision, sha256: hash } });
  assert.equal(r.status, 200, r.text);
  return r.data.request;
}
const emails = env => env.DB.raw.prepare("SELECT * FROM outbound WHERE template = 'privacy_copy' ORDER BY id").all();
const sendCopy = (env, cookie, request, over = {}) => deliver(env, cookie, request, { method: 'approved_email', result: undefined,
  evidence_ref: undefined, ...over });
const contactEmail = (env, p) => env.DB.raw.prepare('SELECT email FROM contacts WHERE id=?').get(p.id).email;
// The carrier takes the one claimable email and says what became of it.
async function carrier(env, outcome = 'sent') {
  const c = await claimForHermes(env, '0');
  if (c) await settleForHermes(env, c.ref, c.token, outcome, outcome === 'sent' ? 'msg-1' : undefined);
  return c;
}

test('the email switch: off, the method is refused as before and nothing is queued, claimed or listed', async () => {
  {
    const env = mailing({ copyEmail: false });
    const cookie = await adminCookie(), { request } = await ready(env, cookie);
    const r = await sendCopy(env, cookie, request);
    assert.equal(r.status, 400, r.text);
    assert.ok(r.data.fields?.method);
    const detail = await call(env, 'GET', `${BASE}/${request.id}`, { cookie });
    assert.equal('copy_email' in detail.data, false);
    await privacyCopyEmailPass(env);
    assert.equal(emails(env).length, 0);
  }
  // Queued while on, then switched off: never claimed.
  const env = mailing(), cookie = await adminCookie(), { request } = await ready(env, cookie);
  assert.equal((await sendCopy(env, cookie, request)).status, 200);
  env[SWITCH] = '0';
  assert.equal(await carrier(env), null);
  assert.equal(emails(env)[0].status, 'queued');
  // Without the register's own switch the route is not mounted at all.
  env[SWITCH] = '1'; env.PRE12_REQUESTS_READY = '0';
  assert.equal((await sendCopy(env, cookie, request)).status, 404);
});

test("both wrangler files carry the switch, equal: on since Luis's decision of 11-dic-2026 (off in code by default)", () => {
  for (const f of ['wrangler.toml', 'jobs/wrangler.toml'])
    assert.match(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), /^PRE12_COPY_EMAIL_READY = "1"$/m, f);
});

test('the request page says whether the email method is available, and why not', async () => {
  const env = mailing(), cookie = await adminCookie();
  const { request, p } = await ready(env, cookie);
  let d = (await call(env, 'GET', `${BASE}/${request.id}`, { cookie })).data;
  assert.deepEqual(d.copy_email, { available: true, reason: null, email: null });
  assert.deepEqual(Object.keys(d.request), Object.keys(request), 'the request itself is unchanged');
  assert.equal(JSON.stringify(d).includes(contactEmail(env, p)), false, 'the address is not sent to the panel');
  // A contact who changed since the review needs the copy reviewed again; one with no address cannot be emailed.
  env.DB.raw.prepare("UPDATE contacts SET email=NULL WHERE id=?").run(p.id);
  d = (await call(env, 'GET', `${BASE}/${request.id}`, { cookie })).data;
  assert.match(d.copy_email.reason, /data changed/);
  await review(env, cookie, request);
  d = (await call(env, 'GET', `${BASE}/${request.id}`, { cookie })).data;
  assert.equal(d.copy_email.available, false);
  assert.match(d.copy_email.reason, /no valid email/);
  const unreviewed = (await ready(env, cookie, { reviewed: false })).request;
  d = (await call(env, 'GET', `${BASE}/${unreviewed.id}`, { cookie })).data;
  assert.deepEqual([d.copy_email.available, d.copy_email.email], [false, null]);
  const erasure = (await ready(env, cookie, { kind: 'erasure', reviewed: false })).request;
  assert.equal('copy_email' in (await call(env, 'GET', `${BASE}/${erasure.id}`, { cookie })).data, false);
});

test('queues exactly one email to the contact\'s current address, with the reviewed copy as its text', async () => {
  const env = mailing(), cookie = await adminCookie(), { p, request } = await ready(env, cookie);
  const r = await sendCopy(env, cookie, request, { to: 'someone@else.test', recipient: 'someone@else.test', actor: 'someone@else.test',
    approved_by: 'someone@else.test' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.data.request.state, 'open');
  assert.equal(r.data.request.revision, request.revision + 1);
  const [m, ...rest] = emails(env);
  assert.equal(rest.length, 0);
  assert.deepEqual({ status: m.status, recipient: m.recipient, approved_by: m.approved_by, subject: m.subject },
    { status: 'queued', recipient: contactEmail(env, p), approved_by: 'admin@example.test', subject: 'Your personal data copy' });
  assert.equal(m.entity_id, `${request.id}:${request.copy_review.sha256}`);
  const copy = (await call(env, 'GET', `${BASE}/${request.id}/copy/download?format=json`, { cookie })).text;
  assert.ok(m.text.includes(copy), 'the reviewed copy, whole');
  assert.ok(m.text.length < 50000);
  assert.equal(m.text.includes('someone@else.test'), false);
  // Nothing is a delivery until the result is known (the table is append-only).
  assert.equal(rows(env).length, 0);
  // The page shows the email and no longer offers another.
  const d = (await call(env, 'GET', `${BASE}/${request.id}`, { cookie })).data;
  assert.equal(d.copy_email.available, false);
  assert.deepEqual(d.copy_email.email, { status: 'queued', approved_by: 'admin@example.test', approved_at: m.approved_at });
  assert.equal(JSON.stringify(d).includes(contactEmail(env, p)), false);
});

test('refused (409) without a reviewed, unchanged copy, once closed, on a stale revision, or while another email is active', async () => {
  const env = mailing(), cookie = await adminCookie();
  const unreviewed = (await ready(env, cookie, { reviewed: false })).request;
  assert.match((await sendCopy(env, cookie, unreviewed)).data.error, /Review the copy/);
  const { p, request } = await ready(env, cookie);
  env.DB.raw.prepare("UPDATE applicants SET requirements='Near the sea' WHERE id=?").run(p.applicant);
  const stale = await sendCopy(env, cookie, request);
  assert.equal(stale.status, 409);
  assert.match(stale.data.error, /data changed after the review/);
  const erasure = (await ready(env, cookie, { kind: 'erasure', reviewed: false })).request;
  assert.equal((await sendCopy(env, cookie, erasure)).status, 400);
  const fresh = (await ready(env, cookie)).request;
  assert.equal((await sendCopy(env, cookie, { ...fresh, revision: fresh.revision - 1 })).status, 409);
  const closed = await call(env, 'POST', `${BASE}/${fresh.id}/close`, { cookie, body: { revision: fresh.revision, result: 'withdrawn' } });
  assert.match((await sendCopy(env, cookie, closed.data.request)).data.error, /closed/);
  assert.equal(emails(env).length, 0);
  assert.equal(env.DB.raw.prepare('SELECT revision FROM privacy_requests WHERE id=?').get(fresh.id).revision, closed.data.request.revision);
  // A second click or a second person finds the first email: one email per request while it is queued, sending, accepted or unknown.
  const one = (await ready(env, cookie)).request;
  const first = await sendCopy(env, cookie, one);
  assert.equal(first.status, 200);
  for (const revision of [one.revision, first.data.request.revision]) {
    const again = await sendCopy(env, cookie, { ...one, revision });
    assert.equal(again.status, 409);
  }
  assert.equal(emails(env).filter(e => e.entity_id.startsWith(one.id)).length, 1);
  assert.equal(env.DB.raw.prepare('SELECT revision FROM privacy_requests WHERE id=?').get(one.id).revision, first.data.request.revision);
});

test('refused when the contact has no usable address, the address is suppressed, email is paused or off', async () => {
  const env = mailing(), cookie = await adminCookie();
  const a = await ready(env, cookie, { reviewed: false });
  env.DB.raw.prepare("UPDATE contacts SET email=NULL WHERE id=?").run(a.p.id);
  assert.match((await sendCopy(env, cookie, await review(env, cookie, a.request))).data.error, /no valid email/);
  const b = await ready(env, cookie);
  env.DB.raw.prepare("INSERT INTO email_suppressions VALUES (?, ?, 'provider')").run(await sha256(contactEmail(env, b.p)), T);
  assert.match((await sendCopy(env, cookie, b.request)).data.error, /suppression/);
  const c = await ready(env, cookie);
  env.DB.raw.prepare("INSERT INTO app_settings VALUES ('outbound', ?, ?, 'x')").run(JSON.stringify({ paused: true }), T);
  assert.match((await sendCopy(env, cookie, c.request)).data.error, /paused/);
  env.DB.raw.prepare("DELETE FROM app_settings WHERE key='outbound'").run();
  configure(env, { enabled: false });
  assert.match((await sendCopy(env, cookie, c.request)).data.error, /switched off/);
  assert.equal(emails(env).length, 0);
});

test('a copy over the email size is refused with 413 and never cut; the copy stays for a handover by hand', async () => {
  const env = mailing(), cookie = await adminCookie();
  const { p, request } = await ready(env, cookie, { reviewed: false });
  env.DB.raw.prepare('UPDATE applicants SET requirements=? WHERE id=?').run('Near a school. '.repeat(4000), p.applicant);
  const { sha256: hash } = (await call(env, 'GET', `${BASE}/${request.id}/copy`, { cookie })).data;
  const rev = await call(env, 'POST', `${BASE}/${request.id}/copy-review`, { cookie, body: { revision: request.revision, sha256: hash } });
  assert.equal(rev.status, 200, rev.text);
  const r = await sendCopy(env, cookie, rev.data.request);
  assert.equal(r.status, 413, r.text);
  assert.match(r.data.error, /by hand/);
  assert.equal(emails(env).length, 0);
  assert.equal(env.DB.raw.prepare('SELECT revision FROM privacy_requests WHERE id=?').get(request.id).revision, rev.data.request.revision);
  assert.equal((await call(env, 'GET', `${BASE}/${request.id}`, { cookie })).data.copy_email.available, false);
  // The manual handover of that same copy is still recorded as before.
  assert.equal((await deliver(env, cookie, rev.data.request)).status, 200);
});

test('C3 never goes by email: bank details in the text, or a section outside the allowed list, send it to a handover by hand', async () => {
  const env = mailing(), cookie = await adminCookie();
  const { p, request } = await ready(env, cookie, { reviewed: false });
  env.DB.raw.prepare('UPDATE applicants SET requirements=? WHERE id=?').run('Sort code 12-34-56, account 12345678', p.applicant);
  const { sha256: hash } = (await call(env, 'GET', `${BASE}/${request.id}/copy`, { cookie })).data;
  const rev = await call(env, 'POST', `${BASE}/${request.id}/copy-review`, { cookie, body: { revision: request.revision, sha256: hash } });
  const r = await sendCopy(env, cookie, rev.data.request);
  assert.equal(r.status, 409, r.text);
  assert.match(r.data.error, /bank details/);
  assert.equal(emails(env).length, 0);
  const copy = { schema_version: 1, controller: 'x', request_id: 'a1b2c3d4', contact: {}, searches: [], offers: [], matches: [],
    marketing_preferences: [], not_included: [] };
  assert.equal(c3Block(copy), null, 'the 8-digit request id of a copy is not bank details');
  assert.equal(c3Block({ ...copy, request_id: '12345678-aaaa-bbbb-cccc-dddddddddddd' }), null);
  assert.match(c3Block({ ...copy, income: [{ employer: 'x' }] }), /income/, 'a section nobody classified is held back');
  assert.match(c3Block({ ...copy, searches: [{ requirements: 'IBAN GB82 WEST 1234 5698 7654 32' }] }), /bank details/);
  assert.equal(c3Block({ ...copy, offers: [{ amount: 12345678 }] }), null, 'an amount is a number, not an account');
});

test('the claim: the carrier gets the copy for the contact\'s address, once, with no marketing permission needed', async () => {
  const env = mailing({ PRE10_PURPOSE_READY: '1' }), cookie = await adminCookie(), { p, request } = await ready(env, cookie);
  assert.equal((await sendCopy(env, cookie, request)).status, 200);
  const c = await carrier(env);
  assert.equal(c.to, contactEmail(env, p));
  assert.match(c.subject, /^Your personal data copy \[HE-OUT-[a-f0-9]{32}\]$/);
  assert.ok(c.text.includes('"schema_version": 1'));
  assert.equal(emails(env)[0].status, 'accepted');
  assert.equal(await carrier(env), null, 'sent once');
});

test('the claim refuses when the request closed, the copy was reviewed again, the address changed or is suppressed, or sending is paused', async () => {
  const cookie = await adminCookie();
  const cases = {
    closed: (env, p, r) => env.DB.raw.prepare("UPDATE privacy_requests SET state='closed', result='withdrawn', closed_by='admin@example.test', closed_at='2026-11-11T00:00:00.000Z' WHERE id=?").run(r.id),
    'reviewed again': (env, p, r) => env.DB.raw.prepare("UPDATE privacy_requests SET copy_hash=? WHERE id=?").run('f'.repeat(64), r.id),
    'review cleared': (env, p, r) => env.DB.raw.prepare('UPDATE privacy_requests SET copy_hash=NULL WHERE id=?').run(r.id),
    'contact relinked': (env, p, r) => env.DB.raw.prepare('UPDATE privacy_requests SET contact_id=NULL WHERE id=?').run(r.id),
    'address changed': (env, p) => env.DB.raw.prepare("UPDATE contacts SET email='new-address@example.test' WHERE id=?").run(p.id),
    suppressed: async (env, p) => env.DB.raw.prepare("INSERT INTO email_suppressions VALUES (?, ?, 'provider')").run(await sha256(contactEmail(env, p)), T),
    paused: env => env.DB.raw.prepare("INSERT INTO app_settings VALUES ('outbound', ?, ?, 'x')").run(JSON.stringify({ paused: true }), T),
    'not approved by a member of the team': env => env.DB.raw.prepare("UPDATE outbound SET approved_by='gone@example.test'").run(),
    'queued over a day ago': env => env.DB.raw.prepare("UPDATE outbound SET created_at='2020-01-01T00:00:00.000Z'").run(),
  };
  for (const [label, change] of Object.entries(cases)) {
    const env = mailing(), { p, request } = await ready(env, cookie);
    assert.equal((await sendCopy(env, cookie, request)).status, 200, label);
    await change(env, p, request);
    assert.equal(await carrier(env), null, label);
    assert.equal(emails(env)[0].status, 'queued', label);
  }
});

test('the clock records an accepted email as a delivery with the email\'s reference only, and the request stays open', async () => {
  const env = mailing(), cookie = await adminCookie(), { p, request } = await ready(env, cookie);
  const queued = await sendCopy(env, cookie, request);
  await privacyCopyEmailPass(env);
  assert.equal(rows(env).length, 0, 'queued is not a result');
  const c = await carrier(env);
  await privacyCopyEmailPass(env);
  await privacyCopyEmailPass(env);
  const [d, ...more] = rows(env);
  assert.equal(more.length, 0, 'recorded once');
  assert.deepEqual({ ...d, id: undefined, at: undefined }, { id: undefined, request_id: request.id, revision: queued.data.request.revision + 1,
    method: 'approved_email', copy_hash: request.copy_review.sha256, evidence_ref: c.ref, result: 'accepted', actor: 'admin@example.test',
    at: undefined });
  assert.equal(JSON.stringify(d).includes(contactEmail(env, p)), false);
  const after = row(env, request.id);
  assert.deepEqual([after.state, after.result, after.revision], ['open', null, d.revision]);
  const detail = (await call(env, 'GET', `${BASE}/${request.id}`, { cookie })).data;
  assert.deepEqual(detail.deliveries.map(x => [x.method, x.result]), [['approved_email', 'accepted']]);
  assert.deepEqual(detail.copy_email.email.status, 'accepted');
  // A request closed meanwhile still gets the record of the email that left.
  const env2 = mailing(), r2 = (await ready(env2, cookie)).request;
  await sendCopy(env2, cookie, r2);
  await carrier(env2);
  env2.DB.raw.prepare("UPDATE privacy_requests SET state='closed', result='withdrawn', closed_by='admin@example.test', closed_at='2026-11-11T00:00:00.000Z' WHERE id=?").run(r2.id);
  await privacyCopyEmailPass(env2);
  assert.deepEqual(rows(env2).map(x => [x.method, x.result]), [['approved_email', 'accepted']]);
});

test('an unknown result is recorded and never sent again; a refused one lets the team try again', async () => {
  const env = mailing(), cookie = await adminCookie(), { request } = await ready(env, cookie);
  const q = await sendCopy(env, cookie, request);
  await carrier(env, 'unknown');
  await privacyCopyEmailPass(env);
  assert.deepEqual(rows(env).map(x => [x.method, x.result]), [['approved_email', 'unknown']]);
  assert.equal(await carrier(env), null, 'the carrier is not given it again');
  assert.equal(emails(env)[0].status, 'unknown');
  const cur = row(env, request.id).revision;
  assert.notEqual(cur, q.data.request.revision);
  const again = await sendCopy(env, cookie, { ...request, revision: cur });
  assert.equal(again.status, 409, 'an unknown email blocks another one');
  assert.match(again.data.error, /unknown/);
  // Gmail's late word: the same email later reported sent is a new appended row, not a replacement.
  env.DB.raw.prepare("UPDATE outbound SET status='accepted' WHERE template='privacy_copy'").run();
  await privacyCopyEmailPass(env);
  await privacyCopyEmailPass(env);
  assert.deepEqual(rows(env).map(x => x.result), ['unknown', 'accepted']);
  // Refused by Gmail: recorded as failed; another email may then be queued.
  const env2 = mailing(), r2 = (await ready(env2, cookie)).request;
  await sendCopy(env2, cookie, r2);
  await carrier(env2, 'failed');
  await privacyCopyEmailPass(env2);
  assert.deepEqual(rows(env2).map(x => x.result), ['failed']);
  const retry = await sendCopy(env2, cookie, { ...r2, revision: row(env2, r2.id).revision });
  assert.equal(retry.status, 200, retry.text);
  assert.equal(emails(env2).length, 2);
});

test('a queued email the claim would no longer take is taken out by the clock, so the team can queue again', async () => {
  const env = mailing(), cookie = await adminCookie(), { p, request } = await ready(env, cookie);
  await sendCopy(env, cookie, request);
  env.DB.raw.prepare("UPDATE contacts SET email='new-address@example.test' WHERE id=?").run(p.id);
  await privacyCopyEmailPass(env);
  assert.equal(emails(env)[0].status, 'cancelled');
  assert.equal(rows(env).length, 0, 'nothing left, so nothing is recorded');
  // The copy holds the address, so it is reviewed again before another email is queued, to the new address.
  const stale = await sendCopy(env, cookie, { ...request, revision: row(env, request.id).revision });
  assert.match(stale.data.error, /data changed/);
  const again = await sendCopy(env, cookie, await review(env, cookie, { ...request, revision: row(env, request.id).revision }));
  assert.equal(again.status, 200, again.text);
  assert.equal(emails(env)[1].recipient, 'new-address@example.test');
});

test('switched off after use: a queued email is taken back unsent, and a result Gmail already gave is still recorded', async () => {
  const cookie = await adminCookie();
  const env = mailing(), { request } = await ready(env, cookie);
  assert.equal((await sendCopy(env, cookie, request)).status, 200);
  env[SWITCH] = '0';
  await privacyCopyEmailPass(env);
  assert.equal(emails(env)[0].status, 'cancelled');
  assert.deepEqual(rows(env), []);
  const env2 = mailing(), r2 = (await ready(env2, cookie)).request;
  await sendCopy(env2, cookie, r2);
  await carrier(env2);
  env2[SWITCH] = '0';
  await privacyCopyEmailPass(env2);
  assert.deepEqual(rows(env2).map(x => [x.method, x.result]), [['approved_email', 'accepted']]);
});
