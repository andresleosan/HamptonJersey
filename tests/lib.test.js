// Run: node --test tests/lib.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../site/lib.js");

const P = o => ({ id: "HE-R001", title: "Home", status: "For Sale", region: "jersey", use: "residential", operation: "sale",
  currency: "GBP", salePrice: null, rent: null, rentPeriod: null, premium: null, beds: 3, ...o });
const sale = P({ salePrice: 500000 });
const rent = P({ id: "HE-R002", operation: "rent", rent: 1900, rentPeriod: "month" });
const biz = P({ id: "HE-C001", use: "commercial", operation: "sale", tenureType: "freehold", salePrice: 90000 });
const eur = P({ id: "HE-I001", region: "international", currency: "EUR", salePrice: 110000 });
const uk = P({ id: "HE-R018", region: "uk", salePrice: 520000 });
const near = P({ id: "HE-R003", salePrice: 600000 });
const sold = P({ id: "HE-R004", salePrice: 550000, status: "Sold" });
const noPrice = P({ id: "HE-R005" });
const ALL = [sale, rent, biz, eur, uk, near, sold, noPrice];

test("unknown prices are labelled, never shown as zero", () => {
  assert.equal(L.priceLabel(noPrice), "Price not published");
  assert.equal(L.amount(noPrice), null);
});

test("a commercial property shows its asking price and a rental its rent", () => {
  assert.equal(L.priceLabel(rent), "£1,900 pcm");
  assert.equal(L.priceLabel(biz), "£90,000");
  assert.equal(L.priceLabel(eur), "€110,000");
  assert.equal(L.money(500000, null), "500,000", "unknown currency: no 'null ' prefix");
});

test("comparables never mix operations, uses, regions or currencies, and skip sold", () => {
  assert.deepEqual(L.comparables(sale, ALL).map(x => x.id), ["HE-R003"]);
  assert.deepEqual(L.comparables(uk, ALL), []);
  assert.deepEqual(L.comparables(noPrice, ALL), []);
});

test("max-price filter compares like with like", () => {
  const f = { region: "all", op: "sale", beds: 0, max: 600000 };
  assert.ok(!L.matches(rent, f));
  assert.ok(!L.matches(eur, f), "EUR price is not compared with a GBP limit");
  assert.ok(L.matches(sale, f));
  assert.ok(L.matches(rent, { region: "jersey", op: "rent", beds: 2, max: 2500 }));
});

test("only safe URLs reach attributes", () => {
  assert.equal(L.safeUrl("javascript:alert(1)", L.IMG_HOST), null);
  assert.equal(L.safeUrl("https://evil.example/media/x.jpg", L.IMG_HOST), null);
  assert.equal(L.safeMedia("/media/A00001"), "/media/A00001");
  assert.equal(L.safeMedia("/media/A00001?thumb"), "/media/A00001?thumb");
  for (const bad of ["https://evil/media/A1", "/media/../x", "/media/A1\" onerror=x", null, 5]) assert.equal(L.safeMedia(bad), null);
  assert.equal(L.safeHttps("http://x.com"), null);
  assert.equal(L.safeHttps("https://x.com/a"), "https://x.com/a");
  assert.equal(L.embedUrl("https://my.matterport.com/show/?m=abc"), "https://my.matterport.com/show/?m=abc");
  assert.equal(L.embedUrl("https://spec.co/properties/1"), null);   // offered as a link instead
  assert.equal(L.esc(`"><img onerror=x>`), "&quot;&gt;&lt;img onerror=x&gt;");
});

test("M3: today follows Jersey's calendar", () => {
  assert.equal(L.jerseyToday(new Date("2026-07-01T23:30:00Z")), "2026-07-02");
});

// GET /api/availability as the booking form reads it: negotiator 1 is fully booked on the 26th, 2 is off that day.
const DAYS = [
  {date: "2026-10-26", slots: {1: [{time: "10:00", booked: true}, {time: "10:30", booked: true}], 2: []}},
  {date: "2026-10-27", slots: {1: [{time: "10:00", booked: true}, {time: "10:30", booked: false}, {time: "11:00", booked: false}],
    2: [{time: "10:00", booked: false}]}},
  {date: "2026-10-28", slots: {1: [{time: "10:00", booked: false}, {time: "10:30", booked: false}], 2: [{time: "14:00", booked: false}]}},
];

test("free times are a negotiator's unbooked slots that day", () => {
  assert.deepEqual(L.freeTimes(DAYS[1], 1), ["10:30", "11:00"]);
  assert.deepEqual(L.freeTimes(DAYS[0], 1), [], "fully booked");
  assert.deepEqual(L.freeTimes(DAYS[0], 2), [], "day off");
  assert.deepEqual(L.freeTimes(DAYS[0], 9), [], "someone not in the answer");
});

