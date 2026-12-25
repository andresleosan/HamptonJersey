import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { PAGES } from "../../server/content/index.js";
import pages from "../../site/pages.js";
import { makeEnv, seedListing, seedMedia } from "./helpers.mjs";
import { homePage, sitemapResponse } from "../../server/seo.js";
import { SOURCES } from "../../server/content/sources.js";
import { longDate } from "../../server/content/layout.js";
import { HSTS, publicPage } from "../../server/public-page.js";
import { contentLd, contentPage, onRequestGet } from "../../server/content-page.js";
import { llmsTxt, onRequestGet as llms } from "../../functions/llms.txt.js";

const root = new URL("../../", import.meta.url), at = f => new URL(f, root);
const SITE = "https://www.hamptonestatesjersey.com", env = { SITE_URL: SITE };
const FIXED = PAGES.filter(p => !p.op), CATEGORIES = PAGES.filter(p => p.op);
const doc = p => new JSDOM(`<main>${p.html}</main>`).window.document;
const words = s => s.trim().split(/\s+/).length;
const req = path => new Request(SITE + path);

test("every page has its Function and every guide Function a page", async () => {
  for (const { path } of PAGES) {
    const file = path === "/guides" ? "functions/guides/index.js" : path.startsWith("/guides/") ? "functions/guides/[slug].js"
      : path.startsWith("/properties/") ? "functions/properties/[category].js" : `functions${path}.js`;
    assert.ok(existsSync(at(file)), `${path} needs ${file}`);
    assert.equal((await import(at(file))).onRequestGet, onRequestGet, file);
  }
  const served = readdirSync(at("functions/")).filter(f => f.endsWith(".js") && readFileSync(at("functions/" + f), "utf8").includes("content-page.js"));
  for (const f of served) assert.ok(PAGES.some(p => p.path === "/" + f.replace(/\.js$/, "")), `${f} has no page`);
  assert.deepEqual(CATEGORIES.map(p => p.op), ["sale", "business", "rent"]);
});

test("an address without a page goes on to the static 404", async () => {
  for (const path of ["/guides/zzz", "/guides/jersey-landlord-rules/x", "/properties/zzz", "/properties/for-sale/x"]) {
    const r = await onRequestGet({ request: req(path), env, next: () => new Response("", { status: 404 }) });
    assert.equal(r.status, 404, path);
  }
});

test("a final slash goes in one 301 on the same host, with the query; an address without a page is not redirected", async () => {
  for (const [from, to] of [["/about/", "/about"], ["/guides/", "/guides"], ["/properties/for-sale//?a=1", "/properties/for-sale?a=1"]]) {
    const r = await onRequestGet({ request: req(from), env, next: () => assert.fail(from) });
    assert.deepEqual([r.status, r.headers.get("location"), r.headers.get("strict-transport-security")], [301, SITE + to, HSTS], from);
  }
  assert.equal((await onRequestGet({ request: req("/guides/zzz/"), env, next: () => new Response("", { status: 404 }) })).status, 404);
  const r = await publicPage({ request: req("//evil.example/"), env }, "test", () => assert.fail());
  assert.equal(new URL(r.headers.get("location")).origin, SITE);
});

test("pages made by a Function carry the same HSTS as the static files, for this host only", () => {
  assert.ok(readFileSync(at("site/_headers"), "utf8").includes(`\n  Strict-Transport-Security: ${HSTS}\n`));
  assert.match(HSTS, /^max-age=\d+$/);
});

test("titles, descriptions and headings are unique and fit a search result", () => {
  for (const k of ["path", "title", "description", "h1", "summary"]) assert.equal(new Set(PAGES.map(p => p[k])).size, PAGES.length, k);
  for (const p of PAGES) {
    assert.ok(p.title.length <= 62, `${p.path} title ${p.title.length}`);
    assert.ok(p.description.length >= 110 && p.description.length <= 160, `${p.path} description ${p.description.length}`);
    assert.doesNotMatch(p.path, /\/$/);
  }
});

