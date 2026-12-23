import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { PAGES } from "../../server/content/index.js";
import { CARDS, CATEGORIES } from "../../server/content/categories.js";
import { SOURCES } from "../../server/content/sources.js";
import { longDate } from "../../server/content/layout.js";
import { contentLd, contentPage, onRequestGet } from "../../server/content-page.js";
import { llmsTxt, onRequestGet as llms } from "../../functions/llms.txt.js";

const root = new URL("../../", import.meta.url), at = f => new URL(f, root);
const SITE = "https://www.hamptonestatesjersey.com", env = { SITE_URL: SITE };
const ALL = [...PAGES, ...CATEGORIES]; // the unpublished pages keep the same rules
const doc = p => new JSDOM(`<main>${p.html}</main>`).window.document;
const words = s => s.trim().split(/\s+/).length;
const req = path => new Request(SITE + path);

test("every page has its Function and every guide Function a page", async () => {
  for (const { path } of PAGES) {
    const file = path === "/guides" ? "functions/guides/index.js" : path.startsWith("/guides/") ? "functions/guides/[slug].js" : `functions${path}.js`;
    assert.ok(existsSync(at(file)), `${path} needs ${file}`);
    assert.equal((await import(at(file))).onRequestGet, onRequestGet, file);
  }
  const served = readdirSync(at("functions/")).filter(f => f.endsWith(".js") && readFileSync(at("functions/" + f), "utf8").includes("content-page.js"));
  for (const f of served) assert.ok(PAGES.some(p => p.path === "/" + f.replace(/\.js$/, "")), `${f} has no page`);
  assert.ok(!PAGES.some(p => CATEGORIES.includes(p)), "the categories wait for their listing cards");
});

test("an address without a page goes on to the static 404", async () => {
  for (const path of ["/guides/zzz", "/guides/jersey-landlord-rules/x"]) {
    const r = await onRequestGet({ request: req(path), env, next: () => new Response("", { status: 404 }) });
    assert.equal(r.status, 404, path);
  }
});

test("titles, descriptions and headings are unique and fit a search result", () => {
  for (const k of ["path", "title", "description", "h1", "summary"]) assert.equal(new Set(ALL.map(p => p[k])).size, ALL.length, k);
  for (const p of ALL) {
    assert.ok(p.title.length <= 62, `${p.path} title ${p.title.length}`);
    assert.ok(p.description.length >= 110 && p.description.length <= 160, `${p.path} description ${p.description.length}`);
    assert.doesNotMatch(p.path, /\/$/);
  }
});

test("one h1, unique ids, breadcrumbs as declared, and a caption and headers in every table", () => {
  for (const p of ALL) {
    const d = doc(p), ids = [...d.querySelectorAll("[id]")].map(e => e.id);
    assert.deepEqual([...d.querySelectorAll("h1")].map(e => e.textContent), [p.h1], p.path);
    assert.equal(new Set(ids).size, ids.length, `${p.path} repeats an id`);
    assert.deepEqual([...d.querySelectorAll(".crumbs li")].map(e => e.textContent), p.crumbs.map(c => c[0]), p.path);
    assert.equal(p.crumbs.at(-1)[1], p.path);
    for (const t of d.querySelectorAll("table")) {
      assert.ok(t.caption?.textContent && t.querySelector("thead th[scope=col]"), p.path);
      const width = t.querySelectorAll("thead th").length;
      for (const r of t.querySelectorAll("tbody tr")) assert.equal(r.children.length, width, `${p.path}: ${t.caption.textContent}`);
    }
  }
});

test("under every question, an answer of 40 to 60 words", () => {
  for (const p of ALL) for (const s of doc(p).querySelectorAll(".copy > section")) {
    const h = s.querySelector("h2").textContent, a = s.querySelector("p.answer");
    if (p.path === "/guides") continue; // its headings are the guides' own titles
    assert.equal(!!a, h.endsWith("?"), `${p.path}: ${h}`);
    if (a) assert.ok(words(a.textContent) >= 40 && words(a.textContent) <= 60, `${p.path}: ${h} (${words(a.textContent)})`);
  }
});

