// BUS-25: the three counts of a match and its line of why, by rule alone. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchReasons } from "../../server/match-reasons.js";
import { evaluate } from "../../server/matching.js";
import { extractFeatures } from "../../server/listing-features.js";

const check = (key, result, priority, more = {}) => ({ key, result, evidence: null, ...(priority && { priority }), ...more });
const why = (requirements_status, checks) => matchReasons({ requirements_status, checks });

test("a match that meets its must-haves says so, and names a preference it misses", () => {
  assert.deepEqual(why("meets", [check("budget", "meets", "must"), check("bedrooms", "meets", "must"), check("housing", "meets")]),
    { meets: 3, confirm: 0, fails: 0, line: "Meets the stated must-haves." });
  assert.deepEqual(why("meets", [check("budget", "meets", "must"), check("furnished", "fails", "preferred"), check("type", "fails", "preferred")]),
    { meets: 1, confirm: 0, fails: 2, line: "Meets the stated must-haves. Preference not met: Furnished, Type." });
  // A preference the property does not answer is to confirm, and holds nothing back.
  assert.deepEqual(why("meets", [check("budget", "meets", "must"), check("garden", "unknown", "preferred")]),
    { meets: 1, confirm: 1, fails: 0, line: "Meets the stated must-haves." });
});

test("an unknown must-have reads as to confirm, never as met", () => {
  assert.deepEqual(why("pending", [check("budget", "meets", "must"), check("parking", "unknown", "must"), check("pets", "unknown", "must"),
    check("furnished", "fails", "preferred")]),
    { meets: 1, confirm: 2, fails: 1, line: "To confirm: Parking, Pets. Preference not met: Furnished." });
  // Housing eligibility has no priority of its own and still holds the match back while it is unknown.
  assert.deepEqual(why("pending", [check("budget", "meets", "must"), check("housing", "unknown")]),
    { meets: 1, confirm: 1, fails: 0, line: "To confirm: Housing." });
});

test("what holds the summary back is counted to confirm and named, whatever the property says", () => {
  // How important the requirement is has not been said: its answer cannot be weighed yet.
  assert.deepEqual(why("pending", [check("bedrooms", "meets", "unknown"), check("bathrooms", "fails", "unknown"), check("budget", "meets", "must")]),
    { meets: 1, confirm: 2, fails: 0, line: "To confirm: Bedrooms, Bathrooms." });
  assert.deepEqual(why("pending", [check("area", "unknown", "preferred", { confirmation_required: true })]),
    { meets: 0, confirm: 1, fails: 0, line: "To confirm: Area." });
});

test("a failed must-have is the line, with its name", () => {
  assert.deepEqual(why("alternative", [check("budget", "fails", "must"), check("bedrooms", "fails", "must"), check("parking", "unknown", "must"),
    check("furnished", "fails", "preferred"), check("housing", "meets")]),
    { meets: 1, confirm: 1, fails: 3, line: "Must-have not met: Budget, Bedrooms." });
  // Pets are never negotiable, whatever priority the check carries.
  assert.deepEqual(why("alternative", [check("pets", "fails", "unknown")]), { meets: 0, confirm: 0, fails: 1, line: "Must-have not met: Pets." });
});

test("a match outside the search says which filter it fails", () => {
  assert.deepEqual(why("excluded", [check("budget", "meets", "must"), check("housing", "fails")]),
    { meets: 1, confirm: 0, fails: 1, line: "Outside the search criteria: Housing." });
});

test("no line ends in an empty list, and a missing summary reads as to confirm", () => {
  assert.deepEqual(why("pending", []), { meets: 0, confirm: 0, fails: 0, line: "Requirements to confirm." });
  assert.equal(why("alternative", []).line, "Must-have not met.");
  assert.equal(why("excluded", [check("budget", "meets", "must")]).line, "Outside the search criteria.");
  assert.equal(why("meets", []).line, "Meets the stated must-haves.");
  assert.equal(why(undefined, [check("parking", "unknown", "must")]).line, "To confirm: Parking.");
  assert.equal(matchReasons({ requirements_status: "pending" }).line, "Requirements to confirm.");
  // A key with no label of its own is named as it is; a result nobody defined is to confirm.
  assert.deepEqual(why("alternative", [check("lift", "fails", "must"), check("view", "maybe", "must")]),
    { meets: 0, confirm: 1, fails: 1, line: "Must-have not met: lift." });
});

test("the counts and the line agree with the summary evaluate() gives, for every combination", () => {
  const priorities = (values, unknown = []) => JSON.stringify({ version: 1, values, unknown });
  const search = { operation: "rent", budget_max: 2000, bedrooms_min: 2, parking_spaces: 1, furnished: "yes", area_answer: "any",
    pets: JSON.stringify([{ kind: "dog", count: 1 }]) };
  const searches = [
    { ...search, requirement_priorities: priorities({ budget: "must", bedrooms: "must", parking: "must", furnished: "preferred", pets: "must" }) },
    { ...search, requirement_priorities: priorities({ budget: "preferred", bedrooms: "preferred", parking: "preferred", furnished: "must", pets: "must" }) },
    { ...search, parking_spaces: null, requirement_priorities: priorities({ budget: "must", parking: "must" }, ["parking"]) },
    { ...search, requirement_priorities: priorities({ budget: "must" }) }, // bedrooms, parking and furnished: priority not said
  ];
  const home = { operation: "rent", availability: "to_let", archived_at: null, rent_period: "month", currency: "GBP", bathrooms: 1,
    parish: "St Helier", feat_outdoor: null, feat_type: null, tenure_type: null, housing_category: null, restriction: null };
  const seen = new Set();
  for (const a of searches) for (const rent of [1800, 2500, null]) for (const bedrooms of [3, 1, null])
    for (const description of ["Parking for two cars. Pets welcome.", "No parking. No pets.", ""]) for (const feat_furnished of ["yes", "no", null]) {
      const { parish, ...features } = extractFeatures({ description });
      const r = evaluate(a, { ...home, rent, bedrooms, ...features, feat_furnished });
      const m = matchReasons(r), at = JSON.stringify({ rent, bedrooms, description, feat_furnished, status: r.requirements_status, m });
      seen.add(r.requirements_status);
      assert.equal(m.meets + m.confirm + m.fails, r.checks.length, at);
      if (r.requirements_status === "alternative") { assert.ok(m.fails > 0, at); assert.match(m.line, /^Must-have not met: \w/, at); }
      if (r.requirements_status === "pending") { assert.ok(m.confirm > 0, at); assert.match(m.line, /^To confirm: \w/, at); }
      if (r.requirements_status === "meets") assert.match(m.line, /^Meets the stated must-haves\./, at);
      if (r.requirements_status === "excluded") assert.match(m.line, /^Outside the search criteria/, at);
      // Never met while the property does not answer a must-have.
      const unanswered = r.checks.filter(c => c.priority === "must" && c.result === "unknown").length;
      assert.ok(m.confirm >= unanswered && m.meets <= r.checks.length - unanswered, at);
    }
  assert.deepEqual([...seen].sort(), ["alternative", "excluded", "meets", "pending"], "the combinations cover every summary");
});

test("the line is worked out here: one synchronous function, nothing sent anywhere", () => {
  const source = readFileSync(new URL("../../server/match-reasons.js", import.meta.url), "utf8");
  assert.deepEqual([...source.matchAll(/^import .* from "(.+)";$/gm)].map(m => m[1]), ["./candidate-state.js"]);
  assert.doesNotMatch(source, /fetch\(|await |async |env\b|\bAI\b/);
  assert.equal(typeof why("meets", []).line, "string");
});