test("one h1, unique ids, breadcrumbs as declared, and a caption and headers in every table", () => {
  for (const p of PAGES) {
    const d = doc(p), ids = [...d.querySelectorAll("[id]")].map(e => e.id);
    assert.deepEqual([...d.querySelectorAll("h1")].map(e => e.textContent), [p.h1], p.path);
    assert.equal(new Set(ids).size, ids.length, `${p.path} repeats an id`);
    assert.deepEqual([...d.querySelectorAll(".crumbs li")].map(e => e.textContent), p.crumbs.map(c => c[0]), p.path);
    assert.equal(p.crumbs.at(-1)[1], p.path);
    for (const t of d.querySelectorAll("table")) {
      assert.ok(t.caption?.textContent && t.querySelector("thead th[scope=col]"), p.path);
      const width = t.querySelectorAll("thead th").length;
      for (const r of t.querySelectorAll("tbody tr")) assert.equal(r.children.length, width, `${p.path}: ${t.caption.textContent}`);
      // On a phone a table of words stacks, one of figures at 200 % zoom: each cell carries its column's name, and the roles keep it a table.
      const heads = [...t.querySelectorAll("thead th")].map(h => h.textContent), stacks = !t.querySelector(".num");
      assert.deepEqual([t.classList.contains("stack"), t.getAttribute("role")], [stacks, "table"], t.caption.textContent);
      for (const r of t.querySelectorAll("tbody tr")) assert.deepEqual([...r.querySelectorAll("td")].map(c => c.dataset.label), heads.slice(1));
    }
  }
});

test("under every question, an answer of 40 to 60 words", () => {
  for (const p of PAGES) for (const s of doc(p).querySelectorAll(".copy > section, .chapter, .friday")) {
    const h = s.querySelector("h2").textContent, a = s.querySelector("p.answer, .body > .lead");
    assert.equal(!!a, h.endsWith("?"), `${p.path}: ${h}`);
    if (a) assert.ok(words(a.textContent) >= 40 && words(a.textContent) <= 60, `${p.path}: ${h} (${words(a.textContent)})`);
  }
});

test("updated is a real date, not in the future, and the one shown and in dateModified", () => {
  for (const p of PAGES) {
    assert.match(p.updated, /^\d{4}-\d\d-\d\d$/);
    assert.ok(new Date(p.updated) <= new Date(), p.path);
    // Shown once, wherever the page rests on something checked that day; a page about the agency itself has no such date.
    const d = doc(p), t = d.querySelectorAll(".byline time, .checked > time");
    if (p.type === "Article") assert.equal(t[0], d.querySelector(".page-head .byline time"), `${p.path}: under its title`);
    else assert.ok(t.length === 1 || !d.querySelector(".sources"), p.path);
    for (const x of t) assert.deepEqual([x.getAttribute("datetime"), x.textContent], [p.updated, longDate(p.updated)], p.path);
    assert.equal(contentLd(p, SITE)["@graph"][0].dateModified, p.updated);
  }
  assert.equal(longDate("2026-12-23"), "23 December 2026");
});

test("«Jersey, Channel Islands» is said once at most in the words of a page: the description, the data and the footer say it on all", () => {
  for (const p of FIXED) {
    assert.ok(doc(p).querySelector("main").textContent.split("Jersey, Channel Islands").length <= 2, p.path);
    if (p.type === "Service") assert.match(JSON.stringify(contentLd(p, SITE)), /Jersey, Channel Islands/, p.path);
  }
});

test("a page in chapters: its bar leads to every part, in order, and no two parts in a row use the same mould but the plain one", () => {
  const chaptered = PAGES.filter(p => p.html.includes('class="chapters'));
  assert.ok(chaptered.length);
  for (const p of chaptered) {
    const d = doc(p), parts = [...d.querySelectorAll(".chapters > section[id]:not(.sources)")];
    if (p.path === "/about") assert.equal(d.querySelector(".parts"), null, "too short for one");
    else assert.deepEqual([...d.querySelectorAll(".parts li a")].map(a => a.getAttribute("href")), parts.map(s => "#" + s.id), p.path);
    const moulds = parts.map(s => s.className.match(/figure|list|voiced|friday/)?.[0]);
    moulds.forEach((m, i) => assert.ok(!m || m !== moulds[i + 1], `${p.path}: ${parts[i].id}`));
  }
});