test("updated is a real date, not in the future, and the one shown and in dateModified", () => {
  for (const p of ALL) {
    assert.match(p.updated, /^\d{4}-\d\d-\d\d$/);
    assert.ok(new Date(p.updated) <= new Date(), p.path);
    const t = doc(p).querySelector(".byline time");
    assert.equal(t.getAttribute("datetime"), p.updated);
    assert.equal(t.textContent, longDate(p.updated));
    assert.equal(contentLd(p, SITE)["@graph"][0].dateModified, p.updated);
  }
  assert.equal(longDate("2026-12-23"), "23 December 2026");
});

test("internal links and anchors exist, and every page is linked from another", () => {
  const paths = new Set(["/", "/properties", ...PAGES.map(p => p.path)]), linked = new Set();
  const ids = Object.fromEntries(PAGES.map(p => [p.path, new Set([...doc(p).querySelectorAll("[id]")].map(e => e.id))]));
  const side = ["/#/owners", "/#/apply"];
  for (const p of ALL) for (const a of doc(p).querySelectorAll("a")) {
    const href = a.getAttribute("href");
    if (/^(https:|mailto:|tel:\+441534727582$)/.test(href) || side.includes(href)) continue;
    if (href.startsWith("#")) { assert.ok(doc(p).getElementById(href.slice(1)), `${p.path} ${href}`); continue; }
    const u = new URL(href, SITE), own = CATEGORIES.includes(p) && u.pathname === p.path;
    assert.ok(href.startsWith("/") && (paths.has(u.pathname) || own), `${p.path} links to ${href}`);
    if (u.hash) assert.ok(ids[u.pathname].has(u.hash.slice(1)), `${p.path} links to ${href}`);
    if (u.search) assert.match(u.pathname + u.search, /^\/properties\?op=(sale|rent|business)$/);
    if (PAGES.includes(p) && u.pathname !== p.path) linked.add(u.pathname);
  }
  for (const p of PAGES) assert.ok(linked.has(p.path), `nothing links to ${p.path}`);
});

test("every source listed is cited in the text, over https", () => {
  for (const p of ALL) {
    const d = doc(p);
    for (const li of d.querySelectorAll(".sources li")) {
      assert.ok(d.querySelector(`.copy a[href="#${li.id}"]`), `${p.path} lists ${li.id} without citing it`);
      assert.match(li.textContent, /Checked \d+ \w+ 20\d\d\./);
    }
  }
  for (const [k, [name, url]] of Object.entries(SOURCES)) {
    assert.ok(name && url.startsWith("https://"), k);
    assert.ok(ALL.some(p => p.html.includes(`id="src-${k}"`)), `${k} is not used`);
  }
});

// Facts that are wrong, out of date or not confirmed by Hampton Estates (plan, "NO PUBLICAR").
const FORBIDDEN = [/[–—]/, /TO CONFIRM/, /registered (residential )?status/i, /four (residential )?statuses/i, /no sale/i, /no fee/i, /10% deposit/i,
  /maximum deposit/i, /3 (percentage )?points/i, /£144,500|£429,500/, /£1,090,000|£502,000/, /business broker/i, /\bbroker/i, /commission/i,
  /rent safe/i, /accredited/i, /hamptons/i, /belfast/i, /property management/i, /collect (the )?rent/i, /opening hours|9 ?am|5 ?pm/i, /portuguese/i, /ombudsman/i,
  /three to five weeks/i, /binds? (you|the seller) to sell/i, /recommend (us|hampton)/i, /\b(best|leading|trusted|seamless|stunning|nestled)\b/i];
test("nothing forbidden or unconfirmed in any page, its metadata or llms.txt", () => {
  for (const p of ALL) {
    const text = [p.title, p.description, p.summary, doc(p).querySelector("main").textContent].join("\n");
    for (const re of FORBIDDEN) assert.ok(!re.test(text), `${p.path}: ${text.match(re)?.[0]} (${re})`);
  }
  for (const re of FORBIDDEN) assert.ok(!re.test(llmsTxt(SITE)), `llms.txt ${re}`);
});

