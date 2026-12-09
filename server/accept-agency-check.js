// AGE-17 (decided 8-dic-2026; migration 0133): what server/email.js and the panel's routes need to know of the two things an
// Accept of a home that is not on the website now does, each behind its own switch, kept equal in both wrangler.toml:
// AGE17_AGENCY_ENQUIRY_READY (the availability enquiry goes to the agency by itself) and AGE17_CLIENT_LINK_EMAIL_READY (when
// the agency's answer says the home is still available, the client is emailed its private link). A leaf: server/email.js loads it, so it
// loads nothing as it loads; the claim's SQL is written with the matching's own rules (server/accept-agency.js), imported when asked for.
import { UNDO_MINUTES } from "./accept-email-check.js";

export const agencyEnquiryReady = env => env?.AGE17_AGENCY_ENQUIRY_READY === "1";
export const clientLinkReady = env => env?.AGE17_CLIENT_LINK_EMAIL_READY === "1";
export const LINK_EMAIL = "match_presentation";
// Luis, 9-dic-2026: a confirmation that the home is available counts for 14 days. Older, the agency is asked again before the
// client is written to. FRESH_SQL over listings l (the same scope as IN_FORCE: the whole property or the operation it offers).
export const FRESH_DAYS = 14;
export const freshAvailable = c => c?.status === "available" && Date.parse(c.confirmed_at) >= Date.now() - FRESH_DAYS * 864e5;
export const FRESH_SQL = `(SELECT MAX(f.confirmed_at) FROM availability_confirmations f WHERE f.listing_id = l.id
  AND (f.operation IS NULL OR f.operation = l.operation)) >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${FRESH_DAYS} days')`;
// What the panel is told with its matches and its review queue, for the sentence beside Accept: which of the two now
// follows an Accept. Switched off, nothing.
export const acceptAgencyNote = env => (agencyEnquiryReady(env) || clientLinkReady(env)
  ? { accept_agency: { enquiry: agencyEnquiryReady(env), link: clientLinkReady(env), minutes: UNDO_MINUTES } } : {});

// "0" (none is claimed) while switched off.
export const linkEmailClaimSql = async env => (clientLinkReady(env) ? (await import("./accept-agency.js")).claimSql(env) : "0");
