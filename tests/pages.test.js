// The public pages drawn by the server and taken over by the browser: site/index.html and its scripts run in jsdom over
// the markup site/pages.js gave the server. The real rewrite (HTMLRewriter) is tests/ssr.e2e.cjs's.
const {test, afterEach} = require("node:test");
const strict = require("node:assert/strict");
const assert = require("./loose-assert.cjs");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {JSDOM, VirtualConsole} = require("jsdom");
const pages = require("../site/pages.js");

const SITE = "https://www.hamptonestatesjersey.com";
const read = f => readFileSync(join(__dirname, "../site", f), "utf8");
const photo = i => ({src: `/media/M${i}`, thumb: `/media/M${i}?thumb`, alt: `Room <${i}> & "x"`});
const listing = (i, o = {}) => ({id: `HE-R${String(i).padStart(3, "0")}`, title: `Home "${i}" <b>`, region: "jersey", place: "St Saviour's",
  operation: "sale", use: "residential", status: "For Sale", beds: 3, baths: 1, type: "House", salePrice: 5e5 + i * 1e5, currency: "GBP",
  image: "/media/M1", thumb: "/media/M1?thumb", photos: [photo(0), photo(1), photo(2)], summary: ["- One & two"], description: ["It's a home."],
  specs: [{group: "G", label: "Heating", value: "Oil"}], floorplans: [], featured: i < 3 ? i : null, viewingsEnabled: true, ...o});
const RAW = [1, 2, 3, 4, 5].map(i => listing(i)).concat(listing(6, {operation: "rent", salePrice: null, rent: 2000, rentPeriod: "month", status: "To Let"}));
const team = JSON.parse(read("data/team.json"));
const availability = {negotiators: [{id: 1, name: "Gilberto Franco", role: "MD"}], days: [{date: "2027-01-04", slots: {1: [{time: "10:00", booked: false}]}}]};

const categories = {sale: "/properties/for-sale"};

