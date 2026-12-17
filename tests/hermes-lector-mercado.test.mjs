// BUS-27/BUS-09 phase 3: the market reader of the Hampton Hermes (hermes/lector-mercado.mjs). The pages below are
// synthetic (they only mimic each site's structure), never copies of the sites.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readChannel, round, toAdvert } from "../hermes/lector-mercado.mjs";
import { makeServer } from "../hermes/mercado.mjs";
import { SourceReadError } from "../server/market-readers/errors.js";
import { atelierReader } from "../server/market-readers/atelier.js";

const FK = { source_ref: "src-finders-keepers", channel_id: "fk", hosts: ["finderskeepers.je"], paths: ["/"], min_interval_s: 300 };
const KEYS = { source_ref: "src-keys-properties", channel_id: "keys", hosts: ["keys.je"], paths: ["/"], min_interval_s: 300 };
const GAUDIN = { source_ref: "src-gaudin-co", channel_id: "gaudin-rent", hosts: ["gaudin.je"], paths: ["/residential-for-rent"], min_interval_s: 300 };

const fkAdvert = (id, over = {}) => ({ id, url: `https://www.finderskeepers.je/property/home-${id}`, bedrooms: 2, bathrooms: 1, price: 1950 + id,
  propertyType: { title: "For Let" }, housingType: [{ title: "Apartment" }], parish: [{ title: "St Helier" }], ...over });
const fkFeed = (ids, page = 1, pages = 1) => JSON.stringify({ data: ids.map(id => fkAdvert(id)), meta: { pagination: { current_page: page, total_pages: pages } } });
const keysRss = ids => `<?xml version="1.0"?><rss><channel>${ids.map(i => `<item><title>2 Bedroom Flat, St Helier £${2000 + i}</title>
  <link>https://www.keys.je/Property-For-Rent-st-helier-flat-pi-ADKP${i}.htm</link></item>`).join("")}</channel></rss>`;
const keysMap = ids => `<html><body>${ids.map(i => `<a href="property-for-rent-x-pi-adkp${i}.htm">x</a>`).join("")}</body></html>`;
const gaudinCard = (id, price) => `<div class="featured-single property-card-single position-relative"><span class="status-tag"> </span>
  <a href="https://www.gaudin.je/property/2-bed-apartment-to-rent-in-st-helier/${id}"><img src="x.jpg"></a>
  <a href="https://www.gaudin.je/property/2-bed-apartment-to-rent-in-st-helier/${id}" class="d-block"><div class="fix-line">Flat ${id}</div><p>St. Helier</p></a>
  <h2><span class="property-prices text-uppercase">${price}</span></h2>
  <img alt="Beds" title="Beds"><span>2</span><img alt="Baths" title="Baths"><span>1</span></div>`;
const gaudinPage = cards => `<html><body><div class="scroll-pagination--container">${cards.join("\n")}</div></body></html>`;

// A fetch that answers from a table of URLs (a function, a body or a Response), recording each request.
const sites = (table, calls = []) => async url => {
  calls.push(url);
  const v = typeof table[url] === "function" ? table[url]() : table[url];
  return v instanceof Response ? v : v === undefined ? new Response("", { status: 404 }) : new Response(v, { status: 200 });
};
// A clock the reader's waits move: wait(ms) only advances it, and is recorded.
const clockOf = () => { const c = { t: 0, waits: [] }; c.now = () => c.t; c.wait = async ms => { c.waits.push(ms); c.t += ms; }; return c; };

test("an advert in the custodian's contract: a parish of the 12 or none, homes only, a title of 120 at most", () => {
  const rec = (parish, title = "2 bedroom flat") => ({ raw: { listing_url: "https://www.gaudin.je/property/x/1", price_text: "£1,460 pcm" },
    observation: { operation: "rent", parish, title, bedrooms: 2, bathrooms: 1 } });
  assert.deepEqual(toAdvert(rec("St. Helier")), { listing_url: "https://www.gaudin.je/property/x/1", price_text: "£1,460 pcm", operation: "rent",
    use: "residential", parish: "St Helier", bedrooms: 2, bathrooms: 1, parking: null, title: "2 bedroom flat" });
  assert.deepEqual(["st  brelade", "Trinity", "Jersey", null, "St Helier, JE2"].map(p => toAdvert(rec(p)).parish),
    ["St Brelade", "Trinity", null, null, null]);
  assert.equal(toAdvert(rec("Grouville", ` A ${"b".repeat(200)} `)).title.length, 120);
  assert.equal(toAdvert({ raw: {}, observation: { parking: true } }).parking, true);
});

