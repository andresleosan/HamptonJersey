// The Insights figures (spec F7-A §2, I6–I11) from rows already read: pure, no database.
import { OPTIONS } from "./applicants.js";
import { jerseyNow } from "./viewings.js";
import { workingSeconds } from "./working-time.js";

const PARISHES = OPTIONS.parishes.map(([p]) => p);
const ANYWHERE = "Anywhere", EXCLUSIONS = "Anywhere, with exclusions", TO_CONFIRM = "Area to confirm", UNKNOWN = "Parish unknown";
const ORDER = [...PARISHES, ANYWHERE, EXCLUSIONS, TO_CONFIRM]; // rows and groups follow it
// SAP-11: Viewing is no longer a stage, so it is not a step: nobody new reaches it, and inferring it from Offer would
// only repeat Offer's count. Viewings carry no search to count them by; the totals count the viewings themselves.
const FUNNEL = ["offer", "agreed", "completed"];
const OPERATION = { rent: "rent", sale: "buy" }; // listing → applicant

// The first instant of a Jersey day as ISO UTC. Jersey never changes its clocks at midnight, so the offset read at
// that day's UTC midnight is the one of its local midnight.
export function jerseyDayStart(date) {
  const utc = Date.parse(date + "T00:00:00Z"), j = jerseyNow(new Date(utc));
  return new Date(2 * utc - Date.parse(`${j.date}T${j.time}:00Z`)).toISOString();
}

export function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const budgetMedian = list => median(list.map(a => a.budget_max).filter(b => b != null));

// I10: the funnel stages reached, now or at any stage change; a later one implies those before it.
export function reachedStages(currentStage, stageHistory) {
  const top = Math.max(...[currentStage, ...stageHistory].map(s => FUNNEL.indexOf(s)));
  return new Set(FUNNEL.slice(0, top + 1));
}

// A stored JSON list; NULL or malformed JSON is an empty one, so a bad row never fails the screen.
const list = text => {
  try { const v = JSON.parse(text); return Array.isArray(v) ? v : []; } catch { return []; }
};

// An empty historical answer remains unconfirmed; only an explicit answer represents anywhere.
const wanted = a => {
  const parishes = list(a.parishes_wanted);
  if (parishes.length) return parishes;
  if (a.area_answer !== 'any') return [TO_CONFIRM];
  if (a.parishes_excluded) {
    try { const exclusions=JSON.parse(a.parishes_excluded); if (!Array.isArray(exclusions)) return [TO_CONFIRM];
      if (exclusions.length) return [EXCLUSIONS]; } catch { return [TO_CONFIRM]; }
  }
  return [ANYWHERE];
};

// I6. applicants: active rows {operation, parishes_wanted, budget_max, matched}; listings: available counts
// {operation: rent|sale, parish, n}. Anywhere has no listing count and Parish unknown only that; all-zero rows go.
export function groupDemand(applicants, listings) {
  const rows = applicants.map(a => ({ ...a, parishes: wanted(a) }));
  const count = (op, parish) => listings.filter(l => OPERATION[l.operation] === op && l.parish === parish)
    .reduce((n, l) => n + l.n, 0);
  const out = {};
  for (const op of ["rent", "buy"]) {
    const table = ORDER.map(parish => {
      const who = rows.filter(a => a.operation === op && a.parishes.includes(parish));
      return { parish, applicants: who.length, unmatched: who.filter(a => !a.matched).length,
        median_budget: budgetMedian(who), listings: PARISHES.includes(parish) ? count(op, parish) : null };
    });
    table.push({ parish: UNKNOWN, applicants: null, unmatched: null, median_budget: null, listings: count(op, null) });
    out[op] = table.filter(r => r.applicants || r.listings);
  }
  return out;
}

// I7: unmatched active applicants by operation, parish (each wanted one) and minimum bedrooms (NULL = any); top 10.
export function topUnmet(applicants) {
  const groups = new Map();
  for (const a of applicants) if (!a.matched) for (const parish of wanted(a)) {
    const key = `${a.operation}|${parish}|${a.bedrooms_min}`;
    if (!groups.has(key)) groups.set(key, { operation: a.operation, parish, bedrooms_min: a.bedrooms_min, who: [] });
    groups.get(key).who.push(a);
  }
  return [...groups.values()]
    .sort((x, y) => y.who.length - x.who.length || x.operation.localeCompare(y.operation)
      || ORDER.indexOf(x.parish) - ORDER.indexOf(y.parish) || (x.bedrooms_min ?? -1) - (y.bedrooms_min ?? -1))
    .slice(0, 10)
    .map(({ who, ...g }) => ({ ...g, applicants: who.length, median_budget: budgetMedian(who) }));
}

// I10 over the cohort rows {stage, stages: JSON list of the stages changed to}.
export function funnel(cohort) {
  const out = { registered: cohort.length, ...Object.fromEntries(FUNNEL.map(s => [s, 0])), lost: 0 };
  for (const a of cohort) {
    for (const s of reachedStages(a.stage, list(a.stages))) out[s]++;
    if (a.stage === "lost") out.lost++;
  }
  return out;
}

// I11: [start, answer] ISO pairs; the answered ones give the median in hours, the rest are still waiting.
export function responseTime(pairs) {
  const hours = pairs.filter(([, end]) => end).map(([start, end]) => (Date.parse(end) - Date.parse(start)) / 36e5);
  const m = median(hours);
  return { median_hours: m == null ? null : Math.round(m * 10) / 10, cases: hours.length, waiting: pairs.length - hours.length };
}

// ANA-06: [sent, first useful answer] ISO pairs; the median in working hours (server/working-time.js). Waiting: no useful
// answer yet. Answers recorded before the send, or over a year without a verified bank-holiday calendar, are left out.
export function workingResponseTime(pairs) {
  const out = { median_hours: null, cases: 0, waiting: 0, invalid: 0, calendar_pending: 0 }, hours = [];
  for (const [start, end] of pairs) {
    const s = end ? workingSeconds(start, end) : undefined;
    if (s === undefined) out.waiting++;
    else if (s === null) out.invalid++;
    else if (s === "calendar") out.calendar_pending++;
    else hours.push(s / 3600);
  }
  const m = median(hours);
  return { ...out, median_hours: m == null ? null : Math.round(m * 10) / 10, cases: hours.length };
}

// The earlier of two ISO times, either may be NULL.
export const earliest = (a, b) => (a && b ? (a < b ? a : b) : a ?? b);

// The cursor contains an aggregate-set fingerprint only. It is not an authorization credential.
export function healthCursor(value) {
  if (typeof value !== 'string' || value.length > 256 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const parsed = JSON.parse(atob(value.replace(/-/g, '+').replace(/_/g, '/')));
    if (Object.keys(parsed).sort().join(',') !== 'hash,offset,version' || parsed.version !== 1 ||
        !Number.isSafeInteger(parsed.offset) || parsed.offset < 50 || parsed.offset > 9950 || parsed.offset % 50 ||
        !/^[0-9a-f]{64}$/.test(parsed.hash)) return null;
    return parsed;
  } catch { return null; }
}
export const makeHealthCursor = (offset, hash) => btoa(JSON.stringify({ version: 1, offset, hash }))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
