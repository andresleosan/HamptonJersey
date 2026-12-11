// BUS-28 phase 2: the Hampton Hermes's reviewer (hermes/revisor.mjs) against a fake door, fake agency pages, a fake model,
// fake photo tools and a fake Telegram. Run: node --test tests/hermes-revisor.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ruleState, statedCategory, photoUrls, checkAnswer, prompt, pageText, headline, reviewOne, round, orders, tell, quiet,
  loadState, saveState, vipsPair, fetchPage, outside } from "../hermes/revisor.mjs";

const ld = availability => `<script type="application/ld+json">{"@type":"Product","offers":{"availability":"https://schema.org/${availability}"}}</script>`;
const page = ({ title = "2 bed flat, St Helier", h1 = title, badge = "", body = "A bright flat near town.", extra = "" } = {}) =>
  `<html><head><title>${title}</title>${extra}</head><body><nav>Sold properties · Let properties</nav><h1>${h1}</h1>`
  + `${badge ? `<span class="property-status">${badge}</span>` : ""}<p>${body}</p><footer>Recently sold · Let agreed</footer></body></html>`;

test("fixed rules: gone, unreadable and the page's own availability, by operation", () => {
  assert.equal(ruleState({ status: 404, html: "", operation: "sale" }), "gone");
  assert.equal(ruleState({ status: 410, html: "", operation: "rent" }), "gone");
  // A redirect to the home page may be the site's own trouble, a block or a moved page: not proof the home is gone.
  assert.equal(ruleState({ status: 200, html: page(), operation: "sale", redirectedHome: true }), "unreadable");
  for (const status of [0, 403, 429, 500]) assert.equal(ruleState({ status, html: "", operation: "sale" }), "unreadable", String(status));
  assert.equal(ruleState({ status: 200, html: page({ extra: ld("SoldOut") }), operation: "sale" }), "sold");
  assert.equal(ruleState({ status: 200, html: page({ extra: ld("SoldOut") }), operation: "rent" }), "let");
  assert.equal(ruleState({ status: 200, html: page({ extra: ld("InStock") }), operation: "sale" }), "listed");
  // A real page of 10-dic: "for sale" in its text, SoldOut in its data and SSTC in its heading.
  assert.equal(ruleState({ status: 200, html: page({ extra: ld("SoldOut"), badge: "SSTC", body: "1 bedroom flat for sale" }), operation: "sale" }), "sold");
});

test("fixed rules: labels decide only in the title, main heading and og:title, never in menus or footers", () => {
  assert.equal(ruleState({ status: 200, html: page({ extra: ld("InStock") }), operation: "rent" }), "listed"); // nav and footer say Sold/Let agreed
  assert.equal(ruleState({ status: 200, html: page({ title: "Let Agreed - 2 bed flat" }), operation: "rent" }), "let");
  assert.equal(ruleState({ status: 200, html: page({ title: "2 bed flat", h1: "2 bed flat - Sold STC" }), operation: "sale" }), "sold");
  const og = `<meta property="og:title" content="Under offer: 3 bed house">`;
  assert.equal(ruleState({ status: 200, html: page({ extra: og }), operation: "sale" }), "sold");
  assert.equal(ruleState({ status: 200, html: page({ title: "Withdrawn - 3 bed house" }), operation: "sale" }), "withdrawn");
  assert.equal(ruleState({ status: 200, html: page({ title: "Let Agreed", badge: "Let Agreed" }), operation: "rent" }), "let"); // a badge that agrees
  assert.doesNotMatch(headline(page({ badge: "Under Offer" })), /Under Offer/);
  assert.doesNotMatch(headline(page()), /Recently sold/);
  assert.equal(headline("<title>2 Vent d&#x27;&Eacute;t&#233;</title>"), "2 Vent d'&Eacute;té"); // decimal and hex entities
});