test("the form opens with no day and no time chosen: nobody asks for Christmas Day by accident", () => {
  assert.deepEqual(L.pickSlot(DAYS, 1), {date: null, time: null});
});

test("a chosen day and time stay while they are free; a taken time is left for the visitor to choose", () => {
  assert.deepEqual(L.pickSlot(DAYS, 1, {date: "2026-10-28", time: "10:30"}), {date: "2026-10-28", time: "10:30"});
  assert.deepEqual(L.pickSlot(DAYS, 1, {date: "2026-10-27", time: "10:00"}), {date: "2026-10-27", time: null}, "booked since");
  assert.deepEqual(L.pickSlot(DAYS, 2, {date: "2026-10-28", time: "10:30"}), {date: "2026-10-28", time: null}, "not one of theirs");
  assert.deepEqual(L.pickSlot(DAYS, 1, {date: "2026-10-26", time: "10:00"}), {date: null, time: null}, "a full day is no longer chosen, and no other in its place");
  assert.deepEqual(L.pickSlot(DAYS, 2, {date: "2026-10-28", time: null}), {date: "2026-10-28", time: null});
});

// Anything but booked: false counts as booked: the form never offers a slot it isn't sure about.
test("availability from the API is checked before it reaches the page", () => {
  assert.equal(L.parseAvailability(null), null);
  assert.equal(L.parseAvailability({negotiators: "x", days: []}), null);
  const a = L.parseAvailability({slot_minutes: 30,
    negotiators: [{id: 1, name: "Joshua Franco", role: "Negotiator"}, {id: "2", name: "Bad id"}, {id: 3, name: ""}, {id: 4, name: "No role"}],
    days: [{date: "2026-10-27", slots: {1: [{time: "10:00", booked: true}, {time: "1000", booked: false}, {time: "10:30", booked: "yes"}]}},
      {date: "27/10/2026", slots: {}}, {date: "2026-10-28"}]});
  assert.deepEqual(a.negotiators, [{id: 1, name: "Joshua Franco", role: "Negotiator"}, {id: 4, name: "No role", role: null}]);
  assert.deepEqual(a.days, [{date: "2026-10-27", slots: {1: [{time: "10:00", booked: true}, {time: "10:30", booked: true}], 4: []}},
    {date: "2026-10-28", slots: {1: [], 4: []}}]);
});

test("mortgage repayment", () => {
  assert.equal(Math.round(L.pmt(200000, 0.05, 25)), 1169);
  assert.equal(L.pmt(120000, 0, 10), 1000);
});

test("open viewing lines hide themselves after the day", () => {
  const lines = ["Open viewing: Saturday 10 October, 10:30 to 12:00", "Three bedrooms"];
  assert.deepEqual(L.liveSummary(lines, "2026-10-10"), lines, "still shown on the day");
  assert.deepEqual(L.liveSummary(lines, "2026-10-11"), ["Three bedrooms"], "gone the day after");
  assert.deepEqual(L.liveSummary(["Open viewing: by appointment", "x"], "2026-10-11"), ["Open viewing: by appointment", "x"], "no date, kept");
});

test("the website shows a listing only with a public photo of its own (shared with the sitemap and /p/<id>)", () => {
  assert.equal(L.shownOnSite({image: "/media/A00001"}), true);
  for (const image of [null, undefined, "", "https://evil.example/x.jpg", "/media/../admin"]) assert.equal(L.shownOnSite({image}), false, String(image));
});

// PUB-22: the Properties page and the home page's newest five.
const at = (id, publishedAt, o = {}) => P({ id, publishedAt, salePrice: 1, ...o });

test("newest first, unknown dates last in the order they had", () => {
  const list = [at("HE-R001", null), at("HE-R002", "2026-11-01T10:00:00Z"), at("HE-R003", "2026-11-05T10:00:00Z"), at("HE-R000", null)];
  assert.deepEqual(list.sort(L.newestFirst).map(p => p.id), ["HE-R003", "HE-R002", "HE-R001", "HE-R000"]);
});

test("home picks skip sold and stop at 5", () => {
  const list = ["1", "2", "3", "4", "5", "6", "7"].map((n, i) => at(`HE-R00${n}`, null, i === 1 ? {status: "Sold"} : {}));
  assert.deepEqual(L.homePicks(list).map(p => p.id), ["HE-R001", "HE-R003", "HE-R004", "HE-R005", "HE-R006"]);
  assert.deepEqual(L.homePicks([sold]), [], "all sold: nothing, never an error");
  assert.equal(L.homePicks(list, 2).length, 2);
});