test("internal links and anchors exist, and every page is linked from another", () => {
  const paths = new Set(["/", "/properties", ...PAGES.map(p => p.path)]), linked = new Set();
  const ids = Object.fromEntries(PAGES.map(p => [p.path, new Set([...doc(p).querySelectorAll("[id]")].map(e => e.id))]));
  for (const p of PAGES) for (const a of doc(p).querySelectorAll("a")) {
    const href = a.getAttribute("href");
    if (/^(https:|mailto:|tel:\+44(1534727582|7797718199)$)/.test(href)) continue;
    if (href.startsWith("#")) { assert.ok(doc(p).getElementById(href.slice(1)), `${p.path} ${href}`); continue; }
    const u = new URL(href, SITE);
    if (/^\/register#(rent|sale|business|premises)$/.test(href)) u.hash = ""; // not a place on the page: what they come from, for its first question (site/apply.js)
    if (href === "/properties?region=international") continue; // the one kind of the catalogue without a page of its own
    assert.ok(href.startsWith("/") && !u.search && paths.has(u.pathname), `${p.path} links to ${href}`);
    if (u.hash) assert.ok(ids[u.pathname].has(u.hash.slice(1)), `${p.path} links to ${href}`);
    if (u.pathname !== p.path) linked.add(u.pathname);
  }
  // The alerts are offered only while they are open: the home page, the catalogue and the registration ask first.
  if (pages.homeHtml({ PUB: [], TEAM: [], savedSearches: true }).includes('href="/alerts"')) linked.add("/alerts");
  for (const p of PAGES) assert.ok(linked.has(p.path), `nothing links to ${p.path}`);
});

test("every source listed is cited in the text, and every one cited is listed, over https", () => {
  const known = Object.fromEntries(Object.entries(SOURCES).map(([k, [, url]]) => [url, k]));
  for (const p of PAGES) {
    const d = doc(p), keys = as => [...new Set(as.map(a => known[a.getAttribute("href")]).filter(Boolean))].sort();
    if (d.querySelector(".sources")) assert.deepEqual(keys([...d.querySelectorAll("a")].filter(a => !a.closest(".sources ol"))), keys([...d.querySelectorAll(".sources li a")]), p.path);
    if (d.querySelector(".sources")) assert.match(d.querySelector(".sources").textContent, /[Cc]hecked \d+ \w+ 20\d\d\./, p.path);
  }
  for (const [k, [name, url]] of Object.entries(SOURCES)) {
    assert.ok(name && url.startsWith("https://"), k);
    assert.ok(PAGES.some(p => p.html.includes(`href="${url}"`)), `${k} is not used`);
  }
});

// Facts that are wrong, out of date or not confirmed by Hampton Estates (plan, "NO PUBLICAR").
const FORBIDDEN = [/[–—]/, /TO CONFIRM/, /registered (residential )?status/i, /four (residential )?statuses/i, /no sale/i, /no fee/i, /10% deposit/i,
  /maximum deposit/i, /3 (percentage )?points/i, /£144,500|£429,500/, /£1,090,000|£502,000/, /business broker/i, /\bbroker/i, /(?<!agent's fee or )commission/i,
  /rent safe/i, /accredited/i, /hamptons/i, /belfast/i, /property management/i, /collect (the )?rent/i, /opening hours|9 ?am|5 ?pm/i, /portuguese/i, /ombudsman/i,
  /three to five weeks/i, /binds? (you|the seller) to sell/i, /recommend (us|hampton)/i, /\b(best|leading|trusted|seamless|stunning|nestled)\b/i];
test("nothing forbidden or unconfirmed in any page, its metadata or llms.txt", () => {
  for (const p of PAGES) {
    if (p.path === "/privacy") continue; // the legal notice, as approved: not a claim about our service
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

test("head: canonical, unique description and JSON-LD by the organisation", async () => {
  for (const p of FIXED) {
    const page = await contentPage(req(p.path), env, p), d = new JSDOM(`<head>${page.head}</head>`).window.document;
    assert.equal(page.shell, true);
    assert.equal(page.headers.get("cache-control"), p.today ? "no-store" : "public, max-age=300", p.path);
    assert.equal(page.headers.get("x-robots-tag"), null);
    assert.equal(d.querySelector("link[rel=canonical]").href, SITE + p.path);
    const graph = JSON.parse(d.querySelector("script").textContent)["@graph"], agency = { "@id": `${SITE}/#agency` };
    assert.deepEqual(graph[0].publisher, agency);
    if (p.type === "Article") {
      assert.deepEqual(graph[0].author, agency);
      assert.ok(graph[0].datePublished === p.published && p.published <= p.updated, p.path);
      const shown = [...doc(p).querySelectorAll(".byline time, .checked span time")].map(t => t.getAttribute("datetime"));
      assert.deepEqual(shown, [...new Set([p.updated, p.published])], "and it is shown, once if it is the same day");
    }
    if (p.type === "Service") assert.deepEqual(graph.find(n => n["@type"] === "Service").provider, agency);
    assert.ok(graph.some(n => n["@type"] === p.type), p.path);
    assert.doesNotMatch(JSON.stringify(graph), /FAQPage|HowTo|Rating|Review|undefined/);
    assert.deepEqual(graph.at(-1).itemListElement.map(x => x.item), p.crumbs.map(([, path]) => SITE + path));
  }
  assert.equal((await contentPage(new Request("https://x.pages.dev/sell"), env, PAGES[0])).headers.get("x-robots-tag"), "noindex");
});

test("llms.txt: the address, the phone and every published page once", async () => {
  const r = llms({ request: req("/llms.txt"), env }), text = await r.text();
  assert.equal(r.headers.get("content-type"), "text/plain; charset=utf-8");
  for (const s of ["42 Bath Street, St Helier, Jersey JE2 4ST", "01534 727582", `${SITE}/properties)`]) assert.ok(text.includes(s), s);
  for (const p of PAGES) assert.equal(text.split(`(${SITE}${p.path})`).length, 2, p.path);
});

// ---------- the property categories ----------
const add = (env, id, over) => { seedListing(env, { id, title: `Listing ${id}`, ...over }); seedMedia(env, { id: "A" + id.replace(/\D/g, "").padStart(5, "0"), listing_id: id }); };
const RENT = { operation: "rent", availability: "to_let", sale_price: null, rent: 1900, rent_period: "month" };
function world() {
  const live = { ...makeEnv(), SITE_URL: SITE };
  add(live, "HE-R001", { updated_at: "2026-12-01T09:00:00.000Z" });
  add(live, "HE-R002", { property_type: "Registered Lodging House", updated_at: "2026-12-05T09:00:00.000Z" });
  add(live, "HE-R003", RENT);
  add(live, "HE-C004", { use: "commercial", property_type: "Coffee Shop" });
  add(live, "HE-C005", { use: "commercial", property_type: "Registered Lodging House" });
  add(live, "HE-C006", { ...RENT, use: "commercial", property_type: "Shop" });
  add(live, "HE-I007", { country: "France", location: "Normandy" });
  add(live, "HE-R008", { published: 0 });
  seedListing(live, { id: "HE-R009", title: "No photo yet" });
  return live;
}
const category = op => CATEGORIES.find(p => p.op === op);
const show = async (live, op) => { const page = await contentPage(req(category(op).path), live, category(op));
  return { page, d: new JSDOM(`<head>${page.head}</head><body><main>${page.main}</main></body>`).window.document }; };
const cards = d => [...d.querySelectorAll("a.card")].map(a => a.getAttribute("href").replace("/p/", "")).sort();

test("each category shows its Jersey listings: a lodging house for sale is commercial too; nothing abroad, to let as for sale, or hidden", async () => {
  const live = world();
  assert.deepEqual(cards((await show(live, "sale")).d), ["HE-R001", "HE-R002"]);
  assert.deepEqual(cards((await show(live, "business")).d), ["HE-C004", "HE-C005", "HE-C006", "HE-R002"]);
  // Premises to rent are not for sale: under them, with their own heading, and out of the count.
  const lets = (await show(live, "business")).d.querySelector("#grid .near");
  assert.deepEqual([lets.querySelector("h2").textContent, cards(lets)], ["Commercial property to rent", ["HE-C006"]]);
  assert.deepEqual(cards((await show(live, "rent")).d), ["HE-R003"]);
  // Beside each kind, how many its page shows.
  const { d } = await show(live, "business");
  assert.deepEqual([...d.querySelectorAll(".op-buttons a")].map(a => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")]),
    [["Homes for sale2", "/properties/for-sale", null], ["Homes to rent1", "/properties/to-rent", null], ["Businesses for sale3", "/properties/commercial", "page"], ["Outside Jersey1", "/properties?region=international", null]]);
});

test("a category with listings: one h1, cards that work without the app, an ItemList of the same cards, never stored", async () => {
  for (const p of CATEGORIES) {
    const { page, d } = await show(world(), p.op);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("cache-control"), "no-store");
    assert.equal(d.querySelector("meta[name=robots]"), null);
    assert.equal(d.querySelector("link[rel=canonical]").href, SITE + p.path);
    assert.equal(d.querySelectorAll("h1").length, 1);
    assert.equal(d.querySelectorAll("main button, main input, main .empty").length, 0);
    for (const img of d.querySelectorAll(".card img")) assert.ok(img.alt === "" && img.getAttribute("width") && img.getAttribute("height"));
    const [node] = JSON.parse(d.querySelector("script").textContent)["@graph"];
    assert.equal(node["@type"], "CollectionPage");
    assert.deepEqual(node.mainEntity.itemListElement.map(x => [x.url, x.name]),
      [...d.querySelectorAll(".group a.card")].map(a => [SITE + a.getAttribute("href"), a.querySelector("h3").textContent]));
  }
});

test("an empty category: 200, its words, the register link and noindex; out of the sitemap until it has a listing", async () => {
  const live = world(), map = async () => (await sitemapResponse(req("/sitemap.xml"), live)).text();
  assert.match(await map(), /\/properties\/to-rent<\/loc>/);
  assert.ok((await map()).includes(`${SITE}/properties/commercial</loc><lastmod>2026-12-24</lastmod>`), "its text is newer than its lodging house");
  live.DB.raw.prepare("UPDATE listings SET published = 0 WHERE id = 'HE-R003'").run();
  const { page, d } = await show(live, "rent");
  assert.equal(page.status, 200);
  assert.equal(d.querySelector("meta[name=robots]").content, "noindex");
  assert.match(d.querySelector(".empty").textContent, /We have no homes to rent in Jersey on the website today\./);
  assert.equal(d.querySelector(".empty a").getAttribute("href"), "/register#rent");
  assert.ok(d.querySelector("#status .copy"), "its guide stays");
  assert.deepEqual(JSON.parse(d.querySelector("script").textContent)["@graph"][0].mainEntity.itemListElement, []);
  assert.ok(!(await map()).includes("/properties/to-rent"), "the shop to let is not a home to rent");
});

test("/sell opens with the owner's home, no parish chosen for them; the homes we sell come later, and never the one of the front page", async t => {
  const page = async live => { const r = await contentPage(req("/sell"), live, PAGES.find(p => p.path === "/sell"));
    return new JSDOM(`<main>${await r.main()}</main>`).window.document.querySelector("main"); };
  const live = world(), shown = d => [...d.querySelectorAll(".shown")].map(a => a.getAttribute("href"));
  add(live, "HE-R010", { updated_at: "2026-11-01T09:00:00.000Z" });
  const full = await page(live), top = full.querySelector(".your-home");
  assert.equal(top.querySelector("img, [checked], option"), null);
  assert.deepEqual([...top.querySelectorAll("[type=radio]")].map(i => i.value).length, 12);
  assert.equal(top.querySelector("a.btn").getAttribute("href"), "/valuations#sell", "and without JavaScript the button leads to the form");
  const lead = new JSDOM(`<main>${await homePage(req("/"), live).main()}</main>`).window.document.querySelector(".hero-home").getAttribute("href");
  assert.ok(shown(full).length && !shown(full).includes(lead), "not the home that opens the front page");
  assert.ok(shown(full).every(h => /HE-R0(01|10)$/.test(h)), "nor a lodging house, a café or one abroad");
  live.DB.raw.prepare("UPDATE listings SET published = 0").run();
  const none = await page(live);
  assert.deepEqual([shown(none), none.querySelectorAll(".chapter").length], [[], full.querySelectorAll(".chapter").length]);
  t.mock.method(console, "error", () => {});
  assert.deepEqual(shown(await page({ ...live, DB: { prepare: () => { throw new Error("D1 is down"); } } })), []);
});

test("no photo of ours is the face of every page: on two at most, apart from the lists; /about has a garden, and none of a business is on /sell-a-business", async () => {
  const live = world(), seen = {}, wide = { width: 2000, height: 1300 };
  ["HE-R011", "HE-R012", "HE-R013"].forEach((id, i) => {
    seedListing(live, { id, title: `Home ${id}`, updated_at: `2026-11-0${i + 1}T09:00:00.000Z` });
    ["Front", "Garden and terrace", "Bathroom"].forEach((label, n) => seedMedia(live, { ...wide, width: 2000 + i, id: `B${id.slice(-2)}00${n}`, listing_id: id, label, position: n }));
  });
  for (const path of ["/", "/sell", "/landlords", "/sell-a-business", "/about", "/contact"]) {
    const page = path === "/" ? homePage(req(path), live) : await contentPage(req(path), live, PAGES.find(p => p.path === path));
    const d = new JSDOM(`<main>${typeof page.main === "function" ? await page.main() : page.main}</main>`).window.document;
    // The small ones beside a parish, on the front page, are a list.
    const photos = new Set([...d.querySelectorAll(".ph img[src^='/media/']")].filter(i => !i.closest(".index, .rows, [data-p]")).map(i => i.getAttribute("src").replace(/\?.*/, "")));
    seen[path] = [...photos];
  }
  const all = Object.values(seen).flat();
  for (const photo of new Set(all)) assert.ok(all.filter(x => x === photo).length <= 2, `${photo}: ${Object.keys(seen).filter(p => seen[p].includes(photo))}`);
  assert.deepEqual(seen["/about"], ["/media/B13001"], "the garden of the largest file, not a cover nor a bathroom");
  assert.equal(seen["/sell"].length, 2);
  assert.deepEqual(seen["/sell-a-business"], []);
});

test("a large figure is said once in its part, all of one size and measured by its own letters, with no full stop after its words", () => {
  for (const p of PAGES) for (const s of doc(p).querySelectorAll(".chapter.figure")) {
    const most = parseFloat(s.querySelector(".figures").style.getPropertyValue("--most"));
    for (const li of s.querySelectorAll(".figures li")) {
      const figure = li.querySelector("b"), n = figure.textContent;
      assert.ok(most >= parseFloat(figure.style.getPropertyValue("--w")), `${p.path} ${n}`);
      assert.doesNotMatch(li.textContent, /\.$/, `${p.path} ${n}`);
      for (const c of n.replace(/\s/g, "")) if (c !== "m") assert.notEqual(pages.fitLine(c), pages.fitLine("m"), `${c} is not in LETTERS`);
      if (["/sell", "/landlords", "/sell-a-business"].includes(p.path)) assert.ok(!s.querySelector(".copy").textContent.includes(n), `${p.path} says ${n} again`);
    }
  }
});

test("the median at the end of /sell is the one of the table in /valuations", () => {
  const [sell, valuations] = ["/sell", "/valuations"].map(path => doc(PAGES.find(p => p.path === path)));
  const row = [...valuations.querySelectorAll("table:has(#t-median) tbody tr")].find(r => r.textContent.startsWith("3-bedroom house"));
  assert.ok(sell.querySelector(".closing").textContent.includes(row.querySelector("td").textContent));
});

test("the pages of businesses are in the darker blue, and no other", async () => {
  const live = world(), dark = [];
  for (const p of PAGES) if ((await contentPage(req(p.path), live, p)).trade) dark.push(p.path);
  assert.deepEqual(dark.sort(), ["/properties/commercial", "/sell-a-business"]);
});

test("/sell-a-business lists what we sell today and /landlords shows what we let, and they say nothing without any or without D1", async t => {
  const page = async (live, path) => new JSDOM(`<main>${await (await contentPage(req(path), live, PAGES.find(p => p.path === path))).main()}</main>`).window.document;
  const live = world(), rows = d => [...d.querySelectorAll(".board li a")].map(a => [a.getAttribute("href"), ...[...a.children].map(c => c.textContent.replace(/\u00a0/g, " "))]);
  live.DB.raw.prepare("UPDATE listings SET parish = 'St Helier', title = 'Café <b>Mar</b>' WHERE id = 'HE-C004'").run();
  live.DB.raw.prepare("UPDATE listings SET availability = 'sold' WHERE id = 'HE-R002'").run();
  const business = rows(await page(live, "/sell-a-business"));
  assert.deepEqual(business.map(r => r[0]).sort(), ["/p/HE-C004", "/p/HE-C005"], "not the one sold, nor the shop to let");
  assert.deepEqual(business.find(r => r[0] === "/p/HE-C004").slice(1, 3), ["Café <b>Mar</b>", "St Helier"], "as text");
  assert.deepEqual([...(await page(live, "/landlords")).querySelectorAll(".shown")].map(a => [a.getAttribute("href"), a.textContent.trim().replace(/\s+/g, " ")]), [["/p/HE-R003", "Listing HE-R003 St Saviour £1,900 pcm"]]);
  live.DB.raw.prepare("UPDATE listings SET published = 0").run();
  t.mock.method(console, "error", () => {});
  for (const env of [live, { ...live, DB: { prepare: () => { throw new Error("D1 is down"); } } }]) for (const path of ["/sell-a-business", "/landlords", "/about"])
    assert.equal((await page(env, path)).querySelector("#now, .board, .shown, .showing"), null, path);
});

// The same slip came back in four reviews, each time on another page: so, on all of them at once.
test("no page gives a price without its state, or a name with the dash as it was typed", () => {
  const photos = [1, 2, 3].map(i => ({ src: `/media/M${i}`, thumb: `/media/M${i}?thumb`, alt: "", width: 1600, height: 1000, caption: i === 2 ? "Garden" : "" }));
  const at = (i, o = {}) => ({ id: `HE-R00${i}`, title: `Offered ${i} - King Street`, region: "jersey", parish: "St Helier", place: "St Helier", operation: "sale", use: "residential", status: "Under offer",
    beds: 3, baths: 1, type: "House", salePrice: 611000 + i, currency: "GBP", image: photos[0].src, thumb: photos[0].thumb, photos, summary: ["Near the sea"], description: ["It is a home."], specs: [], floorplans: [], viewingsEnabled: true, ...o });
  const shop = { use: "commercial", type: "Coffee Shop", beds: null, baths: null }, let_ = i => ({ operation: "rent", salePrice: null, rent: 3710 + i, rentPeriod: "month" });
  const PUB = pages.publicProps([at(1), at(2), at(3), at(4, shop), at(5, shop), at(6, let_(6)), at(7, { ...shop, ...let_(7) })]), state = { PUB, TEAM: [], savedSearches: false, site: SITE, categories: {} };
  const drawn = [["/", pages.homeHtml(state)], ["not found", pages.notFoundHtml(PUB)], ...PUB.map(p => [`/p/${p.id}`, pages.detailHtml(state, p)]),
    ...["all", "sale", "rent", "business"].map(op => [`list: ${op}`, pages.catalogHtml({ ...state, filter: { ...pages.NO_FILTER, op } })]), ["nothing found", pages.catalogHtml({ ...state, filter: { ...pages.NO_FILTER, op: "sale", beds: 4 } })],
    ...PAGES.filter(p => p.today).map(p => [p.path, p.today(PUB, new URL(SITE + p.path))])];
  let seen = 0;
  for (const [where, html] of drawn) {
    const main = new JSDOM(`<main>${html}</main>`).window.document.querySelector("main");
    for (const e of main.querySelectorAll(".num")) if (/^£(611,00\d|3,71\d)/.test(e.textContent)) { seen++; assert.match(e.textContent, /Under offer$/, `${where}: ${e.outerHTML.slice(0, 120)}`); }
    assert.doesNotMatch(main.textContent, / - King Street|under offer in /i, where);
  }
  assert.ok(seen > 50, `${seen}`);
  // Of what is gone nobody asks the price, and without a summary it is still said in English.
  const gone = pages.publicProps([at(1, { status: "Sold", salePrice: null, summary: [] }), at(2, { ...shop, status: "Sold", salePrice: null, summary: [] }), at(3, { ...let_(3), status: "Let agreed", rent: null, summary: [] })]);
  for (const html of [pages.homeHtml({ ...state, PUB: gone }), pages.catalogHtml({ ...state, PUB: gone, filter: pages.NO_FILTER }), ...gone.map(p => pages.detailHtml({ ...state, PUB: gone }, p))])
    assert.doesNotMatch(new JSDOM(`<main>${html}</main>`).window.document.querySelector("main").textContent, /Ask us for the price|sold in |let agreed in /i);
  // On /sell, the two that can still be had, though they come last in the panel's order or first.
  const sell = PAGES.find(p => p.path === "/sell"), shown = list => [...new JSDOM(sell.today(pages.publicProps(list), new URL(SITE))).window.document.querySelectorAll(".showing .shown")].map(a => a.getAttribute("href")).sort();
  for (const free of [[2, 3], [3, 4], [2, 4]]) assert.deepEqual(shown([1, 2, 3, 4].map(i => at(i, { status: free.includes(i) || i === 1 ? "For sale" : "Under offer" }))), free.map(i => `/p/HE-R00${i}`));
});

test("a page about selling, or about letting, opens the valuation form with that answered, from every one of its links", () => {
  for (const [to, paths] of [["#sell", ["/sell", "/sell-a-business", "/properties/for-sale", "/properties/commercial"]], ["#let", ["/landlords", "/properties/to-rent", "/guides/jersey-landlord-rules"]]]) for (const path of paths) {
    const links = [...doc(PAGES.find(p => p.path === path)).querySelectorAll('a[href^="/valuations"]')].map(a => a.getAttribute("href")).filter(h => h !== "/valuations#value");
    assert.ok(links.length, path); assert.deepEqual([...new Set(links)], [`/valuations${to}`], path);
  }
});

test("the buying guide: homes of ours between its parts, the price of the address in its calculator, and the same words without either", async () => {
  const live = world(), p = PAGES.find(x => x.path === "/guides/buying-property-in-jersey");
  const page = async (query = "") => new JSDOM(`<main>${await (await contentPage(req(p.path + query), live, p)).main()}</main>`).window.document;
  const plain = await page(), priced = await page("?price=675000");
  assert.deepEqual([plain, priced].map(d => d.querySelector("#duty-price").getAttribute("value")), ["500,000", "675,000"]);
  assert.equal(priced.querySelectorAll(".shown").length, plain.querySelectorAll(".shown").length);
  live.DB.raw.prepare("UPDATE listings SET published = 0").run();
  const none = await page();
  assert.deepEqual([none.querySelectorAll(".shown").length, none.querySelectorAll(".chapter").length], [0, plain.querySelectorAll(".chapter").length]);
  for (const path of [p.path, "/guides/jersey-housing-qualifications"]) assert.ok(doc(PAGES.find(x => x.path === path)).querySelector(`[id^="who"] a[href="${SOURCES.highValue[1]}"]`), path);
});

test("the privacy notice: every heading has its link beside it", () => {
  const d = doc(PAGES.find(p => p.path === "/privacy")), links = [...d.querySelectorAll(".toc a")];
  assert.deepEqual(links.map(a => [a.textContent, a.getAttribute("href")]), [...d.querySelectorAll(".legal-page h2")].map(h => [h.textContent, `#${h.id}`]));
});

test("a category when D1 fails: 503, never stored", async t => {
  const down = () => { throw new Error("D1 is down"); }, errors = t.mock.method(console, "error", () => {});
  const env503 = { ...world(), DB: { prepare: () => ({ bind: down, all: async () => down(), first: async () => down() }), batch: async () => down() },
    ASSETS: { fetch: async () => new Response("<!doctype html><title>plain</title>", { headers: { "content-type": "text/html" } }) } };
  const r = await onRequestGet({ request: req("/properties/for-sale"), env: env503, next: () => assert.fail("the page exists") });
  assert.deepEqual([r.status, r.headers.get("cache-control")], [503, "no-store"]);
  assert.equal(errors.mock.callCount(), 1);
});

// ---------- the forms with a page of their own ----------
test("/valuations: the form is in the HTML with the valuation chosen, what is required said, and the phone beside it", () => {
  const d = doc(PAGES.find(p => p.path === "/valuations")), form = d.querySelector("#request form.owner-form");
  assert.equal(form.querySelector("[name=valuation_requested]").checked, true);
  assert.deepEqual([...new Set([...form.elements].map(c => c.name).filter(Boolean))], ["address", "operation", "name", "email", "phone", "valuation_requested"], "the home first");
  for (const name of ["name", "phone", "email", "address", "operation"]) {
    const c = form.querySelector(`[name=${name}]`), label = (d.querySelector(`label[for="${c.id}"]`) ?? c.closest("fieldset").querySelector("legend")).textContent;
    assert.deepEqual([c.required, /\((required|optional)\)/.test(label)], [true, false], label); // only what can be left out is marked
    if (c.hasAttribute("aria-describedby")) assert.ok(d.getElementById(c.getAttribute("aria-describedby")));
  }
  assert.equal(form.querySelector("button").disabled, true, "nothing can be sent before the script is there");
  assert.equal(form.method, "post");
  assert.ok(d.querySelector('#request a[href="tel:+441534727582"]'));
  // Who answers is seen before the first field, and what comes after sending is said, without a time nobody has promised.
  const faces = d.querySelector("#people");
  assert.equal(faces.querySelectorAll("img").length, 2); assert.ok(faces.compareDocumentPosition(form) & 4);
  assert.doesNotMatch(d.querySelector(".asked.next").textContent, /day|hour|visit/);
  assert.ok(d.querySelector('script[data-shell][src="/form-page.js"]'));
});

test("/contact: the phone, the place of the viewing form and, without JavaScript, the phone and the email", () => {
  const d = doc(PAGES.find(p => p.path === "/contact")), box = d.querySelector("#viewing [data-form=booking]");
  assert.ok(box.querySelector('a[href="tel:+441534727582"]') && box.querySelector('a[href^="mailto:"]'));
  assert.equal(d.querySelector(".phone-name").textContent, "01534 727582");
  assert.ok(d.querySelector('.call-us .email-name a[href^="mailto:"]'), "and the email under it");
  assert.equal(d.querySelector("main").textContent.split("42\u00a0Bath\u00a0Street").length + d.querySelector("main").textContent.split("42 Bath Street").length, 3, "the address, once: the footer has it in full");
  assert.ok(d.querySelector('script[data-shell][src="/form-page.js"]'));
});

test("the old addresses lead to pages that exist", async () => {
  const html = readFileSync(at("site/index.html"), "utf8");
  // «How did you hear about us?» is not asked until the privacy notice names it. To ask it: revert the commit of this line.
  for (const file of ["site/index.html", "site/owner.js", "site/apply.js"]) assert.doesNotMatch(readFileSync(at(file), "utf8"), /heard/);
  const moved = JSON.parse(html.match(/const to = (\{.*?\})\[location\.hash/)[1]);
  assert.deepEqual(Object.keys(moved), ["#/apply", "#/privacy", "#/alerts"]);
  for (const path of Object.values(moved)) assert.ok(PAGES.some(p => p.path === path), path);
  // The general viewing form left the home page (/#book) for /contact.
  assert.match(html, /location\.hash === "#book"[\s\S]{0,120}\/contact\$\{location\.search\}#viewing/);
});