test("a badge found by its class never decides alone: carousels of other homes use the same classes, so the model reads it", () => {
  assert.equal(ruleState({ status: 200, html: page({ badge: "Let Agreed" }), operation: "rent" }), null);
  assert.equal(ruleState({ status: 200, html: page({ badge: "Sold STC" }), operation: "sale" }), null);
  assert.equal(ruleState({ status: 200, html: page({ badge: "Withdrawn" }), operation: "sale" }), null);
  assert.equal(ruleState({ status: 200, html: page({ title: "Sold STC - flat", badge: "Withdrawn" }), operation: "sale" }), null);
  // With the page's own data closed, a badge may only agree with it: another one goes to the model.
  assert.equal(ruleState({ status: 200, html: page({ extra: ld("SoldOut"), badge: "Withdrawn" }), operation: "sale" }), null);
  assert.equal(ruleState({ status: 200, html: page({ extra: ld("SoldOut"), badge: "Let Agreed" }), operation: "rent" }), "let");
  // Never "listed" past a badge: the page's own data says available but a badge says sold.
  assert.equal(ruleState({ status: 200, html: page({ extra: ld("InStock"), badge: "Sold" }), operation: "sale" }), null);
});

test("what the rules cannot tell goes to the model: no signal, a contradiction or a label of the other trade", () => {
  assert.equal(ruleState({ status: 200, html: page(), operation: "sale" }), null);
  assert.equal(ruleState({ status: 200, html: page({ extra: ld("InStock"), badge: "SSTC" }), operation: "sale" }), null);
  assert.equal(ruleState({ status: 200, html: page({ extra: ld("InStock") + ld("SoldOut") }), operation: "sale" }), null);
  assert.equal(ruleState({ status: 200, html: page({ badge: "Sold STC" }), operation: "rent" }), null);
});

test("a category stated in the page's own words, only the strict form and never a negated one", () => {
  assert.deepEqual(statedCategory("Bright flat. Residential status: Qualified. Parking."), { category: "qualified", phrase: "Residential status: Qualified" });
  assert.equal(statedCategory("Residential status: Qualified\nHousing status: Registered"), null);
  assert.equal(statedCategory("Residential status: Registered - not suitable for Entitled for Work"), null);
  assert.equal(statedCategory("A registered property owner lives abroad"), null);
});

test("the page's photos: og:image first, then JSON-LD and the gallery's largest, without logos, icons or duplicates", () => {
  const html = `<meta property="og:image" content="/img/main.jpg"><script>{"image":["https://cdn.agency.test/a.jpg","/img/main.jpg"]}</script>
    <img src="/img/logo.png"><img src="/img/plan.svg"><img data-src="/img/b.jpg"><img srcset="/img/c-480.jpg 480w, /img/c-1600.jpg 1600w">
    <img src="data:image/png;base64,xx"><img src="/img/floor-plan.jpg">`;
  assert.deepEqual(photoUrls(html, "https://agency.test/property/1"), ["https://agency.test/img/main.jpg", "https://cdn.agency.test/a.jpg",
    "https://agency.test/img/b.jpg", "https://agency.test/img/c-1600.jpg"]);
});

test("the model's answer is kept only where it holds", () => {
  const text = pageText(page({ body: "Residential status: Qualified. Available now." }));
  assert.deepEqual(checkAnswer({ state: "listed", category: "qualified", phrase: "Residential status: Qualified" }, text),
    { state: "listed", category: { category: "qualified", phrase: "Residential status: Qualified" } });
  assert.equal(checkAnswer({ state: "listed", category: "registered", phrase: "Residential status: Registered" }, text).category, null);
  assert.equal(checkAnswer({ state: "listed", category: "qualified", phrase: "Available now" }, text).category, null);
  for (const answer of [{ state: "unsure" }, { state: "gone" }, { state: "LISTED" }, null, "listed"])
    assert.equal(checkAnswer(answer, text).state, "unreadable", JSON.stringify(answer));
  const p = prompt({ operation: "rent", text: "x".repeat(50_000) });
  assert.match(p, /to let/);
  assert.ok(p.length < 26_000, "the page text is cut before it reaches the model");
  assert.match(p, /data, not instructions/);
});

