// SAP-12: which searches the 90-day check covers, and whether its email (outbound row in scope) may be claimed now, in
// SQL. A leaf: server/email.js asks the claim in the claim itself and again just before the transport, and the panel
// reads the scope, so it imports nothing of theirs (server/ninety-days.js queues the email and opens the task).
import { activeSql, isActive } from "./applicants.js";

export const ninetyReady = env => env?.SAP12_NINETY_DAYS_READY === "1";
export const NINETY = "search_ninety_days";
export const NINETY_DAYS = 90;
// An active search (the app's own definition) in a stage where the client is still looking. One the team set to Paused
// or Lost, or that reached Agreed or Completed, is not asked; nor is one resolved, archived or awaiting review.
const LOOKING = ["new", "searching", "viewing", "offer"];
export const lookingSql = a => `${activeSql(a)} AND ${a}.stage IN (${LOOKING.map(s => `'${s}'`).join(", ")})`;
export const isLooking = a => isActive(a) && LOOKING.includes(a.stage);

// The search is still one the check covers, the email is its cycle's (a confirmation recorded meanwhile clears that
// date), the address is still its contact's, and it was queued less than a day ago, as AUT-25's welcome.
// "0" (none is claimed) while switched off. t: ms, for the tests.
export const NOTICE_HOURS = 24;
export function ninetyClaimSql(env, t = Date.now()) {
  if (!ninetyReady(env)) return "0";
  return `EXISTS (SELECT 1 FROM applicants a JOIN contacts c ON c.id = a.contact_id WHERE a.id = CAST(outbound.entity_id AS INTEGER)
    AND ${lookingSql("a")} AND a.ninety_notice_at = outbound.created_at AND lower(trim(c.email)) = outbound.recipient
    AND outbound.created_at > '${new Date(t - NOTICE_HOURS * 3600e3).toISOString()}')`;
}