test("a channel is read whole at its pace: each page once, 300 s apart on one site, then handed over with its adverts", async () => {
  const c = clockOf(), calls = [], ids = Array.from({ length: 12 }, (_, i) => 101 + i);
  const fetchFn = sites({ "https://keys.je/sitemap.aspx": keysMap(ids), "https://keys.je/images/ADKP/rss.xml": keysRss(ids) }, calls);
  const r = await readChannel(KEYS, { fetchFn, wait: c.wait, now: c.now });
  // Two slices of 10 and 2: the sitemap and the feed are fetched once each, not once a slice.
  assert.deepEqual(calls, ["https://keys.je/sitemap.aspx", "https://keys.je/images/ADKP/rss.xml"]);
  assert.deepEqual(c.waits, [300_000]);
  assert.deepEqual(r.pages, calls);
  assert.equal(r.adverts.length, 12);
  assert.deepEqual(r.adverts[0], { listing_url: "https://www.keys.je/Property-For-Rent-st-helier-flat-pi-ADKP101.htm", price_text: "£2101",
    operation: "rent", use: "residential", parish: "St Helier", bedrooms: 2, bathrooms: null, parking: null, title: "2 bedroom flat, St Helier" });
});

test("two channels of one site share its pace; a channel's own interval is never under 60 s", async () => {
  const c = clockOf(), paced = new Map();
  const fetchFn = sites({ "https://www.finderskeepers.je/property.json?isUnSold=1&minPrice=1&maxPrice=99999999999": fkFeed([1]) });
  await readChannel({ ...FK, min_interval_s: 5 }, { fetchFn, wait: c.wait, now: c.now, paced });
  await readChannel({ ...FK, channel_id: "fk-2", min_interval_s: 5 }, { fetchFn, wait: c.wait, now: c.now, paced });
  assert.deepEqual(c.waits, [60_000]);
});

test("a refusal is tried three times, after the site's own Retry-After, then reported with its code", async () => {
  const c = clockOf(), url = "https://www.finderskeepers.je/property.json?isUnSold=1&minPrice=1&maxPrice=99999999999";
  let left = 2;
  const busy = () => (left-- > 0 ? new Response("", { status: 429, headers: { "retry-after": "120" } }) : fkFeed([1, 2]));
  const ok = await readChannel(FK, { fetchFn: sites({ [url]: busy }), wait: c.wait, now: c.now });
  assert.equal(ok.adverts.length, 2);
  assert.deepEqual(c.waits, [120_000, 180_000, 120_000, 180_000], "Retry-After, then the rest of the channel's 300 s");
  const never = await readChannel(FK, { fetchFn: sites({ [url]: () => new Response("", { status: 429 }) }), wait: c.wait, now: c.now });
  assert.deepEqual(never, { fail: "rate_limited" });
  assert.deepEqual(await readChannel(FK, { fetchFn: sites({ [url]: "<html>not the feed</html>" }), wait: c.wait, now: c.now }),
    { fail: "invalid_response" });
});

test("a channel with no code reader is left to the app; one that never ends is reported, never handed over in part", async () => {
  assert.deepEqual(await readChannel({ ...FK, source_ref: "src-other" }), { skip: "no_reader" });
  const c = clockOf(), endless = { "src-x": ({ fetchImpl }) => ({ async readPage({ cursor }) {
    const n = Number(cursor ?? 0);
    await (await fetchImpl(`https://x.je/list?page=${n}`)).text();
    return { records: [], exhausted: false, next_cursor: String(n + 1) };
  } }) };
  const r = await readChannel({ ...FK, source_ref: "src-x", hosts: ["x.je"] }, { factories: endless, fetchFn: async () => new Response("<p>"),
    wait: c.wait, now: c.now });
  assert.deepEqual(r, { fail: "invalid_response", why: "too_long" });
  assert.equal(c.waits.length, 19, "it stops at the custodian's page limit");
  const thrown = { "src-x": () => ({ async readPage() { throw new SourceReadError("access_denied"); } }) };
  assert.deepEqual(await readChannel({ ...FK, source_ref: "src-x" }, { factories: thrown, wait: c.wait, now: c.now }), { fail: "access_denied" });
});

test("a page is counted as it arrives: one that never ends is cut off past 5 MB, never held whole", async () => {
  const MB = 1 << 20;
  let pulled = 0;
  const endless = () => new Response(new ReadableStream({ pull(ctl) {
    if (pulled >= 64 * MB) return ctl.error(new Error("held whole")); // a read-it-all stops here, not out of memory
    pulled += MB;
    ctl.enqueue(new Uint8Array(MB));
  } }), { status: 200 });
  const c = clockOf(), r = await readChannel(KEYS, { fetchFn: sites({ "https://keys.je/sitemap.aspx": endless }), wait: c.wait, now: c.now });
  assert.deepEqual(r, { fail: "unavailable" });
  // Each try stops within two chunks past 5 MB: the one that crosses it and the one the stream had already queued.
  assert.ok(pulled <= 3 * 7 * MB, `three tries, each stopped just past 5 MB (pulled ${pulled / MB} MB)`);
});