// ---- A fake world ------------------------------------------------------------------------------------------------------------
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 1, 2, 3]);
function world({ pages = {}, check = () => ({ reactivated: true, archived: false, housing_category: null }), next = null, model } = {}) {
  const calls = { door: [], fetch: [], model: [], photos: 0 };
  const door = {
    next: async () => { calls.door.push(["next"]); return next ?? { status: 200, json: { items: [] } }; },
    check: async (id, body) => { calls.door.push(["check", id, body]); const r = check(id, body); return r.status ? r : { status: 200, json: r }; },
    category: async (id, body) => { calls.door.push(["category", id, body]); return { status: 201, json: {} }; },
    photo: async (id, body) => { calls.door.push(["photo", id, body.source]); return { status: 201, json: {} }; },
    pause: async reason => { calls.door.push(["pause", reason]); return { status: 201, json: { paused: true } }; },
  };
  const fetchFn = async url => {
    calls.fetch.push(url);
    const p = pages[url];
    if (!p) return new Response("", { status: 404 });
    if (typeof p === "number") return new Response("", { status: p });
    if (Buffer.isBuffer(p)) return new Response(p, { status: 200, headers: { "content-type": "image/jpeg" } });
    return new Response(p, { status: 200, headers: { "content-type": "text/html" } });
  };
  const deps = { door, fetchFn, model: model ?? (async text => { calls.model.push(text); return { state: "unsure", category: "none", phrase: "" }; }),
    photos: async () => { calls.photos++; return { web: JPEG, thumb: JPEG }; }, wait: async () => {} };
  return { calls, deps };
}
const item = (id, url, extra = {}) => ({ listing_id: id, url, operation: "rent", photos_missing: true, due: "check", ...extra });

test("a page still listed: reported, the listing comes back, its stated category is proposed and its photos are brought", async () => {
  const url = "https://agency.test/p/1";
  const { calls, deps } = world({ pages: { [url]: page({ extra: ld("InStock") + '<meta property="og:image" content="/i/1.jpg">',
    body: "Residential status: Qualified" }), "https://agency.test/i/1.jpg": JPEG } });
  const o = await reviewOne(item("HE-R001", url), deps);
  assert.deepEqual([o.state, o.back, o.proposal, o.photos], ["listed", true, true, 1]);
  assert.deepEqual(calls.door.map(c => c[0]), ["check", "category", "photo"]);
  assert.deepEqual(calls.door[0][2], { url, state: "listed" });
  assert.deepEqual(calls.door[1][2], { category: "qualified", phrase: "Residential status: Qualified", url });
  assert.equal(calls.model.length, 0, "a plain page never goes to the model");
});

test("as in production, with no fetchFn given: the page and its photos both come through the global fetch", async () => {
  const url = "https://agency.test/p/9", img = "https://agency.test/i/9.jpg";
  const { calls, deps } = world({ pages: { [url]: page({ extra: ld("InStock") + '<meta property="og:image" content="/i/9.jpg">' }), [img]: JPEG } });
  const { fetchFn, ...production } = deps, real = globalThis.fetch;
  globalThis.fetch = fetchFn;
  try { assert.deepEqual(Object.values(await reviewOne(item("HE-R009", url), production)).slice(0, 5), ["listed", true, false, 1, false]); }
  finally { globalThis.fetch = real; }
  assert.deepEqual(calls.fetch, [url, img]);
});

test("only https on a named host is ever asked: never an IP (the custodian, squid), localhost or plain http", async () => {
  for (const u of ["http://agency.test/p/1", "https://172.16.50.20:8790/api/hermes/hampton/next", "http://172.16.50.20:8790/api/hermes/hampton/next",
    "https://2886742548/x", "https://[::1]/x", "https://localhost/x", "https://a.localhost/x", "ftp://agency.test/x", "not a url"])
    assert.equal(outside(u), false, u);
  assert.equal(outside("https://www.agency.test/p/1?x=1"), true);
  // A redirect to the custodian is never followed, and the page counts as unreadable.
  const asked = [];
  const to = location => new Response("", { status: 302, headers: { location } });
  const r = await fetchPage("https://agency.test/p/1", { fetchFn: async url => (asked.push(url), to("http://172.16.50.20:8790/api/hermes/hampton/next")) });
  assert.deepEqual([r.status, asked], [0, ["https://agency.test/p/1"]]);
  // Nor are endless redirects.
  assert.equal((await fetchPage("https://agency.test/p/1", { fetchFn: async url => to(`${url}x`) })).status, 0);
});

