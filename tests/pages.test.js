// The public pages drawn by the server and taken over by the browser: site/index.html and its scripts run in jsdom over
// the markup site/pages.js gave the server. The real rewrite (HTMLRewriter) is tests/ssr.e2e.cjs's.
const {test, afterEach} = require("node:test");
const assert = require("node:assert/strict");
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
const tours = [{title: "Bath <Street>", url: "https://my.matterport.com/show/?m=1", caption: null}];
const availability = {negotiators: [{id: 1, name: "Gilberto Franco", role: "MD"}], days: [{date: "2027-01-04", slots: {1: [{time: "10:00", booked: false}]}}]};

const categories = {sale: "/properties/for-sale"};

// What server/seo.js puts inside <main id="app"> for a path, from the same data.
function drawn(path, raw = RAW) {
  const state = {PUB: pages.publicProps(raw), TEAM: pages.publicTeam(team), TOURS: pages.publicTours(tours), savedSearches: false, site: SITE, categories,
    filter: {...pages.NO_FILTER, ...(path.includes("op=rent") && {op: "rent"})}};
  const id = path.match(/^\/p\/([^#]+)/)?.[1];
  return !id ? path.startsWith("/properties") ? pages.catalogHtml(state) : pages.homeHtml(state)
    : id === "HE-R999" ? pages.notFoundHtml(state.PUB) : pages.detailHtml(state, state.PUB.find(p => p.id === id));
}

const windows = [];
afterEach(() => windows.splice(0).forEach(w => w.close())); // the booking form refreshes on a timer

// Opens the page as sent (main inside #app) and stops before the browser's four requests answer; answer() lets them.
async function open(path, {main = drawn(path), raw = RAW, fail = false, tsKey = null} = {}) {
  const errors = [], scrolls = [], near = [];
  const html = read("index.html").replace('<meta name="site-url"', `$& data-categories='${JSON.stringify(categories)}'`).replace('<main id="app" tabindex="-1"></main>', () => `<main id="app" tabindex="-1">${main}</main>`)
    .replace(/<script\b[^>]* src="(\/[^"]+)"><\/script>/g, (_, f) => `<script>${read(f)}</script>`);
  const answers = {"/api/listings": raw, "/data/team.json": team, "/api/config": {turnstileSiteKey: tsKey}, "/api/tours": tours, "/api/availability": availability};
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

test("home drawn by the server: the booking form mounts on it, and nothing already on screen is redrawn, hidden or scrolled", async () => {
  const {w, $, app, errors, scrolls, answer} = await open("/");
  const slide = $(".slide"), heading = $("#team h2"), card = $("#grid .card");
  assert.ok(slide && card && $("h1"), "the content is in the page before any request answers");
  assert.equal($("#book-slot form"), null);
  slide.querySelector("a").focus();
  await answer();
  assert.deepEqual(errors, []);
  assert.ok($("#book-slot form [name=time]:checked"), "booking mounted, with its times");
  assert.equal($("#q-max").options.length, 1, "the search is wired");
  assert.ok($("#tour3d .tour-gate"), "the tour is wired");
  assert.ok(slide === $(".slide") && heading === $("#team h2") && card === $("#grid .card"), "the same nodes");
  assert.equal(w.document.activeElement, slide.querySelector("a"), "focus kept");
  assert.deepEqual(scrolls.filter(s => typeof s === "string"), [], "the page is not moved");
  assert.equal(slide.closest(".rv"), null);
  assert.equal(app.querySelectorAll(".rv").length, 0, "jsdom puts everything at the top: nothing on screen fades in again");
  assert.ok("ready" in app.dataset);
  // Its buttons work: Book on a slide chooses the property; the arrows move the carousel.
  $(".slide [data-book]").click();
  assert.equal($("#book-slot select[name=prop]").value, "HE-R001");
  $('.hero-arrow[data-dir="1"]').click();
  assert.equal(scrolls.at(-1)[0], "hero-track");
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
  assert.equal(list.$("#grid").children.length, 6);
  assert.equal(list.$("#count").textContent, "6 properties");
  // The categories are links to their pages; a plain press filters here instead, and pressing again shows all.
  const sale = list.$('[data-op="sale"]');
  assert.deepEqual([...list.w.document.querySelectorAll(".op-buttons a")].map(a => a.getAttribute("href")),
    ["/properties?op=rent", "/properties/for-sale", "/properties?op=business", "/properties?region=international"]);
  sale.click();
  assert.deepEqual([list.w.location.search, list.$("#count").textContent, sale.getAttribute("aria-current")], ["?op=sale", "5 properties", "true"]);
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
  const {w, $, answer, near, errors} = await open("/", {tsKey: "key"}), script = () => $('script[src^="https://challenges.cloudflare.com/"]');
  await answer();
  assert.ok($("#book-slot form .ts"));
  assert.equal(script(), null, "not for a visitor who only looks at the home page");
  near("form.tour");
  assert.ok(script());
  w.turnstile = {render: (el, o) => { el.textContent = o.sitekey; return "widget"; }};
  w.onTurnstile();
  await new Promise(r => setTimeout(r));
  assert.equal($("#book-slot .ts").textContent, "key");
  assert.deepEqual(errors, []);
});

test("data that changed since the server drew the page is drawn again, without moving the visitor", async () => {
  const {$, answer, scrolls, errors} = await open("/", {main: drawn("/", RAW.slice(0, 2))}), slide = $(".slide");
  await answer();
  assert.deepEqual(errors, []);
  assert.equal($("#app").querySelectorAll(".slide").length, 6);
  assert.notEqual($(".slide"), slide);
  assert.ok($("#book-slot form"));
  assert.ok(!scrolls.includes("top"), "one photo that fails to load must not send a reader back to the top");
});

test("listings that fail to load leave the server's page under the notice; an empty website replaces it", async () => {
  const kept = await open("/", {fail: true}), team = kept.$("#team");
  await kept.answer();
  assert.ok(kept.$("#app > [role=alert]:first-child"));
  assert.equal(kept.$("#team"), team, "the content stays");
  assert.ok("ready" in kept.app.dataset);
  // Its links are not caught by a page that cannot draw them.
  const click = new kept.w.MouseEvent("click", {bubbles: true, cancelable: true});
  let stopped; kept.w.addEventListener("click", e => { stopped = e.defaultPrevented; e.preventDefault(); });
  kept.$("#grid .card").dispatchEvent(click);
  assert.equal(stopped, false, "the browser opens the listing itself");

  const empty = await open("/", {raw: []});
  await empty.answer();
  assert.ok(empty.$("#app > [role=alert]"));
  assert.equal(empty.$("#team"), null);
});

test("leaving /#/owners before its script arrives still wires the home page the server sent", async () => {
  const {w, $, answer, errors} = await open("/#/owners");
  w.dispatchEvent(new w.HashChangeEvent("hashchange")); // asks for owner.js; the visitor goes back before it comes
  w.history.replaceState(null, "", "/");
  w.dispatchEvent(new w.PopStateEvent("popstate"));
  await answer();
  assert.ok($("#book-slot form"), "booking mounted");
  assert.deepEqual(errors, []);
});

test("large photos: the light copy, with the size when it is known; the stage opens at its photo's shape", () => {
  const sized = {...photo(1), width: 4032, height: 3024};
  const [known, unknown] = pages.publicProps([listing(1, {photos: [photo(0), sized]}), listing(2, {photos: [photo(1), {...sized, src: "/media/M2", width: "4032\"", height: 0}]})]);
  const state = {PUB: [known, unknown], TEAM: [], TOURS: [], savedSearches: false, site: SITE, categories, filter: pages.NO_FILTER};
  assert.match(pages.homeHtml(state), /<img src="\/media\/M1\?web" width="640" height="480" alt=""/, "no choice of copies without a size, but a place kept for it");
  const html = pages.detailHtml(state, known);
  assert.match(html, /class="opening [^"]*" style="[^"]*--photo:1\.333"/);
  assert.match(html, /data-photo="1"><img src="\/media\/M1\?web" srcset="\/media\/M1\?thumb 640w, \/media\/M1\?web 1600w" sizes="[^"]*" width="4032" height="3024" alt="[^"]*" fetchpriority="high"/);
  assert.equal(html.match(/fetchpriority/g).length, 1, "the only one the first screen waits for");
  assert.match(html, /<a href="\/media\/M0" data-photo="0"><img src="\/media\/M0\?web" width="640" height="480" alt="[^"]*" loading="lazy"/, "the others, among the text, and each opens on its own without JavaScript");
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
  const home = await open("/");
  assert.deepEqual([values(home.w.document, "#q-region"), values(home.w.document, "#q-op"), values(home.w.document, "#q-beds")],
    [["all", "jersey"], ["all", "sale", "rent"], ["0", "2", "3"]]);
  await home.answer();
  home.$("#q-op").value = "sale"; home.$("#q-op").dispatchEvent(new home.w.Event("change"));
  assert.deepEqual(values(home.w.document, "#q-max"), ["0", "600000", "900000", "1500000"], "nothing for sale up to £400,000");
  const state = {PUB: pages.publicProps(RAW), savedSearches: false, categories, filter: {...pages.NO_FILTER, region: "uk"}};
  const list = new JSDOM(pages.catalogHtml(state)).window.document;
  assert.deepEqual([...list.querySelectorAll("#tabs-region button")].map(b => [b.dataset.region, b.getAttribute("aria-pressed")]), [["all", "false"], ["jersey", "false"], ["uk", "true"]]);
});

test("stamp duty: only on a home for sale in Jersey, in pounds, and true whatever the tenure", () => {
  const duty = o => { const [p] = pages.publicProps([listing(1, {salePrice: 675000, ...o})]);
    return new JSDOM(pages.detailHtml({PUB: [p], TEAM: [], site: SITE, categories}, p)).window.document.querySelector(".duty")?.textContent ?? null; };
  assert.match(duty({}), /^Stamp duty \(land transaction tax if it is a share transfer\): £13,250 at 2026 rates, if this will be your main home\. Fixed charges, and any duty on a mortgage, are extra\./);
  assert.match(duty({tenureType: "freehold"}), /^Stamp duty: £13,250 /);
  assert.match(duty({tenureType: "share_transfer"}), /^Land transaction tax: £13,250 /);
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
  assert.deepEqual(rows(...Array(12).fill(wide)).map(r => r.length), [1, 2, 3, 1, 2, 3]);
  assert.deepEqual(rows(...Array(10).fill(wide)).map(r => r.length), [1, 2, 3, 1, 3], "one left over joins the row before");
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
  assert.match(texts(drawListing({summary: [], description: []}), ".body p")[0], /^Full particulars available/);
});

test("the details: said once, and what is only «Yes» is a list of names", () => {
  const row = (label, value) => ({group: "Features", label, value});
  const d = drawListing({place: "Jersey", parish: "Trinity", tenure: "Freehold", specs: [row("Tenure", "Freehold"), row("Parking", "Forecourt"), row("Terrace", "Yes"), row("Heating", "Oil"), {group: "Highlight", label: "Garden", value: "A sunken garden."}]});
  assert.deepEqual(texts(d, ".stay .facts > div"), ["PriceAsk", "LocationTrinity", "TypeHouse", "ParkingForecourt", "TenureFreehold"].map(t => t.replace("Ask", "£600,000")));
  assert.deepEqual([texts(d, ".specs .facts > div"), texts(d, ".specs li"), texts(d, ".only-here p")], [["HeatingOil"], ["Terrace"], ["A sunken garden."]]);
});

test("a listing that takes no viewings ends with who to ask, not with a form or a bar", () => {
  for (const [o, title] of [[{viewingsEnabled: false}, "Ask about this property"], [{status: "Sold"}, "Looking for something like it?"], [{status: "Let agreed"}, "Looking for something like it?"]]) {
    const d = drawListing(o);
    assert.deepEqual([d.querySelector(".mbar"), d.querySelector("#detail-book"), d.querySelector(".summary .btns a").getAttribute("href"), ...texts(d, "#detail-ask h2")], [null, null, "#detail-ask", title]);
    assert.ok(d.querySelector('#detail-ask a[href^="tel:"]') && d.querySelector('#detail-ask a[href^="mailto:"]').getAttribute("href").includes("HE-R001"));
  }
});

test("three other homes close every listing: around its price or, short of three, others of its kind", () => {
  const near = [2, 3, 4].map(i => listing(i)), title = d => texts(d, ".similar h2")[0];
  assert.deepEqual([title(drawListing({}, near)), texts(drawListing({}, near), ".similar .compare")], ["Around £600,000 in Jersey", ["17% more", "33% more", "50% more"]]);
  const far = drawListing({}, [listing(2), listing(3, {salePrice: 9e6}), listing(4, {status: "Sold"})]);
  assert.deepEqual([title(far), texts(far, ".similar .card h3").length, texts(far, ".similar .compare")], ["Other homes for sale", 2, ["17% more"]]);
  assert.equal(title(drawListing({operation: "rent", rent: 900, rentPeriod: "month"}, near)), "Current properties");
  assert.equal(drawListing({}).querySelector(".similar"), null);
});

// ---------- the common pieces ----------
test("a listing's name: never cut or measured, broken only where it reads, and safe as HTML", () => {
  const fit = t => { const {cls, style, html} = pages.nameFit(t); return [cls, style, html]; };
  assert.deepEqual(fit("Le Hocq"), ["named", "--w:6.6;--w-s:4.4;--l:1", "Le Hocq"]);
  assert.deepEqual(fit("Château La Chaire"), ["named", "--w:7.6;--w-s:5.4;--l:1", "Château La Chaire"]);
  assert.deepEqual(fit("St Clements 3 Bedroom House"), ["named", "--w:11.6;--w-s:6.4;--l:2", "St Clements <br>3 Bedroom House"], "no number alone at the end of a line");
  assert.deepEqual(fit("Coffee Shop Opportunity - King Street").slice(1), ["--w:11.6;--w-s:6.4;--l:2", "Coffee Shop Opportunity - <br>King Street"]);
  assert.deepEqual(fit("Exceptional Four Bedroom Detached Family Home with Sea Views, La Route de la Haule").slice(0, 2), ["named long", ""]);
  const [,, html] = fit('Rose & <b>"Cottage"</b>, Gorey Village');
  assert.equal(html, "Rose &amp; &lt;b&gt;&quot;Cottage&quot;&lt;/b&gt;, <br>Gorey Village");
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
  assert.deepEqual([...index.querySelectorAll("a")].map(a => [a.getAttribute("href"), a.textContent]), [["/properties#st-helier", "St Helier4"], ["/properties#st-clement", "St Clement2"]]);
  assert.equal(index.querySelectorAll("text:not(.on-text)").length, 10, "and the other ten named");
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
  assert.equal(text(draw({}, {note: "9% less"}), ".compare"), "9% less");
});

test("the homes by parish: the front page's home first, the others from A to Z, then those without a parish and those abroad", () => {
  const at = (i, parish, o) => listing(i, {parish, featured: null, ...o});
  const PUB = pages.publicProps([at(1, "Trinity"), at(2, null), at(3, "Grouville"), at(4, "St Martin", {featured: 1}), at(5, null, {region: "international"}), at(6, "Grouville"), at(7, "St Ouen", {featured: 0, status: "Sold"})]);
  assert.equal(pages.leadHome(PUB).id, "HE-R004", "a star, still on the market");
  assert.deepEqual(pages.byParish(PUB).map(g => [g.key, g.name, g.homes.length]), [["st-martin", "St Martin", 1], ["grouville", "Grouville", 2], ["st-ouen", "St Ouen", 1], ["trinity", "Trinity", 1],
    ["elsewhere-in-jersey", "Elsewhere in Jersey", 1], ["outside-jersey", "Outside Jersey", 1]]);
  assert.deepEqual([pages.byParish([]), pages.leadHome([])], [[], undefined]);
});

test("the page of a business is marked by the server and by the browser alike", async () => {
  const raw = [...RAW, listing(7, {use: "commercial", operation: "business", featured: null})], body = o => o.w.document.body.className;
  const o = await open("/p/HE-R007", {main: drawn("/p/HE-R007", raw), raw});
  await o.answer();
  assert.deepEqual([o.errors, body(o), o.$('meta[name="theme-color"]').content], [[], "trade", pages.THEME.trade]);
  o.$("header a.logo").click();
  assert.deepEqual([o.w.location.pathname, body(o), o.$('meta[name="theme-color"]').content, o.w.document.activeElement.id], ["/", "", pages.THEME.sea, "app"], "and the reader's place is the new view");
});
