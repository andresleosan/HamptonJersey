import { CHECK_LABEL } from "./candidate-state.js";

// BUS-25: what the checks a match already has add up to, and one line of why. Worked out here by rule: no model reads
// a client's requirements and nothing leaves the panel. The two tests below are requirementsSummary's own
// (server/requirements.js), so the counts and the line always agree with the summary the match was given.
const failsMust = c => c.result === "fails" && (c.priority === "must" || c.key === "pets");
const heldBack = c => c.confirmation_required || c.priority === "unknown"
  || ((c.priority === "must" || c.key === "pets" || c.key === "housing") && c.result === "unknown");
const said = (text, checks) => `${text}${checks.length ? `: ${checks.map(c => CHECK_LABEL[c.key] ?? c.key).join(", ")}` : ""}.`;

// { checks, requirements_status } of a match card => { meets, confirm, fails, line }. Every check is counted once. Met
// and failed are answers that can be weighed; the rest is to confirm: what the property does not say, and an answer to
// a requirement whose importance nobody has given. So an unknown must-have is never met.
export function matchReasons({ checks = [], requirements_status }) {
  const fails = checks.filter(c => failsMust(c) || (c.result === "fails" && !heldBack(c)));
  const meets = checks.filter(c => c.result === "meets" && !heldBack(c));
  const missed = checks.filter(c => c.result === "fails" && c.priority === "preferred");
  const held = checks.filter(c => heldBack(c) && !failsMust(c));
  const line = requirements_status === "alternative" ? said("Must-have not met", checks.filter(failsMust))
    : requirements_status === "excluded" ? said("Outside the search criteria", checks.filter(c => c.result === "fails"))
    : [requirements_status === "meets" ? "Meets the stated must-haves." : held.length ? said("To confirm", held) : "Requirements to confirm.",
      missed.length && said("Preference not met", missed)].filter(Boolean).join(" ");
  return { meets: meets.length, confirm: checks.length - meets.length - fails.length, fails: fails.length, line };
}