// What server/seo.js puts inside <main id="app"> for a path, from the same data.
function drawn(path, raw = RAW) {
  const state = {PUB: pages.publicProps(raw), TEAM: pages.publicTeam(team), savedSearches: false, site: SITE, categories,
    filter: {...pages.NO_FILTER, ...(path.includes("op=rent") && {op: "rent"})}};
  const id = path.match(/^\/p\/([^#]+)/)?.[1];
  return !id ? path.startsWith("/properties") ? pages.catalogHtml(state) : pages.homeHtml(state)
    : id === "HE-R999" ? pages.notFoundHtml(state.PUB) : pages.detailHtml(state, state.PUB.find(p => p.id === id));
}

const windows = [];
afterEach(() => windows.splice(0).forEach(w => w.close())); // the booking form refreshes on a timer

// Opens the page as sent (main inside #app) and stops before the browser's three requests answer; answer() lets them.
async function open(path, {main = drawn(path), raw = RAW, fail = false, tsKey = null} = {}) {
  const errors = [], scrolls = [], near = [];
  const html = read("index.html").replace('<meta name="site-url"', `$& data-categories='${JSON.stringify(categories)}'`).replace('<main id="app" tabindex="-1"></main>', () => `<main id="app" tabindex="-1">${main}</main>`)
    .replace(/<script\b[^>]* src="(\/[^"]+)"><\/script>/g, (_, f) => `<script>${read(f)}</script>`);
  const answers = {"/api/listings": raw, "/data/team.json": team, "/api/config": {turnstileSiteKey: tsKey}, "/api/availability": availability};
  let answer; const gate = new Promise(r => { answer = r; });
  const {window: w} = new JSDOM(html, {url: SITE + path, runScripts: "dangerously", pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on("jsdomError", e => errors.push(e.cause?.stack || e.message)),
    beforeParse(w) {
      w.fetch = async u => { await gate; const p = new w.URL(u, w.location.href).pathname;
        return fail && p === "/api/listings" || !(p in answers) ? {ok: false, status: 503} : {ok: true, json: async () => structuredClone(answers[p])}; };
      // near: the visitor comes close to each observed element.
      w.IntersectionObserver = class { constructor(cb) { this.cb = cb; } unobserve() {} disconnect() {}
        observe(target) { near.push(s => target.matches(s) && this.cb([{target, isIntersecting: true, intersectionRatio: 0}], this)); } };
      w.ResizeObserver = class { observe() {} disconnect() {} };
      w.matchMedia = () => ({matches: false, addEventListener() {}});
      w.scrollTo = () => scrolls.push("top");
      w.Element.prototype.scrollTo = function (o) { scrolls.push([this.className, o.left]); };
      w.Element.prototype.scrollIntoView = function () { scrolls.push(this.id); };
    }});
  windows.push(w);
  const $ = s => w.document.querySelector(s);
  return {w, $, errors, scrolls, near: s => near.forEach(f => f(s)), app: $("#app"), answer: async () => { answer(); await new Promise(r => setTimeout(r, 20)); }};
}

// Back, and the page drawn: jsdom answers later than any fixed wait on a busy machine.
const back = w => new Promise(done => { w.addEventListener("popstate", () => setTimeout(done), {once: true}); w.history.back(); });

test("home drawn by the server: nothing already on screen is redrawn, hidden or scrolled", async () => {
  const {w, $, app, errors, scrolls, answer} = await open("/");
  const kept = [".hero h1", ".hero .ph", ".hero-home", ".parishes a", ".latest .card", "#team h2"], nodes = kept.map($);
  assert.ok(nodes.every(Boolean), "the content is in the page before any request answers");
  $(".hero-home").focus();
  await answer();
  assert.deepEqual(errors, []);
  assert.deepEqual(kept.map(s => $(s) === nodes[kept.indexOf(s)]), kept.map(() => true), "the same nodes");
  assert.equal(w.document.activeElement, $(".hero-home"), "focus kept");
  assert.deepEqual(scrolls, [], "the page is not moved");
  assert.equal(app.querySelectorAll("form, button, iframe, .rv").length, 0);
  assert.ok("ready" in app.dataset);
});

// The home page's markup for some listings.
const home = (raw, o = {}) => new JSDOM(pages.homeHtml({PUB: pages.publicProps(raw), TEAM: pages.publicTeam(team), savedSearches: false, ...o})).window.document;
const ids = (d, s) => [...d.querySelectorAll(s)].map(a => a.getAttribute("href").slice(3));

const large = a => [...a.querySelectorAll("text:not(.small)")].map(t => t.textContent).join(""); // the same name in the size of a phone comes after
test("a lodging house says so on its card, once: among the homes for sale it would pass for one of them", () => {
  const card = o => pages.card(listing(1, {type: "Registered Lodging House", beds: null, baths: null, ...o}));
  assert.match(card({summary: ["Well-maintained town property"]}), /<p class="keys">Registered lodging house<\/p>/);
  assert.equal(card({summary: ["Registered lodging house on Ann Street"]}).match(/lodging house/gi).length, 1);
  assert.doesNotMatch(card({type: "House"}), /class="keys"/);
  const hostile = {type: "Lodging house <img src=x onerror=alert(1)>", summary: ["A town property"]};
  for (const html of [card(hostile), pages.homeHtml({PUB: pages.publicProps([listing(1, {beds: null, baths: null, ...hostile})]), TEAM: [], savedSearches: false})]) {
    assert.match(html, /&lt;img src=x/i); assert.doesNotMatch(html, /<img src=x/i, "as text");
  }
});

test("home: one home opens it, every home has its line by parish, and up to four others are shown, none of them twice", () => {
  const parishes = ["St Saviour", "Trinity", null, "St Saviour"], raw = [1, 2, 3, 4, 5, 6, 7].map(i => listing(i, {parish: parishes[i % 4], publishedAt: `2026-12-0${i}`}));
  raw.push(listing(8, {region: "international", place: "La Haye, Manche, Normandy", parish: null, publishedAt: "2026-12-08"}), listing(9, {parish: "Grouville", status: "Sold", publishedAt: "2026-12-09"}));
  const d = home(raw);
  assert.deepEqual(ids(d, ".hero a[href^='/p/']"), ["HE-R001", "HE-R001"], "the first star of the panel, by its photo and by its name");
  assert.equal(d.querySelector(".hero .parish").textContent, "Trinity");
  assert.deepEqual([...d.querySelectorAll(".parishes h3 a")].map(a => [a.textContent, a.getAttribute("href")]), [["Trinity", "/properties#trinity"], ["Grouville", "/p/HE-R009"], ["St Saviour", "/properties#st-saviour"],
    ["Jersey", "/properties#elsewhere-in-jersey"], ["Normandy", "/p/HE-R008"], ["And yours?Free valuation", "/valuations"]]);
  assert.deepEqual([...d.querySelectorAll(".parishes .short")].map(p => p.textContent), ["2 properties, from £600,000", "Home \"9\" <b>, £1,400,000\u2002Sold", "3 properties, from £800,000", "2 properties, from £700,000", "Home \"8\" <b>, £1,300,000"], "and in one line, for a phone");
  assert.deepEqual(ids(d, ".parishes li li a").sort(), raw.map(p => p.id), "all of them, once");
  assert.match(d.querySelector('.parishes li li a[href="/p/HE-R009"]').textContent, /Sold$/);
  assert.deepEqual([...d.querySelectorAll(".index .lit a")].map(large).sort(), ["St Saviour3", "Trinity2"], "the island says the same as the list, less where all is sold");
  assert.deepEqual(ids(d, ".latest .card").sort(), ["HE-R002", "HE-R006", "HE-R007", "HE-R008"], "the other star and the newest still on the market, without the one that opens the page");
  const inLine = (...homes) => home(homes.map((o, i) => listing(i + 1, {parish: "Trinity", ...o}))).querySelector(".parishes .short").textContent, let_ = {operation: "rent", salePrice: null, rent: 900, rentPeriod: "month"};
  assert.deepEqual([inLine({}, {}, let_), inLine(let_, let_), inLine({}, {}, {...let_, status: "Let"})], ["2 for sale, 1 to rent", "2 to rent", "2 properties, from £600,000"], "whoever wants to rent sees that there is one");
  assert.equal(d.querySelectorAll("img[fetchpriority]").length, 1);
  assert.ok(d.querySelector(".hero .ph img[fetchpriority='high']"), "the first screen waits for one photo");
  assert.deepEqual([...d.querySelectorAll(".latest img, #team img")].filter(i => i.getAttribute("loading") !== "lazy"), []);
});

test("home: a parish with more than five homes shows three, and leads to the rest", () => {
  const lines = (n, o) => [...home(Array.from({length: n}, (_, i) => listing(i + 1, {parish: "St Helier", featured: null, ...o}))).querySelectorAll(".parishes li li a")].map(a => [a.getAttribute("href"), a.textContent]);
  assert.equal(lines(5).length, 5);
  assert.deepEqual([lines(40).length, lines(40).at(-1)], [4, ["/properties#st-helier", "37 more in St Helier"]]);
  assert.deepEqual(lines(6, {region: "uk", parish: null, place: "Bath"}).at(-1), ["/properties#outside-jersey", "3 more in Bath"]);
  const raw = pages.publicProps(Array.from({length: 6}, (_, i) => listing(i + 1, {parish: "<b>St X"})));
  assert.doesNotMatch(pages.homeHtml({PUB: raw, TEAM: [], savedSearches: false}), /<b>St X/, "a parish is written as text, whatever the data holds");
  assert.doesNotMatch(pages.catalogHtml({PUB: raw, savedSearches: false, categories, filter: pages.NO_FILTER}), /<b>St X/);
});

test("home: the large places go to photos that can fill them, and it holds with few homes or none", () => {
  const photoOf = (width, height) => ({image: "/media/M1", photos: [{...photo(1), width, height}]});
  const [upright, small, wide1, wide2] = [[957, 1644], [800, 600], [1600, 1200], [2400, 1378]].map((s, i) => listing(i + 2, {...photoOf(...s), publishedAt: `2026-12-1${9 - i}`}));
  const rows = d => [...d.querySelectorAll(".latest-row")].map(row => [...row.children].map(x => { const a = x.querySelector(".card"); return a ? `${x.className} ${a.getAttribute("href").slice(-1)}` : "words"; }).join(", "));
  const lead = listing(1), all = [lead, upright, small, wide1, wide2];
  assert.deepEqual(rows(home(all)), ["words, large 4, small 2", "large 5, small 3, words"]);
  assert.deepEqual([3, 2, 1].map(n => rows(home([lead, wide1, wide2, small].slice(0, n)))), [["words, large 4", "large 5, words"], ["words, large 4, words"], ["words, words"]]);
  const none = home([], {TEAM: []});
  assert.deepEqual([none.querySelectorAll("h1").length, none.querySelectorAll(".hero .ph, .hero-here, .index, .card, .island").length, rows(none)], [1, 0, ["words, words"]]);
  assert.match(none.querySelector("#team").textContent, /Our details could not be loaded\. Call the office on 01534 727582/);
  const bare = home([listing(1, {title: 'Rose & "Cottage" <b>', parish: null, beds: null, baths: 1, salePrice: null, status: "Under offer"})]).querySelector(".hero-here");
  assert.deepEqual([...bare.querySelectorAll("p, h2")].map(e => e.textContent), ["Jersey", 'Rose & "Cottage" <b>', "Ask us for the price\u2002Under offer"], "without bedrooms, no line for them");
  // The large places: homes for sale before the rest, and among them a star or a caption that says it is the outside.
  const big = (i, o, label = "Living room") => listing(i, {featured: null, publishedAt: `2026-12-1${i}`, ...o, image: "/media/M1", photos: [{...photo(1), alt: label, width: 1600, height: 1200}]});
  const chosen = home([lead, big(9, {operation: "rent", rent: 2000}), big(8, {use: "commercial"}), big(7), big(6, {}, "Front Exterior")]);
  assert.deepEqual(rows(chosen), ["words, large 6, small 9", "large 7, small 8, words"]);
  const abroad = home([lead, big(9, {region: "international", parish: null}), big(8), big(7), big(6, {region: "international", parish: null}, "Front Exterior")]);
  assert.deepEqual(rows(abroad), ["words, large 6, small 9", "large 8, small 7, words"], "equal, a home in Jersey goes before one abroad, though older");
});

test("home: every page it led to still has a link on it, and its H1 keeps its words", () => {
  const d = home(RAW), here = new Set([...d.querySelectorAll("a[href]")].map(a => a.getAttribute("href")));
  for (const path of ["/properties", "/register", "/sell", "/landlords", "/sell-a-business", "/valuations", "/about", "/guides/jersey-housing-qualifications", "/guides/buying-property-in-jersey", "/guides/jersey-landlord-rules"])
    assert.ok(here.has(path), path);
  assert.ok(!here.has("/alerts"));
  assert.ok(home(RAW, {savedSearches: true}).querySelector('a[href="/alerts"]'), "only while it is offered");
  assert.equal(d.querySelector("h1").textContent.replace(/\s/g, " "), "Family-run estate agents in Jersey since 1982");
  for (const id of ["portfolio", "team"]) assert.equal(d.getElementById(id)?.getAttribute("tabindex"), "-1", `#${id}, linked from other pages`);
});

test("properties and a listing drawn by the server are kept and wired", async () => {
  const list = await open("/properties?op=rent"), card = list.$("#grid .card");
  assert.equal(list.$("#count").textContent, "1 property");
  await list.answer();
  assert.deepEqual([list.errors, list.scrolls], [[], []]);
  assert.equal(list.$("#grid .card"), card);
  assert.equal(list.$('[data-op="rent"]').getAttribute("aria-current"), "true");
  assert.equal(list.w.location.search, "?op=rent");
  list.$("#show-all").click();
  assert.equal(list.$("#grid").querySelectorAll(".card").length, 6);
  assert.equal(list.$("#grid .card[href='/p/HE-R006']"), card, "a home that stays is not drawn again");
  assert.equal(list.$("#count").textContent, "6 properties");
  // The categories are links to their pages; a plain press filters here instead, and pressing again shows all.
  const sale = list.$('[data-op="sale"]');
  assert.deepEqual([...list.w.document.querySelectorAll(".op-buttons a")].map(a => a.getAttribute("href")),
    ["/properties/for-sale", "/properties?op=rent", "/properties?op=business", "/properties?region=international"]);
  assert.deepEqual([...list.w.document.querySelectorAll(".op-buttons a")].map(a => a.textContent), ["Homes for sale5", "Homes to rent1", "Businesses for sale0", "Outside Jersey0"], "how many each would show");
  const max = list.$("#c-max").closest("label");
  assert.equal(max.hidden, true, "a maximum price waits for a choice that has them");
  sale.click();
  assert.deepEqual([list.w.location.search, list.$("#count").textContent, sale.getAttribute("aria-current"), max.hidden], ["?op=sale", "5 properties", "true", false]);
  const ask = () => list.$(".ask-us .btns a").getAttribute("href"); assert.equal(ask(), "/register#sale", "the way on goes with the choice");
  list.$('[data-op="international"]').click(); assert.equal(ask() ?? "", "tel:+441534727582"); sale.click(); assert.equal(ask(), "/register#sale");
  sale.click();
  assert.deepEqual([list.w.location.search, sale.getAttribute("aria-current")], ["", null]);
  const newTab = new list.w.MouseEvent("click", {bubbles: true, cancelable: true, ctrlKey: true});
  list.w.addEventListener("click", e => { list.left = !e.defaultPrevented; e.preventDefault(); }, {once: true});
  sale.dispatchEvent(newTab);
  assert.deepEqual([list.left, list.w.location.search], [true, ""], "a new tab opens the category's page");

  const home = await open("/p/HE-R001"), photo = home.$("#stage img"), h1 = home.$("h1");
  assert.equal(home.$("#stage-note").textContent, "Photo 2 of 3", "open on the chosen cover");
  assert.equal(home.w.document.querySelectorAll("#stage img").length, 1, "the page arrives with one photo in its opening");
  await home.answer();
  assert.deepEqual(home.errors, []);
  assert.ok(photo === home.$(".stage-frame:nth-child(2) img") && h1 === home.$("h1"));
  assert.equal(home.$(".stage-frame:nth-child(2)").getAttribute("aria-current"), "true", "the gallery is wired");
  // The others have their frames and wait for the visitor; the last one has nothing after it, and its button keeps the focus.
  const drawn = () => [...home.w.document.querySelectorAll("#stage .stage-frame")].map(f => f.querySelectorAll("img").length), next = home.$(".stage-nav.next");
  assert.deepEqual(drawn(), [0, 1, 0]);
  next.focus(); next.click();
  assert.deepEqual([home.$("#stage-note").textContent, drawn(), next.getAttribute("aria-disabled"), home.w.document.activeElement === next], ["Photo 3 of 3", [1, 1, 1], "true", true]);
  next.click();
  assert.equal(home.$("#stage-note").textContent, "Photo 3 of 3", "it stops there");
  assert.equal(home.$('.crumbs a[href="/properties/for-sale"]').textContent, "Homes for sale", "the category's page, which exists");
  assert.ok(home.$("#detail-slot form"), "booking mounted");
  assert.match(home.$("#r-month").textContent, /^£/, "calculator running");
  assert.ok(!home.scrolls.includes("top"));

  const gone = await open("/p/HE-R999"), h = gone.$("h1");
  await gone.answer();
  assert.equal(gone.$("h1"), h);
  assert.equal(gone.w.document.title, pages.TITLES.notFound);
});

test("the anti-spam script waits until the visitor gets near the form", async () => {
  const {w, $, answer, near, errors} = await open("/p/HE-R001", {tsKey: "key"}), script = () => $('script[src^="https://challenges.cloudflare.com/"]');
  await answer();
  assert.ok($("#detail-slot form .ts"));
  assert.equal(script(), null, "not for a visitor who only looks at the photos");
  near("form.tour .ts");
  assert.ok(script());
  w.turnstile = {render: (el, o) => { el.textContent = o.sitekey; return "widget"; }};
  w.onTurnstile();
  await new Promise(r => setTimeout(r));
  assert.equal($("#detail-slot .ts").textContent, "key");
  assert.deepEqual(errors, []);
});

test("data that changed since the server drew the page is drawn again, without moving the visitor", async () => {
  const {$, answer, scrolls, errors} = await open("/", {main: drawn("/", RAW.slice(0, 2))}), hero = $(".hero");
  await answer();
  assert.deepEqual(errors, []);
  assert.equal($(".parishes .more").textContent, "3 more in Jersey");
  assert.notEqual($(".hero"), hero);
  assert.ok(!scrolls.includes("top"), "one photo that fails to load must not send a reader back to the top");
});

test("listings that fail to load leave the server's page as it is, and only what does not work says so; an empty website replaces it", async () => {
  const kept = await open("/", {fail: true}), team = kept.$("#team");
  await kept.answer();
  assert.equal(kept.$("#app [role=alert]"), null, "nothing is announced over a page that is whole");
  assert.equal(kept.$("#team"), team, "the content stays");
  assert.ok("ready" in kept.app.dataset);
  // Its links are not caught by a page that cannot draw them.
  const click = new kept.w.MouseEvent("click", {bubbles: true, cancelable: true});
  let stopped; kept.w.addEventListener("click", e => { stopped = e.defaultPrevented; e.preventDefault(); });
  kept.$(".latest .card").dispatchEvent(click);
  assert.equal(stopped, false, "the browser opens the listing itself");

  // A button that needed them says so beside itself, once. Without homes on the page, the notice.
  const home = await open("/p/HE-R002", {fail: true}); await home.answer();
  home.$("[data-share]").click(); home.$("[data-share]").click();
  assert.deepEqual([...home.w.document.querySelectorAll("#app [role=alert]")].map(e => [e.previousElementSibling.matches("[data-share]"), e.textContent]), [[true, "This is not working right now. Please reload the page."]]);
  const none = await open("/", {fail: true, main: pages.homeHtml({PUB: [], TEAM: [], savedSearches: false})}); await none.answer();
  assert.ok(none.$("#app > [role=alert]:first-child"));

  const empty = await open("/", {raw: []});
  await empty.answer();
  assert.ok(empty.$("#app > [role=alert]"));
  assert.equal(empty.$("#team"), null);
});

test("leaving /#/owners before its script arrives still shows the home page the server sent", async () => {
  const {w, $, answer, errors} = await open("/#/owners");
  w.dispatchEvent(new w.HashChangeEvent("hashchange")); // asks for owner.js; the visitor goes back before it comes
  w.history.replaceState(null, "", "/");
  w.dispatchEvent(new w.PopStateEvent("popstate"));
  await answer();
  assert.ok($("#team"));
  assert.equal(w.document.documentElement.dataset.side, undefined, "and shows it");
  assert.deepEqual(errors, []);
});

test("large photos: the light copy, with the size when it is known; the stage opens at its photo's shape", () => {
  const sized = {...photo(1), width: 4032, height: 3024};
  const [known, unknown] = pages.publicProps([listing(1, {photos: [photo(0), sized]}), listing(2, {photos: [photo(1), {...sized, src: "/media/M2", width: "4032\"", height: 0}]})]);
  const state = {PUB: [known, unknown], TEAM: [], savedSearches: false, site: SITE, categories, filter: pages.NO_FILTER};
  assert.match(pages.homeHtml({...state, PUB: [unknown]}), /<img src="\/media\/M1\?web" width="640" height="480" alt="[^"]*" fetchpriority/, "no choice of copies without a size, but a place kept for it");
  const html = pages.detailHtml(state, known);
  assert.match(html, /class="opening [^"]*" style="[^"]*--photo:1\.333"/);
  assert.match(html, /data-photo="1"><img src="\/media\/M1\?web" srcset="\/media\/M1\?thumb 640w, \/media\/M1\?web 1600w" sizes="[^"]*" width="4032" height="3024" alt="[^"]*" fetchpriority="high"/);
  assert.equal(html.match(/fetchpriority/g).length, 1, "the only one the first screen waits for");
  assert.match(html, /<a href="\/media\/M0" data-photo="0" data-n="1 of 2"><img src="\/media\/M0\?web" width="640" height="480" alt="[^"]*" loading="lazy"/, "the others, among the text, and each opens on its own without JavaScript");
  assert.deepEqual([[4618, 3464], [957, 1644], [800, 600]].map(s => pages.copySize(s, 640)), [[640, 480], [373, 640], [640, 480]], "as the panel makes them");
  assert.doesNotMatch(pages.detailHtml(state, unknown), /M2\?web" srcset/, "a size that is not a number is no size");
});

test("alt text: a file name, a default or the bare title gives way to the title and the photo's number", () => {
  const alts = [ "Cover image", "Property photograph", "Foto 01", "IMG 5086 Edited-cleaned", "Home", "", "Kitchen", "Garden and Terrace-cleaned", "Image of the harbour"];
  const [p] = pages.publicProps([listing(1, {title: "Home", photos: alts.map((alt, i) => ({...photo(i), alt}))})]);
  assert.deepEqual(p.photos.map(f => f.alt), [1, 2, 3, 4, 5, 6].map(n => `Home, photo ${n}`).concat("Kitchen", "Garden and Terrace", "Image of the harbour"));
  assert.deepEqual([pages.photoNote(p, 0), pages.photoNote(p, 6)], [1, 7].map(n => `<span class="sr">Photo </span>${n} of 9`));
});

test("a section of a listing stays on it; a home page section or a form asked for there still goes home", async () => {
  const at = async hash => { const o = await open("/p/HE-R001" + hash); await o.answer(); assert.deepEqual(o.errors, []); return o; };
  const own = await at("#mortgage"), h1 = own.$("h1"), url = () => own.w.location.pathname + own.w.location.hash;
  assert.equal(url(), "/p/HE-R001#mortgage");
  // Another section of the same listing: nothing is drawn again, so what the visitor typed stays.
  own.$("#c-price").value = "123456";
  own.w.location.hash = "#detail-book";
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual([url(), own.$("h1") === h1, own.$("#c-price").value], ["/p/HE-R001#detail-book", true, "123456"]);
  assert.equal((await at("#team")).w.location.href, SITE + "/#team");
  assert.equal((await at("#/p/HE-R002")).w.location.href, SITE + "/p/HE-R002");
  assert.match((await at("#portfolio")).$("h1").textContent, /^Family-run/);
});

test("filters offer only what has something to show today, and the choice already made", async () => {
  const values = (d, id) => [...d.querySelectorAll(`${id} option`)].map(o => o.value);
  const page = await open("/properties");
  await page.answer();
  assert.deepEqual(values(page.w.document, "#c-beds"), ["0", "2", "3"]);
  page.$('[data-op="sale"]').click();
  assert.deepEqual(values(page.w.document, "#c-max"), ["0", "600000", "900000", "1500000"], "nothing for sale up to £400,000");
  const state = {PUB: pages.publicProps(RAW), savedSearches: false, categories, filter: {...pages.NO_FILTER, region: "uk"}};
  const list = new JSDOM(pages.catalogHtml(state)).window.document;
  assert.equal(list.querySelectorAll(".op-buttons [aria-current]").length, 0);
  assert.equal(list.querySelector(".empty .title").textContent, "Nothing on the website matches this search today.");
});

test("the two selects are for a kind with more than a few, stay while something is chosen in them, and never ask a business for bedrooms", async () => {
  const page = await open("/properties"), $ = page.$, hidden = s => $(s).closest("label").hidden || $(".narrow").hidden, choose = (s, v) => { $(s).value = v; $(s).dispatchEvent(new page.w.Event("change", {bubbles: true})); };
  await page.answer();
  assert.deepEqual([hidden("#c-beds"), $("#count").className], [false, "sr"], "every property: no total beside kinds that overlap");
  $('[data-op="sale"]').click();
  assert.deepEqual([$(".narrow").hidden, $("#count").className], [true, "num"], "five homes are seen, not filtered");
  $("#show-all").click(); choose("#c-beds", "3"); $('[data-op="sale"]').click();
  assert.deepEqual([hidden("#c-beds"), $("#c-beds").value, page.w.location.search], [false, "3", "?op=sale&beds=3"], "what narrows the list stays in sight");
  $('[data-op="business"]').click();
  assert.deepEqual([hidden("#c-beds"), $("#c-beds").value, page.w.location.search], [true, "0", "?op=business"]);
  const shops = Array.from({length: 7}, (_, i) => listing(i + 1, {operation: "business", use: "commercial", tenureType: "freehold", salePrice: 1e5 * (i + 1)}));
  const d = new JSDOM(pages.catalogHtml({PUB: pages.publicProps(shops), savedSearches: false, categories, filter: {...pages.NO_FILTER, op: "business"}})).window.document;
  assert.deepEqual(["#c-beds", "#c-max"].map(s => d.querySelector(s).closest("label").hidden || d.querySelector(".narrow").hidden), [true, false]);
});

test("whoever can only rent a Registered home is told before the first one, only when it is known that there is none", () => {
  const says = (cats, op = "rent") => !!new JSDOM(pages.catalogHtml({PUB: pages.publicProps(cats.map((housingCategory, i) => listing(i + 1, {operation: "rent", salePrice: null, rent: 2000, rentPeriod: "month", housingCategory}))),
    savedSearches: false, categories, filter: {...pages.NO_FILTER, op}})).window.document.querySelector("#grid > .whose + .group");
  assert.deepEqual([says(["qualified"]), says(["qualified", "qualified"])], [true, true]);
  assert.deepEqual([says(["qualified", "registered"]), says(["qualified", null]), says([]), says(["qualified"], "all")], [false, false, false, false]);
});

test("the catalogue goes parish by parish, homes before businesses, and holds with any number of homes", async () => {
  const draw = (raw, filter = {}) => new JSDOM(pages.catalogHtml({PUB: pages.publicProps(raw), savedSearches: false, categories, filter: {...pages.NO_FILTER, ...filter}})).window.document;
  const shape = d => [...d.querySelectorAll(".group")].map(g => [g.id, g.querySelector("h2").textContent, ...[...g.querySelectorAll(".card")].map(a => a.getAttribute("href").slice(3))]);
  const at = (i, parish, o) => listing(i, {parish, featured: null, ...o});
  const d = draw([at(1, "Trinity"), at(2, "St Helier", {use: "commercial", publishedAt: "2026-12-01"}), at(3, "St Helier"), at(4, null), at(5, null, {region: "uk", place: "Bath"}), at(6, "St Ouen", {featured: 1})]);
  assert.deepEqual(shape(d), [["st-ouen", "St Ouen", "HE-R006"], ["st-helier", "St Helier", "HE-R003", "HE-R002"], ["trinity", "Trinity", "HE-R001"],
    ["elsewhere-in-jersey", "Jersey", "HE-R004"], ["outside-jersey", "Bath", "HE-R005"]], "a place that is not one of the twelve is named, when it is known");
  assert.deepEqual([...d.querySelectorAll(".group > h2")].map(h => h.className), ["parish flush", "parish flush", "parish flush", "heading", "heading"]);
  assert.deepEqual([...d.querySelectorAll(".strip a")].map(a => [a.getAttribute("href"), a.textContent]), [["#st-ouen", "St Ouen1"], ["#st-helier", "St Helier2"], ["#trinity", "Trinity1"], ["#elsewhere-in-jersey", "Jersey1"], ["#outside-jersey", "Bath1"]]);
  assert.equal(draw([at(1, "Trinity")]).querySelector(".strip"), null, "nowhere to go with one parish");
  assert.deepEqual([...d.querySelectorAll(".guide .on")].map(u => u.getAttribute("href")).sort(), ["#isle-st-helier", "#isle-st-ouen", "#isle-trinity"], "the island lights the parishes of the list");
  assert.equal(d.querySelectorAll("#grid [fetchpriority]").length, 1);
  assert.ok(d.querySelector("#grid .card img").hasAttribute("fetchpriority"), "only the first photo is hurried");
  const many = n => draw(Array.from({length: n}, (_, i) => at(i + 1, "St John"))).querySelector("#grid").className;
  assert.deepEqual([many(12), many(13)], ["", "many"]);
  const none = draw([]);
  assert.deepEqual([none.querySelector("#count").textContent, none.querySelector(".empty .title").textContent, none.querySelector(".empty a").getAttribute("href")],
    ["0 properties", "We have no property on the website today.", "/register"]);
  assert.equal(none.querySelector(".narrow"), null, "with few listings there is nothing to narrow");
  assert.equal(draw(RAW, {op: "business"}).querySelector(".empty .title").textContent, "We have no businesses or commercial property for sale in Jersey on the website today.");
  // What was asked for, the way to the same kind without what narrowed it, and the nearest homes.
  const near = draw(RAW, {op: "rent", beds: 4, max: 1500}).querySelector("#grid");
  assert.equal(near.querySelector(".empty .title").textContent, "We have no homes to rent in Jersey with 4 or more bedrooms for £1,500\u00a0pcm or less on the website today.");
  assert.deepEqual([near.querySelectorAll(".card").length, near.querySelector(".card").getAttribute("href"), near.querySelector(".empty .btns a:last-child").getAttribute("href")], [3, "/p/HE-R006", "/properties?op=rent"]);
  // An empty website keeps the server's page, which says so.
  const empty = await open("/properties", {raw: []}), h1 = empty.$("h1");
  await empty.answer();
  assert.deepEqual([empty.errors, empty.$("h1"), empty.$("[role=alert]")], [[], h1, null]);
});

test("a parish of the home page's map opens the list on it, and stays in the address until a choice is made", async () => {
  const raw = RAW.map((x, i) => ({...x, parish: i ? "St Helier" : "St Ouen"})), {w, $, scrolls, errors, answer} = await open("/properties#st-helier", {raw});
  await answer();
  assert.deepEqual([errors, w.location.hash, $("#st-helier h2").textContent, scrolls.includes("top")], [[], "#st-helier", "St Helier", false], "the browser goes to it");
  $('[data-op="sale"]').click();
  assert.equal(w.location.href, `${SITE}/properties?op=sale`);
  const home = await open("/", {raw}); await home.answer();
  const a = home.w.document.body.appendChild(home.w.document.createElement("a")); a.href = "/properties#st-helier"; a.click();
  assert.deepEqual([home.w.location.hash, home.scrolls.at(-1)], ["#st-helier", "st-helier"]);
});

test("back from a home, the list is where the visitor left it", async () => {
  const {w, $, scrolls, answer} = await open("/properties");
  await answer();
  Object.defineProperty(w, "scrollY", {value: 1200, configurable: true});
  w.scrollTo = o => scrolls.push(o.top);
  $("#grid .card").click();
  assert.equal(scrolls.at(-1), 0);
  await back(w);
  assert.equal($("h1").textContent, "Property for sale and to rent in Jersey");
  assert.equal(scrolls.at(-1), 1200);
});

test("stamp duty: only on a home for sale in Jersey, in pounds, and true whatever the tenure", () => {
  const duty = o => { const [p] = pages.publicProps([listing(1, {salePrice: 675000, ...o})]);
    return new JSDOM(pages.detailHtml({PUB: [p], TEAM: [], site: SITE, categories}, p)).window.document.querySelector(".stay .note")?.closest("div").textContent ?? null; };
  assert.match(duty({}), /^Stamp duty£13,250At 2026 rates, if this will be your main home\. If the sale is a share transfer, you pay the same sum as land transaction tax\. Fixed charges, and any duty on a mortgage, are extra\./);
  assert.match(duty({tenureType: "freehold"}), /^Stamp duty£13,250At 2026 rates, if this will be your main home\. Fixed charges, /);
  assert.match(duty({tenureType: "share_transfer"}), /^Land transaction tax£13,250At 2026 rates, if this will be your main home\. Fixed charges, /);
  assert.equal(drawListing({salePrice: 675000}).querySelector(".stay .note a").getAttribute("href"), "/guides/buying-property-in-jersey?price=675000#calculator", "worked out in the guide with the same price");
  for (const o of [{region: "international"}, {region: "uk"}, {use: "commercial"}, {operation: "rent"}, {operation: "business"}, {currency: "EUR"}, {salePrice: null}, {status: "Sold"},
    {type: "Registered Lodging House"}, {type: "Block of flats"}, {beds: 14}, {beds: null}, {tenureType: "leasehold"}, {tenure: "Leasehold, 99 years"}, {restriction: "first_time_buyer"}])
    assert.equal(duty(o), null, JSON.stringify(o));
});

test("what it is, where, the price and the text survive a reader that keeps only the main text", () => {
  const [p] = pages.publicProps([listing(1, {title: "Tabor Park", type: "Bungalow", beds: 2, parish: "St Brelade", salePrice: 675000, description: ["It has a garden."]})]);
  const main = new JSDOM(`<main>${pages.detailHtml({PUB: [p], TEAM: pages.publicTeam(team), site: SITE, categories}, p)}</main>`).window.document.querySelector("main");
  const text = el => el.textContent.replace(/\s+/g, " ").trim(), facts = ["Tabor Park", "2-bed bungalow for sale in St Brelade, Jersey", "£675,000", "It has a garden."];
  // Fast answers read about 200 characters from the H1 on.
  assert.match(main.innerHTML.split("<h1>")[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200), /^Tabor Park 2-bed bungalow for sale in St Brelade, Jersey £675,000 /);
  // As Brave's Leo: only headings and paragraphs.
  const blocks = [...main.querySelectorAll("h1,h2,h3,p")].map(text).join(" ");
  // As Mozilla's Readability and Trafilatura: no asides, menus, forms or blocks whose class says they are something else.
  for (const el of main.querySelectorAll("aside,nav,footer,header,form,button,dialog,input,select")) el.remove();
  for (const el of main.querySelectorAll("[class],[id]")) if (/banner|breadcrumb|combx|comment|community|disqus|extra|footer|header|legends|menu|related|remark|replies|rss|share|shoutbox|sidebar|social|sponsor|supplemental|pagination|pager|popup/i.test(`${el.className} ${el.id}`)) el.remove();
  for (const fact of facts) { assert.ok(blocks.includes(fact), `Leo: ${fact}`); assert.ok(text(main).includes(fact), `main text: ${fact}`); }
});

// ---------- a listing: whatever the panel holds ----------
const drawListing = (o, more = []) => { const PUB = pages.publicProps([listing(1, o), ...more]), p = PUB.find(x => x.id === "HE-R001");
  return new JSDOM(pages.detailHtml({PUB, TEAM: pages.publicTeam(team), site: SITE, categories}, p)).window.document; };
const texts = (d, s) => [...d.querySelectorAll(s)].map(el => el.textContent.replace(/\s+/g, " ").trim());

test("photos in rows: every one once, in order, in rows neither too thin nor too tall, whatever their shapes", () => {
  const wide = 4 / 3, tall = 9 / 16, rows = (...shapes) => pages.photoRows(shapes.map((r, i) => ({i, width: Math.round(r * 9000), height: 9000})));
  const many = n => Array(n).fill(wide), lengths = (n, large) => pages.photoRows(many(n).map(r => ({width: r * 9000, height: 9000})), large).map(r => r.length);
  assert.deepEqual([12, 7, 6, 3, 1].map(n => lengths(n)), [[2, 3, 1, 2, 2, 2], [2, 3, 2], [2, 2, 2], [3], [1]], "one large, the third, and never the last");
  assert.deepEqual([12, 11, 5].map(n => lengths(n, false)), [[2, 3, 2, 3, 2], [2, 3, 2, 2, 2], [2, 3]], "none, where another photo goes from edge to edge");
  assert.deepEqual(rows(...Array(5).fill(wide), wide, tall).map(r => r.length), [2, 3, 2], "a thin one left over joins the row before");
  assert.deepEqual(rows(wide, wide, wide, wide, wide, 4.2, tall).map(r => r.length), [2, 3, 2], "a panorama too: no row is left empty");
  assert.deepEqual(rows().map(r => r.length), []);
  for (let n = 1; n <= 40; n++) for (let k = 0; k < 20; k++) {
    const out = rows(...Array.from({length: n}, (_, i) => (i * 7 + k * k) % 5 < 2 ? tall : wide)), sums = out.map(r => r.reduce((s, f) => s + f.width / f.height, 0));
    assert.deepEqual(out.flat().map(f => f.i), Array.from({length: n}, (_, i) => i));
    assert.ok(sums.every(s => s <= 5.1 && (s >= 1.19 || out.length === 1)), `${n} photos, mix ${k}: ${sums}`);
  }
});

test("the text: chapters only over a paragraph, broken lines joined, notes as a list, and nothing left out", () => {
  const long = "The property offers fourteen bedrooms with flexibility, and its public rooms include a dining room and a conservatory.";
  const d = drawListing({summary: ["Listed house above the bay", "8 reception rooms"], description: [long, "Gardens", long, "Access", long]});
  assert.deepEqual([texts(d, ".body h2.heading"), texts(d, ".body h3"), texts(d, ".body li")], [["Listed house above the bay"], ["Gardens", "Access"], ["8 reception rooms"]]);
  // A text that starts with a title has it as its heading, not an empty chapter over it.
  assert.deepEqual(texts(drawListing({description: ["Outside", long, "Access", long]}), ".body :is(h2.heading, h3)").slice(0, 2), ["Outside", "Access"]);
  // The restaurant: short lines that are no chapter, and a sentence broken in two.
  const r = drawListing({summary: ["AVAILABLE NOW.", 'Home "1" <b>'], description: ["Licensed Restaurant", "Well established restaurant with seating capacity", "for 60 diners", "Excellent trading figures."]});
  assert.deepEqual([texts(r, ".body h3"), texts(r, ".body li"), texts(r, ".body .prose p")],
    [[], ["Licensed Restaurant", "Well established restaurant with seating capacity for 60 diners", "Available now."], ["Excellent trading figures."]]);
  assert.deepEqual(texts(drawListing({summary: ["Lease or buy"], description: []}), ".ways li"), ["Lease or buy"]);
  assert.match(texts(drawListing({summary: [], description: []}), ".body p")[0], /^Call us and we will tell you/);
});

test("the points of the summary are a list apart from any other of the text: on a wide screen they go beside it, one list and no more", () => {
  const d = drawListing({summary: ["Lease or buy", "Freehold"], description: ["Licensed Restaurant", "Seats for sixty", "It is a thriving business."]});
  assert.deepEqual([...d.querySelectorAll(".prose > .bullets")].map(ul => [ul.matches(".points"), texts(ul, "li")]), [[false, ["Licensed Restaurant", "Seats for sixty"]], [true, ["Lease or buy", "Freehold"]]]);
});

test("each home has a heading of its own: the first line of its summary when it reads as one, or what it is and where", () => {
  const h = summary => { const d = drawListing({summary, parish: "Trinity"}); return [texts(d, ".body h2.heading")[0], texts(d, ".body li")]; };
  assert.deepEqual(h(["- Newly built, single-storey bungalow", "Two bedrooms"]), ["Newly built, single-storey bungalow", ["Two bedrooms"]]);
  for (const line of ["AVAILABLE NOW.", "Retirement Sale", "Open viewing: any Saturday from ten", "It is a rare home by the sea."]) assert.equal(h([line])[0], "3-bed house in Trinity", line);
});

test("on a phone a row is cut in lines of two or three, and one of an odd row takes the whole width", () => {
  const sized = (...shapes) => shapes.map((r, i) => ({...photo(i), width: Math.round(r * 900), height: 900})), wide = 4 / 3, tall = 9 / 16;
  const lines = photos => [...drawListing({photos: sized(1.1, ...photos), image: "/media/M0"}).querySelectorAll(".body .row, .listing > .rows .row")].map(row => [...row.children].map(l => l.children.length));
  assert.deepEqual(lines(Array(5).fill(wide)), [[2], [1, 2]], "the first of them, when no text comes after");
  assert.deepEqual(lines([wide, wide, tall, wide, tall, tall, tall]), [[2], [2, 3]], "upright ones share a line");
});

test("a home in a list takes nothing from the sheet of a listing: /properties loads both", () => {
  const sheet = read("listing.css").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const n of ["homes", "one", "pair", "three", "starts"]) assert.doesNotMatch(sheet, new RegExp(`\\.${n}(?![\\w-])`), n);
});

test("one photo from edge to edge, only among six landscape ones, never the last nor a bathroom; and six of those left over the button", () => {
  const home = (n, o = {}) => drawListing({photos: Array.from({length: n}, (_, i) => ({...photo(i), alt: "", width: 1200, height: 900, ...o[i]})), image: "/media/M0"});
  const at = (d, s) => [...d.querySelectorAll(`${s} a[data-photo]`)].map(a => +a.dataset.photo);
  assert.deepEqual([5, 6, 7, 11, 37].map(n => at(home(n), ".edge")), [[], [3], [4], [6], [6]]);
  assert.deepEqual([at(home(12, {6: {alt: "Shower Room"}}), ".edge"), at(home(12, {6: {width: 900, height: 1200}}), ".edge"), at(home(12, Object.fromEntries(Array.from({length: 12}, (_, i) => [i, {width: 800, height: 600}]))), ".edge")], [[7], [7], []], "a bathroom, an upright one and small ones");
  const d = home(37), rows = at(d, ".rows:not(.more)");
  assert.deepEqual(rows, [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13]);
  assert.deepEqual([at(d, ".more"), at(home(19), ".more"), at(home(20), ".more").length], [[14, 17, 21, 25, 29, 33], [], 6], "one from each sixth of those not seen yet");
  assert.equal(d.querySelector(".more ~ .after [data-all]").textContent, "View all 37 photos");
  assert.ok([...d.querySelectorAll(".edge img, .more img")].every(img => img.loading === "lazy" || img.getAttribute("loading") === "lazy"));
});

test("its own words open the page and are not seen twice; without any, the text keeps its heading", () => {
  const said = o => { const d = drawListing(o); return [texts(d, ".opening .said"), texts(d, ".body h2.heading"), texts(d, ".opening .place"), texts(d, ".this-home > div > p:not([class])")]; };
  assert.deepEqual(said({summary: ["Newly built, single-storey bungalow near La Haye-du-Puits"]}), [["Newly built, single-storey bungalow near La Haye-du-Puits"], ["Newly built, single-storey bungalow near La Haye-du-Puits"], ["For sale"], ["3-bed house for sale in Jersey"]]);
  assert.deepEqual(said({summary: ["Retirement Sale"], parish: "Trinity"}), [[], ["3-bed house in Trinity"], ["3-bed house for sale in Trinity, Jersey"], ["3-bed house for sale in Trinity, Jersey"]]);
  assert.deepEqual(said({summary: ["A house of such a size, with so many rooms and gardens, that no line could hold all of it"]}).slice(0, 1), [[]], "too long for three lines");
  strict.equal(drawListing({summary: ["House near La Haye-du-Puits, Normandy"]}).querySelector(".said").textContent.includes("\u2011"), false, "the letter of the voice has no such hyphen");
});

test("a point the facts beside the text already make is not made again, unless it says something more", () => {
  const row = (label, value) => ({group: "Features", label, value});
  const points = (summary, specs, description) => texts(drawListing({summary: ["Listed house above the bay", ...summary], specs, description}), ".body li");
  const specs = [row("Reception rooms", "8"), row("Grounds", "Approximately 8.5 acres of gardens"), row("Lease", "Short- or long-term")];
  assert.deepEqual(points(["8 reception rooms", "8.5 acres of terraced gardens", "Short- or long-term lease", "14 en-suite bedrooms"], specs, ["The gardens are terraced."]), ["14 en-suite bedrooms"]);
  assert.deepEqual(points(["8.5 acres of terraced gardens", "Eight reception rooms with sea views"], specs, ["It is a home."]), ["8.5 acres of terraced gardens", "Eight reception rooms with sea views"], "what the text does not tell stays");
});

test("a home to rent that is Qualified says it before the form", () => {
  const before = o => texts(drawListing({operation: "rent", salePrice: null, rent: 900, rentPeriod: "month", ...o}), ".viewing .hint.before");
  assert.deepEqual(before({housingCategory: "qualified"}), ["This home is Qualified. Check that your status lets you rent it before you book."]);
  assert.deepEqual([before({housingCategory: "registered"}), before({})], [[], []]);
});

test("the details: each fact in one place, and no list of them when little is left", () => {
  const row = (label, value = "Yes") => ({group: "Features", label, value}), facts = d => texts(d, ".stay .facts > div:not(:has(a))");
  const own = {place: "Jersey", parish: "Trinity", tenure: "Freehold", description: ["It has two double bedrooms and gardens at the front."], specs: [row("Tenure", "Freehold"), row("Parking", "Forecourt"), row("Double bedrooms", "2"), row("Front garden"),
    row("Terrace"), row("Heating", "Oil"), {group: "Highlight", label: "Garden", value: "A sunken garden."}]};
  const d = drawListing(own);
  assert.deepEqual([facts(d), texts(d, ".body li"), d.querySelector("#det-h"), texts(d, ".only-here p")], [["ParkingForecourt", "HeatingOil", "TenureFreehold"], ["One & two", "Terrace"], null, ["A sunken garden."]], "what the text tells is not listed");
  const more = drawListing({...own, specs: [...own.specs, row("Boiler", "2024"), row("Loft")]});
  assert.deepEqual([facts(more), texts(more, ".specs .facts > div"), texts(more, ".specs li")], [["LocationTrinity", "TypeHouse", "ParkingForecourt", "TenureFreehold"], ["HeatingOil", "Boiler2024"], ["Terrace", "Loft"]]);
  assert.deepEqual(facts(drawListing({specs: [row("Pets", "No")], description: ["Pets are welcome."]})), ["LocationJersey", "TypeHouse", "PetsNo"], "the same word with another answer is not the same fact");
});

test("who can buy or rent it: only on a home in Jersey, and each links to its part of the guide", () => {
  const who = o => [...drawListing(o).querySelectorAll(".stay .facts > div")].filter(el => el.querySelector('a[href^="/guides/jersey-housing"]')).map(el => [el.querySelector("dt").textContent, el.querySelector("a").getAttribute("href").split("#")[1], el.querySelector("dd").textContent]);
  assert.deepEqual(who({}), [["Who can buy", "who-can-buy", "It depends on your residential status. What each status allows"]]);
  assert.match(who({tenureType: "share_transfer"})[0][2], /^Anyone can buy the shares\. Who can live in it depends/);
  const rent = {operation: "rent", salePrice: null, rent: 900, rentPeriod: "month"};
  assert.match(who({...rent, housingCategory: "qualified"})[0].join(), /^Who can rent,categories,Qualified: for Permanent Entitled, Entitled, Licensed or Licensed for Lease Only status\./);
  assert.match(who({...rent, housingCategory: "registered"})[0][2], /^Registered: for any residential status, Standard included\./);
  for (const o of [rent, {region: "international", place: "La Haye, Normandy"}, {use: "commercial"}, {type: "Registered Lodging House"}, {status: "Sold"}]) assert.deepEqual(who(o), [], JSON.stringify(o));
});

test("the size of a home: its row, the sum of all its floors or what its summary states, and nothing else", () => {
  const floor = (label, value) => ({group: "Size", label, value}), size = o => { const d = drawListing(o); return [texts(d, ".stay .facts > div").find(t => /^Floor area/.test(t)) ?? null, texts(d, ".keys")[0], texts(d, ".floors > div").length]; };
  const floors = [floor("Ground floor", "5,347 sq ft (496.75 m²)"), floor("First floor", "3,659 sq ft (339.96 m²)"), floor("Second floor", "2,111 sq ft (196.14 m²)")];
  assert.deepEqual(size({specs: floors}), ["Floor area11,117 sq ft (1,033 m²)", "3 bedrooms, 1 bathroom, 11,117 sq ft", 4]);
  assert.deepEqual(size({specs: floors.slice(1)}), [null, "3 bedrooms, 1 bathroom", 0], "without the ground floor it is not the whole house");
  assert.deepEqual(size({specs: [floor("Floor area", "About 900 sq ft")]}), ["Floor areaAbout 900 sq ft", "3 bedrooms, 1 bathroom, 900 sq ft", 0]);
  assert.deepEqual(size({summary: ["House by the sea", "235 m² of accommodation with three bathrooms", "3,310 m² of grounds"]}).slice(0, 2), ["Floor area235 m²", "3 bedrooms, 1 bathroom, 235 m²"]);
});

test("a listing that takes no viewings ends with who to ask, not with a form, and one that is gone has no bar either", () => {
  for (const [o, title, bar] of [[{viewingsEnabled: false}, "Ask about this home", "#detail-ask"], [{status: "Sold"}, "Looking for something like it?"], [{status: "Let agreed"}, "Looking for something like it?"]]) {
    const d = drawListing(o);
    assert.deepEqual([d.querySelector(".mbar a")?.getAttribute("href"), d.querySelector("#detail-book"), d.querySelector(".summary .btns a").getAttribute("href"), ...texts(d, "#detail-ask h2")], [bar, null, "#detail-ask", title]);
    assert.ok(d.querySelector('#detail-ask a[href^="tel:"]') && d.querySelector('#detail-ask a[href^="mailto:"]').getAttribute("href").includes("HE-R001"));
  }
});

test("the calculator is for homes for sale in Jersey", () => {
  const calc = o => !!drawListing(o).querySelector("#calc");
  assert.deepEqual([{}, {region: "international", place: "Nantes"}, {use: "commercial"}, {type: "Registered Lodging House"}, {salePrice: null}, {operation: "rent", rent: 900}].map(calc), [true, false, false, false, false, false]);
});

test("three other homes close every listing: around its price or, short of three, others of its kind", () => {
  const near = [2, 3, 4].map(i => listing(i)), title = d => texts(d, ".similar h2")[0];
  assert.deepEqual([title(drawListing({}, near)), texts(drawListing({}, near), ".similar .price")], ["Other homes for sale", ["£700,000", "£800,000", "£900,000"]], "half as much again is not around its price");
  const around = drawListing({}, [listing(2), listing(3, {salePrice: 6.5e5}), listing(4, {salePrice: 5e5})]);
  assert.deepEqual([title(around), texts(around, ".similar .price")], ["Around £600,000 in Jersey", ["£650,000", "£700,000", "£500,000"]], "the price alone: a percentage beside it would read as a rise");
  const far = drawListing({}, [listing(2), listing(3, {salePrice: 9e6}), listing(4, {status: "Sold"})]);
  assert.deepEqual([title(far), texts(far, ".similar .card h3").length, texts(far, ".similar .price")], ["Other homes for sale", 2, ["£700,000", "£9,000,000"]]);
  const order = drawListing({salePrice: 4.5e6}, [listing(2), listing(3), listing(4), listing(5, {type: "Registered Lodging House", salePrice: 4e6})]);
  assert.deepEqual(texts(order, ".similar .price"), ["£900,000", "£800,000", "£700,000"], "the nearest in price first, and no business among homes");
});

test("a home sold or let offers nothing of one that can be had, and its state is said once", () => {
  const sold = drawListing({status: "Sold", summary: ["Granite cottage near the beach at Rozel"]}, [listing(2)]), once = d => [texts(d, ".place")[0], texts(d, ".opening .status")];
  assert.deepEqual([sold.querySelector("#mortgage"), sold.querySelector(".mbar"), sold.querySelector(".own-home")], [null, null, null]);
  assert.deepEqual(once(sold), ["House", ["Sold"]]);
  assert.deepEqual(texts(sold, ".opening .btn"), ["Find something like it"]);
  assert.deepEqual(texts(sold, "#detail-ask .body a").slice(0, 2), ["Register your search", "Ask for a free valuation"], "for whoever wanted it and for the neighbour with one like it");
  const let_ = drawListing({status: "Let agreed", operation: "rent", salePrice: null, rent: 900, rentPeriod: "month"}, []);
  assert.doesNotMatch(let_.querySelector(".who").textContent, /furniture/);
  const offer = drawListing({status: "Under offer", summary: ["Granite cottage near the beach at Rozel"]}, []);
  assert.deepEqual(once(offer), ["House", ["Under offer"]]); assert.ok(offer.querySelector("#mortgage"));
  assert.match(offer.querySelector("#detail-book .body .before").textContent, /^This home is under offer, but you can still ask to see it\. Pick a day/);
});

test("those sold or let stay in sight but are not counted, and each kind has one figure on every page", () => {
  const raw = [listing(1), listing(2, {status: "Sold"}), listing(3, {operation: "rent", salePrice: null, rent: 900, rentPeriod: "month", parish: "Grouville", status: "Let agreed"}),
    listing(4, {use: "commercial"}), listing(5, {use: "commercial", operation: "rent", salePrice: null, rent: 24000, rentPeriod: "year"})];
  const catalog = (raw, filter = {}) => new JSDOM(pages.catalogHtml({PUB: pages.publicProps(raw), savedSearches: false, categories, filter: {...pages.NO_FILTER, ...filter}})).window.document;
  const front = home(raw), all = catalog(raw), kinds = d => [...d.querySelectorAll(".kinds a")].map(a => a.textContent);
  assert.deepEqual([...front.querySelectorAll(".ways-in a")].map(a => a.textContent), ["Homes for sale1", "Homes to rent", "Businesses for sale1"]);
  assert.deepEqual(kinds(all).slice(0, 3), ["Homes for sale1", "Homes to rent0", "Businesses for sale1"]);
  assert.equal(front.querySelector('.lit [href="/properties#grouville"]'), null, "nothing to be had there: not lit");
  assert.ok(front.querySelector('.parishes a[href="/p/HE-R003"]'), "and still on the list");
  const none = catalog(raw.filter(p => p.id !== "HE-R004"), {op: "business"});
  assert.deepEqual(ids(none, "#grid .card").filter(id => id === "HE-R005"), ["HE-R005"], "premises to rent, once, though there is no business for sale");
  assert.equal(catalog(raw, {op: "sale"}).querySelector("#count").textContent, "1 property and 1 sold");
  const dear = catalog([listing(1), listing(2, {salePrice: 3e5})], {op: "sale", max: 4e5});
  assert.deepEqual([dear.querySelector("#count").textContent, kinds(dear)[0]], ["1 property", "Homes for sale1"], "with a highest price too");
  // With nothing to show, what comes nearest to what was asked: first what can be had, then the price.
  const near = catalog([listing(1, {beds: 6, salePrice: 2.35e6, status: "Under offer"}), listing(2, {beds: 14, salePrice: 4.5e6}), listing(3, {beds: 5, salePrice: 1.195e6}), listing(4, {beds: 2, salePrice: 7e5}), listing(5, {beds: 2, salePrice: 6.75e5}), listing(6)], {op: "sale", beds: 4, max: 6e5});
  assert.deepEqual(ids(near, ".near .card"), ["HE-R005", "HE-R004", "HE-R003"]);
  assert.equal(catalog(raw, {op: "rent"}).querySelector("#count").textContent, "1 property, let");
  // Nobody is asked whether they would like to see what is let.
  const own = {op: "rent", h1: "Homes to rent", crumbs: [], intro: "INTRO", introOne: "ONE"}, let_ = i => listing(i, {operation: "rent", salePrice: null, rent: 900, rentPeriod: "month"}), gone = {...let_(1), status: "Let agreed"};
  const says = list => new JSDOM(pages.catalogHtml({PUB: pages.publicProps(list), categories, filter: {...pages.NO_FILTER, op: "rent"}}, own)).window.document.querySelector(".ask-us .lead").textContent;
  assert.deepEqual([[gone], [gone, let_(2)], [let_(2), let_(3)]].map(list => says(list).slice(0, 5)), ["If th", "ONE", "INTRO"]);
});

test("the only one of its kind says so and offers the register, never homes of another kind", () => {
  const near = [2, 3, 4].map(i => listing(i)), rent = {operation: "rent", salePrice: null, rent: 900, rentPeriod: "month"};
  for (const [o, say, asked] of [[rent, "home to rent", "#rent"], [{use: "commercial"}, "business for sale", "#business"], [{use: "commercial", ...rent}, "commercial property to rent", "#premises"]]) {
    const d = drawListing(o, near);
    assert.deepEqual([d.querySelector(".similar"), texts(d, ".only-one .lead")[0], d.querySelector(".only-one a").getAttribute("href")], [null, `This is our only ${say} today. Register your search and we will look for another.`, `/register${asked}`]);
    assert.deepEqual([d.querySelector(".own-home"), texts(d, ".only-one .owner a")], [null, ["Ask for a free valuation"]], "and the owner's line goes with it");
  }
  // The register is for Jersey: whoever looks elsewhere calls, there, in the list and where nothing is found.
  const away = {region: "international", place: "La Haye, Normandy"}, abroad = raw => new JSDOM(pages.catalogHtml({PUB: pages.publicProps(raw), savedSearches: true, categories, filter: {...pages.NO_FILTER, region: "international"}})).window.document;
  assert.equal(texts(drawListing(away, near), ".only-one .lead")[0], "This is our only property outside Jersey today. Call us and we will look for another.");
  for (const block of [drawListing(away, near).querySelector(".only-one"), drawListing({...away, status: "Sold"}, near).querySelector("#detail-ask .body"), abroad([listing(1, away)]).querySelector(".ask-us"), abroad([listing(1)]).querySelector(".empty")])
    assert.deepEqual([block.querySelector(".btn").getAttribute("href"), block.querySelector('[href^="/register"], [href^="/alerts"]')], ["tel:+441534727582", null]);
  assert.equal(drawListing({status: "Sold"}).querySelector(".only-one"), null, "but not of one that is gone");
});

test("the calculator answers while it is folded, takes a price with pence and a rate to the hundredth", async () => {
  const {w, $, answer, errors} = await open("/p/HE-R001"), fold = $("#r-fold").textContent; await answer();
  const set = (id, value) => { $(id).value = value; for (const type of ["input", "change"]) $(id).dispatchEvent(new w.Event(type, {bubbles: true})); };
  assert.deepEqual([fold, $("#r-fold").textContent], ["About £2,530 a month", "About £2,530 a month"], "the server's answer is the browser's");
  set("#c-price", "450000.00");
  assert.deepEqual([$("#c-price").value, $("#r-loan").textContent, $("#r-month").textContent, $("#r-duty").textContent], ["£450,000", "£337,500", "£1,895", "£7,000"]);
  set("#c-rate-n", "4.35");
  assert.deepEqual([$("#c-rate").getAttribute("aria-valuetext"), $("#r-month").textContent, $("#r-fold").textContent], ["4.35%", "£1,847", "About £1,850 a month"]);
  $("[data-rate='0.05']").click(); assert.equal($("#c-rate-n").value, "4.40");
  set("#c-rate", "5"); assert.equal($("#c-rate-n").value, "5.00", "the slider writes it too");
  set("#c-price", ""); assert.deepEqual([$("#c-price").value, $("#r-month").textContent, $("#r-loan").textContent, $("#r-fold").textContent], ["", "Enter a price", "", ""]);
  assert.deepEqual(errors, []);
});

// ---------- the common pieces ----------
test("a listing's name: never cut or measured, broken only where it reads, and safe as HTML", () => {
  const fit = t => { const {cls, style, html} = pages.nameFit(t); return [cls, style, html]; };
  assert.deepEqual(fit("Le Hocq"), ["named", "--w:6.6;--w-s:4.4;--l:1;--lsb:0.074", "Le Hocq"], "a short one does not grow to the margin");
  assert.deepEqual(fit("Château La Chaire"), ["named", "--w:7.23;--w-s:5.4;--l:1;--lsb:0.043", "Château La Chaire"], "one line ends on it: --w is what its letters take");
  assert.deepEqual(fit("St Clements 3 Bedroom House"), ["named", "--w:11.6;--w-s:6.4;--l:2;--lsb:0.035", "St Clements <br>3 Bedroom House"], "no number alone at the end of a line");
  strict.deepEqual(fit("Coffee Shop Opportunity - King Street").slice(1), ["--w:10.46;--w-s:6.4;--l:2;--lsb:0.043", 'Coffee Shop Opportunity\u00a0- <br><span style="--lsb:0.031">King Street</span>'], "the dash does not start a line, and both lines start on the margin");
  assert.ok(pages.nameFit("27 Westpark Avenue").narrow > 4.95, "the space that does not part brings no letter closer: on a phone the name took a hair more than there was, and broke in a word");
  assert.deepEqual([fit("France, Le Presbytere")[2], pages.nameFit("France, Le Presbytere").small], ['France, <br class="thin">Le Presbytere', 2], "cut where staff wrote the comma, on a phone only");
  strict.equal(pages.nameFit("61 St Saviour's Road").html, "61\u00a0St\u00a0Saviour&#39;s Road", "no St without its saint");
  assert.deepEqual(fit("Exceptional Four Bedroom Detached Family Home with Sea Views, La Route de la Haule").slice(0, 2), ["named long", "--l:2;--lsb:0.074"]);
  strict.equal(pages.fitLine("St Martin", true), "--w:3.51;--lsb:0.035");
  const [,, html] = fit('Rose & <b>"Cottage"</b>, Gorey Village');
  assert.equal(html, "Rose &amp; &lt;b&gt;&quot;Cottage&quot;&lt;/b&gt;, <br><span style=\"--lsb:-0.031\">Gorey Village</span>");
  for (const t of ["A", "61 St Saviour's Road", "France, Le Presbytere", "Plat Douet Road Bungalow", "Supercalifragilistic"])
    assert.equal(new JSDOM(pages.nameFit(t).html).window.document.body.textContent, t, "the words stay as written");
});

test("the island: the parishes lit are the ones asked for, drawn from index.html's sprite, and it speaks only when it is given words", () => {
  const sprite = new JSDOM(read("index.html")).window.document, draw = o => new JSDOM(pages.isla(o)).window.document.querySelector("svg");
  for (const name of Object.keys(pages.PARISHES)) assert.ok(sprite.getElementById(`isle-${pages.slug(name)}`), name);
  const one = draw({on: ["St Martin"], label: "Map of Jersey: St Martin"});
  assert.deepEqual([...one.querySelectorAll("use")].map(u => u.getAttribute("href")), ["#isle", "#isle-st-martin"]);
  assert.deepEqual([one.getAttribute("role"), one.getAttribute("aria-label"), one.getAttribute("aria-hidden")], ["img", "Map of Jersey: St Martin", null]);
  const dark = draw({on: ["Normandy"]});
  assert.deepEqual([dark.querySelectorAll("use").length, dark.getAttribute("aria-hidden")], [1, "true"], "a place that is not a parish lights nothing");
  const index = draw({counts: {"St Helier": 4, "St Clement": 2}});
  assert.deepEqual([...index.querySelectorAll("a")].map(a => [a.getAttribute("href"), large(a)]), [["/properties#st-helier", "St Helier4"], ["/properties#st-clement", "St Clement2"]]);
  assert.equal(index.querySelectorAll("text:not(.on-text, .small)").length, 10, "and the other ten named");
  assert.equal(draw({pick: true}).querySelectorAll("use").length, 12);
  // The map's credit is on every page that can show it: the footer's.
  for (const f of ["index.html", "404.html"]) assert.match(read(f).split("<footer")[1], /href="https:\/\/www\.openstreetmap\.org\/copyright">[^<]*© OpenStreetMap contributors/, f);
});

test("icons: every one drawn is in the sprite", () => {
  const sprite = read("index.html"), used = new Set();
  for (const f of ["pages.js", "apply.js", "owner.js", "alerts.js", "chat.js", "tour-privacy.js", "index.html"])
    for (const [, name] of read(f).matchAll(/icono\("([\w-]+)"\)|href="#i-([\w-]+)"/g)) if (name) used.add(name);
  for (const name of [...used, "left", "right", "close"]) assert.ok(sprite.includes(`<symbol id="i-${name}"`), name);
  assert.equal(pages.icono("left"), '<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-left"/></svg>');
});

test("a photo travels only where the browser knows how, and the page changes at once where it does not", async () => {
  const {w, $, answer} = await open("/properties"); await answer();
  const calls = [], img = () => $('#grid .card[href="/p/HE-R002"] img');
  w.document.startViewTransition = draw => { calls.push(img().style.viewTransitionName); draw(); const done = Promise.resolve(); return {ready: done, finished: done}; };
  const show = (el, bottom) => { Object.defineProperty(el, "naturalWidth", {value: 640}); el.getBoundingClientRect = () => ({top: bottom - 100, bottom}); };
  show(img(), 0); img().click();
  assert.deepEqual([calls, w.location.pathname], [[], "/p/HE-R002"], "a photo out of sight does not");
  await back(w);
  show(img(), 300); img().click();
  assert.deepEqual([calls, $("h1").textContent, w.document.activeElement.id], [["home-photo"], 'Home "2" <b>', "app"]);
  await new Promise(r => setTimeout(r));
  assert.equal($("[style*=view-transition-name]"), null, "and nothing keeps the name");
  await back(w);
  w.matchMedia = () => ({matches: true}); show(img(), 300); img().click();
  assert.deepEqual([calls.length, w.location.pathname], [1, "/p/HE-R002"], "nor with reduced motion");
});

test("a home in a list: one link with its name, what it is, its price, and its state only when it says something", () => {
  const draw = (o, how) => { const [p] = pages.publicProps([listing(1, {title: "Tabor Park", parish: "St Brelade", ...o})]);
    return new JSDOM(pages.card(p, how)).window.document.querySelector("a.card"); };
  const text = (d, s) => d.querySelector(s)?.textContent ?? null;
  const plain = draw({});
  assert.deepEqual([text(plain, "h3"), text(plain, ".meta"), text(plain, ".price"), text(plain, ".parish"), text(plain, ".status")], ["Tabor Park", "One & two", "£600,000", null, null]);
  assert.equal(plain.querySelectorAll("a, button, input").length, 0);
  assert.equal(text(draw({}, {parish: true}), ".parish"), "St Brelade");
  assert.equal(text(draw({region: "international", parish: null, place: "La Haye, Manche, Normandy"}, {parish: true}), ".parish"), "Normandy");
  for (const summary of [[], ["TABOR PARK, ST BRELADE"], ["Tabor park"]]) assert.equal(text(draw({summary}), ".meta"), "3-bed house for sale in St Brelade, Jersey", String(summary));
  assert.equal(text(draw({salePrice: null}), ".price"), "Ask us for the price");
  assert.equal(text(draw({status: "Under Offer"}), ".status"), "Under offer");
  const sold = draw({status: "Sold", photos: [{...photo(1), width: 900, height: 1600}]});
  assert.deepEqual([text(sold, ".status"), sold.querySelector(".ph").className], ["Sold", "ph tall ink"]);
  const keys = o => text(draw(o), ".keys")?.replace(/\u00a0/g, " ") ?? null;
  assert.deepEqual([keys({}), keys({beds: 1, baths: null}), keys({beds: 0, baths: 5}), keys({beds: null}), keys({operation: "rent", rent: 1, beds: 6, baths: null, housingCategory: "qualified"}), keys({housingCategory: "qualified"})],
    ["3 bedrooms, 1 bathroom", "1 bedroom", null, null, "6 bedrooms, Qualified", "3 bedrooms, 1 bathroom"], "its rooms and, to rent, who may live there");
});

test("the homes by parish: the front page's home first, the others from A to Z, then those without a parish and those abroad", () => {
  const at = (i, parish, o) => listing(i, {parish, featured: null, ...o});
  const PUB = pages.publicProps([at(1, "Trinity"), at(2, null), at(3, "Grouville"), at(4, "St Martin", {featured: 1}), at(5, null, {region: "international", place: "La Haye, Normandy", country: "France"}), at(6, "Grouville"), at(7, "St Ouen", {featured: 0, status: "Sold"})]);
  assert.equal(pages.leadHome(PUB).id, "HE-R004", "a star, still on the market");
  assert.deepEqual(pages.byParish(PUB).map(g => [g.key, g.name, g.homes.length]), [["st-martin", "St Martin", 1], ["grouville", "Grouville", 2], ["st-ouen", "St Ouen", 1], ["trinity", "Trinity", 1],
    ["elsewhere-in-jersey", "Jersey", 1], ["outside-jersey", "Normandy, France", 1]]);
  assert.equal(pages.byParish(pages.publicProps([at(1, null, {region: "uk", place: "Bath"}), at(2, null, {region: "international", place: "La Haye, Normandy"})]))[0].name, "Outside Jersey", "several places");
  assert.deepEqual([pages.byParish([]), pages.leadHome([])], [[], undefined]);
});

const PAIR = [listing(1, {parish: "Trinity"}), listing(2, {parish: "St Helier", featured: null})];
test("on a phone, the bar over the list says the parish being read, leads to the others, and closes", async () => {
  const {w, $, answer, near, scrolls, errors} = await open("/properties", {raw: PAIR, main: drawn("/properties", PAIR)});
  await answer();
  const strip = $(".strip"), tops = {"trinity": -400, "st-helier": 90};
  assert.equal(strip.querySelector(".reading").textContent, "Go to a parish", "what it says without a script");
  for (const [id, top] of Object.entries(tops)) $(`#${id}`).getBoundingClientRect = () => ({top});
  near(".group");
  assert.equal(strip.querySelector(".reading").textContent, "St Helier");
  assert.deepEqual([...strip.querySelectorAll(".now")].map(u => u.getAttribute("href")), ["#isle-st-helier"]);
  strip.open = true; strip.querySelector('a[href="#trinity"]').click();
  assert.deepEqual([strip.open, scrolls.at(-1), w.document.activeElement.id, w.location.hash], [false, "trinity", "trinity", ""]);
  strip.open = true; $("h1").click();
  assert.equal(strip.open, false, "a press outside it");
  assert.deepEqual(errors, []);
});

test("a category's address without its list, when the database fails, runs the catalogue's script without an error", () => {
  const errors = [];
  const {window} = new JSDOM(`<main id="app"><p role="alert">Later</p></main><script>${read("catalog.js")}</script>`, {url: SITE + "/properties/for-sale", runScripts: "dangerously", virtualConsole: new VirtualConsole().on("jsdomError", e => errors.push(e.message))});
  windows.push(window);
  assert.deepEqual(errors, []);
});

test("the page of a business is marked by the server and by the browser alike", async () => {
  const raw = [...RAW, listing(7, {use: "commercial", operation: "business", featured: null})], body = o => o.w.document.body.className;
  const o = await open("/p/HE-R007", {main: drawn("/p/HE-R007", raw), raw});
  await o.answer();
  assert.deepEqual([o.errors, body(o), o.$('meta[name="theme-color"]').content], [[], "trade", pages.THEME.trade]);
  o.$("header a.logo").click();
  assert.deepEqual([o.w.location.pathname, body(o), o.$('meta[name="theme-color"]').content, o.w.document.activeElement.id], ["/", "", pages.THEME.sea, "app"], "and the reader's place is the new view");
});
