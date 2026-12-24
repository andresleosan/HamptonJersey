// Daily totals of visits by source and of search robots (server/visits.js, migration 0137): what counts, what is stored,
// and that the page never notices.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, seedListing, seedMedia } from "./helpers.mjs";
import { classify, countVisit, PER_DAY, ROBOTS, visitSource } from "../../server/visits.js";
import { closeWriteGate } from "../../server/backup-write-gate.js";
import { PAGES } from "../../server/content/index.js";
import { onRequestGet as homeFn, onRequestHead as homeHead } from "../../functions/index.js";
import { onRequestGet as listingFn } from "../../functions/p/[id].js";
import { onRequestGet as propertiesFn } from "../../functions/properties.js";
import { onRequestGet as contentFn } from "../../functions/about.js";
import { report } from "../../scripts/visits.mjs";

const SITE = "https://www.hamptonestatesjersey.com";
const CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const person = { "user-agent": CHROME, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
const req = (path, headers = {}, opts = {}) => new Request((opts.host ?? SITE) + path, { method: opts.method, headers: { ...person, ...headers } });
const rows = env => env.DB.raw.prepare("SELECT * FROM visit_days ORDER BY day, kind, page, source").all().map(r => ({ ...r }));
const world = (over = {}, schema) => ({ ...makeEnv(schema), SITE_URL: SITE, VISIT_COUNTS_READY: "1",
  ASSETS: { fetch: async () => new Response("<!doctype html>") }, ...over });
// ctx as Pages gives it: waitUntil fails when it is called detached from it.
const context = (env, request, params = {}) => ({ env, request, params, later: [],
  waitUntil(p) { if (!this?.later) throw new TypeError("Illegal invocation"); this.later.push(p); }, next: () => new Response("", { status: 404 }) });
const count = async (env, request, now, status = 200) => { const ctx = context(env, request); countVisit(ctx, status, now); await Promise.all(ctx.later); return ctx.later.length; };

test("the source of a visit, from the referrers they really send", () => {
  const source = (referrer, query = "") => visitSource(referrer, new URL(`${SITE}/about${query}`), "www.hamptonestatesjersey.com");
  for (const [referrer, expected] of [
    ["https://www.google.com/", "google"], ["https://www.google.co.uk/", "google"], ["https://www.google.je/", "google"], ["https://google.com.au/", "google"],
    ["android-app://com.google.android.googlequicksearchbox/https/www.google.com", "google"], ["android-app://com.google.android.googlequicksearchbox/", "google"],
    ["https://mail.google.com/", "other"], ["https://google.com.evil.test/", "other"], ["https://notgoogle.com/", "other"],
    ["https://www.bing.com/", "bing"], ["https://edgeservices.bing.com/", "copilot"], ["https://copilot.microsoft.com/", "copilot"],
    ["https://chatgpt.com/", "chatgpt"], ["https://chat.openai.com/", "chatgpt"], ["https://www.perplexity.ai/", "perplexity"],
    ["https://gemini.google.com/", "gemini"], ["https://claude.ai/", "claude"],
    ["https://l.facebook.com/", "social"], ["https://lm.facebook.com/", "social"], ["https://www.instagram.com/", "social"], ["https://t.co/", "social"],
    ["android-app://com.linkedin.android/", "social"], ["https://at.co/", "other"], ["https://www.places.je/", "other"], ["https://duckduckgo.com/", "other"],
    [`${SITE}/properties`, null], ["https://hamptonestatesjersey.com/", null],
    ["", "unknown"], ["about:blank", "unknown"], ["not an address", "unknown"],
  ]) assert.equal(source(referrer), expected, referrer);
  assert.equal(source("https://www.google.com/", "?googsrc=ai-uk"), "google_ai");
  assert.equal(source("https://www.google.com/", "?googsrc=other"), "google");
  assert.equal(source("", "?utm_source=chatgpt.com"), "chatgpt");
  assert.equal(source("", "?utm_source=newsletter"), "unknown");
  assert.equal(source(`${SITE}/`, "?utm_source=chatgpt.com"), null, "already on the website");
});

test("robots by their name, and what is neither a robot of the list nor a person opening a page", () => {
  const robot = agent => classify(req("/about", { "user-agent": agent, "sec-fetch-mode": "", "sec-fetch-dest": "" }), SITE);
  for (const [agent, source] of [
    ["Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "Googlebot"],
    ["Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/143.0.0.0 Safari/537.36", "bingbot"],
    ["Mozilla/5.0 (compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot)", "OAI-SearchBot"],
    ["Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.4; +https://openai.com/gptbot", "GPTBot"],
    ["Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot", "ChatGPT-User"],
    ["Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)", "PerplexityBot"],
    ["Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)", "Perplexity-User"],
    ["Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +claudebot@anthropic.com)", "Claude-SearchBot"],
    ["Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)", "ClaudeBot"],
    ["Mozilla/5.0 (compatible; Claude-User/1.0; +claudebot@anthropic.com)", "Claude-User"],
  ]) assert.deepEqual(robot(agent), { page: "/about", kind: "robot", source }, agent);
  for (const agent of ["curl/8.5.0", "facebookexternalhit/1.1", "Mozilla/5.0 (compatible; AhrefsBot/7.0)", ""]) assert.equal(robot(agent), null, agent);
  assert.equal(classify(req("/about", { "user-agent": `${CHROME} SomeCrawler` }), SITE), null, "another robot with a browser's headers");
  assert.equal(classify(req("/about", { "sec-purpose": "prefetch;prerender" }), SITE), null, "fetched ahead of a click");
  assert.equal(classify(req("/about", { "sec-fetch-dest": "iframe" }), SITE), null);
});

test("only GET of a real page on the site's own host; every page of the website can be counted", () => {
  const visit = page => ({ page, kind: "visit", source: "unknown" });
  for (const path of ["/", "/properties", "/p/HE-R001", ...PAGES.map(p => p.path)]) assert.deepEqual(classify(req(path), SITE), visit(path));
  assert.deepEqual(classify(req("/properties/?op=rent&beds=2"), SITE), visit("/properties"));
  for (const path of ["/%61bout", "/p/HE-r001", "/p/HE%2DR001", "/About", "//about", "/about//"]) assert.equal(classify(req(path), SITE), null, path);
  assert.equal(classify(req("/about", {}, { method: "HEAD" }), SITE), null);
  assert.equal(classify(req("/about", {}, { host: "https://preview.hamptonjersey.pages.dev" }), SITE), null);
});

test("one row per Jersey day, page and source, with nothing of the visitor", async () => {
  const env = world();
  const visitor = { "cf-connecting-ip": "203.0.113.7", cookie: "session=secret", referer: "https://www.places.je/private/path?user=ana" };
  // 23:30 UTC in July is already the next day in Jersey; in December it is not.
  await count(env, req("/about?name=ana&utm_campaign=x", visitor), new Date("2026-07-01T23:30:00Z"));
  await count(env, req("/about", visitor), new Date("2026-07-02T10:00:00Z"));
  await count(env, req("/about"), new Date("2026-12-24T23:30:00Z"));
  await count(env, req("/p/HE-R001", { "user-agent": "GPTBot/1.4" }), new Date("2026-12-24T23:30:00Z"));
  assert.deepEqual(rows(env), [
    { day: "2026-07-02", kind: "visit", page: "/about", source: "other", n: 2 },
    { day: "2026-12-24", kind: "robot", page: "/p/HE-R001", source: "GPTBot", n: 1 },
    { day: "2026-12-24", kind: "visit", page: "/about", source: "unknown", n: 1 }]);
});

test("off it touches nothing; a missing table, D1 down or another status never throws", async t => {
  const logged = t.mock.method(console, "error", () => {});
  const untouchable = new Proxy({}, { get: () => assert.fail("D1") });
  assert.equal(await count(world({ VISIT_COUNTS_READY: "0", DB: untouchable }), req("/about")), 0);
  assert.equal(await count(world({ DB: untouchable }), req("/about"), undefined, 404), 0);
  assert.equal(logged.mock.callCount(), 0);
  assert.equal(await count(world({}, { skip: [137] }), req("/about?q=secret", { referer: "https://places.je/" })), 1);
  await count(world({ DB: { prepare() { throw new Error("D1 down"); } } }), req("/about"));
  await count(world({ SITE_URL: undefined }), req("/about"));
  assert.equal(logged.mock.callCount(), 3);
  assert.doesNotMatch(JSON.stringify(logged.mock.calls.map(c => c.arguments)), /secret|places|Chrome/);
});

test("a day's cap stops the count, each kind with its own, and then D1 is not asked again", async () => {
  const env = world(), now = new Date("2026-12-20T12:00:00Z");
  const fill = env.DB.raw.prepare("INSERT INTO visit_days VALUES ('2026-12-20', ?, '/', ?, ?)");
  fill.run("visit", "google", PER_DAY.visit - 1);
  await count(env, req("/"), now);
  await count(env, req("/"), now);
  assert.equal(await count(env, req("/"), now), 0, "full: no more D1");
  assert.equal(await count(env, req("/", { "user-agent": "bingbot/2.0" }), now), 1, "robots go on");
  assert.deepEqual(rows(env).map(r => [r.kind, r.source, r.n]), [["robot", "bingbot", 1], ["visit", "google", PER_DAY.visit - 1], ["visit", "unknown", 1]]);
  await count(env, req("/"), new Date("2026-12-21T12:00:00Z"));
  assert.equal(rows(env).at(-1).day, "2026-12-21", "the next day counts again");
});

test("every kind of page counts through its Function; HEAD and a page that is not there do not", async t => {
  globalThis.HTMLRewriter = class { on() { return this; } transform(r) { return r; } }; // of Workers
  t.after(() => { delete globalThis.HTMLRewriter; });
  const env = world({ BACKUP_READY: "1" }); seedListing(env); seedMedia(env);
  const ask = async (fn, path, params, opts) => { const ctx = context(env, req(path, {}, opts), params), r = await fn(ctx); await Promise.all(ctx.later); return r.status; };
  assert.equal(await ask(homeFn, "/"), 200);
  assert.equal(await ask(homeHead, "/", {}, { method: "HEAD" }), 200);
  assert.equal(await ask(propertiesFn, "/properties?op=sale"), 200);
  assert.equal(await ask(contentFn, "/about"), 200);
  assert.equal(await ask(listingFn, "/p/HE-R001", { id: "HE-R001" }), 200);
  assert.equal(await ask(listingFn, "/p/HE-X999", { id: "HE-X999" }), 404);
  assert.deepEqual(rows(env).map(r => [r.page, r.n]), [["/", 1], ["/about", 1], ["/p/HE-R001", 1], ["/properties", 1]]);
  // PRE-14: each write in its permit, closed after it; with a backup under way the page answers and nothing is written.
  const permits = () => env.DB.raw.prepare("SELECT operation, closed_at IS NOT NULL AS closed FROM backup_writers").all().map(r => ({ ...r }));
  assert.deepEqual(permits(), Array(4).fill({ operation: "visits", closed: 1 }));
  await closeWriteGate(env, { run_id: "11111111-1111-4111-8111-111111111111" });
  t.mock.method(console, "error", () => {});
  assert.equal(await ask(contentFn, "/about"), 200);
  assert.deepEqual([permits().length, rows(env).find(r => r.page === "/about").n], [4, 1]);
});

test("the migration and the switch: only day, kind, page, source and count", () => {
  assert.deepEqual(world().DB.raw.prepare("SELECT name FROM pragma_table_info('visit_days') ORDER BY cid").all().map(c => c.name), ["day", "kind", "page", "source", "n"]);
  assert.match(readFileSync(new URL("../../wrangler.toml", import.meta.url), "utf8"), /^VISIT_COUNTS_READY = "[01]"$/m);
  assert.equal(new Set(ROBOTS).size, ROBOTS.length);
});

test("the weekly report compares seven full days with the seven before", () => {
  const row = (day, source, n, kind = "visit", page = "/") => ({ day, kind, page, source, n });
  const out = report([row("2026-12-23", "google", 4), row("2026-12-17", "google", 3, "visit", "/about"), row("2026-12-16", "google", 2),
    row("2026-12-10", "chatgpt", 1), row("2026-12-24", "google", 50), row("2026-12-09", "google", 60), row("2026-12-20", "Googlebot", PER_DAY.robot, "robot")], "2026-12-24");
  assert.match(out, /^Week 2026-12-17 to 2026-12-23, against 2026-12-10 to 2026-12-16\nDays with something counted: 3 of 7, and 2 of 7 before/);
  assert.match(out, /Visits by source\n  week  previous\n     7         2  google\n     0         1  chatgpt\n     7         3  total/);
  assert.match(out, /     3         0  \/about  google/);
  assert.match(out, /Reached the day's cap, so there were more: 2026-12-20 robot\n/);
});