// The law's own running totals (Stamp Duties and Fees (Jersey) Law 1998, item 13): the published bands must add up to them.
test("the stamp duty bands and examples agree with the law", () => {
  const d = doc(PAGES.find(p => p.path === "/guides/buying-property-in-jersey"));
  const table = id => [...d.getElementById(id).closest("table").querySelectorAll("tbody tr")].map(r => [...r.children].map(c => c.textContent));
  const steps = [0, 50e3, 300e3, 500e3, 700e3, 1e6, 1.5e6, 2e6, 3e6, 6e6], bands = table("t-bands");
  assert.equal(bands.length, steps.length);
  const duty = (v, col) => steps.reduce((sum, from, i) => sum + Math.max(0, Math.min(v, steps[i + 1] ?? Infinity) - from) * parseFloat(bands[i][col]) / 100, 0);
  const law = { 1: [250, 4000, 8000, 14000, 24500, 47000, 74500, 149500, 449500], 2: [1250, 10000, 18000, 28000, 44500, 77000, 114500, 209500, 569500] };
  for (const col of [1, 2]) law[col].forEach((total, i) => assert.equal(Math.round(duty(steps[i + 1], col)), total, `£${steps[i + 1]}`));
  const first = v => v <= 600e3 ? Math.max(0, v - 350e3) / 100 : duty(v, 1) - (8500 - (v - 600e3) * 0.085);
  const pounds = n => "£" + Math.round(n).toLocaleString("en-GB");
  for (const [price, main, ftb, other] of table("t-examples")) {
    const v = +price.replace(/\D/g, "");
    assert.deepEqual([main, ftb, other], [pounds(duty(v, 1)), v > 700e3 ? "No relief" : pounds(first(v)), pounds(duty(v, 2))], price);
  }
});

test("head: canonical, unique description, content.css and JSON-LD by the organisation", () => {
  for (const p of ALL) {
    const page = contentPage(req(p.path), env, p), d = new JSDOM(`<head>${page.head}</head>`).window.document;
    assert.equal(page.shell, true);
    assert.equal(page.headers.get("cache-control"), "public, max-age=300");
    assert.equal(page.headers.get("x-robots-tag"), null);
    assert.equal(d.querySelector("link[rel=canonical]").href, SITE + p.path);
    assert.ok(d.querySelector('link[rel=stylesheet][href="/content.css"]'));
    const graph = JSON.parse(d.querySelector("script").textContent)["@graph"], agency = { "@id": `${SITE}/#agency` };
    assert.deepEqual(graph[0].publisher, agency);
    if (p.type === "Article") assert.deepEqual(graph[0].author, agency);
    if (p.type === "Service") assert.deepEqual(graph.find(n => n["@type"] === "Service").provider, agency);
    assert.ok(graph.some(n => n["@type"] === p.type), p.path);
    assert.doesNotMatch(JSON.stringify(graph), /FAQPage|HowTo|Rating|Review|undefined/);
    assert.deepEqual(graph.at(-1).itemListElement.map(x => x.item), p.crumbs.map(([, path]) => SITE + path));
  }
  assert.equal(contentPage(new Request("https://x.pages.dev/sell"), env, PAGES[0]).headers.get("x-robots-tag"), "noindex");
});

test("llms.txt: the address, the phone and every published page once", async () => {
  const r = llms({ request: req("/llms.txt"), env }), text = await r.text();
  assert.equal(r.headers.get("content-type"), "text/plain; charset=utf-8");
  for (const s of ["42 Bath Street, St Helier, Jersey JE2 4ST", "01534 727582", `${SITE}/properties)`]) assert.ok(text.includes(s), s);
  for (const p of PAGES) assert.equal(text.split(`(${SITE}${p.path})`).length, 2, p.path);
  for (const p of CATEGORIES) assert.ok(!text.includes(p.path));
  assert.ok(CATEGORIES.every(p => p.html.includes(CARDS)));
});