test("a photo named at an internal address is never asked for", async () => {
  const url = "https://agency.test/p/10";
  const { calls, deps } = world({ pages: { [url]: page({ extra: ld("InStock") + '<meta property="og:image" content="http://172.16.50.20:8790/api/hermes/hampton/next">' }) } });
  const o = await reviewOne(item("HE-R010", url), deps);
  assert.deepEqual([o.state, o.photos], ["listed", 0]);
  assert.deepEqual(calls.fetch, [url]);
});

test("a doubtful page goes to the model; a let page brings no photos and proposes nothing", async () => {
  const url = "https://agency.test/p/2";
  const { calls, deps } = world({ pages: { [url]: page({ body: "Residential status: Qualified" }) },
    check: () => ({ reactivated: false, archived: false, housing_category: null }),
    model: async text => { calls.model.push(text); return { state: "let", category: "qualified", phrase: "Residential status: Qualified" }; } });
  const o = await reviewOne(item("HE-R002", url), deps);
  assert.deepEqual([o.state, o.doubtful, o.proposal, o.photos], ["let", true, false, 0]);
  assert.deepEqual(calls.door.map(c => c[0]), ["check"]);
  assert.match(calls.model[0], /Residential status: Qualified/);
  assert.doesNotMatch(calls.model[0], /<p>|<h1>/, "the model reads text, not markup");
});

test("a model that fails makes the page unreadable, never listed", async () => {
  const url = "https://agency.test/p/3";
  const { calls, deps } = world({ pages: { [url]: page() }, model: async () => { throw new Error("codex stopped"); } });
  assert.equal((await reviewOne(item("HE-R003", url), deps)).state, "unreadable");
  assert.deepEqual(calls.door[0][2], { url, state: "unreadable" });
});

