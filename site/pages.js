// The public pages' markup, with no DOM: the browser loads it as a classic script after lib.js and the server through
// server/seo.js. One source, so the page the server sends is the one the browser would draw and it can keep it.
(function (root, L) {
const {esc, money, amount, priceLabel, isSold, canBook, comparables, homePicks, matches, newestFirst, buttonPhoto, shownOnSite,
  safeMedia, safeHttps, embedUrl, liveSummary, jerseyToday, CATALOG} = L;
// Compatibility for a failed measurement resource, including when a cached older lib.js is used.
// The catalogue values below must match the canonical module; the parity test protects updates.
const UI_DIMENSIONS = L.SEARCH_DIMENSIONS || {
  version: 1, operations: CATALOG.op, regions: CATALOG.region, bedrooms: CATALOG.beds,
  operationLabels: {sale:"For sale", rent:"To let", business:"Businesses"},
  regionLabels: {jersey:"Jersey", uk:"UK", international:"International"},
  max: {sale:[400000,600000,900000,1500000], rent:[1500,2500,3500], business:[100000,250000,500000]},
};
const REGIONS = {all: "All", ...Object.fromEntries(UI_DIMENSIONS.regions.map(k => [k, UI_DIMENSIONS.regionLabels[k]]))};
const OPS = {all: "All", ...Object.fromEntries(UI_DIMENSIONS.operations.map(k => [k, UI_DIMENSIONS.operationLabels[k]]))};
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
const headline = p => [`${kind(p)} ${state(p)}`, area(p) && `in ${area(p)}`].filter(Boolean).join(" ") + (p.region === "jersey" && p.parish ? ", Jersey" : "");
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

// A photo's size, when it is known, and the size of its copy of at most `side` pixels a side.
const sizeOf = f => [f?.width, f?.height].every(n => Number.isInteger(n) && n > 0) ? [f.width, f.height] : null;
const copySize = (size, side) => size.map(n => Math.round(n * Math.min(1, side / Math.max(...size))));
// Stamp duty on a home in Jersey that will be the buyer's main home, 2026: [from this price, % on the part above it]. Land
// transaction tax has the same bands. tests/server/home-duty.test.mjs checks them against the guide's table and the law's totals.
const HOME_DUTY = [[0, 0.5], [50e3, 1.5], [300e3, 2], [500e3, 3], [700e3, 3.5], [1e6, 4.5], [1.5e6, 5.5], [2e6, 7.5], [3e6, 10], [6e6, 11]];
const homeDuty = price => HOME_DUTY.reduce((sum, [from, rate], i) =>
  sum + Math.max(0, Math.min(price, HOME_DUTY[i + 1]?.[0] ?? Infinity) - from) * rate / 100, 0);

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
const publicTours = raw => (Array.isArray(raw) ? raw : []).filter(x => x && typeof x.title === "string" && embedUrl(x.url))
  .map(x => ({title: x.title, url: embedUrl(x.url), caption: typeof x.caption === "string" ? x.caption : ""}));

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
// Someone of the team, in the one blue ink. small: beside their name and phone, which say who it is.
const portrait = (t, small = false) => !t.photo ? "" :
  `<div class="ink portrait${small ? " small" : ""}"><img src="${esc(t.photo)}" alt="${small ? "" : esc(t.name)}" width="400" height="500" loading="lazy"></div>`;
// An icon of index.html's sprite: left right down check close plus call mail share whatsapp photos house video tour plan key shop alert.
const icono = name => `<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;

// The parishes and where the name of each goes on the island (its units are index.html's #isle).
const PARISHES = {"Grouville": [845, 460], "St Brelade": [232, 436], "St Clement": [774, 563], "St Helier": [585, 396], "St John": [492, 112], "St Lawrence": [462, 276],
  "St Martin": [868, 271], "St Mary": [338, 130], "St Ouen": [150, 154], "St Peter": [284, 312], "St Saviour": [702, 449], "Trinity": [672, 198]};
const slug = name => name.toLowerCase().replace(/[^a-z]+/g, "-"); // "St Helier" → "st-helier": .p-st-helier, data-p, #isle-st-helier
const OSM = '<p class="osm"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></p>';
// Jersey, with some parishes lit. Two on a page at most: this one and the footer's, whose line gives the map's credit on every
// page; a large one has OSM beside it too.
//   on      the parishes lit: ["St Helier"]. In a .lights, whatever carries data-p="st-helier" lights it as well
//   counts  {"St Helier": 4}: the names of the twelve, and on these, lit, how many homes, linked to their group in /properties
//   pick    the twelve apart, none lit: for choosing one inside .lights
//   office  the ring on 42 Bath Street; a text is written beside it
//   label   what a screen reader says. Without it the island is silent: only where the words beside it say the same
function isla({on = [], counts = null, pick = false, office = false, label = ""} = {}) {
  const use = (name, cls) => `<use class="${cls}p-${slug(name)}" href="#isle-${slug(name)}"/>`, text = (cls, x, y, t) => `<text${cls && ` class="${cls}"`} x="${x}" y="${y}">${t}</text>`;
  const lit = (counts ? Object.keys(counts) : on).filter(name => PARISHES[name]);
  return `<svg class="island${counts ? " named-map" : ""}" viewBox="-6 -6 1012 640" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'} focusable="false">${
    pick ? Object.keys(PARISHES).map(name => use(name, lit.includes(name) ? "on " : "")).join("") : '<use href="#isle"/>'}${
    counts ? Object.entries(PARISHES).filter(([name]) => !lit.includes(name)).map(([name, [x, y]]) => text("", x, y + 11, name)).join("") : ""}${
    pick || !lit.length ? "" : `<g class="lit">${lit.map(name => { const [x, y] = PARISHES[name], low = name === "St Clement"; // too low a parish for two lines
      return !counts ? use(name, "on ") : `<a href="/properties#${slug(name)}" tabindex="-1">${use(name, "on ")}${text("on-text", low ? x - 14 : x, low ? y + 11 : y - 9, name)}${
        text("on-text count", low ? x + 56 : x, low ? y + 16 : y + 25, counts[name])}</a>`; }).join("")}</g>`}${
    office ? `<circle class="ring" cx="621" cy="483" r="9"/>${typeof office === "string" ? text("", 478, 522, esc(office)) : ""}` : ""}</svg>`;
}
// Where a home is, for the line over its name: its parish; abroad, the place its address ends in ("Normandy").
const placeOf = p => area(p) || REGIONS[p.region];
// The homes by parish: that of the home the front page opens with, the others from A to Z, and last those without one and those
// abroad. [{key: "st-helier", name: "St Helier", homes}], each list in the order it came.
const groupOf = p => p.region !== "jersey" ? "Outside Jersey" : p.parish || "Elsewhere in Jersey";
function byParish(list) {
  const first = leadHome(list), rank = name => first && name === groupOf(first) ? 0 : name === "Outside Jersey" ? 3 : name === "Elsewhere in Jersey" ? 2 : 1;
  const names = [...new Set(list.map(groupOf))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return names.map(name => ({key: slug(name), name, homes: list.filter(p => groupOf(p) === name)}));
}
// The home the front page opens with: the first star of the panel still on the market or, without stars, the newest.
const leadHome = PUB => { const free = PUB.filter(p => !isSold(p));
  return free.filter(p => p.featured).sort((a, b) => a.featured - b.featured)[0] || free[0] || PUB[0]; };
// The page of a business or a lodging house goes in the darker blue: "trade" on the body and the colour of the phone's own bar.
const isTrade = p => L.catalogOp(p) === "business" || p.operation === "business" || /lodging house/i.test(p.type || "");
const THEME = {sea: "#2b6ca3", trade: "#1b4a76"};

// A price in words for the pages. Not in titles or descriptions: titlePrice leaves it out there.
const priceText = p => amount(p) == null ? "Ask us for the price" : priceLabel(p);

// How large a listing's name can be set: numbers worked out from its letters, nothing measured in the browser, so the server and
// the page write the same. A container takes cls and style; its <h1>, html and no attributes. From 45 letters it is an ordinary
// heading that wraps. wide, narrow: the width of the longest line in em, on a wide screen and on a phone; lines, on a wide screen.
// The advance of each letter of land.woff2 at weight 430, rounded up; one that is not here counts as an "m".
const WIDTHS = [[.24, " .,:;'’|iIjl!íì·"], [.37, "frt()-/·*°"], [.46, "Jszçx"], [.52, "acekvy?LFéèêëàâäáã"], [.57, "bdghnopquEZT£ñòóôöùúûü$05"],
  [.63, "PRUSXYBK&34689"], [.69, "AHNCDVOÀÂÉÈG"], [.74, "wQÔÖ"], [.92, "mMW"]];
const widthOf = t => [...t].reduce((sum, c) => sum + (WIDTHS.find(([, set]) => set.includes(c))?.[0] ?? .92) - .035, 0); // .035: its letter-spacing
// The narrowest way to set some words in at most `lines` lines: the width of its longest line.
const narrowest = (words, lines) => lines === 1 || words.length === 1 ? widthOf(words.join(" "))
  : Math.min(...words.map((_, i) => i ? Math.max(widthOf(words.slice(0, i).join(" ")), narrowest(words.slice(i), lines - 1)) : widthOf(words.join(" "))));
function nameFit(title) {
  const name = String(title).trim(), words = name.split(/\s+/), up = n => Math.ceil(n * 10) / 10;
  if (name.length >= 45) return {html: esc(name), cls: "named long", style: "", wide: null, narrow: null, lines: 2, long: true};
  // One line if it fits; if not, two. The break goes where staff wrote " - " or a comma; failing that, where the longer half is
  // shortest, never leaving a number alone at the end of a line ("St Clements / 3 Bedroom House").
  let cut = null;
  if (widthOf(name) > 11.6) {
    cut = name.match(/^(.{4,}?(?: -|,)) (.+)$/)?.slice(1);
    if (!cut) for (let i = 1, min = Infinity; i < words.length; i++) {
      const pair = [words.slice(0, i).join(" "), words.slice(i).join(" ")], longer = Math.max(...pair.map(widthOf));
      if (longer < min && !/\d$/.test(pair[0])) { min = longer; cut = pair; }
    }
  }
  // More lines, smaller letters: the name never fills the screen.
  const wide = up(cut ? Math.max(...cut.map(widthOf), 11.6) : Math.max(widthOf(name), 6.6));
  let narrow;
  if (cut) {
    const [a, b] = cut.map(part => part.split(" "));
    narrow = Math.max(Math.min(Math.max(narrowest(a, 2), narrowest(b, 1)), Math.max(narrowest(a, 1), narrowest(b, 2))), 6.4);
  } else for (let n = 1; n <= 3; n++) { const w = narrowest(words, n); narrow = Math.max(w, [4.4, 5.4, 6.4][n - 1]); if (w <= 6.4) break; }
  narrow = up(narrow);
  const lines = cut ? 2 : 1;
  return {html: (cut || [name]).map(esc).join(" <br>"), cls: "named", style: `--w:${wide};--w-s:${narrow};--l:${lines}`, wide, narrow, lines, long: false};
}

// The way back, on one line whatever the name. rows: [name, path], the last one this page. The same as in its BreadcrumbList.
const crumbs = rows => `<nav class="wrap crumbs" aria-label="Breadcrumb"><ol>${rows.map(([name, path], i) =>
  i < rows.length - 1 ? `<li><a href="${esc(path)}">${esc(name)}</a></li>` : `<li aria-current="page">${esc(name)}</li>`).join("")}</ol></nav>`;
// 07797 718199 → tel:+447797718199
const telLink = (n, label = "") => `<a href="tel:+44${esc(String(n).replace(/\D/g, "").replace(/^(44|0)/, ""))}">${label}${esc(n)}</a>`;
const OFFICE = "01534 727582";
// In place of the booking form until the browser draws it, and for whoever has no JavaScript.
const bookByPhone = `<p>Call ${telLink(OFFICE)} to book a viewing, Monday to Saturday.</p>`;
const agentFor = (p, TEAM) => TEAM[(amount(p) ?? 0) > 1e6 ? 0 : 1] || TEAM[0] || null;

const facts = p => [priceText(p), p.beds && `${p.beds} bedroom${p.beds === 1 ? "" : "s"}`,
  p.baths && `${p.baths} bathroom${p.baths === 1 ? "" : "s"}`, !/bed/i.test(p.type || "") && p.type].filter(Boolean);
// REG-15: «Save this search» is offered only while /api/config says so.
const savedSearchLink = on => on ? '<a class="btn ghost" href="/alerts">Email me new homes</a>' : "";
// A ruled list of links, each with a line that says what is behind it: [path, title, text].
const ledger = rows => `<ul class="ledger">${rows.map(([href, title, text]) => `<li><a href="${href}"><h3>${title}</h3><p>${text}</p></a></li>`).join("")}</ul>`;
// The line under a home's name: the first of its summary, unless there is none, it shouts or it only repeats the name.
const cardLine = p => { const line = (p.summary[0] || "").replace(/^[-•]\s*/, "").trim();
  return line && line !== line.toUpperCase() && line.toLowerCase() !== p.title.toLowerCase() ? line : headline(p); };
// "Under offer", "Sold", "Let agreed": said beside the price. "For sale" and "To let" go without saying.
const statusOf = p => { const s = String(p.status ?? "").trim(); return isSold(p) || /offer/i.test(s) ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : ""; };
// A home in a list: one link, its exact name in the h3, nothing to press inside. place: as in foto. parish: with the parish over
// the name, where the list is not already by parish. note: a few words after the price ("9% less").
function card(p, {place = "half", parish = false, note = "", first = false} = {}) {
  const f = coverOf(p), size = sizeOf(f), status = statusOf(p);
  return `<a class="card" href="/p/${p.id}"><div class="ph${size && size[1] > size[0] ? " tall" : ""}${isSold(p) ? " ink" : ""}">${foto(f, place, {alt: p.title, first})}</div>
    ${parish ? `<p class="parish">${esc(placeOf(p))}</p>` : ""}<h3>${esc(p.title)}</h3><p class="meta">${esc(cardLine(p))}</p>
    <p class="price num">${esc(priceText(p))}${status && ` <span class="status">${esc(status)}</span>`}${note && ` <span class="compare">${esc(note)}</span>`}</p></a>`;
}
const gridHtml = (list, empty = "") => `<div class="grid${list.length <= 4 && list.length % 2 === 0 ? " balanced" : ""}" id="grid">${list.map(p => card(p)).join("") || empty}</div>`;

// ---------- filters ----------
const NO_FILTER = {region: "all", op: "all", beds: 0, max: 0};
// The choices of one filter that have something to show today, and the one already chosen. A maximum price depends on the operation.
const offered = (PUB, filter, key, values) => values.filter(v => v === NO_FILTER[key] || v === filter[key]
  || PUB.some(p => matches(p, {...NO_FILTER, ...(key === "max" && {op: filter.op}), [key]: v})));
const labels = (PUB, filter, key, names) => offered(PUB, filter, key, Object.keys(names)).map(k => [k, names[k]]);
const bedOptions = (PUB, filter) => offered(PUB, filter, "beds", [0, ...UI_DIMENSIONS.bedrooms])
  .map(n => `<option value="${n}"${n === filter.beds ? " selected" : ""}>${n ? n + "+" : "Any"}</option>`).join("");
const maxOptions = (PUB, filter, none = "Choose Rent, Buy or Commercial") => `<option value="0">${MAX[filter.op] ? "No limit" : none}</option>` +
  offered(PUB, filter, "max", MAX[filter.op] || []).map(n => `<option value="${n}" ${n === filter.max ? "selected" : ""}>${short(n, filter.op)}</option>`).join("");

// ---------- home ----------
// ponytail: with only a few listings the home is a showcase and /properties has no filters; they come back at FEW_MAX + 1.
const FEW_MAX = 5, few = PUB => PUB.length <= FEW_MAX;
// The hero is always the property carousel: starred ones first (panel order), then the rest.
// ponytail: capped at 10 slides; page them if Hampton ever wants every listing in the hero.
const heroSlides = PUB => few(PUB) ? PUB : [...PUB.filter(p => p.featured).sort((a, b) => a.featured - b.featured), ...PUB.filter(p => !p.featured)].slice(0, 10);
function homeHtml({PUB, TEAM, TOURS, savedSearches, filter}) {
  // The first star in the panel (featured_rank) gets the Featured block; the hero carousel shows every published listing.
  const spots = few(PUB) ? [] : PUB.filter(p => p.featured).sort((a, b) => a.featured - b.featured).slice(0, 1);
  const featChips = p => [p.tourUrl && "3D tour", p.aerial && "Aerial view", p.floorplans.length && "Floor plans",
    p.operation === "sale" && p.salePrice != null && "Mortgage calculator"].filter(Boolean);
  const slides = heroSlides(PUB), picks = homePicks(PUB, 6); // 6 fills two rows of three and three of two
  const bios = ["Founded Hampton Estates in 1982 and has guided generations of Jersey families through buying, selling and letting. Advice and valuations are always free.",
                "Handles day-to-day sales and lettings, from first viewing to completion. Your first call for viewings, offers and rental enquiries."];
  const sel = (key, names) => `<select id="q-${key}" name="${key}">${labels(PUB, filter, key, names).map(([k, v]) => `<option value="${k}" ${k === filter[key] ? "selected" : ""}>${v}</option>`).join("")}</select>`;
  return `<section class="intro"><div class="wrap">
    <h1>Family-run estate agents in Jersey since 1982</h1>
    <div><p>We sell and let homes, and sell businesses, across Jersey, Channel Islands, from 42 Bath Street, St Helier. Valuations are free.</p>
      <div class="cta"><a class="btn" href="/valuations">Book a free valuation</a><a class="btn ghost" href="/properties">View properties</a></div></div>
  </div></section>
  ${slides.length ? `<section class="hero${slides.length > 1 ? " hero-with-nav" : ""}" aria-roledescription="carousel" aria-label="Featured properties">
    <div class="hero-track" tabindex="0" aria-label="Property gallery">
      ${slides.map((p, i) => `<div class="slide" role="group" aria-roledescription="slide" aria-label="${i + 1} of ${slides.length}" data-id="${esc(p.id)}">
        ${foto(coverOf(p), "wide", {alt: "", first: !i})}
        <div class="wrap"><div class="place">${esc(p.place)}</div><h2>${esc(p.title)}</h2>
          <div class="meta num">${facts(p).map(f => `<span>${esc(f)}</span>`).join("")}</div>
          <div class="cta"><a class="btn light" href="/p/${esc(p.id)}">See ${esc(p.title)}</a>
            ${!canBook(p) ? `<a class="btn ghost" href="/#team" data-scroll="team" data-contact-team>Contact us</a>` : `<button class="btn ghost" type="button" data-book="${esc(p.id)}">Book a viewing</button>`}</div></div>
      </div>`).join("")}</div>
      ${slides.length > 1 ? `<div class="hero-nav"><button type="button" class="hero-arrow" data-dir="-1" aria-label="Previous property" disabled>‹</button>
        <div class="hero-bars" aria-hidden="true">${slides.map((_, i) => `<span${i ? "" : ' class="is-current"'}></span>`).join("")}</div>
        <span id="hero-count" class="sr" aria-live="polite">1 of ${slides.length}</span>
        <button type="button" class="hero-arrow" data-dir="1" aria-label="Next property">›</button></div>` : ""}
  </section>` : ""}
  ${few(PUB) ? "" : `<section class="quick-band"><div class="wrap">
    <form class="search" id="quick" action="/properties" aria-label="Search properties">
      <label>Location${sel("region", {...REGIONS, all: "Anywhere"})}</label>
      <label>Looking for${sel("op", {...OPS, all: "Any"})}</label>
      <label>Bedrooms<select id="q-beds" name="beds">${bedOptions(PUB, filter)}</select></label>
      <label>Max price<select id="q-max" name="max"></select></label>
      <button class="btn" type="submit">Search</button>
    </form></div></section>`}

  <section class="block" id="portfolio" tabindex="-1"><div class="wrap">
    <div class="head"><div><h2>Latest properties</h2></div>
      <a class="btn ghost" href="/properties">View all properties</a></div>
    ${gridHtml(picks)}
    <div class="reg-cta"><p>Not seeing the right home? Register your search and our team will be in touch.</p>
      <a class="btn ghost" href="/register">Tell us what you're looking for</a>${savedSearchLink(savedSearches)}</div>
  </div></section>

  <section class="block" id="services"><div class="wrap split-head">
    <div><h2>What can we help you with?</h2>
      <p>Selling, letting or buying, you deal with the same family team on Bath Street.</p></div>
    ${ledger([["/sell", "Selling your home", "Start with a free valuation. We hold viewings Monday to Saturday, in person or by live video."],
      ["/landlords", "Letting your property", "Find out what rent to ask, then let us show your property to tenants."],
      ["/sell-a-business", "Selling a business", "We sell restaurants, cafés, lodging houses and commercial premises."],
      ["/valuations", "Free valuations", "Ask what your home, rental or business premises could be worth."]])}
  </div></section>

  ${spots.map(p => `<section class="feature">${foto(coverOf(p), "wide", {alt: p.title})}
    <div class="txt"><div class="place">${esc(p.place)}</div><h2>${esc(p.title)}</h2>
      <div class="meta num">${facts(p).map(f => `<span>${esc(f)}</span>`).join("")}</div>
      <div class="chips">${featChips(p).map(c => `<span>${c}</span>`).join("")}</div>
      <div><a class="btn" href="/p/${p.id}">See ${esc(p.title)}</a></div></div>
  </section>`).join("")}

  <section class="block team" id="team" tabindex="-1"><div class="wrap">
    <h2>A family firm on Bath Street</h2>
    <p class="team-intro">Established in St Helier in 1982. Free local and international valuations. Viewings Monday to Saturday, in person or by live video.</p>
    ${TEAM.length ? `<div class="team-grid">${TEAM.map((t, i) => `<div class="agent">
      ${t.photo ? `<img src="${esc(t.photo)}" alt="${esc(t.name)}" loading="lazy">` : `<div aria-hidden="true"></div>`}
      <div class="info"><div><h3>${esc(t.name)}</h3><div class="role">${esc(t.role)}</div></div>
        <p>${bios[i] || ""}</p>
        <div class="contact num">${t.phone ? telLink(t.phone, "Mobile ") : ""}${t.office ? telLink(t.office, "Office ") : ""}<a href="mailto:francopropertiesjersey@gmail.com">francopropertiesjersey@gmail.com</a></div>
        <div><button class="btn" type="button" data-agent="${i}">Book with ${esc(t.name.split(" ")[0])}</button></div></div></div>`).join("")}</div>`
      : `<p class="team-intro">Team details could not be loaded. Call the office on ${telLink(OFFICE)}.</p>`}
    <p class="team-more"><a class="btn" href="/about">About our family firm</a></p>
  </div></section>

  <section class="block" id="guides"><div class="wrap split-head">
    <div><h2>Jersey property guides</h2>
      <p>Plain answers for buyers, tenants and landlords, with links to the official rules.</p></div>
    ${ledger([["/guides/jersey-housing-qualifications", "What can you rent or buy?", "What each residential status allows in Jersey."],
      ["/guides/buying-property-in-jersey", "Buying property in Jersey", "The steps, the costs and the Royal Court."],
      ["/guides/jersey-landlord-rules", "Landlord rules in 2026", "Licences, notice, deposits and condition reports."]])}
  </div></section>

  <section class="block" id="book" tabindex="-1"><div class="wrap book">
    <div><h2>Book a viewing</h2>
      <p class="hint booking-hint">Pick the property, the agent you want to meet and a slot. Viewings run Monday to Saturday from our Bath Street office, or by live video call if you are buying from abroad.</p>
      <p class="hint booking-hint">Want a valuation instead? <a href="/valuations">Ask for one here</a>.</p>${TOURS.length ? `
      <figure class="tour3d" id="tour3d"><div class="tour3d-stage"></div><figcaption></figcaption>
        ${TOURS.length > 1 ? `<div class="opts" role="group" aria-label="3D tours">${TOURS.map((t, i) => `<label><input type="radio" name="tour3d" value="${i}"${i ? "" : " checked"}><span>${esc(t.title)}</span></label>`).join("")}</div>` : ""}</figure>` : ""}</div>
    <div id="book-slot">${bookByPhone}</div>
  </div></section>`;
}

// ---------- /properties ----------
// The catalogue categories select an operation or the international region. Press again to show all; URLs are shareable.
// Each is a link to its own page, or to this one with the choice made when it has none: the browser filters in place instead.
const OP_BUTTONS = [["rent", "Rent", "Homes to let"], ["sale", "Buy", "Homes for sale"], ["business", "Commercial", "Commercial properties"], ["international", "International", "Properties abroad"]];
const isFiltered = filter => Object.entries(NO_FILTER).some(([k, v]) => filter[k] !== v);
const opPressed = (op, filter) => op === "international" ? filter.region === "international" : op === filter.op;
const countText = list => `${list.length} ${list.length === 1 ? "property" : "properties"}`;
const catalogGrid = list => gridHtml(list, `<div class="empty"><p>No properties here yet.</p>
      <a class="btn ghost" href="/register">Register your search</a></div>`);
function catalogHtml({PUB, savedSearches, filter, categories}) {
  const list = PUB.filter(p => matches(p, filter));
  return `<section class="block catalog" id="catalog"><div class="wrap">
    <h1>Property for sale and to rent in Jersey</h1>
    <p class="catalog-lead">Homes and businesses we are selling or letting now. Viewings run Monday to Saturday, in person or by live video.</p>
    <div class="op-buttons" role="group" aria-label="Property categories">${OP_BUTTONS.map(([op, word, sub]) =>
      `<a href="${esc(categories[op] || `/properties?${op === "international" ? "region" : "op"}=${op}`)}" data-op="${op}"${opPressed(op, filter) ? ' aria-current="true"' : ""}><span class="op-ph" style="background-image:url('${esc(buttonPhoto(PUB, op) || "/og-image.jpg")}')"></span>
        <span class="op-txt"><b>${word}</b><small>${sub}</small></span></a>`).join("")}</div>
    ${!few(PUB) ? `<div class="catalog-filters">
      <div class="tabs" id="tabs-region" role="group" aria-label="Location">${labels(PUB, filter, "region", REGIONS).map(([k, v]) => `<button type="button" data-region="${k}" aria-pressed="${k === filter.region}">${v}</button>`).join("")}</div>
      <label class="field"><span>Bedrooms</span><select id="c-beds">${bedOptions(PUB, filter)}</select></label>
      <label class="field"><span>Max price</span><select id="c-max"${MAX[filter.op] ? "" : " disabled"}>${maxOptions(PUB, filter)}</select></label></div>` : ""}
    <h2>Current properties</h2>
    <p class="count" aria-live="polite"><span id="count" class="num">${countText(list)}</span><button class="linkbtn" type="button" id="show-all"${isFiltered(filter) ? "" : " hidden"}>Show all properties</button></p>
    ${catalogGrid(list)}
    <div class="reg-cta"><p>Not seeing the right home? Register your search and our team will be in touch.</p>
      <a class="btn ghost" href="/register">Tell us what you're looking for</a>${savedSearchLink(savedSearches)}</div>
  </div></section>`;
}

// ---------- a listing ----------
// The same way on as site/404.html and, for whoever came for a home, the newest ones.
const notFoundHtml = (PUB = []) => `<section class="lost sea"><h1>This property is no longer available</h1>
    <div class="split"><div class="side"><p class="lead">It may have been sold or let, or the link may be incomplete. You can carry on from here.</p></div>
    <ul class="body ledger"><li><a href="/properties"><b>Current properties</b><span>Homes and businesses</span></a></li>
      <li><a href="/valuations"><b>Free valuation</b><span>For sellers and landlords</span></a></li>
      <li><a href="/contact"><b>Contact the office</b><span class="num">${OFFICE}</span></a></li></ul></div></section>${otherHomes("Latest properties", homePicks(PUB, 3))}`;
const otherHomes = (title, list, card1 = p => card(p)) => list.length ? `<section class="similar land" aria-labelledby="sim-h"><h2 class="heading" id="sim-h">${esc(title)}</h2>
    <div class="similar-homes">${list.map(card1).join("")}</div></section>` : "";
const photosOf = p => p.photos.length ? p.photos : [coverOf(p)];
const coverIndex = p => Math.max(0, p.photos.findIndex(f => f.src === p.image)); // open on the chosen cover
// Without the photo's caption until every published one is in English (HE-R1196's are in Spanish).
const photoNote = ({photos}, i) => photos.length > 1 ? `<span class="sr">Photo </span>${i + 1} of ${photos.length}` : "";
// The Photos view, open on photo idx, and the bar under it. The page arrives with that photo alone, so nothing competes with it;
// the browser adds the others to the track, each when its turn comes (photoStrip in site/index.html).
function photoView(p, idx) {
  const photos = photosOf(p), step = (d, side, name, icon) =>
    `<button type="button" class="stage-nav ${side}" data-step="${d}" aria-label="${name} photo" aria-disabled="${!photos[idx + d]}">${icono(icon)}</button>`;
  return {stage: `<div class="stage-track" tabindex="0" role="region" aria-label="Property photos"><div class="stage-frame" data-photo="${idx}">${
      foto(photos[idx], isUpright(p) ? "half" : "wide", {first: true})}</div></div>`,
    bar: photos.length < 2 ? "" : `<div class="stage-bar" id="stage-bar">${step(-1, "prev", "Previous", "left")}${step(1, "next", "Next", "right")}<span class="num" id="stage-note" aria-live="polite">${
      photoNote(p, idx)}</span><button type="button" class="linkbtn" data-all>View all<span class="sr"> ${photos.length} photos</span></button></div>`};
}
// Width by height. One not known counts as 4:3, the shape foto() keeps for it.
const shape = f => { const size = sizeOf(f); return size ? size[0] / size[1] : 4 / 3; };
const isUpright = p => photosOf(p).length === 1 && shape(photosOf(p)[0]) < 1; // one photo, and upright: an opening of its own
// Photos in rows of one height, whole and in the panel's order: one, two, three and over again. Upright ones take less, so more
// of them share a row. What is left at the end joins the row before; if that made it too thin, it takes from it until it can stand alone.
function photoRows(photos) {
  const rows = [], sum = row => row.reduce((n, f) => n + shape(f), 0), full = () => [1.2, 2.2, 3.7][(rows.length - 1) % 3];
  for (const f of photos) { if (!rows.length || sum(rows.at(-1)) >= full()) rows.push([]); rows.at(-1).push(f); }
  const last = rows.at(-1), before = rows.at(-2);
  if (before && sum(last) < full()) {
    if (sum(before) + sum(last) <= 4.7) before.push(...rows.pop());
    else while (sum(last) < 1.2) last.unshift(before.pop());
  }
  return rows;
}
// Each photo is a link to its original: the viewer opens it instead, and without JavaScript it still opens. On a phone the
// upright ones pair up, and one without a pair ("alone") takes the width of two.
const rowsHtml = (p, rows) => { const tall = rows.flat().filter(f => shape(f) < 1), alone = tall.length % 2 && tall.at(-1);
  return rows.length ? `<div class="rows">${rows.map(row => `<div class="row">${row.map(f =>
    `<figure${shape(f) < 1 ? ` class="tall${f === alone ? " alone" : ""}"` : ""} style="--r:${shape(f).toFixed(3)}"><a href="${esc(f.src)}" data-photo="${p.photos.indexOf(f)}">${foto(f, row.length > 1 ? "half" : "wide")}</a></figure>`).join("")}</div>`).join("\n")}</div>` : ""; };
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
const bullets = lines => lines.length ? `<ul class="bullets">${lines.map(l => `<li>${esc(l.replace(/^[-•]\s*/, ""))}</li>`).join("")}</ul>` : "";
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
const CATEGORY = {sale: "Homes for sale", rent: "Homes to let", business: "Commercial properties"};
// What each of those pages shows. They all say "in Jersey", so nothing from elsewhere; commercial says "for sale", so
// nothing to let; and a lodging house for sale is there too, whatever its use says.
const inCategory = (p, op) => p.region === "jersey" && (op !== "business" ? L.catalogOp(p) === op
  : p.operation !== "rent" && (L.catalogOp(p) === op || /lodging house/i.test(p.type || "")));
const listingCrumbs = (p, categories) => { const op = L.catalogOp(p);
  return [["Home", "/"], categories[op] && !inCategory(p, op) ? ["Properties", "/properties"] : [CATEGORY[op], categories[op] || `/properties?op=${op}`],
    [p.title, `/p/${p.id}`]]; };
// The stamp duty on a home in Jersey, worked out beside its price. Nothing where the sum would be another: a lease, a lodging
// house or another business, a block of flats, a home only first-time buyers may buy, or a house so large that it is or was a hotel
// (Château La Chaire, 14 bedrooms, is typed as a country house).
const dutyHtml = p => p.region !== "jersey" || p.operation !== "sale" || p.use !== "residential" || isSold(p) || p.salePrice == null || p.currency !== "GBP"
  || !p.beds || p.beds > 9 || p.restriction === "first_time_buyer" || /lease/i.test(p.tenureType || p.tenure || "") || /lodging|guest ?house|hotel|block/i.test(p.type || "") ? "" :
  `<p class="duty">${{freehold: "Stamp duty", flying_freehold: "Stamp duty", share_transfer: "Land transaction tax"}[p.tenureType] || "Stamp duty (land transaction tax if it is a share transfer)"}: <b class="num">${esc(money(homeDuty(p.salePrice), "GBP"))}</b> at 2026 rates, if this will be your main home. Fixed charges, and any duty on a mortgage, are extra. <a href="/guides/buying-property-in-jersey#stamp-duty">How stamp duty works in Jersey</a></p>`;
// What the panel's own fields don't hold and a buyer asks first: these rows of the property details go up beside the text.
const KEY_FACTS = /^(floor area|land area|grounds|reception rooms|units|parking( spaces)?|listing|lease)$/i;
const isYes = s => /^yes$/i.test(s.value.trim());
const factsHtml = (rows, cls = "facts") => rows.length ? `<dl class="${cls}">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl>` : "";
// Where each parish is in the island's drawing (index.html): x, y, width and height, for the opening that shows it close.
const CLOSE = {"Grouville": [725, 371, 202, 244], "St Brelade": [36, 361, 352, 244], "St Clement": [646, 511, 244, 110], "St Helier": [482, 271, 213, 320], "St John": [345, -3, 255, 278], "St Lawrence": [378, 161, 175, 253],
  "St Martin": [759, 160, 214, 250], "St Mary": [221, 53, 215, 195], "St Ouen": [0, 6, 305, 305], "St Peter": [114, 170, 295, 249], "St Saviour": [636, 232, 237, 306], "Trinity": [573, 43, 292, 302]};
function whereHtml(p) {
  if (p.region !== "jersey") return `<div class="where"><p class="parish">${esc(placeOf(p))}</p></div>`;
  const box = isUpright(p) && CLOSE[p.parish], island = isla({on: [p.parish]});
  return `<div class="where">${box ? island.replace(/viewBox="[^"]*"/, `viewBox="${box[0] - 20} ${box[1] - 20} ${box[2] + 40} ${box[3] + 40}"`) : island}<p class="parish">${esc(placeOf(p))}</p></div>`;
}
const EMAIL = "francopropertiesjersey@gmail.com";
function detailHtml({PUB, TEAM, site, categories}, p) {
  const shareUrl = `${site}/p/${p.id}`, photos = photosOf(p), at = coverIndex(p), view = photoView(p, at), name = nameFit(p.title);
  const agent = agentFor(p, TEAM), status = statusOf(p), count = (n, word) => n && `${n} ${word}${n === 1 ? "" : "s"}`;
  const canCalc = p.operation === "sale" && p.salePrice != null;
  // First-time buyer schemes concern purchases only.
  const restriction = p.restriction === "first_time_buyer" && p.operation !== "sale" ? null : RESTRICTION[p.restriction];
  // VIS-03 (§5.9): the real count of people interested, which the server sends only from 2. A sold house takes no viewings.
  const interest = isSold(p) ? null : p.interest;
  const tabs = [["photo", "Photos"], ...(p.tourUrl ? [["tour", "3D tour"]] : []),
    ...(p.videoUrl ? [["video", "Video"]] : []), ...(p.aerial ? [["aerial", "Aerial"]] : [])];

  // Beside the text. A row of the property details already said here is not said again below.
  const key = p.specs.filter(s => KEY_FACTS.test(s.label) && !isYes(s)), tenure = TENURE[p.tenureType] || p.tenure, housing = housingLabel(p);
  const listingFacts = [["Price", priceText(p)], ["Location", p.place === "Jersey" ? p.parish : p.place], ["Exact address", p.exactAddress], ["Type", p.type],
    ...(key.length ? key.map(s => [s.label, s.value]) : [["Bedrooms", p.beds], ["Bathrooms", p.baths]]), ["Tenure", tenure]].filter(([, v]) => v).map(([k, v]) => [k, esc(v)]);
  if (housing) listingFacts.push(["Housing", `${esc(housing)}. <a href="/guides/jersey-housing-qualifications">What it means</a>`]);
  const highlight = p.specs.find(s => /^highlight$/i.test(s.group || ""));
  const groups = Object.entries(p.specs.filter(s => s !== highlight && !key.includes(s) && !(s.label === "Tenure" && s.value === tenure))
    .reduce((a, s) => ((a[s.group || "Details"] ||= []).push(s), a), {}));

  // The text: its chapters, each with a row of photos after it, and the rest of the rows at the end.
  const text = chapters(p), points = p.summary.map(l => l.replace(/^[-•]\s*/, "")).filter(l => l.toLowerCase() !== p.title.toLowerCase())
    .map(l => l === l.toUpperCase() && /\p{L}{4}/u.test(l) ? l.charAt(0) + l.slice(1).toLowerCase() : l); // nobody is shouted at
  const heading = text[0].title || (text.length > 1 && points[0]?.length <= 90 ? points.shift() : "About this property");
  const others = photos.filter((_, i) => i !== at), rows = photoRows(others.slice(0, 12));
  const noText = text.length === 1 && !text[0].lines.length;
  const about = `<h2 class="heading">${esc(heading)}</h2>`;
  const body = text.map((c, i) => `<div class="chapter">${!i && noText ? about + (points.length ? `<ul class="ways">${points.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : "<p>Full particulars available from our office.</p>")
    : `<div class="prose">${i ? `<h3 class="title">${esc(c.title)}</h3>` : about}${linesHtml(c.lines, !i)}${i ? "" : bullets(points)}</div>`}</div>
    ${rowsHtml(p, i < text.length - 1 ? rows.slice(i, i + 1) : rows.slice(i))}`).join("\n");

  // Others around its price; short of three, the rest of its kind.
  const near = comparables(p, PUB), free = PUB.filter(x => x.id !== p.id && !isSold(x)), trade = isTrade(p);
  const kin = free.filter(x => isTrade(x) === trade && (trade ? x.operation !== "rent" : x.operation === p.operation)).sort((a, b) => (b.region === p.region) - (a.region === p.region));
  const similar = [...new Set([...near, ...(kin.length ? kin : free)])].slice(0, 3);
  const similarTitle = near.length === similar.length ? `Around ${priceText(p)} in ${REGIONS[p.region]}` : !kin.length ? "Current properties"
    : trade ? "Other businesses for sale" : p.operation === "rent" ? "Other homes to let" : "Other homes for sale";
  const gap = s => { const n = Math.round((amount(s) / amount(p) - 1) * 100); return n ? `${Math.abs(n)}% ${n < 0 ? "less" : "more"}` : "same price"; };

  return `<article class="detail"><section class="opening ${name.cls}${isUpright(p) ? " upright" : ""} sea" style="${[name.style, `--photo:${shape(photos[at]).toFixed(3)}`].filter(Boolean).join(";")}">
  ${crumbs(listingCrumbs(p, categories))}
  <div class="listing-media">
    ${tabs.length > 1 ? `<div class="media-tabs" role="tablist" aria-label="Media">${tabs.map(([v, t], i) =>
      `<button type="button" role="tab" id="tab-${v}" data-v="${v}" aria-controls="stage" aria-selected="${!i}" tabindex="${i ? -1 : 0}">${t}</button>`).join("")}</div>` : ""}
    <div class="stage" id="stage"${tabs.length > 1 ? ' role="tabpanel" aria-labelledby="tab-photo"' : ""}>${view.stage}</div>
    ${view.bar}
    <dialog class="lightbox sea" id="lightbox" aria-label="Photos of ${esc(p.title)}">
      <div class="lb-top"><p><b>${esc(p.title)}</b><span class="num" id="lb-count" aria-live="polite"></span></p>${photos.length > 1 ? `<button type="button" class="linkbtn" data-lb="all">All photos</button>` : ""}<button type="button" class="linkbtn" data-lb="close">Close</button></div>
      <div class="lb-stage"><div class="stage-track" tabindex="0" role="region" aria-label="Photo"></div>${photos.length > 1 ? `
        <button type="button" class="lb-nav prev" data-step="-1" aria-label="Previous photo">${icono("left")}</button><button type="button" class="lb-nav next" data-step="1" aria-label="Next photo">${icono("right")}</button>` : ""}</div>
      <div class="lb-all" hidden></div>
    </dialog>
  </div>
  <div class="summary"><h1>${name.html}</h1>
    <div class="summary-data"><p class="place">${esc(headline(p))}</p>
      <p class="price num">${esc(priceText(p))}${status && ` <span class="status">${esc(status)}</span>`}</p>
      ${p.beds || p.baths ? `<p class="keys">${[count(p.beds, "bedroom"), count(p.baths, "bathroom")].filter(Boolean).join(", ")}</p>` : ""}
      ${restriction ? `<p class="restrict"><b>${esc(restriction)}</b></p>` : ""}
      ${p.tags.length ? `<p class="tags">${esc(p.tags.join(", "))}</p>` : ""}
      ${interest ? `<p class="interest"><b>${interest} people interested</b> <span class="hint">Upcoming viewings, and those of the last 30 days that went well</span></p>` : ""}
      <div class="btns">${!canBook(p) ? `<a class="btn" href="#detail-ask" data-scroll="detail-ask">Contact us</a>` : `<a class="btn" href="#detail-book" data-scroll="detail-book">Book a viewing</a>`}
        ${p.tourUrl ? `<button class="btn ghost" type="button" data-go="tour">${icono("tour")}Open the 3D tour</button>` : ""}</div>
      ${whereHtml(p)}</div></div>
  </section>
  <div class="split listing land"><div class="side sea"><div class="stay">
    ${factsHtml(listingFacts)}
    ${dutyHtml(p)}
    ${agent ? `<div class="agent-mini">${portrait(agent, true)}<div><b>${esc(agent.name)}</b><br>${esc(agent.role)}<br>${telLink(agent.office || OFFICE, "Call ")}</div></div>` : `<p>${telLink(OFFICE, "Call ")}</p>`}
    ${canBook(p) ? `<p class="btns again"><a class="btn ghost" href="#detail-book" data-scroll="detail-book">Book a viewing</a></p>` : ""}
    <p class="hint">Marketed by <a href="/about">Hampton Estates</a>, 42 Bath Street, St Helier</p>
    <div class="share btns"><button class="linkbtn" type="button" data-share>${icono("share")}Share</button>
      <a class="link" href="https://wa.me/?text=${esc(encodeURIComponent(`${p.title} ${shareUrl}`))}" target="_blank" rel="noopener" aria-label="Share on WhatsApp">${icono("whatsapp")}WhatsApp</a>
      <p class="hint" id="share-status" role="status" aria-live="polite"></p></div>
  </div></div>
  <div class="body">${body}
    ${others.length ? `<div class="all-photos"><button class="btn ghost" type="button" data-all>${icono("photos")}View all ${photos.length} photos</button></div>` : ""}
    ${canCalc ? `<div class="chapter"><details class="fold" id="mortgage"><summary><h2>Mortgage calculator</h2>${icono("down")}</summary>
      <div class="calc" id="calc"><div class="calc-fields">
          <label class="field"><span>Purchase price</span><input id="c-price" type="text" inputmode="numeric" autocomplete="off" value="${esc(money(p.salePrice, p.currency || "GBP"))}"></label>
          <div class="field"><div class="lbl"><label for="c-dep">Deposit</label><output id="o-dep" for="c-dep" class="num"></output></div><input id="c-dep" type="range" min="5" max="60" value="25"></div>
          <div class="field"><div class="lbl"><label for="c-rate">Interest rate</label><output id="o-rate" for="c-rate" class="num"></output></div><input id="c-rate" type="range" min="1" max="9" step="0.05" value="4.6"></div>
          <div class="field"><div class="lbl"><label for="c-term">Term</label><output id="o-term" for="c-term" class="num"></output></div><input id="c-term" type="range" min="5" max="35" value="25"></div></div>
        <div class="calc-result"><p>Estimated monthly repayment</p><p class="big num" id="r-month"></p><p class="sr" id="r-say" role="status"></p>
          ${factsHtml([["Loan", "r-loan"], ["Total interest", "r-int"], ["Total repaid", "r-tot"]].map(([k, id]) => [k, `<span class="num" id="${id}"></span>`]))}
          <p class="hint">Indicative capital-and-repayment estimate. Excludes stamp duty and lender fees; your lender's offer will differ. The interest rate is only an example to start from.</p></div>
      </div></details></div>` : ""}</div></div>
  ${highlight ? `<section class="only-here sea"><p class="voice">${esc(highlight.value)}</p><div class="ph">${foto(photos.at(-1), "wide")}</div></section>` : ""}
  ${groups.length ? `<section class="details land" aria-labelledby="det-h"><h2 class="heading" id="det-h">Property details</h2>
    <div class="specs${groups.length > 1 ? " groups" : ""}">${groups.map(([g, list]) => `<div>${groups.length > 1 ? `<h3>${esc(g)}</h3>` : ""}${
      factsHtml(list.filter(s => !isYes(s)).map(s => [s.label, esc(s.value)]))}${bullets(list.filter(isYes).map(s => s.label))}</div>`).join("")}</div></section>` : ""}
  ${p.floorplans.length ? `<section class="details land" aria-labelledby="plans-h"><h2 class="heading" id="plans-h">Floor plans</h2>
    <div class="plans">${p.floorplans.map(f => `<a href="${esc(f.src)}" target="_blank" rel="noopener">${foto(f, "half")}</a>`).join("")}</div></section>` : ""}
  ${canBook(p) ? `<div class="mbar sea"><span class="price num${amount(p) == null ? " unpriced" : ""}">${esc(priceText(p))}</span><a class="btn" href="#detail-book" data-scroll="detail-book">Book a viewing</a></div>
  <section class="split viewing land" id="detail-book" tabindex="-1" aria-labelledby="detail-book-h"><div class="side sea"><div class="stay"><h2 class="viewing-title" id="detail-book-h">Book a viewing</h2>
    <p>Choose your agent, the type of viewing and a slot that suits you.</p><p>Or call <a class="phone-lg num" href="tel:+441534727582">${OFFICE}</a></p></div></div>
    <div class="body" id="detail-slot">${bookByPhone}</div></section>`
  : `<section class="split viewing land" id="detail-ask" tabindex="-1" aria-labelledby="detail-ask-h"><div class="side sea"><div class="stay">${isSold(p)
      ? `<h2 class="viewing-title" id="detail-ask-h">Looking for something like it?</h2><p>Register your search and our team will be in touch.</p><p><a class="btn" href="/register">Register your search</a></p>`
      : `<h2 class="viewing-title" id="detail-ask-h">Ask about this property</h2><p>Viewings of this property cannot be booked online. Call us or send us an e-mail.</p>`}</div></div>
    <div class="body"><div class="person">${agent ? `${portrait(agent)}<h3>${esc(agent.name)}</h3><p class="role">${esc(agent.role)}</p>` : `<h3>Hampton Estates</h3>`}
      <div class="phones">${telLink(agent?.office || OFFICE)}<a href="mailto:${EMAIL}?subject=${esc(encodeURIComponent(`${p.title} (${p.id})`))}">${EMAIL}</a></div></div></div></section>`}
  </article>
  ${otherHomes(similarTitle, similar, s => card(s, {note: near.includes(s) ? gap(s) : ""}))}`;
}

const api = {UI_DIMENSIONS, MAX, FEW_MAX, NO_FILTER, TITLES, short, headline, titlePrice, listingTitle, copySize, HOME_DUTY, homeDuty, photoNote, inCategory, listingCrumbs, photoAlt, publicProps, publicTeam, publicTours, agentFor,
  foto, coverOf, portrait, icono, PARISHES, OSM, isla, slug, placeOf, byParish, leadHome, isTrade, THEME, priceText, nameFit, crumbs, ledger, cardLine, statusOf,
  card, gridHtml, heroSlides, homeHtml, opPressed, isFiltered, maxOptions, countText, catalogGrid, catalogHtml, notFoundHtml, photosOf, coverIndex, photoView, photoRows, rowsHtml, detailHtml};
if (typeof module === "object") module.exports = api; else Object.assign(root, api);
})(globalThis, typeof module === "object" ? {...require("./lib.js"), ...require("./measurement-dimensions.js"), ...require("./tour-privacy.js")}
  // The globals of the scripts before this one. A cached older lib.js has no photo allowlist (photos are left out until the
  // matching one loads) and no catalogOp, and the two others may not have loaded.
  : {esc, money, amount, priceLabel, isSold, canBook, comparables, homePicks, matches, newestFirst, buttonPhoto, shownOnSite,
    safeMedia, safeHttps, embedUrl, liveSummary, jerseyToday, CATALOG,
    SEARCH_DIMENSIONS: typeof SEARCH_DIMENSIONS === "undefined" ? null : SEARCH_DIMENSIONS,
    safeTeamPhoto: typeof safeTeamPhoto === "function" ? safeTeamPhoto : () => null,
    catalogOp: typeof catalogOp === "function" ? catalogOp : p => p.use === "commercial" ? "business" : p.operation,
    listingVideoUrl: typeof listingVideoUrl === "function" ? listingVideoUrl : () => null});