test("catalog query ignores unknown values", () => {
  const all = {op: "all", region: "all", beds: 0, max: 0};
  assert.deepEqual(L.readCatalogQuery(""), all);
  assert.deepEqual(L.readCatalogQuery("?op=bogus&region=mars&beds=7&max=-5"), all);
  assert.deepEqual(L.readCatalogQuery("?op=<script>&max=1e3x"), all);
  assert.deepEqual(L.readCatalogQuery("?op=rent&region=jersey&beds=2&max=2500"), {op: "rent", region: "jersey", beds: 2, max: 2500});
});

test("catalog query round-trips", () => {
  assert.equal(L.catalogQuery({op: "all", region: "all", beds: 0, max: 0}), "");
  assert.equal(L.catalogQuery({op: "business", region: "all", beds: 0, max: 0}), "?op=business");
  const f = {op: "sale", region: "uk", beds: 3, max: 900000};
  assert.deepEqual(L.readCatalogQuery(L.catalogQuery(f)), f);
});

test("button photo is the newest of its operation", () => {
  const list = [at("HE-R009", "2026-11-05T10:00:00Z", {operation: "rent", image: "/media/Rnew"}),
    at("HE-R008", "2026-11-01T10:00:00Z", {operation: "rent", image: "/media/Rold"}), at("HE-R007", null, {image: "/media/S"})];
  assert.equal(L.buttonPhoto(list, "rent"), "/media/Rnew");
  assert.equal(L.buttonPhoto(list, "sale"), "/media/S");
  assert.equal(L.buttonPhoto(list, "business"), null);
  assert.equal(L.buttonPhoto([{...list[0], thumb: "/media/Rnew?thumb"}], "rent"), "/media/Rnew?thumb", "its thumbnail, not the original");
});

test("catalog filter: few listings keep only the operation; a max not on offer is dropped", () => {
  const MAX = {sale: [400e3, 600e3], rent: [1500, 2500]};
  assert.deepEqual(L.catalogFilter("?op=rent&region=uk&beds=3&max=2500", false, MAX), {op: "rent", region: "all", beds: 0, max: 0},
    "no filters on the page: none applied out of sight");
  assert.deepEqual(L.catalogFilter("?op=rent&region=uk&beds=3&max=2500", true, MAX), {op: "rent", region: "uk", beds: 3, max: 2500});
  assert.deepEqual(L.catalogFilter("?op=rent&max=1", true, MAX), {op: "rent", region: "all", beds: 0, max: 0}, "1 is not in the list");
  assert.deepEqual(L.catalogFilter("?max=2500", true, MAX), {op: "all", region: "all", beds: 0, max: 0}, "a max needs an operation");
});


test("International catalogue choice survives a shared link with few listings", () => {
  assert.deepEqual(L.catalogFilter("?region=international", false, {}), {op: "all", region: "international", beds: 0, max: 0});
});
test("International button uses the newest international property, regardless of operation", () => {
  const list = [at("HE-R009", "2026-11-05T10:00:00Z", {region: "jersey", image: "/media/J"}),
    at("HE-I001", "2026-11-04T10:00:00Z", {region: "international", operation: "rent", image: "/media/I"})];
  assert.equal(L.buttonPhoto(list, "international"), "/media/I");
});

test('search measurement uses visible filters and distinguishes a genuine empty result from unavailable data', () => {
  const f = {op: 'rent', region: 'jersey', beds: 2, max: 2500};
  assert.deepEqual(L.searchAction(f, [], true), {event:'search_applied',version:1,op:'rent',region:'jersey',beds:'2',max:'rent_gbp_month_2500',zero_results:true});
  assert.equal(L.searchAction(f, null, false), null);
  assert.equal(L.searchAction(f, [{id:'fixture'}], true).zero_results, false);
  assert.equal(L.searchAction({...f, max:1234}, [], true), null);
  assert.deepEqual(L.searchAction({op:'all',region:'all',beds:0,max:0}, [], true),
    {event:'search_applied',version:1,op:null,region:null,beds:null,max:null,zero_results:true});
});

test('team photos accept only the two exact local paths', () => {
  const paths = ['/assets/team/gilberto-franco.jpg', '/assets/team/joshua-franco.jpg'];
  for (const path of paths) assert.equal(L.safeTeamPhoto(path), path);
  for (const value of ['https://example.com/x.jpg', 'javascript:alert(1)', 'assets/team/gilberto-franco.jpg', '/assets/team/../team/gilberto-franco.jpg', '/assets/team/gilberto-franco.jpg?x=1', '/assets/team/gilberto-franco.jpg#x', '', null, 42])
    assert.equal(L.safeTeamPhoto(value), null);
});