// The real custodian (hermes/mercado.mjs) behind a fake app door: what the reader hands over passes its literal checks.
async function custodianWith(t, items, agency) {
  const KEY = "k".repeat(40), CALLER = "c".repeat(40), listen = h => new Promise(ok => { const s = createServer(h).listen(0, "127.0.0.1", () => ok(s)); });
  const app = await listen((req, res) => req.headers.authorization !== `Bearer ${KEY}` ? res.writeHead(404).end("{}")
    : res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ day: "2026-12-15", run_id: "run-1", items })));
  const local = (url, init) => (url.startsWith("http://127.0.0.1") ? fetch(url, init) : agency(url, init));
  const cfg = { origin: `http://127.0.0.1:${app.address().port}`, key: KEY, callerKey: CALLER, estado: mkdtempSync(join(tmpdir(), "lector-")),
    fetchFn: local, lookupFn: async () => [{ address: "93.184.216.34", family: 4 }], log: () => {} };
  const srv = makeServer(cfg);
  await new Promise(ok => srv.listen(0, "127.0.0.1", ok));
  t.after(() => { srv.close(); app.close(); });
  const c = clockOf(), logs = [];
  return { logs, reader: { custodio: `http://127.0.0.1:${srv.address().port}`, key: CALLER, fetchFn: local, wait: c.wait, now: c.now, log: m => logs.push(m) } };
}

test("a round hands the custodian each channel of the day once, and it keeps every advert of the three sites", async t => {
  const fkIds = [1, 2, 3], keysIds = [7, 8], fk = "https://www.finderskeepers.je/property.json?isUnSold=1&minPrice=1&maxPrice=99999999999";
  const agency = sites({ [fk]: fkFeed(fkIds), "https://keys.je/sitemap.aspx": keysMap(keysIds), "https://keys.je/images/ADKP/rss.xml": keysRss(keysIds),
    "https://gaudin.je/residential-for-rent": gaudinPage([gaudinCard(1860, "&pound;1,460 <abbr title=\"Monthly\">pcm</abbr>"), gaudinCard(1861, "£2,100 pcm")]) });
  const { logs, reader } = await custodianWith(t, [FK, KEYS, GAUDIN], agency);
  await round(reader);
  assert.deepEqual(logs, [
    "src-finders-keepers/fk read 1 pages, 3 adverts: queued 3, rejected 0 {}",
    "src-keys-properties/keys read 2 pages, 2 adverts: queued 2, rejected 0 {}",
    "src-gaudin-co/gaudin-rent read 1 pages, 2 adverts: queued 2, rejected 0 {}"]);
  await round(reader);
  assert.equal(logs.length, 3, "the custodian no longer offers a channel it queued");
  // "£1,460 pcm" is not written as such on the page (its unit is in a tag): the amount goes; a plain price goes whole.
  assert.deepEqual((await readChannel(GAUDIN, { fetchFn: agency, wait: async () => {} })).adverts.map(a => a.price_text), ["£1,460", "£2,100 pcm"]);
});

// BUS-27 first batch: a reader not yet registered (server/market-readers/index.js) is given to the round directly; what it
// hands over must pass the real custodian's checks like the pilot's. Atelier's card is synthetic too.
test("the first batch's Atelier reader hands the custodian adverts it keeps whole", async t => {
  const ATELIER = { source_ref: "src-atelier-property", channel_id: "atelier", hosts: ["atelierproperty.je"], paths: ["/"], min_interval_s: 300 };
  const card = (id, price, label = "For Sale") => `<div class="item-listing-wrap hz-item-gallery-js" data-hz-id="${id}"
    data-images="[{&quot;image&quot;:&quot;https:\\/\\/atelierproperty.je\\/wp-content\\/uploads\\/${id}.webp&quot;}]">
    <a href="#" class="label-status label">${label}</a>
    <a href="https://atelierproperty.je/property/home-${id}/" class="listing-featured-thumb"><img src="x.jpg"></a>
    <h2 class="item-title mb-2 "> <a href="https://atelierproperty.je/property/home-${id}/">Home ${id}, St. Helier</a> </h2>
    <div class="item-v5-price mb-1"> <span class="price-prefix">Asking</span> ${price} </div>
    <div class="item-v5-type"> House </div><ul><li class="h-beds"><span>Beds: 3</span></li><li class="h-baths"><span>Baths: 2</span></li></ul></div>`;
  const agency = sites({ "https://atelierproperty.je/properties/": `<html><body class="houzez">${[card(1, "£749,000"), card(2, "£1,950 pcm", "For Rent"),
    card(3, "£695,000", "SSTC")].join("\n")}</body></html>` });
  const { logs, reader } = await custodianWith(t, [ATELIER], agency);
  await round({ ...reader, factories: { "src-atelier-property": atelierReader } });
  assert.deepEqual(logs, ["src-atelier-property/atelier read 1 pages, 2 adverts: queued 2, rejected 0 {}"]);
});
