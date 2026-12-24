#!/usr/bin/env node
// Visits to the website by where they came from, and search robots, of the last seven full Jersey days against the seven
// before (server/visits.js, migration 0137). It only reads D1.
//   node scripts/visits.mjs --local|--remote [--persist-to DIR]
import { execFile } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { jerseyToday, plusDays } from "../server/viewings.js";
import { PER_DAY } from "../server/visits.js";

const root = fileURLToPath(new URL("..", import.meta.url));

// rows: visit_days from plusDays(today, -14) to yesterday. Today is not over, so it is left out.
export function report(rows, today) {
  const start = plusDays(today, -7), before = plusDays(today, -14);
  const table = (title, kind, key) => {
    const sums = new Map();
    for (const r of rows.filter(r => r.kind === kind && r.day >= before && r.day < today)) {
      const s = sums.get(key(r)) ?? [0, 0];
      s[r.day >= start ? 0 : 1] += r.n;
      sums.set(key(r), s);
    }
    const lines = [...sums].sort(([a, x], [b, y]) => y[0] - x[0] || y[1] - x[1] || a.localeCompare(b));
    const total = i => lines.reduce((t, [, s]) => t + s[i], 0);
    const line = (name, [week, previous]) => `${String(week).padStart(6)} ${String(previous).padStart(9)}  ${name}`;
    return [title, "  week  previous", ...lines.map(([name, s]) => line(name, s)), line("total", [total(0), total(1)]), ""];
  };
  const days = from => new Set(rows.filter(r => r.day >= from && r.day < plusDays(from, 7)).map(r => r.day)).size;
  const perDay = Map.groupBy(rows, r => `${r.day} ${r.kind}`);
  const capped = [...perDay].filter(([key, rs]) => rs.reduce((t, r) => t + r.n, 0) >= PER_DAY[key.split(" ")[1]]).map(([key]) => key);
  return [`Week ${start} to ${plusDays(today, -1)}, against ${before} to ${plusDays(start, -1)}`,
    `Days with something counted: ${days(start)} of 7, and ${days(before)} of 7 before. A day without any may be a day not measured.`,
    ...(capped.length ? [`Reached the day's cap, so there were more: ${capped.join(", ")}`] : []), "",
    ...table("Visits by source", "visit", r => r.source),
    ...table("Visits by landing page and source", "visit", r => `${r.page}  ${r.source}`),
    ...table("Robots (by the name they give: a hint, not a proof)", "robot", r => r.source),
    ...table("Pages read by robots", "robot", r => `${r.page}  ${r.source}`),
    "Visits are openings from outside the website, not people. unknown: the browser gave no origin.",
    "google_ai: only clicks from Google's AI answers by users in the United Kingdom, so a minimum.",
  ].join("\n");
}

async function main(argv) {
  const at = argv.indexOf("--persist-to"), known = ["--local", "--remote", "--persist-to"];
  if (argv.includes("--local") === argv.includes("--remote") || (at >= 0 && !argv[at + 1])
      || argv.some((a, i) => !known.includes(a) && (at < 0 || i !== at + 1)))
    throw new Error("usage: visits.mjs --local|--remote [--persist-to DIR]");
  const today = jerseyToday();
  const sql = `SELECT day, kind, page, source, n FROM visit_days WHERE day >= '${plusDays(today, -14)}' AND day < '${today}'`;
  const { stdout } = await promisify(execFile)(process.execPath, [join(root, "node_modules/wrangler/bin/wrangler.js"),
    "d1", "execute", "hampton", "--json", "--command", sql, ...argv], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
    .catch(e => { throw new Error(/no such table/.test(`${e.stdout}${e.stderr}`) ? "migration 0137 is not applied here" : e.stderr || e.stdout || e.message); });
  console.log(report(JSON.parse(stdout)[0].results, today));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