test("an operation alone means in Jersey, international is anywhere else, and a lodging house for sale is commercial too", () => {
  const all = {region: "all", op: "all", beds: 0, max: 0}, ids = f => list.filter(p => L.matches(p, {...all, ...f})).map(p => p.id);
  const list = [P({id: "jersey", operation: "sale"}), P({id: "france", operation: "sale", region: "international"}), P({id: "bath", operation: "rent", region: "uk"}),
    P({id: "lodging", operation: "sale", type: "Registered Lodging House"}), P({id: "let", operation: "rent", type: "Lodging house"})];
  assert.deepEqual(ids({}), ["jersey", "france", "bath", "lodging", "let"]);
  assert.deepEqual(ids({op: "sale"}), ["jersey", "lodging"]);
  assert.deepEqual(ids({op: "rent"}), ["let"]);
  assert.deepEqual(ids({op: "business"}), ["lodging"]);
  assert.deepEqual(ids({region: "international"}), ["france", "bath"]);
  assert.deepEqual(ids({region: "uk"}), ["bath"]);
  assert.deepEqual(ids({op: "sale", region: "international"}), ["france"], "an address with both, from before");
});

test("the Commercial button shows commercial properties, which never appear under Buy", () => {
  const shop = P({ id: "HE-C009", use: "commercial", operation: "sale", salePrice: 300000 });
  assert.equal(L.catalogOp(shop), "business");
  assert.ok(L.matches(shop, { region: "all", op: "business", beds: 0, max: 0 }));
  assert.ok(!L.matches(shop, { region: "all", op: "sale", beds: 0, max: 0 }));
  assert.ok(L.matches(sale, { region: "all", op: "sale", beds: 0, max: 0 }));
});

test("words that do not part at the end of a line, in what is read and never in an attribute", () => {
  const shown = t => L.nb(t).replace(/\u00a0/g, "~").replace(/\u2011/g, "=");
  for (const [text, tied] of [["42 Bath Street, St Helier, JE2 4ST", "42~Bath~Street, St~Helier, JE2~4ST"], ["61 St Saviour's Road", "61~St~Saviour's Road"], ["12 Le Clos Road", "12~Le~Clos Road"],
    ["3 bedrooms, £1,900 pcm, residents over 45", "3~bedrooms, £1,900~pcm, residents over~45"], ["Ask for Gilberto Franco, near La Haye-du-Puits", "Ask for Gilberto~Franco, near La~Haye=du=Puits"],
    ["Since 1982 we work on Bath Street, west of town. First St", "Since 1982 we work on Bath Street, west of town. First St"],
    ["due on 1 January 2027, since 14 September", "due on 1~January 2027, since 14~September"], ["2,111 sq ft (196.14 m²), 235 m² of it", "2,111~sq~ft (196.14~m²), 235~m² of it"],
    ["8.5 acres, 2 cars, £30,000 p.a., 90 per cent", "8.5~acres, 2~cars, £30,000~p.a., 90~per cent"], ["Le Presbytere and Les Quennevais", "Le~Presbytere and Les~Quennevais"],
    ["In 1982 March winds", "In 1982 March winds"], ["Later on, Leslie", "Later on, Leslie"], ["A well-known three-bedroom home", "A well-known three-bedroom home"]]) assert.equal(shown(text), tied);
  assert.equal(L.nb(L.nb("St Helier")), "St\u00a0Helier");
  const html = '<a href="/x?q=St Helier" title="St Helier">St Helier</a><option>St Helier</option><script>"St Helier"</script>';
  assert.equal(L.nbHtml(html), html.replace(">St Helier</a>", ">St\u00a0Helier</a>"));
  const whole = word => `<span class="whole">${word}</span>`;
  assert.equal(L.nbHtml('<p title="a-b">day-to-day. a-b@x.com x@a-b.com hampton-estates.com first-time, single-storey-extension</p>'),
    `<p title="a-b">${whole("day-to-day")}. a-b@x.com x@a-b.com hampton-estates.com ${whole("first-time")}, single-storey-extension</p>`, "a short word with a hyphen, never an address");
  const row = '<a href="#x">First-time buyers</a><button>First-time buyers</button>';
  assert.equal(L.nbHtml("<li>First-time buyers</li>" + row + "<p>A " + row + " for first-time buyers</p>"), "<li>First-time buyers</li>" + row + "<p>A " + row + ` for ${whole("first-time")} buyers</p>`, "where the text may be a row, a span would lose its spaces");
});
