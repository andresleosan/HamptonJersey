// Where the visits to the public pages come from, and which search robots read them: daily totals in visit_days (migration
// 0137), written only while VISIT_COUNTS_READY is on. The referrer and the user agent are looked at once to choose a name of
// the lists below and are never stored or logged; nor is the IP, the query string or anything that tells one visitor from
// another. Nothing is kept in the visitor's browser. scripts/visits.mjs prints the week.
import { jerseyToday } from "./viewings.js";
import { withApplicationWrite } from "./backup-write-gate.js";

export const visitCountsReady = env => env?.VISIT_COUNTS_READY === "1";
// A flood stops here: 7,000 rows written a day at most, 7% of D1 Free's 100,000. Robots have their own cap, so that they
// never use up the visits'. Each count also reads the day's rows of its kind (some dozens on this site; Free: 5 million a day).
export const PER_DAY = { visit: 5000, robot: 2000 };

// A host is one of these or a subdomain of it. In-app browsers on Android send android-app://<package>/ as referrer.
const SOURCES = [
  ["chatgpt", ["chatgpt.com", "chat.openai.com", "com.openai.chatgpt"]],
  ["perplexity", ["perplexity.ai", "ai.perplexity.app.android"]],
  ["copilot", ["copilot.microsoft.com", "copilot.cloud.microsoft", "m365.cloud.microsoft", "edgeservices.bing.com"]],
  ["gemini", ["gemini.google.com", "com.google.android.apps.bard"]],
  ["claude", ["claude.ai", "claude.com", "com.anthropic.claude"]],
  ["bing", ["bing.com"]],
  ["google", ["com.google.android.googlequicksearchbox"]], // the Google app; the domains are GOOGLE
  ["social", ["facebook.com", "fb.com", "fb.me", "messenger.com", "com.facebook.katana", "com.facebook.orca", "instagram.com",
    "com.instagram.android", "threads.com", "threads.net", "whatsapp.com", "wa.me", "com.whatsapp", "t.co", "x.com", "twitter.com",
    "com.twitter.android", "linkedin.com", "lnkd.in", "com.linkedin.android", "youtube.com", "youtu.be", "tiktok.com",
    "pinterest.com", "pinterest.co.uk", "reddit.com", "t.me", "org.telegram.messenger", "nextdoor.com", "nextdoor.co.uk"]],
];
// Google's own domain in any country; mail.google.com or docs.google.com are not the search engine. Images, Discover and
// Maps send the same value as web search, so "google" is all of them.
const GOOGLE = /^(www\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/;
const bare = host => host.toLowerCase().replace(/^www\./, "");

// The source of a visit, or null when the visitor was already on this website. No referrer is "unknown", never "direct":
// private browsing, apps and extensions remove it. google_ai: Google adds googsrc=ai-uk to clicks from its AI answers, only
// for users it places in the United Kingdom (it does not say whether that includes Jersey), so it is a minimum, and people
// also copy links that carry it. ChatGPT adds utm_source=chatgpt.com to most of its links.
export function visitSource(referrer, url, siteHost) {
  let host = "";
  try { host = new URL(referrer).hostname.toLowerCase(); } catch { /* none, or not an address */ }
  if (host && bare(host) === bare(siteHost)) return null;
  if (url.searchParams.get("googsrc") === "ai-uk") return "google_ai";
  if (url.searchParams.get("utm_source") === "chatgpt.com") return "chatgpt";
  if (!host) return "unknown";
  if (GOOGLE.test(host)) return "google";
  return SOURCES.find(([, hosts]) => hosts.some(h => host === h || host.endsWith(`.${h}`)))?.[0] ?? "other";
}

// By the name in the user agent, which anyone can write: a hint that the robot came, not a proof (that would need its IP,
// which is not looked at). The -User ones and Claude-Agent open a page because a person asked their assistant; the others
// read for an index or for training.
export const ROBOTS = ["Googlebot", "bingbot", "OAI-SearchBot", "GPTBot", "ChatGPT-User", "PerplexityBot", "Perplexity-User",
  "Claude-SearchBot", "Claude-User", "Claude-Agent", "ClaudeBot"]; // ClaudeBot last: the others may carry claudebot@anthropic.com
const OTHER_ROBOT = /bot\b|crawl|spider|headless|lighthouse/i;

// What a request for a page counts as: {page, kind, source}, or null when it does not count.
export function classify(request, siteUrl) {
  const url = new URL(request.url), site = new URL(siteUrl), h = name => request.headers.get(name) ?? "";
  if (request.method !== "GET" || url.host !== site.host) return null;
  const page = url.pathname.replace(/(.)\/$/, "$1");
  // The caller only asks about pages that answered 200, so they exist. This leaves out other spellings of the same one (%2D…).
  if (!/^\/(p\/HE-[A-Z]\d{3,}|[a-z0-9-]+(\/[a-z0-9-]+)*)?$/.test(page)) return null;
  const agent = h("user-agent").toLowerCase(), robot = ROBOTS.find(name => agent.includes(name.toLowerCase()));
  if (robot) return { page, kind: "robot", source: robot };
  // Every browser since 2023 says when a person's tab opens a page; scripts, scanners and link previews do not. A page
  // fetched ahead of a possible click is not a visit.
  if (OTHER_ROBOT.test(agent) || h("sec-fetch-mode") !== "navigate" || h("sec-fetch-dest") !== "document"
      || /prefetch|prerender/.test(h("sec-purpose") + h("purpose"))) return null;
  const source = visitSource(h("referer"), url, site.hostname);
  return source && { page, kind: "visit", source };
}

const full = {}; // {kind: the day this Worker instance saw it reach its cap}: it stops asking D1

// After the answer and apart from it: a failure (D1 down, 0137 not applied, a backup under way) loses one count and nothing else.
// ctx: the Function's own context; waitUntil is called on it, never detached from it.
export function countVisit(ctx, status, now = new Date()) {
  try {
    const { request, env } = ctx;
    if (!visitCountsReady(env) || status !== 200) return;
    const hit = classify(request, env.SITE_URL), day = jerseyToday(now);
    if (!hit || full[hit.kind] === day) return;
    ctx.waitUntil(withApplicationWrite(env, { operation_id: "visits" }, () => env.DB.prepare(`INSERT INTO visit_days (day, kind, page, source, n)
      SELECT ?1, ?2, ?3, ?4, 1 WHERE (SELECT COALESCE(SUM(n), 0) FROM visit_days WHERE day = ?1 AND kind = ?2) < ?5
      ON CONFLICT DO UPDATE SET n = n + 1`).bind(day, hit.kind, hit.page, hit.source, PER_DAY[hit.kind]).run())
      .then(r => { if (r.meta.changes === 0) full[hit.kind] = day; })
      .catch(err => console.error("visit not counted", err.message)));
  } catch (err) { console.error("visit not counted", err.message); }
}