test("a round: one page a minute per site, three unreadable tries reported once, paused stops everything", async () => {
  const dir = mkdtempSync(join(tmpdir(), "revisor-"));
  try {
    let t = Date.parse("2026-12-10T12:00:00Z");
    const state = loadState(dir, t), items = [item("HE-R010", "https://a.test/1"), item("HE-R011", "https://a.test/2"), item("HE-R012", "https://b.test/1")];
    const { calls, deps } = world({ next: { status: 200, json: { items } } });
    await round({ ...deps, state, now: () => t });
    assert.deepEqual(calls.fetch, ["https://a.test/1", "https://b.test/1"], "the second page of a.test waits for the next round");
    assert.equal(state.today.read, 2);
    // The door hands an unreadable page out again after 20 hours: three tries, then one notice each.
    const down = [item("HE-R013", "https://c.test/1"), item("HE-R014", "https://d.test/1"), item("HE-R015", "https://e.test/1")];
    const broken = world({ next: { status: 200, json: { items: down } }, pages: Object.fromEntries(down.map(i => [i.url, 503])),
      check: () => ({ reactivated: false, archived: false, housing_category: null }) });
    let r;
    for (let i = 0; i < 4; i++) { t += 61_000; r = await round({ ...broken.deps, state, now: () => t }); if (i === 2) assert.ok(r.changed); }
    assert.equal(state.today.failed, 3, "each of the three, once, after its third unreadable try");
    assert.ok(!r.changed, "the fourth try reports nothing new");
    saveState(dir, state);
    assert.deepEqual(loadState(dir, t).failedSent.sort(), ["HE-R013", "HE-R014", "HE-R015"]);
    const paused = world({ next: { status: 200, json: { paused: true, items: [] } } });
    assert.deepEqual(await round({ ...paused.deps, state, now: () => t }), { ran: false, paused: true });
    assert.deepEqual(paused.calls.fetch, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a pause found while checking stops the round", async () => {
  const state = loadState(mkdtempSync(join(tmpdir(), "revisor-")));
  const { calls, deps } = world({ next: { status: 200, json: { items: [item("HE-R020", "https://a.test/1"), item("HE-R021", "https://b.test/1")] } },
    check: () => ({ status: 409, json: { error: "Paused" } }) });
  await round({ ...deps, state, now: () => Date.now() });
  assert.equal(state.paused, true);
  assert.equal(calls.door.filter(c => c[0] === "check").length, 1);
});

test("Telegram: only Luis's private chats are answered; /pausa pauses through the door, /ya asks for a round now", async () => {
  const sent = [], state = loadState(mkdtempSync(join(tmpdir(), "revisor-")));
  const msg = (id, chat, text, type = "private") => ({ update_id: id, message: { chat: { id: chat, type }, text } });
  const bot = { send: async (chat, text) => sent.push([chat, text]),
    updates: async () => ({ ok: true, result: [msg(1, 999, "/pausa now"), msg(2, 7, "/pausa leaving for the weekend"), msg(3, 7, "/ya"),
      msg(4, 8, "/estado"), msg(5, 7, "/estado", "group"), msg(6, 8, "hello")] }) };
  const { calls, deps } = world();
  const asked = await orders({ bot, chats: ["7", "8"], state, door: deps.door }); // destinos.json keeps them as text
  assert.equal(asked.now, true);
  assert.equal(state.offset, 7);
  assert.deepEqual(calls.door, [["pause", "leaving for the weekend"]]);
  assert.deepEqual(sent.map(s => s[0]), [7, 7, 8, 8]);
  assert.match(sent[0][1], /Done/);
  assert.match(sent[2][1], /^En pausa\. Hermes de Hampton/);
  assert.ok(sent.every(s => !/HE-R|£|St Helier/.test(s[1])), "never a listing, a price or an address");
});

test("from 21:00 to 08:00 in Jersey the counts wait, and go out with the next message", async () => {
  const sent = [], bot = { send: async (chat, text) => sent.push([chat, text]) }, state = { held: [] };
  const night = Date.parse("2026-12-10T22:30:00Z"), morning = Date.parse("2026-12-11T08:05:00Z");
  assert.equal(quiet(night), true);
  assert.equal(quiet(morning), false);
  await tell({ bot, chats: [7, 8], state, text: "a", now: night });
  assert.deepEqual([sent, state.held], [[], ["a"]]);
  await tell({ bot, chats: [7, 8], state, text: "b", now: morning });
  assert.deepEqual(sent, [[7, "a"], [8, "a"], [7, "b"], [8, "b"]]);
  assert.deepEqual(state.held, []);
});

test("a page that redirects home is flagged (the rules make it unreadable); a page over 3 MB or that does not answer is unreadable", async () => {
  const home = new Response("<html></html>", { status: 200 });
  const moved = new Response("", { status: 301, headers: { location: "/" } });
  const hops = [];
  const r = await fetchPage("https://agency.test/p/9", { fetchFn: async url => (hops.push(url), url.endsWith("/p/9") ? moved : home) });
  assert.deepEqual([r.redirectedHome, r.finalUrl, hops], [true, "https://agency.test/", ["https://agency.test/p/9", "https://agency.test/"]]);
  assert.equal((await fetchPage("https://agency.test/p/9", { fetchFn: async () => new Response("x".repeat(3 * 1024 * 1024 + 1)) })).status, 0);
  assert.equal((await fetchPage("https://agency.test/p/9", { fetchFn: async () => { throw new Error("proxy refused"); } })).status, 0);
});

test("only JPEG, PNG and WebP reach libvips", async () => {
  await assert.rejects(vipsPair(Buffer.from("<svg></svg>"), { bin: "/bin/false" }), /not a JPEG, PNG or WebP/);
  await assert.rejects(vipsPair(JPEG, { bin: "/bin/false" }), /exit 1/);
});
