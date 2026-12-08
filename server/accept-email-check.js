// AGE-16: what server/email.js and the panel's routes need to know of the email of accepted homes: its switch, its
// template, the minutes an Accept can be undone, and whether one of its emails (outbound row in scope) may be claimed
// now, in SQL. server/email.js asks that in the claim itself and again just before the transport. A leaf: server/email.js
// loads it, so it loads nothing as it loads. The check is written from the matching's own rules, which live with the
// routes (server/accept-email.js), so it is imported when asked for.
export const acceptEmailReady = env => env?.AGE16_ACCEPT_EMAIL_READY === "1";
export const ACCEPT_EMAIL = "match_accepted";
// How long after the latest Accept the email may leave. The only place the minutes are set.
export const UNDO_MINUTES = 10;
// What the panel is told with its matches and its review queue while switched on, for the sentence beside Accept
// (admin/src/MatchCard.jsx approvalScope). Switched off, nothing.
export const acceptEmailNote = env => (acceptEmailReady(env) ? { accept_email_minutes: UNDO_MINUTES } : {});

// "0" (none is claimed) while switched off.
export const acceptEmailClaimSql = async env => (acceptEmailReady(env) ? (await import("./accept-email.js")).claimSql(env) : "0");
