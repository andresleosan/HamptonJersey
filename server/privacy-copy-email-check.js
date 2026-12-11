// PRE-12 (PRE12_COPY_EMAIL_READY, with PRE12_REQUESTS_READY; no migration): whether the email that takes a privacy request's
// reviewed copy to its person (outbound template 'privacy_copy') may be claimed now, in SQL from its outbound row.
// server/email.js asks it in the claim itself and again just before the transport. A leaf, as statement-email-check.js is:
// server/email.js imports it, so it imports nothing of email.js's (server/privacy-copy-emails.js prepares, queues and
// settles them). The row's entity_id is "<request id>:<sha256 of the reviewed copy>", so the claim compares the hash that
// was approved with the one the request holds now; it cannot rebuild the copy, whose text was frozen when it was queued.
// It asks: queued with the approval of a member of the team, within a day; the request still open, an access or portability
// one with its identity checked and the same reviewed copy; the recipient still the linked contact's email. Suppression and
// a pause are the queue's own (server/email.js). It needs no marketing permission: its purpose is the request itself.
export const copyEmailReady = env => env?.PRE12_COPY_EMAIL_READY === "1" && env?.PRE12_REQUESTS_READY === "1";
export const COPY_TEMPLATE = "privacy_copy";
export const COPY_QUEUE_LIMIT = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-24 hours')";
export const COPY_CLAIMABLE = `EXISTS (SELECT 1 FROM privacy_requests p JOIN contacts c ON c.id = p.contact_id
  WHERE p.id = substr(outbound.entity_id, 1, 36) AND p.state = 'open' AND p.kind IN ('access', 'portability') AND p.identity_method IS NOT NULL
    AND p.copy_hash IS NOT NULL AND outbound.entity_id = p.id || ':' || p.copy_hash
    AND outbound.recipient = lower(trim(c.email)) AND outbound.created_at > ${COPY_QUEUE_LIMIT}
    AND EXISTS (SELECT 1 FROM admins WHERE email = outbound.approved_by))`;
// "0" (none is claimed) while switched off or before migration 0101.
export const copyEmailClaimSql = async env => copyEmailReady(env)
  && await env.DB.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'privacy_requests'").first() ? COPY_CLAIMABLE : "0";
