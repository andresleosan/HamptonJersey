// The public pages' markup, with no DOM: the browser loads it as a classic script after lib.js and the server through
// server/seo.js. One source, so the page the server sends is the one the browser would draw and it can keep it.
(function (root, L) {
const {esc, money, amount, priceLabel, isSold, canBook, comparables, pmt, homePicks, matches, newestFirst, shownOnSite,
  safeMedia, safeHttps, liveSummary, jerseyToday, CATALOG, nb, nbHtml, unbroken} = L;
// Compatibility for a failed measurement resource, including when a cached older lib.js is used.
// The catalogue values below must match the canonical module; the parity test protects updates.
const UI_DIMENSIONS = L.SEARCH_DIMENSIONS || {
  version: 1, operations: CATALOG.op, regions: CATALOG.region, bedrooms: CATALOG.beds,
  operationLabels: {sale:"For sale", rent:"To let", business:"Businesses"},
  regionLabels: {jersey:"Jersey", uk:"UK", international:"International"},
  max: {sale:[400000,600000,900000,1500000], rent:[1500,2500,3500], business:[100000,250000,500000]},
};
const REGIONS = {all: "All", ...Object.fromEntries(UI_DIMENSIONS.regions.map(k => [k, UI_DIMENSIONS.regionLabels[k]]))};
// J3: the Jersey fields, as server/listing.js stores them. The category is described, never advised on.
const TENURE = {freehold: "Freehold", flying_freehold: "Flying freehold", share_transfer: "Share transfer", leasehold: "Leasehold"};
// Registered is open to every status to rent or occupy; a Royal Court purchase still depends on the buyer's status.
const housingLabel = p => p.housingCategory === "qualified" ? "Qualified" : p.housingCategory !== "registered" ? null
  : p.operation !== "sale" || p.tenureType === "share_transfer" ? "Registered (open to all residential statuses)" : "Registered";
const RESTRICTION = {first_time_buyer: "First-time buyers only", over_55: "Over 55s only"};
const MAX = UI_DIMENSIONS.max;
const short = (n, op) => op === "rent" ? `£${n.toLocaleString("en-GB")} pcm` : n >= 1e6 ? `£${n / 1e6}m` : `£${n / 1e3}k`;
const BRAND = "Hampton Estates Jersey";
const TITLES = {home: "Estate Agents in Jersey since 1982 | Hampton Estates Jersey", // as in index.html's <title>
  properties: "Jersey Property for Sale and to Rent | Hampton Estates", notFound: `Property not found · ${BRAND}`};
// A listing's price as its title shows it: none when it isn't published.
const titlePrice = p => amount(p) == null && !(p.operation === "business" && p.rent != null && ["month", "year"].includes(p.rentPeriod)) ? null : priceLabel(p);
// What it is, whether it can be bought or rented, and where, in the words people search with: "2-bed bungalow for sale in
// St Clement, Jersey". Under the listing's H1 and first in its title and description. Whatever the listing doesn't say is left out.
const NAMES = /^(Victorian|Georgian|Edwardian|Regency|Jersey|Grade)$/; // words of a type that keep their capital
function kind(p) {
  const type = (p.type || (p.operation === "business" ? "Business" : p.use === "commercial" ? "Commercial property" : "Property"))
    .replace(/\p{Lu}\p{Ll}+/gu, w => NAMES.test(w) ? w : w.toLowerCase());
  const s = p.use !== "commercial" && p.beds > 0 && !/\bbed/.test(type) ? `${p.beds}-bed ${type}` : type;
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const STATE = {"to let": "to rent", lease: "to lease", enquire: ""};
const state = p => { const s = String(p.status ?? "").toLowerCase(); return (STATE[s] ?? s) || (p.operation === "rent" ? "to rent" : "for sale"); };
// The parish comes from its own field. Elsewhere, the end of the address, only when it reads as a name ("…, Manche, Normandy").
const area = p => p.region === "jersey" ? p.parish || "Jersey"
  : String(p.place ?? "").split(",").at(-1).trim().match(/^\p{Lu}[\p{L}'’-]*( \p{Lu}[\p{L}'’-]*)*$/u)?.[0];
const inPlace = p => (area(p) ? ` in ${area(p)}` : "") + (p.region === "jersey" && p.parish ? ", Jersey" : "");
const headline = p => `${kind(p)} ${state(p)}${inPlace(p)}`;
// The same on a page, where a price says if it is under offer or gone: "Coffee shop in St Helier, Jersey".
const plainLine = p => statusOf(p) ? kind(p) + inPlace(p) : headline(p);
// The page's title: that line and the price, with the listing's own name while it all fits in what a search result shows.
// ponytail: two listings alike in kind, parish and price whose names don't fit share a title; add the name anyway if it happens.
function listingTitle(p) {
  const line = headline(p), short = p.parish ? line.replace(/, Jersey$/, "") : line, price = titlePrice(p);
  const all = [[line, price, p.title], [short, price, p.title], [line, price], [short, price]].map(x => x.filter(Boolean).join(" · "));
  return `${all.find(s => s.length <= 65) ?? all.at(-1)} · ${BRAND}`;
}
// Alt text that only repeats a file name, a default or the title ("IMG 5086", "Cover image") becomes the title and the
// photo's number: what the photo shows is not guessed.
const caption = (title, alt) => {
  const text = String(alt ?? "").replace(/-cleaned$/i, "").trim();
  return !text || text === title || /^(cover image|property photograph|(foto|photo|image|img|dsc|dji|pxl)[\s_-]*\d.*)$/i.test(text) ? null : text;
};
const photoAlt = (title, alt, i) => caption(title, alt) ?? `${title}, photo ${i + 1}`;
// A title as it is painted: the hyphen typed as a dash in "Coffee Shop Opportunity - King Street" is a comma, which never opens or ends a
// line badly; between two numbers it joins them. As the page's own <h1> (nameFit) it closes its line. The data is not touched.
const named = t => String(t).replace(/(\d?) [-\u2013] (\d?)/g, (_, a, b) => a && b ? `${a}\u2013${b}` : `${a}, ${b}`);
const commas = t => esc(nb(named(t)));
// And where a name has a comma, that is where its lines are cut (.phrase).
const titled = t => { const s = commas(t); return s.includes(", ") ? `<span class="phrase">${s.replace(/, /g, ',</span> <span class="phrase">')}</span>` : s; };
const headed = t => esc(nb(t)).replace(/ ([-\u2013])(?= |$)/g, "\u00a0$1");

// A photo's size, when it is known, and the size of its copy of at most `side` pixels a side.
const sizeOf = f => [f?.width, f?.height].every(n => Number.isInteger(n) && n > 0) ? [f.width, f.height] : null;
const copySize = (size, side) => size.map(n => Math.round(n * Math.min(1, side / Math.max(...size))));
// Stamp duty on a home in Jersey that will be the buyer's main home, 2026: [from this price, % on the part above it]. Land
// transaction tax has the same bands. tests/server/home-duty.test.mjs checks them against the guide's table and the law's totals.
// kind: "main", "first" for a first-time buyer, or "other" for a home that will not be their main one (2 points more in each band,
// the law's paragraph 2B). A first-time buyer has two bands up to £600,000 (item 13(b)); from there the relief shrinks, and is
// gone at £700,000. The law counts every £100 or part of it.
const HOME_DUTY = [[0, 0.5], [50e3, 1.5], [300e3, 2], [500e3, 3], [700e3, 3.5], [1e6, 4.5], [1.5e6, 5.5], [2e6, 7.5], [3e6, 10], [6e6, 11]];
const dutyBands = (price, kind = "main") => {
  const value = Math.ceil(price / 100) * 100, bands = kind === "first" && price <= 600e3 ? [[0, 0], [350e3, 1]] : HOME_DUTY.map(([from, rate]) => [from, rate + (kind === "other" ? 2 : 0)]);
  return bands.map(([from, rate], i) => ({from, to: Math.min(value, bands[i + 1]?.[0] ?? Infinity), rate})).filter(b => b.to > b.from)
    .map(b => ({...b, duty: (b.to - b.from) * b.rate / 100}));
};
const dutyRelief = (price, kind) => kind === "first" && price > 600e3 && price < 700e3 ? 8500 - (price - 600e3) * 0.085 : 0;
const homeDuty = (price, kind) => dutyBands(price, kind).reduce((sum, b) => sum + b.duty, 0) - dutyRelief(price, kind);

// ---------- data: validate before anything reaches the HTML ----------
const arr = v => (Array.isArray(v) ? v.filter(x => typeof x === "string") : []);
const order = {jersey: 0, uk: 1, international: 2};
const publicProps = raw => raw.filter(x => x && /^HE-[A-Z]\d{3,}$/.test(x.id) && x.title && x.region in order && UI_DIMENSIONS.operations.includes(x.operation))
  .map(x => ({...x, ...Object.fromEntries(["beds", "baths", "salePrice", "rent", "featured", "interest"].map(k => [k, Number.isFinite(x[k]) ? x[k] : null])),
    use: x.use === "commercial" ? "commercial" : "residential", image: safeMedia(x.image), thumb: safeMedia(x.thumb),
    publishedAt: typeof x.publishedAt === "string" ? x.publishedAt : null, parish: typeof x.parish === "string" ? x.parish : null,
    photos: (Array.isArray(x.photos) ? x.photos : []).filter(f => safeMedia(f?.src) && safeMedia(f?.thumb))
      .map((f, i) => ({...f, alt: photoAlt(x.title, f.alt, i), caption: caption(x.title, f.alt)})),
    floorplans: (Array.isArray(x.floorplans) ? x.floorplans : []).filter(f => safeMedia(f?.src)),
    aerial: x.aerial && safeMedia(x.aerial.src) ? x.aerial : null, tourUrl: safeHttps(x.tourUrl),
    videoUrl: L.listingVideoUrl(x.videoUrl),
    tags: [...new Set(arr(x.tags).filter(tag => ["Renovated", "Sea view", "Town centre"].includes(tag)))],
    specs: (Array.isArray(x.specs) ? x.specs : []).filter(s => s && typeof s.label === "string" && typeof s.value === "string"),
    summary: liveSummary(arr(x.summary), jerseyToday()), description: arr(x.description)}))
  .sort((a, b) => order[a.region] - order[b.region] || (a.use === "commercial") - (b.use === "commercial"))
  .sort(newestFirst) // PUB-22: newest on the website first; without a date, by region then homes before businesses
  .filter(shownOnSite); // without a public photo a listing stays out of the public pages
const publicTeam = raw => (Array.isArray(raw) ? raw : []).filter(a => a && a.name).map(a => ({...a, photo: L.safeTeamPhoto(a.photo)}));

// ---------- the common pieces: every page is drawn with these, and their CSS is site/base.css (DESIGN.md) ----------
// The width of a photo's place, for the browser to choose the copy. On a phone "75vw", a little less than the truth, so that a
// screen of 2 dots per pixel takes the thumbnail (640 px, about 60 KB) and only a sharper one the light copy (1,600 px, 230 KB).
const SIZES = {wide: "(max-width: 899px) 75vw, 67vw", half: "(max-width: 599px) 75vw, 34vw"};
// A photo of a listing: the only way to draw one. f: one of p.photos, or coverOf(p). place: "wide" (two thirds of the page),
// "half" (a third, or half of the two thirds) or a `sizes` of its own. first: the one photo the first screen waits for.
// Without a known size there is no choice of copies, and 4:3 keeps its place. The viewer alone asks for the original.
function foto(f, place = "wide", {alt = f.alt, first = false} = {}) {
  const size = sizeOf(f), [small, large] = size ? [640, 1600].map(side => copySize(size, side)[0]) : [0, 0], [w, h] = size || [640, 480];
  return `<img src="${esc(f.src)}?web"${f.thumb && small < large ? ` srcset="${esc(f.thumb)} ${small}w, ${esc(f.src)}?web ${large}w" sizes="${SIZES[place] || place}"` : ""} width="${w}" height="${h}" alt="${esc(alt)}" ${first ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
}
const coverOf = p => p.photos.find(f => f.src === p.image) || {src: p.image, thumb: p.thumb, alt: p.title};
// Someone of the team, in the one blue ink. small: beside their name and phone. alt: "" where the words beside it say who it is.
const portrait = (t, small = false, alt = small ? "" : t.name) => !t.photo ? "" :
  `<div class="ink portrait${small ? " small" : ""}"><img src="${esc(t.photo)}" alt="${esc(alt)}" width="400" height="500" loading="lazy"></div>`;
// An icon of index.html's sprite: left right down check close plus call mail share whatsapp photos house video tour plan key shop alert.
const icono = name => `<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;

// The parishes and where the name of each goes on the island (its units are index.html's #isle).
const PARISHES = {"Grouville": [845, 460], "St Brelade": [232, 436], "St Clement": [774, 563], "St Helier": [585, 396], "St John": [492, 112], "St Lawrence": [462, 276],
  "St Martin": [864, 271], "St Mary": [338, 130], "St Ouen": [150, 154], "St Peter": [284, 312], "St Saviour": [712, 432], "Trinity": [672, 198]};
const slug = name => name.toLowerCase().replace(/[^a-z]+/g, "-"); // "St Helier" → "st-helier": .p-st-helier, data-p, #isle-st-helier
const OSM = '<p class="osm"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></p>';
// Jersey, with some parishes lit. Two on a page at most: this one and the footer's, whose line gives the map's credit on every
// page; a large one has OSM beside it too.
//   on      the parishes lit: ["St Helier"]. In a .lights, whatever carries data-p="st-helier" lights it as well
//   counts  {"St Helier": 4}: the names of the twelve, and on these, lit, how many homes, linked to their group in /properties;
//           on a phone, the names of these alone, larger and in two lines (.small, base.css)
//   pick    the twelve apart, none lit: for choosing one inside .lights
//   office  the ring on 42 Bath Street; a text is written beside it
//   label   what a screen reader says. Without it the island is silent: only where the words beside it say the same
function isla({on = [], counts = null, pick = false, office = false, label = ""} = {}) {
  const use = (name, cls) => `<use class="${cls}p-${slug(name)}" href="#isle-${slug(name)}"/>`, text = (cls, x, y, t) => `<text${cls && ` class="${cls}"`} x="${x}" y="${y}">${t}</text>`;
  const lit = (counts ? Object.keys(counts) : on).filter(name => PARISHES[name]);
  return `<svg class="island${counts ? " named-map" : ""}" viewBox="-6 -6 1012 640" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'} focusable="false">${
    pick ? Object.keys(PARISHES).map(name => use(name, lit.includes(name) ? "on " : "")).join("") : '<use href="#isle"/>'}${
    counts ? Object.entries(PARISHES).filter(([name]) => !lit.includes(name)).map(([name, [x, y]]) => text("", x, y + (name === "St Clement" ? 7 : 11), name)).join("") : ""}${
    pick || !lit.length ? "" : `<g class="lit">${lit.map(name => { const [x, y] = PARISHES[name], low = name === "St Clement", [sx, sy] = {"St Helier": [x - 12, y - 14], "St Martin": [x - 10, y - 18]}[name] || [x, y]; // too low a parish for two lines; on a phone two names go to the wide part of theirs
      return !counts ? use(name, "on ") : `<a href="/properties#${slug(name)}" tabindex="-1">${use(name, "on ")}${text("on-text", low ? x - 24 : x, low ? y + 7 : y - 9, name)}${
        text("on-text count", low ? x + 62 : x, low ? y + 12 : y + 25, counts[name])}${
        low ? text("small", 752, 668, name) : text("on-text small", sx, name === "St Saviour" ? y - 44 : name.includes(" ") ? sy - 2 : y + 14, name.replace(" ", `<tspan x="${sx}" dy="38">`) + (name.includes(" ") ? "</tspan>" : ""))}</a>`; }).join("")}</g>`}${
    office ? `<circle class="ring" cx="621" cy="483" r="9"/>${typeof office === "string" ? text("", 478, 522, esc(office)) : ""}` : ""}</svg>`;
}
// Where a home is, for the line over its name: its parish; abroad, the place its address ends in ("Normandy").
const placeOf = p => area(p) || REGIONS[p.region];
// The homes by parish: that of the home the front page opens with, the others from A to Z, and last those without one and those
// abroad. [{key: "st-helier", name: "St Helier", homes}], each list in the order it came.
// name says only what is known: "Jersey" without a parish; abroad, the place when all of them are in the same one ("Normandy, France").
const groupOf = p => p.region !== "jersey" ? "Outside Jersey" : p.parish || "Elsewhere in Jersey";
const abroad = p => [...new Set([area(p), p.country])].filter(Boolean).join(", ");
function byParish(list) {
  const first = leadHome(list), rank = name => first && name === groupOf(first) ? 0 : name === "Outside Jersey" ? 3 : name === "Elsewhere in Jersey" ? 2 : 1;
  const names = [...new Set(list.map(groupOf))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return names.map(group => { const homes = list.filter(p => groupOf(p) === group), places = [...new Set(homes.map(abroad))];
    return {key: slug(group), name: group === "Elsewhere in Jersey" ? "Jersey" : group === "Outside Jersey" && places.length === 1 && places[0] || group, homes}; });
}
// The home the front page opens with: the first star of the panel still on the market or, without stars, the newest.
const leadHome = PUB => { const free = PUB.filter(p => !isSold(p));
  return free.filter(p => p.featured).sort((a, b) => a.featured - b.featured)[0] || free[0] || PUB[0]; };
// The page of a business or a lodging house goes in the darker blue: "trade" on the body and the colour of the phone's own bar.
const isTrade = p => L.catalogOp(p) === "business" || p.operation === "business" || /lodging house/i.test(p.type || "");
const THEME = {sea: "#2b6ca3", trade: "#1b4a76"};

// A price in words for the pages. Not in titles or descriptions: titlePrice leaves it out there.
const priceText = p => amount(p) == null ? "Ask us for the price" : priceLabel(p);

// How large a name can be set: numbers worked out from its letters, nothing measured in the browser, so the server and the page write
// the same. A line set at (width there is) / --w ends exactly on the right margin, and --lsb, in em, brings its first letter to the left one.
// Each letter of land-2.woff2 at weight 430, in thousandths of an em: its advance and the white at its left and at its right; "_", the space.
const LETTERS = Object.fromEntries(("A661,9,9 B632,74,39 C680,43,37 D684,74,42 E569,74,40 F510,74,30 G708,43,60 H686,74,74 I248,74,74 J390,20,70 K620,74,-3 L513,74,19 " +
  "M816,74,74 N672,74,74 O725,42,42 P608,74,25 Q725,42,42 R624,74,19 S597,35,37 T598,19,20 U656,68,68 V638,12,11 W908,19,19 X605,8,8 " +
  "Y607,12,12 Z565,30,29 a501,37,53 b555,64,39 c515,37,32 d555,39,65 e517,38,39 f320,18,-21 g537,21,17 h537,64,61 i226,64,64 " +
  "j226,-76,64 k481,64,5 l226,64,64 m817,64,60 n537,64,61 o542,38,38 p555,64,39 q554,39,64 r366,64,16 s452,30,35 t354,16,17 u537,60,65 " +
  "v498,14,14 w701,18,18 x465,8,9 y492,12,13 z442,33,30 0656,47,47 1332,17,76 2555,41,42 3583,39,48 4620,31,22 5575,39,36 6606,47,43 " +
  "7502,13,19 8593,44,44 9596,40,47 -355,46,45 '206,48,38 .216,57,57 ,198,45,48 &625,37,15 (278,41,15 )278,15,41 /365,12,12 :217,58,58 " +
  "+445,60,61 %786,27,27 ?482,23,23 !230,59,59 £654,34,36 €748,51,44 _215,0,0")
  .split(" ").map(s => [s[0], s.slice(1).split(",").map(n => n / 1000)]));
// And the pairs that go closer or further apart, in hundredths: any of the first letters before any of the last.
const PAIRS = {};
for (const s of ("_-2vyWX _-3AJTVY' '-7a '-8cdeoqAJ '-6gs '-2mnpru '-10- A-1as A-2cdefoqtw- A-8' APTY'-3_ AZ-4vy BSa-1vy E-2cdefoqtuw- E-3vy " +
  "F-2amnprvyz_ F-1su F-4x K-3cdeoqt K-2fu_ K-1s K-4w- KL-6vy L-2cdefoq L-3t_ L-4w L-10' L-8- P-2acdeoq PRkx-4- Rkx-2cdeoq " +
  "T-12acdegmnopqrsu T-5f T-6t T-11vyz T-10wx T-9- V-6acdegoqs- V-2ftx V-5mnpru V-3vwyz_ W-4acdeoq W-3gmnprs- W-2u_ W-1vyz X-1a " +
  "X-4ceow- X-3dqu X-2fst_ X-5vy Y-10acdeoqs Y-4f Y-9gu- Y-8mnpr Y-5t Y-6vwxy Y-7z Z-2cdefoqtu- Z-3w ace-5' bop-2vxy bop-6' ces-2vy " +
  "e-1x f-1adq f-2ceo_ f3' fz-3- g5j g-2- hmns-4' j2j q4j r-2acdegoqs_ r3ftvwy r-6- t-1cdeoq t2vwy t-5- vy-2acdegoqs_-").split(" ")) {
  const [, first, units, second] = s.match(/^([^-\d]+)(-?\d+)(\D+)$/);
  for (const a of first) for (const b of second) PAIRS[a + b] = units / 100;
}
LETTERS["~"] = LETTERS._; // the space that does not part (nb) is as wide, but no letter comes closer to it
// An accent does not change a letter's advance; a sign that is not here counts as an "m".
const plain = t => t.normalize("NFD").replace(/\p{M}/gu, "").replace(/\u00a0/g, "~").replace(/\s/g, "_").replace(/[‘’]/g, "'").replace(/[\u2010-\u2015]/g, "-");
// One line as it is set, letter-spacing of -.035em included: w, from the edge of its first letter to the edge of its last; lsb, the white
// before the first; box, the width the browser needs not to break it. raised: with the small t of "St" (.parish).
function lineOf(text, raised = false) {
  const t = [...plain(String(text))], sizes = t.map(c => LETTERS[c] || LETTERS.m);
  if (!t.length) return {w: 0, lsb: 0, box: 0};
  let box = t.reduce((sum, c, i) => sum + sizes[i][0] - .035 + (PAIRS[c + t[i + 1]] || 0), 0);
  if (raised) box -= .113 * (plain(text).match(/St[_~]/g) || []).length;
  return {w: box + .035 - sizes[0][1] - sizes.at(-1)[2], lsb: sizes[0][1], box};
}
const widthOf = text => lineOf(text).w;
// The two numbers of a line that is one word or a parish, for the style of its element: "--w:3.71;--lsb:.035".
const fitLine = (text, raised) => { const {w, lsb} = lineOf(text, raised); return `--w:${w.toFixed(2)};--lsb:${lsb}`; };
// The narrowest way to set some words in at most `lines` lines: what its longest line takes.
const narrowest = (words, lines) => lines === 1 || words.length === 1 ? lineOf(words.join(" ")).box
  : Math.min(...words.map((_, i) => i ? Math.max(lineOf(words.slice(0, i).join(" ")).box, narrowest(words.slice(i), lines - 1)) : lineOf(words.join(" ")).box));
// A line that would nearly reach the margin reaches it; a shorter one keeps the size that `least` gives, clearly short of it.
const reach = (w, least) => w > least * .88 ? w : least;
// A listing's name. A container takes cls and style; its <h1>, html and no attributes. From 45 letters it is an ordinary heading that
// wraps. wide, narrow: the width of the longest line in em, on a wide screen and on a phone; lines, on a wide screen.
function nameFit(title) {
  const name = nb(String(title).trim().replace(/\s+/g, " ")), words = name.split(" "), up = n => Math.ceil(+(n * 100).toFixed(6)) / 100, {lsb} = lineOf(name);
  if (name.length >= 45) { const lines = Math.ceil(widthOf(name) / 22); // the em of a line at that size
    return {html: headed(name), cls: "named long", style: `--l:${lines};--lsb:${lsb}`, wide: null, narrow: null, lines, long: true}; }
  // One line if it fits; if not, two. The break goes where staff wrote " - " or a comma; failing that, where the longer half is
  // shortest, never leaving a number alone at the end of a line ("St Clements / 3 Bedroom House").
  // On a phone a name of two parts is cut there as well, though on a wide screen it is one line.
  const parts = name.match(/^(.{4,}?(?: -|,)) (.+)$/)?.slice(1);
  let cut = null;
  if (widthOf(name) > 11.6) {
    cut = parts;
    if (!cut) for (let i = 1, min = Infinity; i < words.length; i++) {
      const pair = [words.slice(0, i).join(" "), words.slice(i).join(" ")], longer = Math.max(...pair.map(widthOf));
      if (longer < min && !/\d$/.test(pair[0])) { min = longer; cut = pair; }
    }
  }
  // More lines, smaller letters: the name never fills the screen.
  const wide = up(cut ? reach(Math.max(...cut.map(widthOf)), 11.6) : reach(widthOf(name), 6.6));
  const room = box => box * 1.004 - lsb; // a hair more than it takes, or the browser would break a line that fits exactly
  const each = !cut && parts ? room(Math.max(...parts.map(part => lineOf(part).box))) : Infinity;
  let narrow;
  if (each <= 7.4) narrow = reach(each, 5.4);
  else if (cut) {
    const [a, b] = cut.map(part => part.split(" "));
    narrow = reach(room(Math.min(Math.max(narrowest(a, 2), narrowest(b, 1)), Math.max(narrowest(a, 1), narrowest(b, 2)))), 6.4);
  } else for (let n = 1; n <= 3; n++) { const w = room(narrowest(words, n)); narrow = reach(w, [4.4, 5.4, 6.4][n - 1]); if (w <= 6.4) break; }
  narrow = up(narrow);
  // How many lines it takes on a phone: each of its parts, in the fewest it fits.
  const small = (each <= 7.4 ? parts : cut || [name]).reduce((sum, part) => sum + ([1, 2].find(n => room(narrowest(part.split(" "), n)) <= narrow) || 3), 0);
  const lines = cut ? 2 : 1, shift = cut ? +(lineOf(cut[1]).lsb - lsb).toFixed(3) : 0; // the second line starts on the margin too
  const html = !cut ? headed(name) : `${headed(cut[0])} <br>${Math.abs(shift) > .01 ? `<span style="--lsb:${shift}">${headed(cut[1])}</span>` : headed(cut[1])}`;
  return {html: each <= 7.4 ? parts.map(headed).join(' <br class="thin">') : html, cls: "named", style: `--w:${wide};--w-s:${narrow};--l:${lines};--lsb:${lsb}`, wide, narrow, small, lines, long: false};
}

// The way back, on one line whatever the name. rows: [name, path], the last one this page. The same as in its BreadcrumbList.
const crumbs = rows => `<nav class="wrap crumbs" aria-label="Breadcrumb"><ol>${rows.map(([name, path], i) =>
  i < rows.length - 1 ? `<li><a href="${esc(path)}">${esc(name)}</a></li>` : `<li aria-current="page">${commas(name)}</li>`).join("")}</ol></nav>`;
// 07797 718199 → tel:+447797718199
const telLink = (n, label = "") => `<a href="tel:+44${esc(String(n).replace(/\D/g, "").replace(/^(44|0)/, ""))}">${label}${esc(n)}</a>`;
const OFFICE = "01534 727582";
// In place of the booking form until the browser draws it, and for whoever has no JavaScript.
const bookByPhone = `<p>Call ${telLink(OFFICE)} to book a viewing, Monday to Saturday.</p>`;
const agentFor = (p, TEAM) => TEAM[(amount(p) ?? 0) > 1e6 ? 0 : 1] || TEAM[0] || null;

// REG-15: «Save this search» is offered only while /api/config says so.
const savedSearchLink = (on, kind) => on && !["business", "international"].includes(kind) ? `<a class="btn ghost" href="/alerts${kind ? `#${kind}` : ""}">Email me new homes</a>` : "";
// A ruled list of links, each with a line that says what is behind it: [path, title, text].
const ledger = rows => `<ul class="ledger">${rows.map(([href, title, text]) => `<li><a href="${href}"><h3>${title}</h3><p>${text}</p></a></li>`).join("")}</ul>`;
// The line under a home's name: the first of its summary, unless there is none, it shouts or it only repeats the name.
const cardLine = p => { const line = (p.summary[0] || "").replace(/^[-•]\s*/, "").trim();
  return line && line !== line.toUpperCase() && line.toLowerCase() !== p.title.toLowerCase() ? line : plainLine(p); };
// "Under offer", "Sold", "Let agreed": said beside the price. "For sale" and "To let" go without saying.
const statusOf = p => { const s = String(p.status ?? "").trim(); return isSold(p) || /offer/i.test(s) ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : ""; };
// A price is never painted without it (there is a test).
const withStatus = p => { const status = statusOf(p) && `<span class="status">${esc(statusOf(p))}</span>`;
  return isSold(p) && amount(p) == null ? status : esc(priceText(p)) + (status && `\u2002${status}`); }; // nobody asks the price of what is gone
// What can still be had comes first, in the order it came.
const freeFirst = list => [...list].sort((a, b) => !!statusOf(a) - !!statusOf(b));
const count = (n, word) => n > 0 && `${n}\u00a0${word}${n === 1 ? "" : "s"}`;
// What rules a home in or out before opening it: its rooms, to rent, who may live there and, among the homes, that one is a lodging
// house. Nothing where the panel says nothing.
const LETS = {qualified: "Qualified", registered: "Registered, open to every status"};
const keysOf = p => [p.beds > 0 && [count(p.beds, "bedroom"), count(p.baths, "bathroom")].filter(Boolean).join(", "), p.operation === "rent" && LETS[p.housingCategory],
  /lodging house/i.test(p.type || "") && !/lodging house/i.test(cardLine(p)) && esc(kind({...p, beds: 0}))].filter(Boolean).join(", ");
// A home in a list: one link, its exact name in the h3, nothing to press inside. place: as in foto. parish: with the parish over
// the name, where the list is not already by parish. note: a few words after the price ("9% less"). The photo is silent: the link says its name.
function card(p, {place = "half", parish = false, first = false} = {}) {
  const f = coverOf(p), size = sizeOf(f), keys = keysOf(p);
  return `<a class="card" href="/p/${p.id}"><div class="ph${size && size[1] > size[0] ? " tall" : ""}${isSold(p) ? " ink" : ""}">${foto(f, place, {alt: "", first})}</div>
    ${parish ? `<p class="parish">${esc(placeOf(p))}</p>` : ""}<h3>${titled(p.title)}</h3><p class="meta">${unbroken(esc(cardLine(p)))}</p>${keys && `<p class="keys">${keys}</p>`}
    <p class="price num">${withStatus(p)}</p></a>`;
}

// ---------- filters ----------
const NO_FILTER = {region: "all", op: "all", beds: 0, max: 0};
// The choices of one filter that have something to show today, and the one already chosen, in the kind that is shown.
const offered = (PUB, filter, key, values) => values.filter(v => v === NO_FILTER[key] || v === filter[key]
  || PUB.some(p => matches(p, {...NO_FILTER, op: filter.op, region: filter.region, [key]: v})));
const bedOptions = (PUB, filter) => offered(PUB, filter, "beds", [0, ...UI_DIMENSIONS.bedrooms])
  .map(n => `<option value="${n}"${n === filter.beds ? " selected" : ""}>${n ? n + "+ bedrooms" : "Any bedrooms"}</option>`).join("");
const maxOptions = (PUB, filter) => `<option value="0">Any price</option>` +
  offered(PUB, filter, "max", MAX[filter.op] || []).map(n => `<option value="${n}" ${n === filter.max ? "selected" : ""}>Up to ${short(n, filter.op).replace(" pcm", "")}</option>`).join("");

// The kinds of property, by the names they have on every page; each with its own page, or /properties with the choice made.
const KINDS = [["sale", "Homes for sale"], ["rent", "Homes to rent"], ["business", "Businesses for sale"], ["international", "Outside Jersey"]];
// A business is not asked for bedrooms: none stays chosen out of sight.
const kindFilter = op => op === "international" ? {op: "all", region: op} : {op, region: "all", ...(op === "business" && {beds: 0})};
// The register, with its first question answered by the page the person comes from (site/apply.js).
const registerFor = kind => `/register${["sale", "rent", "business", "premises"].includes(kind) ? `#${kind}` : ""}`;
// The register is for Jersey: whoever looks elsewhere, calls.
const askUs = (kind, cls = "btn ghost") => kind === "international" ? `<a class="${cls}" href="tel:+441534727582">Call ${OFFICE}</a>` : `<a class="${cls}" href="${registerFor(kind)}">Register your search</a>`;
const kindPath = (op, categories = {}) => categories[op] || `/properties?${op === "international" ? "region" : "op"}=${op}`;

// ---------- home ----------
// ponytail: with only a few listings, or a few of the kind chosen, there are no filters; they come back at FEW_MAX + 1.
const FEW_MAX = 5, few = PUB => PUB.length <= FEW_MAX;
// A photo that can fill two thirds of the page: landscape and not small. Without a known size, it is taken as one.
const fillsPage = p => { const size = sizeOf(coverOf(p)); return !size || size[0] > size[1] && size[0] >= 1000; };
// Which photos take the large places, of all we have: one that can fill them, of a home for sale, and that the panel says is good to look at:
// its caption names the outside, or staff starred the home. One under offer or gone, only if there is no other. Equal, those in Jersey first, then in the panel's order.
const OUTSIDE = /exterior|front|fa[cç]ade|fachada|garden/i;
const showing = p => 4 * fillsPage(p) + 2 * (p.operation === "sale" && !isTrade(p)) + (!!p.featured || OUTSIDE.test(coverOf(p).caption || "")) - 8 * !!statusOf(p);
const bestFirst = list => [...list].sort((a, b) => showing(b) - showing(a) || (b.region === "jersey") - (a.region === "jersey"));
// The one home of a parish that its line on a phone names, and leads to.
const onlyHome = homes => { const free = homes.filter(p => !isSold(p)); return homes.length === 1 ? homes[0] : free.length === 1 && free[0]; };
// A parish in one line, for a phone: its only home, or how many: from what price or, with one to rent, how many of each.
function inShort(homes) {
  const free = homes.filter(p => !isSold(p)), one = onlyHome(homes);
  if (one) return `${titled(one.title)}, ${withStatus(one)}`;
  if (!free.length) return countText(homes);
  const lets = free.filter(p => p.operation === "rent").length;
  if (lets) return `${free.length > lets ? `${free.length - lets} for sale, ` : ""}${lets} to rent`; // whoever wants to rent sees that there is one
  const prices = free.filter(p => p.operation === "sale" && p.currency === "GBP" && p.salePrice != null).map(p => p.salePrice);
  return `${free.length || homes.length} properties${prices.length > 1 ? `, from ${money(Math.min(...prices), "GBP")}` : ""}`;
}
// One home opens the page; two more follow, the best photo large and the newest small, with the ways in for whoever buys, rents or looks for a business; then every
// home, by parish, beside the island; and two more.
function homeHtml({PUB, TEAM, savedSearches, categories}) {
  const lead = leadHome(PUB), keys = lead && keysOf(lead), groups = byParish(PUB), inJersey = groups.filter(g => PARISHES[g.name]);
  const others = homePicks(PUB.filter(p => p !== lead), PUB.length).sort((a, b) => !!statusOf(a) - !!statusOf(b)), large = bestFirst(others).slice(0, 2), small = others.filter(p => !large.includes(p)).slice(0, 2);
  const shown = (p, size) => p ? `<div class="${size}">${card(p, {place: size === "large" ? "wide" : "(max-width: 599px) 45vw, 34vw", parish: true})}</div>` : "";
  const kinds = KINDS.slice(0, 3).map(([op, word]) => [kindPath(op, categories), word, PUB.filter(p => !isSold(p) && matches(p, {...NO_FILTER, ...kindFilter(op)})).length]);
  const now = `<div class="latest-say">${lead ? '<p class="lead">We show homes Monday to Saturday, in person or by live video.</p>' : ""}
    <ul class="ways-in">${kinds.map(([path, word, n]) => `<li><a href="${esc(path)}"><span>${word}</span><span class="num">${n || ""}</span></a></li>`).join("")}</ul></div>`;
  const wanted = `<div class="latest-say wanted"><p class="lead">If the right home is not here, tell us what you are hoping to find and we will look for it.</p>
    <div class="btns"><a class="btn ghost" href="/register">Register your search</a><a class="btn ghost" href="/properties">See our properties</a>${savedSearchLink(savedSearches)}</div></div>`;
  const row = (cls, ...parts) => `<div class="latest land"><div class="latest-row ${cls}">${parts.join("")}</div></div>`;
  // A parish with many homes shows three and says how many more; the list has them all.
  const has = Object.fromEntries(inJersey.map(g => [g.name, g.homes.filter(p => !isSold(p)).length]).filter(([, n]) => n)); // what the island lights and counts
  const line = (g, href, inside) => `<li><a href="${href}"${has[g.name] ? ` data-p="${g.key}"` : ""}>${inside}</a></li>`;
  const lines = g => { const some = g.homes.length > 5 ? g.homes.slice(0, 3) : g.homes, more = g.homes.length - some.length;
    return some.map(p => line(g, `/p/${p.id}`, `<span>${titled(p.title)}</span><span class="num">${withStatus(p).replace("\u2002", " ")}</span>`)).join("")
      + (more ? line(g, `/properties#${g.key}`, `<span class="more">${more} more ${g.name === "Outside Jersey" ? "outside Jersey" : `in ${esc(g.name)}`}</span>`) : ""); };
  const bios = ["Founded the firm in 1982.", "Your first call for viewings, offers and rental enquiries."]; // the whole of it, in /about
  return `<section class="hero sea">
    <h1 class="voice">Family-run estate agents in&nbsp;Jersey since&nbsp;1982</h1>
    ${lead ? `<a class="ph${fillsPage(lead) ? "" : " tall"}" href="/p/${lead.id}" tabindex="-1" aria-hidden="true">${foto(coverOf(lead), "wide", {alt: lead.title, first: true})}</a>
    <div class="hero-here"><p class="parish flush" style="${fitLine(placeOf(lead), true)}">${esc(placeOf(lead))}</p>
      <a class="hero-home" href="/p/${lead.id}"><h2>${titled(lead.title)}</h2><p class="price num">${withStatus(lead)}</p>${keys && `<p class="meta">${keys}</p>`}<span class="see">See this ${isTrade(lead) ? "property" : "home"}</span></a></div>` : ""}
    <div class="hero-does"><p>We sell and let homes across Jersey, and we sell businesses too. You will find us at 42&nbsp;Bath&nbsp;Street, St&nbsp;Helier. Valuations are free.</p>
      <a class="btn" href="/valuations">Ask for a free valuation</a></div>
  </section>

  <section id="portfolio" tabindex="-1" aria-label="On our books today">
    ${lead ? row("", now, shown(large[0], "large"), large[1] ? shown(small[0], "small") : wanted) : row("", now, wanted)}
    ${lead ? `<div class="index sea lights">
      <h2 class="voice">On our books today, parish by parish</h2>
      <ul class="parishes">${groups.map(g => { const best = bestFirst(g.homes)[0];
        return `<li><h3${PARISHES[g.name] ? ' class="st"' : ""}><a href="${onlyHome(g.homes) ? `/p/${onlyHome(g.homes).id}` : `/properties#${g.key}`}"${has[g.name] ? ` data-p="${g.key}"` : ""}>${esc(g.name)}</a></h3>
          <div class="ph${isSold(best) ? " ink" : ""}">${foto(coverOf(best), "150px", {alt: ""})}</div><p class="short num">${inShort(g.homes)}</p><ul>${lines(g)}</ul></li>`; }).join("")}
        <li class="yours"><h3><a href="/valuations"><span>And yours?</span><span class="free">Free valuation</span></a></h3>
          <p class="owners"><a href="/sell">Selling your home</a><a href="/landlords">Letting your property</a><a href="/sell-a-business">Selling a business</a></p></li></ul>
      <div class="chart">${isla({counts: has})}${OSM}</div>
    </div>` : ""}
    ${large[1] ? row("flip", shown(large[1], "large"), shown(small[1], "small"), wanted) : ""}
  </section>

  <section class="people land" id="team" tabindex="-1" aria-labelledby="team-h">
    <div class="people-say"><h2 class="heading" id="team-h">A family firm on Bath Street</h2>
      <p>Call and you speak to one of us.</p>
      ${TEAM.length ? "" : `<p>Our details could not be loaded. Call the office on ${telLink(OFFICE)}.</p>`}
      <a class="btn ghost" href="/about">More about us</a></div>
    ${TEAM.map((t, i) => `<article class="person">${portrait(t, false, "") || '<div class="ink portrait"></div>'}<h3>${esc(t.name)}</h3><p class="role">${esc(t.role)}</p>${bios[i] ? `<p>${bios[i]}</p>` : ""}
      <div class="phones num">${t.phone ? telLink(t.phone, "Mobile ") : ""}${t.office ? telLink(t.office, "Office ") : ""}</div></article>`).join("")}
  </section>

  <section class="split land" id="guides" aria-labelledby="guides-h">
    <div class="side"><h2 class="heading" id="guides-h">Jersey property guides</h2>
      <p>Plain answers for buyers, tenants and landlords, with links to the official rules.</p></div>
    <div class="body">${ledger([["/guides/jersey-housing-qualifications", "What can you rent or buy?", "What each residential status allows in Jersey."],
      ["/guides/buying-property-in-jersey", "Buying property in Jersey", "The steps, the costs and the Royal Court."],
      ["/guides/jersey-landlord-rules", "Landlord rules in 2026", "Licences, notice, deposits and condition reports."]])}</div>
  </section>`;
}

// ---------- /properties and its categories ----------
// The four kinds are one choice; press again to show all. Each is a link to its own page, or to this one with the choice made
// when it has none: the browser filters in place instead (site/catalog.js).
const isFiltered = filter => Object.entries(NO_FILTER).some(([k, v]) => filter[k] !== v);
const opPressed = (op, filter) => op === "international" ? filter.region === op : op === filter.op && !["uk", "international"].includes(filter.region);
// Those sold or let stay in sight for a while, but are not counted with those that can be had.
const countText = list => { const gone = list.filter(isSold), n = list.length - gone.length, lets = gone.filter(p => p.operation === "rent").length;
  const say = n => `${n} ${n === 1 ? "property" : "properties"}`, what = gone.some(p => /^withdrawn$/i.test(p.status)) ? "no longer available" : !lets ? "sold" : lets === gone.length ? "let" : "sold or let";
  return !gone.length ? say(n) : n ? `${say(n)} and ${gone.length} ${what}` : `${say(gone.length)}, ${what}`; };
// What an empty list says: what was asked for, in words.
const NONE = {sale: "homes for sale in Jersey", rent: "homes to rent in Jersey", business: "businesses or commercial property for sale in Jersey", international: "property outside Jersey"};
const kindOf = filter => KINDS.map(([op]) => op).find(op => opPressed(op, filter));
const emptyText = filter => !kindOf(filter) && filter.region !== "all" ? "Nothing on the website matches this search today."
  : `We have no ${NONE[kindOf(filter)] || (filter.beds ? "homes" : "property")}${filter.beds ? ` with ${filter.beds} or more bedrooms` : ""}${filter.max ? ` for ${money(filter.max, "GBP")}${filter.op === "rent" ? "\u00a0pcm" : ""} or less` : ""} on the website today.`;
// How the homes of a list are set on a wide page: one, wide; the rest in threes, after the one or two pairs that it takes to close
// every row (2, 4, 5 = 2 + 3, 7 = 2 + 2 + 3). starts: the first of its row.
const homesHtml = cards => { const n = cards.length, pairs = [0, 4, 2][n % 3];
  return `<ul class="homes">${cards.map((html, i) => `<li class="${n === 1 ? "one" : i < pairs ? "pair" : "three"}${(i < pairs ? i % 2 : (i - pairs) % 3) ? "" : " starts"}">${html}</li>`).join("")}</ul>`; };
// Under those words, the way to the same kind without what narrowed it, and the three homes nearest to what was asked.
function emptyHtml(PUB, filter, categories) {
  const op = kindOf(filter), free = PUB.filter(p => !isSold(p) && !(op === "business" && isPremises(p))), same = free.filter(p => op && matches(p, {...NO_FILTER, ...kindFilter(op)}));
  const over = p => filter.max && amount(p) > filter.max ? 4 * Math.log(amount(p) / filter.max) : 0;
  const far = p => (same.includes(p) ? 0 : 100) + 50 * !!statusOf(p) + Math.max(0, filter.beds - (p.beds || 0)) + over(p), near = [...free].sort((a, b) => far(a) - far(b)).slice(0, 3);
  return `<div class="empty"><p class="title">${emptyText(filter)}</p><p>${op === "international" ? "Call us and tell" : "Tell"} us what you are hoping to find and we will look for it.</p>
      <div class="btns">${askUs(op)}${(filter.beds || filter.max) && same.length ? `<a class="btn ghost" href="${esc(kindPath(op, categories))}">All our ${KINDS.find(([k]) => k === op)[1].replace(/^./, c => c.toLowerCase())}</a>` : ""}</div></div>
    ${near.length ? `<section class="near" aria-labelledby="near-h"><h2 class="heading" id="near-h">On our books today</h2>${homesHtml(near.map(p => card(p, {place: "(max-width: 599px) 75vw, 34vw", parish: true})))}</section>` : ""}`;
}
// The order of the list, on the page and in its ItemList: by parish and, in each, homes before businesses.
const inGroups = list => byParish([...list.filter(p => !isTrade(p)), ...list.filter(isTrade)]);
const inOrder = list => inGroups(list).flatMap(g => g.homes);
// Said before the first home to rent, when the panel gives the category of all of them and none is Registered: whoever can only rent
// one of those on their own knows it before the photo. The rule is the guide's (/guides/jersey-housing-qualifications).
const noRegistered = PUB => { const lets = PUB.filter(p => inCategory(p, "rent") && !isSold(p));
  return lets.length && lets.every(p => LETS[p.housingCategory] && p.housingCategory !== "registered")
    ? `<p class="whose"><b>Entitled for Work Only or Standard status?</b> Unless you will share the home with someone whose own status lets them rent it, you need a Registered home, and we have none today. <a href="${registerFor("rent")}">Register your search</a> and we will look for one. Not sure of your status? <a href="/guides/jersey-housing-qualifications">See what each one allows</a>.</p>` : ""; };
// One parish after another. How many homes go in a row is homesHtml's; here, the width that gives each photo.
// On a phone and a tablet, a low bar stays on top as the parishes go by: the island, the one being read (site/catalog.js) and,
// opened, the way to the others. Without JavaScript it opens and leads there all the same.
const strip = groups => groups.length < 2 ? "" : `<details class="strip sea"><summary>${isla({on: groups.map(g => g.name)})}<span class="reading">Go to a parish</span>${icono("down")}</summary>
    <ul>${groups.map(g => `<li><a href="#${g.key}"><span>${esc(g.name)}</span><span class="num">${g.homes.filter(p => !isSold(p)).length || ""}</span></a></li>`).join("")}</ul></details>`;
function catalogGrid(list, empty, before = "", after = "") {
  const many = list.length > 12, first = inOrder(list)[0], groups = inGroups(list);
  // An upright photo first of all: on a phone its small copy is enough, and the large one kept the first screen waiting.
  const place = (i, n, p) => { const half = i < [0, 4, 2][n % 3], phone = many ? 38 : p === first && shape(coverOf(p)) < 1 ? 60 : 75;
    if (many && n === 1) return "(max-width: 599px) 38vw, (max-width: 899px) 67vw, 45vw";
    return `(max-width: ${n === 1 ? "899" : "599"}px) ${phone}vw, ${n === 1 ? 67 : half ? 34 : 23}vw`; };
  return `<div id="grid"${many ? ' class="many"' : ""}>${strip(groups)}${groups.length ? before : ""}${groups.map(({key, name, homes}) => `<section class="group" id="${key}" data-parish="${key}">${PARISHES[name] ? `<h2 class="parish flush" style="${fitLine(name, true)}">` : '<h2 class="heading">'}${esc(name)}</h2>
    ${homesHtml(homes.map((p, i) => card(p, {place: place(i, homes.length, p), first: p === first})))}</section>`).join("")
    || empty()}${after}</div>`;
}
// Premises to rent are in no category; they are shown under the businesses for sale.
const isPremises = p => p.region === "jersey" && L.catalogOp(p) === "business" && p.operation === "rent";
const premises = PUB => { const list = PUB.filter(p => isPremises(p) && !isSold(p));
  const keys = byParish(list).map(g => g.key);
  return list.length ? `<section class="near" data-parish="${keys.length === 1 ? keys[0] : ""}" aria-labelledby="lets-h"><h2 class="heading" id="lets-h">Commercial property to rent</h2>${homesHtml(list.map(p => card(p, {place: "(max-width: 599px) 75vw, 34vw", parish: true})))}</section>` : ""; };
// own: a category's own page, {op, h1, crumbs, intro, introOne}; without it, /properties with its filter. The two selects are for a kind
// with more than a few, and stay in sight while something is chosen in them.
function catalogHtml({PUB, savedSearches, filter, categories}, own = null) {
  const shows = op => own && op !== "international" ? p => inCategory(p, op) : p => matches(p, {...filter, ...kindFilter(op), max: opPressed(op, filter) ? filter.max : 0}); // another kind has other prices
  const list = PUB.filter(own ? shows(own.op) : p => matches(p, filter)), free = list.filter(p => !isSold(p)), op = own?.op || kindOf(filter), narrowed = !!(filter.beds || filter.max);
  const mine = PUB.filter(p => matches(p, {...NO_FILTER, op: filter.op, region: filter.region}));
  const current = op => !opPressed(op, filter) ? "" : own ? ' aria-current="page"' : ' aria-current="true"';
  return `<div class="split catalog land" id="catalog">
    <div class="side sea"><div class="stay">
      <div>${own ? crumbs(own.crumbs) : ""}<h1 class="voice">${own ? own.h1 : "Property for sale and to rent in Jersey"}</h1></div>
      <div class="filters"><div class="kinds op-buttons" role="group" aria-label="Property categories">${KINDS.map(([op, word]) =>
        `<a href="${esc(kindPath(op, categories))}" data-op="${op}"${current(op)}><span>${word}</span><span class="num">${PUB.filter(p => !isSold(p) && shows(op)(p)).length}</span></a>`).join("")}</div>
        ${few(PUB) ? "" : `<div class="narrow"${few(mine) && !narrowed ? " hidden" : ""}><label class="field"${op === "business" ? " hidden" : ""}><span class="sr">Bedrooms</span><select id="c-beds">${bedOptions(PUB, filter)}</select></label>
          <label class="field"${MAX[filter.op] ? "" : " hidden"}><span class="sr">Max price</span><select id="c-max">${maxOptions(PUB, filter)}</select></label></div>`}
        <p class="count" aria-live="polite"><span id="count" class="${own || isFiltered(filter) ? "num" : "sr"}">${countText(list)}</span>${own ? '<a class="linkbtn" href="/properties">Show all</a>'
          : `<button class="linkbtn" type="button" id="show-all"${isFiltered(filter) ? "" : " hidden"}>Show all</button>`}</p></div>
      <div class="guide">${isla({on: [...new Set(list.map(groupOf))]})}${OSM}</div>
    </div></div>
    <div class="body">${catalogGrid(list, () => emptyHtml(PUB, filter, categories), op === "rent" ? noRegistered(PUB) : "", op === "business" ? premises(PUB) : "")}
      <div class="ask-us">${own && free.length ? `<p class="lead">${free.length === 1 && own.introOne || own.intro}</p>` : ""}<p class="lead">If the right ${own?.op === "business" ? "business" : "home"} is not here, tell us what you are hoping to find and we will look for it.</p>
        <div class="btns">${askUs(op)}${savedSearchLink(savedSearches, op)}</div></div></div>
  </div>`;
}

// ---------- a listing ----------
// Whoever came for a home finds the newest ones, or leaves us their search.
const notFoundHtml = (PUB = []) => `<section class="lost sea"><h1>This property is no longer available</h1>
    <div class="split"><div class="side"><p class="lead">It may have been sold or let, or the link may be missing a piece. Here is what we have today.</p></div>
    <ul class="body ledger"><li><a href="/properties"><b>See our properties</b><span>Homes and businesses</span></a></li>
      <li><a href="/register"><b>Register your search</b><span>We will look for one like it</span></a></li>
      <li><a href="tel:+441534727582"><b>Call us</b><span class="num">${OFFICE}</span></a></li></ul></div></section>${otherHomes("On our books today", homePicks(freeFirst(PUB), 3))}`;
const otherHomes = (title, list, card1 = p => card(p)) => list.length ? `<section class="similar land" aria-labelledby="sim-h"><h2 class="heading" id="sim-h">${esc(title)}</h2>
    <div class="similar-homes">${list.map(card1).join("")}</div></section>` : "";
const photosOf = p => p.photos.length ? p.photos : [coverOf(p)];
const coverIndex = p => Math.max(0, p.photos.findIndex(f => f.src === p.image)); // open on the chosen cover
// Without the photo's caption until every published one is in English (HE-R1196's are in Spanish).
const photoNote = ({photos}, i) => photos.length > 1 ? `<span class="sr">Photo </span>${i + 1} of ${photos.length}` : "";
// The place of one photo in a track. --r, width by height, lets the opening take a little off a photo rather than leave a gap beside it.
const stageFrame = (f, i, inside = "") => `<div class="stage-frame"${sizeOf(f) ? ` style="--r:${shape(f).toFixed(3)}"` : ""} data-photo="${i}">${inside}</div>`;
// The Photos view, open on photo idx, and the bar under it. The page arrives with that photo alone, so nothing competes with it;
// the browser adds the others to the track, each when its turn comes (photoStrip in site/index.html).
function photoView(p, idx) {
  const photos = photosOf(p), step = (d, side, name, icon) =>
    `<button type="button" class="stage-nav ${side}" data-step="${d}" aria-label="${name} photo" aria-disabled="${!photos[idx + d]}">${icono(icon)}</button>`;
  return {stage: `<div class="stage-track" tabindex="0" role="region" aria-label="Property photos">${
      stageFrame(photos[idx], idx, foto(photos[idx], isUpright(p) ? "half" : "wide", {first: true}))}</div>`,
    bar: photos.length < 2 ? "" : `<div class="stage-bar" id="stage-bar">${step(-1, "prev", "Previous", "left")}${step(1, "next", "Next", "right")}<span class="num" id="stage-note" aria-live="polite">${
      photoNote(p, idx)}</span><button type="button" class="linkbtn" data-all>View all<span class="sr"> ${photos.length} photos</span></button></div>`};
}
// Width by height. One not known counts as 4:3, the shape foto() keeps for it.
const shape = f => { const size = sizeOf(f); return size ? size[0] / size[1] : 4 / 3; };
const isUpright = p => photosOf(p).length === 1 && shape(photosOf(p)[0]) < 1; // one photo, and upright: an opening of its own
const widthOfRow = row => row.reduce((n, f) => n + shape(f), 0);
// The one photo of a home that goes from edge to edge of the screen, after its text: only where there are six landscape ones or more,
// and large enough. It is the seventh or, with few, the one in the middle: never the last, nor one whose caption says it is a bathroom or a wardrobe.
const PLAIN = /bath|shower|toilet|\bwc\b|cloakroom|utility|wardrobe|dressing|ba[n\u00f1]o|aseo/i;
function edgePhoto(photos, others) {
  const wide = f => shape(f) >= 1.2 && sizeOf(f)?.[0] >= 1000;
  return photos.filter(wide).length < 6 ? null : others.slice(Math.min(5, others.length >> 1), -1).find(f => wide(f) && !PLAIN.test(f.caption)) || null;
}
// Photos in rows of one height, whole and in the panel's order. The size goes down with the order, as staff put first what sells best:
// two, three, one large and then only twos and threes. large: false where another one already goes from edge to edge.
// Upright ones take less, so more of them share a row. What is left too thin at the end, or alone, joins the row before; if that
// would be too long, it takes from it until it can stand.
function photoRows(photos, large = true) {
  const rows = [], full = () => large && rows.length === 3 ? 1.2 : [2.2, 3.7][(rows.length - 1 - (large && rows.length > 3)) % 2];
  const thin = row => widthOfRow(row) < (row.length > 1 ? 1.2 : 2.2);
  for (const f of photos) { if (!rows.length || widthOfRow(rows.at(-1)) >= full()) rows.push([]); rows.at(-1).push(f); }
  const last = rows.at(-1), before = rows.at(-2);
  if (before && thin(last)) {
    if (widthOfRow(before) + widthOfRow(last) > 4.7) while (thin(last) && !thin(before.slice(0, -1))) last.unshift(before.pop());
    if (thin(last)) before.push(...rows.pop());
  }
  return rows;
}
// A row on a phone: lines of two, or of three upright ones. One of an odd row has the whole width: the first or, before more text, the last.
function phoneLines(row, atEnd) {
  const lines = [[]], alone = row.length > 2 && row.length % 2 && shape(row.at(atEnd ? -1 : 0)) >= 1;
  for (const f of !alone ? row : atEnd ? row.slice(0, -1) : row.slice(1)) { const line = lines.at(-1); line.length > 1 && widthOfRow(line) >= 1.6 ? lines.push([f]) : line.push(f); }
  if (lines.length > 1 && lines.at(-1).length === 1 && shape(lines.at(-1)[0]) < 1) lines.at(-2).push(...lines.pop());
  return !alone ? lines : atEnd ? [...lines, [row.at(-1)]] : [[row[0]], ...lines];
}
// Each photo is a link to its original: the viewer opens it instead, and without JavaScript it still opens.
const photoLink = (p, f, place) => `<a href="${esc(f.src)}" data-photo="${p.photos.indexOf(f)}" data-n="${p.photos.indexOf(f) + 1} of ${p.photos.length}">${foto(f, place)}</a>`;
const rowHtml = (p, lines, place) => `<div class="row">${lines.map(line => `<div class="line">${line.map(f =>
  `<figure${shape(f) < 1 ? ' class="tall"' : ""} style="--r:${shape(f).toFixed(3)}">${photoLink(p, f, place)}</figure>`).join("")}</div>`).join("")}</div>`;
// more: the text goes on after them.
const rowsHtml = (p, rows, more) => !rows.length ? "" : `<div class="rows">${rows.map(row => rowHtml(p, phoneLines(row, more), row.length > 1 ? "half" : "wide")).join("\n")}</div>`;
// Six of those that are not on the page yet, one from each sixth of them, over the button that opens them all.
const moreHtml = (p, left) => { const six = Array.from({length: 6}, (_, i) => left[Math.floor(i * left.length / 6)]);
  return left.length < 6 ? "" : `<div class="rows more">${[six.slice(0, 3), six.slice(3)].map(three => rowHtml(p, [three], "(max-width: 599px) 34vw, 22vw")).join("\n")}</div>`; };
// The viewer's contact sheet: all of them small, whole and numbered, to choose from.
const sheetHtml = photos => `<div class="sheet">${photos.map((f, i) => `<figure style="--r:${shape(f).toFixed(3)}"><a href="${esc(f.src)}" data-photo="${i}">${
  foto(f, "(max-width: 599px) 34vw, 320px")}</a><figcaption class="num" aria-hidden="true">${i + 1}</figcaption></figure>`).join("")}${`<i style="--r:${shape(photos.at(-1)).toFixed(3)}" aria-hidden="true"></i>`.repeat(8)}</div>`;
// A listing's text, typed by hand as lines, in chapters: [{title, lines}], the first with one only if the text starts with it. A line that starts in lower
// case carries on the one before. A chapter's title is a short line without a full stop over a whole paragraph.
const ends = l => /[.!?:;…]["'”’)]*$/.test(l);
function chapters(p) {
  const lines = [], out = [{title: "", lines: []}];
  for (const l of p.description) if (l.toLowerCase() === p.title.toLowerCase()) continue;
    else if (lines.length && /^\p{Ll}/u.test(l) && !ends(lines.at(-1))) lines.push(`${lines.pop()} ${l}`); else lines.push(l);
  lines.forEach((l, i) => !(l.length <= 40 && !ends(l) && lines[i + 1]?.length >= 100) ? out.at(-1).lines.push(l) : i ? out.push({title: l, lines: []}) : out[0].title = l);
  return out;
}
const bullets = (lines, cls = "") => lines.length ? `<ul class="bullets${cls}">${lines.map(l => `<li>${unbroken(esc(l.replace(/^[-•]\s*/, "")))}</li>`).join("")}</ul>` : "";
// Paragraphs; two or more notes in a row (short lines without a full stop) are a list. lead: the first paragraph opens the text.
function linesHtml(lines, lead) {
  const note = l => /^[-•]/.test(l) || l.length < 120 && !ends(l);
  let html = "";
  for (let i = 0, n; i < lines.length; i = n) {
    for (n = i; n < lines.length && note(lines[n]);) n++;
    if (n - i > 1) html += bullets(lines.slice(i, n)); else { n = i + 1; html += `<p${lead && !html ? ' class="lead"' : ""}>${esc(lines[i])}</p>`; }
  }
  return html;
}
// The path to a listing, as shown and as in its BreadcrumbList. categories: the catalogue's own pages by choice, those that exist.
const CATEGORY = Object.fromEntries(KINDS);
// What each of those pages shows. They all say "in Jersey", so nothing from elsewhere; commercial says "for sale", so
// nothing to let; and a lodging house for sale is there too, whatever its use says.
const inCategory = (p, op) => p.region === "jersey" && (op !== "business" ? L.catalogOp(p) === op
  : p.operation !== "rent" && (L.catalogOp(p) === op || /lodging house/i.test(p.type || "")));
const listingCrumbs = (p, categories) => { const op = isTrade(p) && p.operation === "sale" ? "business" : L.catalogOp(p);
  return [["Home", "/"], categories[op] && !inCategory(p, op) ? ["Properties", "/properties"] : [CATEGORY[op], categories[op] || `/properties?op=${op}`],
    [p.title, `/p/${p.id}`]]; };
// ---------- the facts of a listing: beside its text, and each said once ----------
const RULES = "/guides/jersey-housing-qualifications", homeForSale = p => p.region === "jersey" && p.operation === "sale" && !isTrade(p) && !isSold(p);
// The stamp duty on a home in Jersey, worked out beside its price. No sum where it would be another: a lease, a lodging
// house or another business, a block of flats, a home only first-time buyers may buy, or a house so large that it is or was a hotel
// (Château La Chaire, 14 bedrooms, is typed as a country house).
const hasDuty = p => homeForSale(p) && p.use === "residential" && p.salePrice != null && p.currency === "GBP" && p.beds > 0 && p.beds <= 9
  && p.restriction !== "first_time_buyer" && !/lease/i.test(p.tenureType || p.tenure || "") && !/lodging|guest ?house|hotel|block/i.test(p.type || "");
const dutyFact = p => { // the guide's calculator, with this price already in it
  const how = `<a href="/guides/buying-property-in-jersey${p.salePrice != null && p.currency === "GBP" ? `?price=${Math.round(p.salePrice)}#calculator` : "#stamp-duty"}">See how stamp duty is worked out</a>`;
  if (!hasDuty(p)) return homeForSale(p) && p.beds > 9 ? [["Stamp duty", `It depends on how the property will be used. ${how}`]] : [];
  return [[p.tenureType === "share_transfer" ? "Land transaction tax" : "Stamp duty", `${esc(money(homeDuty(p.salePrice), "GBP"))}</dd><dd class="note">At 2026 rates, if this will be your main home. ${
    /freehold|share_transfer/.test(p.tenureType) ? "" : "If the sale is a share transfer, you pay the same sum as land transaction tax. "}Fixed charges, and any duty on a mortgage, are extra. ${how}`]]; };
// Who may buy or rent it: only what the guide to the residential statuses says, and where it says it.
const whoFacts = (p, housing = housingLabel(p)) => [
  ...(housing && p.operation === "rent" ? [["Who can rent", `${p.housingCategory === "qualified" ? "Qualified: for Permanent Entitled, Entitled, Licensed or Licensed for Lease Only status." : "Registered: for any residential status, Standard included."} <a href="${RULES}#categories">What it means</a>`]]
    : housing ? [["Housing", `${esc(housing)}. <a href="${RULES}#categories">What it means</a>`]] : []),
  ...(homeForSale(p) ? [["Who can buy", `${p.tenureType === "share_transfer" ? "Anyone can buy the shares. Who can live in it depends on their residential status." : "It depends on your residential status."} <a href="${RULES}#who-can-buy">What each status allows</a>`]] : [])];

// The size of a home, from its own data: the row that gives it, the sum of its floors when they are all there (from the ground up),
// or the one its summary states ("235 m² of accommodation"). {text, short}; without a figure, nothing.
const FLOOR = /^(?:(?:lower ground|ground|first|second|third|fourth|top|attic) floor|basement)$/i, FIGURE = /(\d[\d,.]*) ?(sq ?ft|m²|sq ?m)\b|(\d[\d,.]*) ?(m²)/i;
const figureIn = (text, unit) => Number(String(text).match(unit)?.[1].replace(/,/g, "") || 0);
const floorsOf = p => { const floors = p.specs.filter(s => FLOOR.test(s.label.trim()) && figureIn(s.value, /(\d[\d,.]*) ?sq ?ft/i));
  return floors.length > 1 && floors.some(s => /^ground/i.test(s.label)) ? floors : []; };
function floorArea(p) {
  const row = p.specs.find(s => /^(floor|living) area$/i.test(s.label.trim())), floors = floorsOf(p), sum = unit => floors.reduce((n, s) => n + figureIn(s.value, unit), 0);
  const metres = floors.every(s => /m²/.test(s.value)) && sum(/(\d[\d,.]*) ?m²/), whole = n => Math.round(n).toLocaleString("en-GB");
  const text = row?.value || (floors.length ? `${whole(sum(/(\d[\d,.]*) ?sq ?ft/i))} sq ft${metres ? ` (${whole(metres)} m²)` : ""}`
    : p.summary.map(l => l.match(/\d[\d,.]* ?(?:m²|sq ?ft|sq ?m)(?= (?:of (?:habitable |living )?accommodation|over \w+ floors))/i)?.[0]).find(Boolean));
  return text ? {text, short: text.match(FIGURE)?.[0].replace(/ /g, "\u00a0")} : null;
}
// What the panel's own fields don't hold and a buyer asks first: these rows of the property details go up beside the text.
const KEY_FACTS = /^(land area|grounds|reception rooms|units|parking( spaces)?|planning|listing|lease|available from)$/i;
const isYes = s => /^yes$/i.test(s.value.trim());
// A row the title, the summary or the text already tells: every word of it is there, in any order, in the singular or the plural,
// and a number in figures or in letters ("Double bedrooms: 2", "two double bedrooms").
const NUMBERS = new Map(["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"].map((w, i) => [String(i), w])), SMALL = /^(and|with|of|to|the|a|in|for|or|at)$/;
const wordsOf = t => (String(t).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/\d[\d,.]*\d|\d|\p{L}+/gu) || []).map(w => (NUMBERS.get(w) || w).replace(/(?<=\p{L}{2})s$/u, ""));
const toldIn = p => { const told = new Set(wordsOf([p.title, ...p.summary, ...p.description].join(" "))); return s => wordsOf(isYes(s) ? s.label : `${s.label} ${s.value}`).every(w => SMALL.test(w) || told.has(w)); };
// And a line of the summary that the facts beside the text say point by point: its figures are all in one of them, about the same
// thing, and whatever else it says is in the text. facts: [name, value].
const UNIT = /^(sq|ft|m|acre|metre)$/, FIGURES = new Set(NUMBERS.values());
const saidBeside = (facts, description) => { const rows = facts.map(row => new Set(wordsOf(row.join(" ")))), text = new Set(wordsOf(description.join(" ")));
  return line => { const words = wordsOf(line).filter(w => !SMALL.test(w) && !/^(about|over|up)$/.test(w)), figures = words.filter(w => /\d/.test(w) || FIGURES.has(w));
    return rows.some(row => words.every(w => row.has(w)) || figures.length && figures.every(w => row.has(w)) && words.every(w => row.has(w) || text.has(w))
      && words.some(w => row.has(w) && !figures.includes(w) && !UNIT.test(w))); }; };
// rows: [name, value as HTML, class]. On a phone a long name with a value of a few letters does not break: the value goes to the end.
const factsHtml = rows => rows.length ? `<dl class="facts">${rows.map(([k, v, cls = v.length < 5 && k.length > 15 ? "short" : ""]) => `<div${cls && ` class="${cls}"`}><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl>` : "";

// Where each parish is in the island's drawing (index.html): x, y, width and height, for the opening that shows it close.
const CLOSE = {"Grouville": [725, 371, 202, 244], "St Brelade": [36, 361, 352, 244], "St Clement": [646, 511, 244, 110], "St Helier": [482, 271, 213, 320], "St John": [345, -3, 255, 278], "St Lawrence": [378, 161, 175, 253],
  "St Martin": [759, 160, 214, 250], "St Mary": [221, 53, 215, 195], "St Ouen": [0, 6, 305, 305], "St Peter": [114, 170, 295, 249], "St Saviour": [636, 232, 237, 306], "Trinity": [573, 43, 292, 302]};
// The place, and what its address adds: neither the parish nor the name of the home again.
// said: its own words, when they open the page: what they tell of the place is not told again.
function whereHtml(p, said) {
  const told = new Set(wordsOf(said));
  const bare = t => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), place = placeOf(p), box = isUpright(p) && CLOSE[p.parish];
  const street = String(p.place ?? "").split(/,\s*/).filter(part => part && part !== "Jersey" && part !== place && !bare(p.title).includes(bare(part)) && !wordsOf(part).every(w => SMALL.test(w) || told.has(w))).join(", ");
  const style = box ? `--x:${box[0] + box[2] / 2 + 6};--y:${box[1] + box[3] / 2 + 6};--bw:${box[2] + 40};--bh:${box[3] + 40}` : "";
  return `<div class="where${p.region === "jersey" ? "" : " away"}"${style && ` style="${style}"`}>${p.region === "jersey" ? isla({on: [p.parish]}) : ""}<div><p class="parish flush" style="${fitLine(place, true)}">${esc(place)}</p>${street && `<p class="street">${esc(street)}</p>`}</div></div>`;
}

// ---------- the page of a listing ----------
const EMAIL = "francopropertiesjersey@gmail.com", mailAbout = p => `mailto:${EMAIL}?subject=${esc(encodeURIComponent(`${p.title} (${p.id})`))}`;
const LOAN = {deposit: 25, rate: 4.6, years: 25}; // what the calculator starts from: an example
const monthly = (price, {deposit, rate, years} = LOAN) => `About ${money(Math.round(pmt(price * (1 - deposit / 100), rate / 100, years) / 10) * 10, "GBP")} a month`;
const OWNER = 'Do you have a property of your own to sell or let? <a href="/valuations">Ask for a free valuation</a>';
// The home itself, small, where it is asked for: nobody has to remember which one it was.
const thisHome = p => `<div class="this-home"><div class="ph${isSold(p) ? " ink" : ""}">${foto(coverOf(p), "half", {alt: ""})}</div><div><p class="title">${titled(p.title)}</p><p>${esc(plainLine(p))}</p><p class="price num">${withStatus(p)}</p></div></div>`;
function detailHtml({PUB, TEAM, site, categories}, p) {
  const shareUrl = `${site}/p/${p.id}`, photos = photosOf(p), at = coverIndex(p), view = photoView(p, at), name = nameFit(p.title);
  const agent = agentFor(p, TEAM), status = statusOf(p), count = (n, word) => n && `${n} ${word}${n === 1 ? "" : "s"}`, trade = isTrade(p), thing = !trade ? "home" : p.operation === "rent" ? "property" : "business";
  // A loan for a business or for a house abroad has other terms.
  const canCalc = !isSold(p) && p.region === "jersey" && p.operation === "sale" && !trade && p.salePrice != null;
  // First-time buyer schemes concern purchases only.
  const restriction = p.restriction === "first_time_buyer" && p.operation !== "sale" ? null : RESTRICTION[p.restriction];
  // VIS-03 (§5.9): the real count of people interested, which the server sends only from 2. A sold house takes no viewings.
  const interest = isSold(p) ? null : p.interest;
  const tabs = [["photo", "Photos"], ...(p.tourUrl ? [["tour", "3D tour"]] : []),
    ...(p.videoUrl ? [["video", "Video"]] : []), ...(p.aerial ? [["aerial", "Aerial"]] : [])];

  // Each fact has one place. The first ones asked for go beside the text; what the text already tells is not listed again; and
  // when there is little left, it joins them and there is no list of details.
  const size = floorArea(p), floors = floorsOf(p), key = p.specs.filter(s => KEY_FACTS.test(s.label) && !isYes(s)), tenure = TENURE[p.tenureType] || p.tenure, told = toldIn(p);
  const highlight = p.specs.find(s => /^highlight$/i.test(s.group || ""));
  const left = p.specs.filter(s => s !== highlight && !key.includes(s) && !floors.includes(s) && s.value !== size?.text && !(s.label === "Tenure" && s.value === tenure) && !told(s)), few = left.length < 4;
  const listingFacts = [["Floor area", size?.text], ...key.map(s => [s.label, s.value]), ...(few ? left.filter(s => !isYes(s)).map(s => [s.label, s.value]) : []),
    ["Exact address", p.exactAddress], ["Tenure", tenure]].filter(([, v]) => v).map(([k, v]) => [k, esc(v)]).concat(whoFacts(p), dutyFact(p));
  // A short list says where and what as well, for the screens where the name and the island have gone by.
  if (listingFacts.length < 5) listingFacts.unshift(["Location", esc(placeOf(p)), "beside"], ...(p.type ? [["Type", esc(kind({...p, beds: 0})), "beside"]] : []));
  const groups = few ? [] : Object.entries(left.reduce((a, s) => ((a[s.group || "Details"] ||= []).push(s), a), {}));
  const rooms = [count(p.beds, "bedroom"), count(p.baths, "bathroom")].filter(Boolean);

  // The text: a row of photos before it, one after each of its chapters, and the rest of the rows at the end.
  const text = chapters(p), points = p.summary.map(l => l.replace(/^[-•]\s*/, "")).filter(l => l.toLowerCase() !== p.title.toLowerCase())
    .map(l => l === l.toUpperCase() && /\p{L}{4}/u.test(l) ? l.charAt(0) + l.slice(1).toLowerCase() : l); // nobody is shouted at
  // Its heading is this home's and no other's: the first line of its summary, when it reads as one; if not, what it is and where.
  const own = text[0].title || (points[0]?.length <= 90 && /^[^:]+( [^:]+){3}$/.test(points[0]) && !ends(points[0]) ? points.shift() : "");
  // Its own words open the page too, in our voice, where they fit; there, those over the text are only read aloud. The hyphen as a
  // reference: nb() would change it for one the letter of the voice does not have.
  const said = own.length > 80 ? "" : esc(nb(own)).replace(/[\p{L}\d]+(?:[-\u2011][\p{L}\d]+)+/gu, word => `<span class="whole">${word.replace(/[-\u2011]/g, "&#45;")}</span>`);
  // What it is and where: under the name or, when its own words are there, only by the booking.
  const place = said ? (status ? kind({...p, beds: 0}) : state(p)).replace(/^./, c => c.toUpperCase()) : plainLine(p); // its status is said by the price
  const besideIt = saidBeside([["Floor area", `${size?.text ?? ""} ${floors.length || ""} floors`], ...key.map(s => [s.label, s.value])], p.description);
  if (few) points.push(...left.filter(isYes).map(s => s.label));
  const others = photos.filter((_, i) => i !== at), edge = edgePhoto(photos, others), inRows = others.filter(f => f !== edge), rows = photoRows(inRows.slice(0, 12), !edge);
  const noText = text.length === 1 && !text[0].lines.length;
  const about = `<h2 class="heading${said && " told"}">${said || esc(own || [kind(p), area(p)].filter(Boolean).join(" in "))}</h2>`;
  const body = text.map((c, i) => `<div class="chapter">${!i && noText ? about + (points.length ? `<ul class="ways">${points.map(l => `<li>${unbroken(esc(l))}</li>`).join("")}</ul>` : "<p>Call us and we will tell you all about it.</p>")
    : `<div class="prose">${i ? `<h3 class="title">${esc(c.title)}</h3>` : about}${linesHtml(c.lines, !i)}${i ? "" : bullets(points.filter(l => !besideIt(l)), " points")}</div>`}</div>
    ${rowsHtml(p, i < text.length - 1 ? rows.slice(i + 1, i + 2) : rows.slice(i + 1), i < text.length - 1)}`).join("\n");

  // The others of its kind, the nearest in price first. Whoever wants to rent is not shown homes for sale: with no other, it is said.
  const near = comparables(p, PUB), rent = p.operation === "rent", far = x => amount(x) == null || amount(p) == null || x.currency !== p.currency ? Infinity : Math.abs(Math.log(amount(x) / amount(p)));
  const similar = PUB.filter(x => x.id !== p.id && !isSold(x) && isTrade(x) === trade && (x.operation === "rent") === rent && (x.region === "jersey") === (p.region === "jersey")).sort((a, b) => !!statusOf(a) - !!statusOf(b) || far(a) - far(b) || 0).slice(0, 3);
  const similarTitle = similar.every(x => near.includes(x) && far(x) <= Math.log(1.25)) ? `Around ${priceText(p)} in ${REGIONS[p.region]}` : `Other ${!trade ? "homes" : rent ? "commercial property" : "businesses"} ${rent ? "to rent" : "for sale"}`;
  const asked = p.region !== "jersey" ? "international" : isPremises(p) ? "premises" : trade ? "business" : p.operation;
  const only = similar.length || isSold(p) ? "" : `<section class="only-one sea"><p class="voice">Tell us what you are hoping to find.</p>
    <div><p class="lead">This is our only ${p.region === "jersey" ? `${trade && rent ? "commercial property" : thing} ${rent ? "to rent" : "for sale"}` : "property outside Jersey"} today. ${asked === "international" ? "Call us" : "Register your search"} and we will look for another.</p>${askUs(asked, "btn")}
      <p class="owner">${OWNER}</p></div></section>`;

  const book = canBook(p), goTo = book ? "detail-book" : "detail-ask", ask = book ? "Book a viewing" : "Ask about it", go = (cls, words = ask) => `<a class="btn${cls}" href="#${goTo}" data-scroll="${goTo}">${words}</a>`;
  return `<article class="detail"><section class="opening ${name.cls}${isUpright(p) ? " upright" : ""}${restriction || interest || p.tags.length ? " full" : ""} sea" style="${[name.style, `--l-s:${name.small ?? Math.ceil(widthOf(p.title) / 9.7)}`, `--h:${(widthOf(place) + .035 * place.length).toFixed(2)}`, `--photo:${shape(photos[at]).toFixed(3)}`].filter(Boolean).join(";")}">
  ${crumbs(listingCrumbs(p, categories))}
  <div class="listing-media">
    ${tabs.length > 1 ? `<div class="media-tabs" role="tablist" aria-label="Media">${tabs.map(([v, t], i) =>
      `<button type="button" role="tab" id="tab-${v}" data-v="${v}" aria-controls="stage" aria-selected="${!i}" tabindex="${i ? -1 : 0}">${t}</button>`).join("")}</div>` : ""}
    <div class="stage" id="stage"${tabs.length > 1 ? ' role="tabpanel" aria-labelledby="tab-photo"' : ""}>${view.stage}</div>
    ${view.bar}
  </div>
  <div class="summary"><h1>${name.html.replace(/\u00a0[-\u2013](?= <br>)/, '<span class="sr">$&</span>')}</h1>
    <div class="summary-data"><div class="tell"><p class="place">${esc(place)}</p>
      <p class="price num">${withStatus(p)}</p>
      ${rooms.length || size?.short ? `<p class="keys">${esc([...rooms, size?.short].filter(Boolean).join(", "))}</p>` : ""}
      ${said && `<p class="voice said" style="--v:${Math.ceil(own.length / 34)}">${said}</p>`}
      ${restriction ? `<p class="restrict"><b>${esc(restriction)}</b></p>` : ""}
      ${p.tags.length ? `<p class="tags">${esc(p.tags.join(", "))}</p>` : ""}
      ${interest ? `<p class="interest"><b>${interest} people interested</b> <span class="hint">With a viewing to come, or who viewed in the last 30 days and wanted to go ahead or know more</span></p>` : ""}
      <div class="btns">${go("", isSold(p) ? "Find something like it" : book ? ask : `Ask about this ${thing}`)}
        ${p.tourUrl ? `<button class="btn ghost" type="button" data-go="tour">${icono("tour")}Open the 3D tour</button>` : ""}</div></div>
      ${whereHtml(p, said ? own : "")}</div></div>
  </section>
  <div class="split listing land">${rowsHtml(p, rows.slice(0, 1), true)}<div class="side sea"><div class="stay">
    <div class="first"><p class="price num">${withStatus(p)}</p>${rooms.length ? `<p>${rooms.join(", ")}</p>` : ""}</div>
    ${factsHtml(listingFacts)}
    <div class="who">${agent ? `<div class="agent-mini">${portrait(agent, true)}<p><b>${esc(agent.name)}</b><br>${esc(agent.role)}</p></div>` : ""}
      <p class="reach-us">${telLink(agent?.office || OFFICE, "Call ")}<a href="${mailAbout(p)}">Email us about this ${thing}</a></p>
      ${rent && !trade && !isSold(p) && !/furnish|\bpets?\b|available from/i.test([...p.specs.map(s => s.label), ...p.summary, ...p.description].join(" ")) ? `<p class="hint">Ask us about furniture, pets and the move-in date.</p>` : ""}</div>
    ${isSold(p) ? "" : `<div class="again">${go("")}${book ? '<p class="hint" data-next-free></p>' : ""}</div>`}
    <p class="paper">Hampton Estates, 42 Bath Street, St&nbsp;Helier. ${EMAIL}</p>
  </div></div>
  <div class="body">${body}
    ${moreHtml(p, inRows.slice(12))}
    <div class="after">${others.length ? `<button class="btn ghost" type="button" data-all>${icono("photos")}View all ${photos.length} photos</button>` : ""}
      <div class="share"><button class="linkbtn" type="button" data-share>${icono("share")}Share</button>
        <a class="link" href="https://wa.me/?text=${esc(encodeURIComponent(`${p.title} ${shareUrl}`))}" target="_blank" rel="noopener">${icono("whatsapp")}Share on WhatsApp</a>
        <p class="hint" id="share-status" role="status" aria-live="polite"></p></div></div>
    ${canCalc ? `<div class="chapter"><details class="fold" id="mortgage"><summary><h2>Mortgage calculator</h2><span class="answer"><b class="num" id="r-fold">${monthly(p.salePrice)}</b>
        <span class="hint" id="r-with">With a ${LOAN.deposit}% deposit over ${LOAN.years} years, at ${LOAN.rate}% as an example</span></span>${icono("down")}</summary>
      <div class="calc" id="calc"><div class="calc-fields">
          <label class="field"><span>Purchase price</span><input id="c-price" type="text" inputmode="decimal" maxlength="14" autocomplete="off" value="${esc(money(p.salePrice, p.currency || "GBP"))}"></label>
          <div class="field"><div class="lbl"><label for="c-dep">Deposit</label><output id="o-dep" for="c-dep" class="num"></output></div><input id="c-dep" type="range" min="5" max="60" value="${LOAN.deposit}"></div>
          <div class="field"><div class="lbl"><label for="c-rate">Interest rate</label><span class="fine num"><button type="button" data-rate="-0.05" aria-label="Lower the rate by 0.05">−</button><input id="c-rate-n" type="text" inputmode="decimal" maxlength="5" autocomplete="off" aria-label="Interest rate, per cent" value="${LOAN.rate.toFixed(2)}"><span aria-hidden="true">%</span><button type="button" data-rate="0.05" aria-label="Raise the rate by 0.05">+</button></span></div><input id="c-rate" type="range" min="1" max="9" step="0.1" value="${LOAN.rate}"></div>
          <div class="field"><div class="lbl"><label for="c-term">Term</label><output id="o-term" for="c-term" class="num"></output></div><input id="c-term" type="range" min="5" max="35" value="${LOAN.years}"></div></div>
        <div class="calc-result"><p>Estimated monthly repayment</p><p class="big num" id="r-month"></p><p class="sr" id="r-say" role="status"></p>
          ${factsHtml([["Loan", "r-loan"], ["Total interest", "r-int"], ["Total repaid", "r-tot"], ...(hasDuty(p) ? [["Stamp duty, main home", "r-duty"], ["Deposit and stamp duty", "r-start"]] : [])].map(([k, id]) => [k, `<span class="num" id="${id}"></span>`]))}
          <p class="hint">An estimate for a repayment mortgage. It leaves out ${hasDuty(p) ? "fixed charges, any duty on the mortgage" : "stamp duty"} and lender fees. The interest rate is only an example: your lender will quote its own.</p></div>
      </div></details></div>` : ""}</div></div>
  ${edge ? `<div class="edge">${photoLink(p, edge, "100vw")}</div>` : ""}
  ${highlight ? `<section class="only-here sea"><p class="voice">${esc(highlight.value)}</p><div class="ph">${foto(photos.at(-1), "wide")}</div></section>` : ""}
  ${floors.length ? `<section class="details land" aria-labelledby="size-h"><h2 class="heading" id="size-h">Floor by floor</h2>
    <dl class="floors">${[...floors].reverse().map(s => `<div style="--n:${(figureIn(s.value, /(\d[\d,.]*) ?sq ?ft/i) / Math.max(...floors.map(f => figureIn(f.value, /(\d[\d,.]*) ?sq ?ft/i)))).toFixed(3)}"><dt>${esc(s.label)}</dt><dd class="num">${esc(s.value.replace(/\d[\d,.]*(?= ?m²)/g, n => Math.round(n.replace(/,/g, "")).toLocaleString("en-GB")))}</dd></div>`).join("")}<div class="sum"><dt>Total</dt><dd class="num">${esc(size.text)}</dd></div></dl></section>` : ""}
  ${groups.length ? `<section class="details land" aria-labelledby="det-h"><h2 class="heading" id="det-h">Property details</h2>
    <div class="specs${groups.length > 1 ? " groups" : left.length < 6 ? " few" : ""}">${groups.map(([g, list]) => `<div>${groups.length > 1 ? `<h3>${esc(g)}</h3>` : ""}${
      factsHtml(list.filter(s => !isYes(s)).map(s => [s.label, esc(s.value)]))}${bullets(list.filter(isYes).map(s => s.label))}</div>`).join("")}</div></section>` : ""}
  ${p.floorplans.length ? `<section class="details land" aria-labelledby="plans-h"><h2 class="heading" id="plans-h">Floor plans</h2>
    <div class="plans">${p.floorplans.map(f => `<a href="${esc(f.src)}" target="_blank" rel="noopener">${foto(f, "half")}</a>`).join("")}</div></section>` : ""}
  ${isSold(p) ? "" : `<div class="mbar sea"><span class="say"><span class="price num${amount(p) == null ? " unpriced" : ""}">${withStatus(p)}</span><span class="hint">${book ? "Viewings Mon&nbsp;to&nbsp;Sat" : "By phone or&nbsp;email"}</span></span>${go("")}</div>`}
  ${book ? `<section class="split viewing land" id="detail-book" tabindex="-1" aria-labelledby="detail-book-h"><div class="side sea"><div class="stay">${thisHome(p)}
    <p><span class="if-open">Call </span><a class="phone-lg num" href="tel:+441534727582">${OFFICE}</a></p>
    ${rent && p.housingCategory === "qualified" && p.region === "jersey" && !trade ? `<p class="hint before">This home is Qualified. Check that <a href="${RULES}#categories">your status lets you rent it</a> before you book.</p>` : ""}${
      homeForSale(p) ? `<p class="hint before">Not living in Jersey yet? Check <a href="${RULES}#who-can-buy">who can buy</a> before you book.</p>` : ""}</div></div>
    <div class="body"><h2 class="viewing-title" id="detail-book-h"><span class="if-open">Book a viewing</span><span class="if-shut">Call us to see this ${thing}</span></h2>
    <p class="if-open before">${/offer/i.test(status) ? `<span class="phrase">This ${thing} is under offer, but you can still ask to see it.</span> ` : ""}<span class="phrase">Pick a day and a time.</span> <span class="phrase">We will contact you to confirm it.</span></p>
    <div id="detail-slot">${bookByPhone}</div></div></section>`
  : `<section class="split viewing land" id="detail-ask" tabindex="-1" aria-labelledby="detail-ask-h"><div class="side sea"><div class="stay">${thisHome(p)}</div></div>
    <div class="body">${isSold(p)
      ? `<h2 class="viewing-title" id="detail-ask-h">Looking for something like it?</h2><p>${asked === "international" ? "Call us" : "Register your search"} and we will look for one.</p><p>${askUs(asked, "btn")}</p><p>Do you have a ${thing} like it? <a href="/valuations#${rent ? "let" : "sell"}">Ask for a free valuation</a></p>`
      : `<h2 class="viewing-title" id="detail-ask-h">Ask about this ${thing}</h2><p>We are not taking online bookings for this ${thing}. Call or email us and we will tell you more.</p>`}
    <div class="person">${agent ? `${portrait(agent)}<h3>${esc(agent.name)}</h3><p class="role">${esc(agent.role)}</p>` : `<h3>Hampton Estates</h3>`}
      <div class="phones">${telLink(agent?.office || OFFICE)}<a href="${mailAbout(p)}">${EMAIL}</a></div></div></div></section>`}
  <dialog class="lightbox sea" id="lightbox" aria-label="Photos of ${esc(p.title)}">
    <div class="lb-top"><p><b>${titled(p.title)}</b><span class="num" id="lb-count" aria-live="polite"></span><span class="sr" id="lb-what" aria-live="polite"></span></p>
      <div class="lb-home"><span class="price num">${withStatus(p)}</span>${isSold(p) ? "" : go("")}</div>
      <button type="button" class="linkbtn" data-lb="zoom" hidden>Enlarge</button>${photos.length > 1 ? `<button type="button" class="linkbtn" data-lb="all">All photos</button>` : ""}<button type="button" class="linkbtn" data-lb="close">Close</button></div>
    <div class="lb-stage"><div class="stage-track" tabindex="0" role="region" aria-label="Photo"></div>${photos.length > 1 ? `
      <button type="button" class="lb-nav prev" data-step="-1" aria-label="Previous photo">${icono("left")}</button><button type="button" class="lb-nav next" data-step="1" aria-label="Next photo">${icono("right")}</button>` : ""}</div>
    <div class="lb-all" hidden></div>
  </dialog>
  </article>
  ${otherHomes(similarTitle, similar, s => card(s, similar.length === 2 ? {place: "(max-width: 599px) 75vw, 50vw"} : {}))}${only}
  ${only || isSold(p) ? "" : `<p class="own-home land"><span>Looking for something else? <a href="${registerFor(asked)}">Register your search</a></span> <span>${OWNER}</span></p>`}`;
}

// What the pages say leaves with its words tied (nb), wherever they come from.
const tied = draw => (...args) => nbHtml(draw(...args));
const api = {UI_DIMENSIONS, MAX, FEW_MAX, NO_FILTER, TITLES, short, headline, titlePrice, listingTitle, copySize, HOME_DUTY, dutyBands, dutyRelief, homeDuty, photoNote, inCategory, listingCrumbs, photoAlt, publicProps, publicTeam, agentFor,
  foto, coverOf, portrait, icono, PARISHES, OSM, isla, slug, placeOf, byParish, leadHome, isTrade, THEME, priceText, nameFit, fillsPage, crumbs, ledger, cardLine, statusOf, withStatus, freeFirst, named,
  card, titled, fitLine, homeHtml: tied(homeHtml), kindFilter, opPressed, maxOptions, inOrder, catalogHtml: tied(catalogHtml), notFoundHtml: tied(notFoundHtml), otherHomes: tied(otherHomes), photosOf, coverIndex, stageFrame, photoView, photoRows, sheetHtml, monthly, detailHtml: tied(detailHtml)};
if (typeof module === "object") module.exports = api; else Object.assign(root, api);
})(globalThis, typeof module === "object" ? {...require("./lib.js"), ...require("./measurement-dimensions.js"), ...require("./tour-privacy.js")}
  // The globals of the scripts before this one. A cached older lib.js has no photo allowlist (photos are left out until the
  // matching one loads) and no catalogOp, and the two others may not have loaded.
  : {esc, money, amount, priceLabel, isSold, canBook, comparables, pmt, homePicks, matches, newestFirst, shownOnSite,
    safeMedia, safeHttps, liveSummary, jerseyToday, CATALOG,
    SEARCH_DIMENSIONS: typeof SEARCH_DIMENSIONS === "undefined" ? null : SEARCH_DIMENSIONS,
    nb: typeof nb === "function" ? nb : String, nbHtml: typeof nbHtml === "function" ? nbHtml : String, unbroken: typeof unbroken === "function" ? unbroken : String,
    safeTeamPhoto: typeof safeTeamPhoto === "function" ? safeTeamPhoto : () => null,
    catalogOp: typeof catalogOp === "function" ? catalogOp : p => p.use === "commercial" ? "business" : p.operation,
    listingVideoUrl: typeof listingVideoUrl === "function" ? listingVideoUrl : () => null});
