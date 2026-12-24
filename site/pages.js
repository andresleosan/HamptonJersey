// The public pages' markup, with no DOM: the browser loads it as a classic script after lib.js and the server through
// server/seo.js. One source, so the page the server sends is the one the browser would draw and it can keep it.
(function (root, L) {
const {esc, money, amount, priceLabel, isSold, canBook, comparables, homePicks, matches, newestFirst, shownOnSite,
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
const maxOptions = (PUB, filter, none = "No limit") => `<option value="0">${MAX[filter.op] ? "No limit" : none}</option>` +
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

// ---------- /properties and its categories ----------
// The four kinds are one choice; press again to show all. Each is a link to its own page, or to this one with the choice made
// when it has none: the browser filters in place instead (site/catalog.js).
const KINDS = [["sale", "Buy"], ["rent", "Rent"], ["business", "Commercial"], ["international", "Outside Jersey"]];
const kindFilter = op => op === "international" ? {op: "all", region: op} : {op, region: "all"};
const isFiltered = filter => Object.entries(NO_FILTER).some(([k, v]) => filter[k] !== v);
const opPressed = (op, filter) => op === "international" ? filter.region === op : op === filter.op && !["uk", "international"].includes(filter.region);
const countText = list => `${list.length} ${list.length === 1 ? "property" : "properties"}`;
// What an empty list says, by kind.
const EMPTY = {sale: "We have no homes for sale in Jersey on the website today.", rent: "We have no homes to rent in Jersey on the website today.",
  business: "We have no businesses or commercial property for sale in Jersey on the website today.", international: "We have no property outside Jersey on the website today.",
  all: "We have no property on the website today."};
const emptyText = filter => { const kind = isFiltered(filter) ? KINDS.map(([op]) => op).find(op => opPressed(op, filter)) : "all";
  return !kind || filter.beds || filter.max || (filter.op !== "all" && filter.region !== "all") ? "Nothing on the website matches this search today." : EMPTY[kind]; };
// The order of the list, on the page and in its ItemList: by parish and, in each, homes before businesses.
const inGroups = list => byParish([...list.filter(p => !isTrade(p)), ...list.filter(isTrade)]);
const inOrder = list => inGroups(list).flatMap(g => g.homes);
// One parish after another. How many homes go in a row is site/catalog.css's; here, only the width it gives each photo.
function catalogGrid(list, empty = EMPTY.all) {
  const many = list.length > 12, first = inOrder(list)[0];
  const place = (i, n) => { const half = i < [0, 4, 2][n % 3];
    return n === 1 && !many ? "wide" : `(max-width: 599px) ${many ? 38 : 75}vw, ${half ? 34 : 23}vw`; };
  return `<div id="grid"${many ? ' class="many"' : ""}>${inGroups(list).map(({key, name, homes}) => `<section class="group" id="${key}" data-parish="${key}"><h2 class="parish">${esc(name)}</h2>
    <ul class="homes">${homes.map((p, i) => `<li>${card(p, {place: place(i, homes.length), first: p === first})}</li>`).join("")}</ul></section>`).join("")
    || `<div class="empty"><p class="title">${empty}</p><p>Register your search and our team will be in touch.</p><a class="btn ghost" href="/register">Register your search</a></div>`}</div>`;
}
// own: a category's own page, {op, h1, crumbs, intro}; without it, /properties with its filter.
function catalogHtml({PUB, savedSearches, filter, categories}, own = null) {
  const shows = op => own && op !== "international" ? p => inCategory(p, op) : p => matches(p, {...filter, ...kindFilter(op), max: 0});
  const list = PUB.filter(own ? shows(own.op) : p => matches(p, filter));
  const current = op => !opPressed(op, filter) ? "" : own ? ' aria-current="page"' : ' aria-current="true"';
  return `<div class="split catalog land" id="catalog">
    <div class="side sea"><div class="stay">
      <div>${own ? crumbs(own.crumbs) : ""}<h1 class="voice">${own ? own.h1 : "Property for sale and to rent in Jersey"}</h1></div>
      <div class="filters"><div class="kinds op-buttons" role="group" aria-label="Property categories">${KINDS.map(([op, word]) =>
        `<a href="${esc(categories[op] || `/properties?${op === "international" ? "region" : "op"}=${op}`)}" data-op="${op}"${current(op)}><span>${word}</span><span class="num">${PUB.filter(shows(op)).length}</span></a>`).join("")}</div>
        ${few(PUB) ? "" : `<div class="narrow"><label class="field"><span>Bedrooms</span><select id="c-beds">${bedOptions(PUB, filter)}</select></label>
          <label class="field"${MAX[filter.op] ? "" : " hidden"}><span>Max price</span><select id="c-max">${maxOptions(PUB, filter)}</select></label></div>`}
        <p class="count" aria-live="polite"><span id="count" class="num">${countText(list)}</span>${own ? '<a class="linkbtn" href="/properties">Show all properties</a>'
          : `<button class="linkbtn" type="button" id="show-all"${isFiltered(filter) ? "" : " hidden"}>Show all properties</button>`}</p></div>
      <div class="guide">${isla({on: [...new Set(list.map(groupOf))]})}${OSM}</div>
    </div></div>
    <div class="body">${catalogGrid(list, emptyText(filter))}
      <div class="ask-us">${own && list.length ? `<p class="lead">${own.intro}</p>` : ""}<p class="lead">Not seeing the right ${own?.op === "business" ? "business" : "home"}? Register your search and our team will be in touch.</p>
        <div class="btns"><a class="btn ghost" href="/register">Tell us what you're looking for</a>${savedSearchLink(savedSearches)}</div></div></div>
  </div>`;
}

// ---------- a listing ----------
// The same way on as site/404.html.
const notFoundHtml = () => `<section class="lost sea"><h1>This property is no longer available</h1>
    <div class="split"><div class="side"><p class="lead">It may have been sold or let, or the link may be incomplete. You can carry on from here.</p></div>
    <ul class="body ledger"><li><a href="/properties"><b>Current properties</b><span>Homes and businesses</span></a></li>
      <li><a href="/valuations"><b>Free valuation</b><span>For sellers and landlords</span></a></li>
      <li><a href="/contact"><b>Contact the office</b><span class="num">${OFFICE}</span></a></li></ul></div></section>`;
const coverIndex = p => Math.max(0, p.photos.findIndex(f => f.src === p.image)); // open on the chosen cover
// Without the photo's caption until every published one is in English (HE-R1196's are in Spanish). To show them: revert this commit.
const photoNote = ({photos}, i) => photos.length > 1 ? `Photo ${i + 1} of ${photos.length}` : "";
// The Photos view: the stage, its note and the thumbnails, open on photo idx.
function photoView(p, idx) {
  const photos = p.photos.length ? p.photos : [{src: p.image, alt: p.title}], many = photos.length > 1;
  return {many, stage: `<div class="stage-track" tabindex="0" aria-label="Property photos">${photos.map((f, i) =>
      `<div class="stage-frame" data-photo="${i}">${foto(f, "wide", {first: i === idx})}</div>`).join("")}</div>` + (many ? `
        <button type="button" class="stage-nav prev" data-step="-1" aria-label="Previous photo">‹</button>
        <button type="button" class="stage-nav next" data-step="1" aria-label="Next photo">›</button>` : ""),
    note: (photoNote(p, idx) && `<span>${esc(photoNote(p, idx))}</span>`) + (many ? `<button type="button" class="linkbtn" data-all>View all ${photos.length} photos</button>` : ""),
    thumbs: many ? photos.map((f, i) =>
      `<button type="button" data-i="${i}" aria-label="Show photo ${i + 1} of ${photos.length}" aria-pressed="${i === idx}"><img src="${esc(f.thumb)}" alt="" loading="lazy"></button>`).join("") : ""};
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
function detailHtml({PUB, TEAM, site, categories}, p) {
  const shareUrl = `${site}/p/${p.id}`;
  const agent = agentFor(p, TEAM);
  const canCalc = p.operation === "sale" && p.salePrice != null;
  const cur = p.currency || "GBP";
  const desc = p.description.filter(l => l.toLowerCase() !== p.title.toLowerCase());
  const similar = comparables(p, PUB);
  const listingFacts = [["Location", p.place], ...(p.exactAddress ? [["Exact address", p.exactAddress]] : []), ["Market", REGIONS[p.region]],
    ["Tenure", TENURE[p.tenureType] || p.tenure], ["Housing", housingLabel(p)]].filter(([, v]) => v);
  // First-time buyer schemes concern purchases only.
  const restriction = p.restriction === "first_time_buyer" && p.operation !== "sale" ? null : RESTRICTION[p.restriction];
  // VIS-03 (§5.9): the real count of people interested, which the server sends only from 2. A sold house takes no viewings.
  const interest = isSold(p) ? null : p.interest;
  const groups = p.specs.reduce((a, s) => ((a[s.group || "Details"] ||= []).push(s), a), {});
  const tabs = [["photo", "Photos"], ...(p.tourUrl ? [["tour", "3D tour"]] : []),
    ...(p.videoUrl ? [["video", "Video"]] : []), ...(p.aerial ? [["aerial", "Aerial"]] : [])];
  const photos = photoView(p, coverIndex(p)), opening = sizeOf(p.photos[coverIndex(p)]); // the stage opens at that photo's shape

  return `${crumbs(listingCrumbs(p, categories))}
  <div class="wrap d-top">
    <div class="listing-media">
      ${tabs.length > 1 ? `<div class="media-tabs" role="tablist" aria-label="Media">${tabs.map(([v, t], i) =>
        `<button role="tab" id="tab-${v}" data-v="${v}" aria-controls="stage" aria-selected="${!i}" tabindex="${i ? -1 : 0}">${t}</button>`).join("")}</div>` : ""}
      <div class="stage" id="stage"${opening ? ` style="--photo:${opening.join("/")}"` : ""} ${tabs.length > 1 ? 'role="tabpanel" aria-labelledby="tab-photo"' : ""}>${photos.stage}</div>
      <div class="stage-note" id="stage-note" aria-live="polite">${photos.note}</div>
      <div class="thumbs" id="thumbs">${photos.thumbs}</div>
      ${p.photos.length > 1 ? `<dialog class="lightbox" id="lightbox" aria-label="Photos of ${esc(p.title)}">
        <div class="lb-top"><span id="lb-count" class="num" aria-live="polite"></span><button type="button" class="lb-close" data-lb="close">Close</button></div>
        <div class="lb-stage"><img id="lb-img" alt="">
          <button type="button" class="lb-nav prev" data-lb="-1" aria-label="Previous photo">‹</button>
          <button type="button" class="lb-nav next" data-lb="1" aria-label="Next photo">›</button></div>
      </dialog>` : ""}
    </div>
    <section class="summary" aria-label="Summary">
      <h1>${esc(p.title)}</h1>
      <p class="place">${esc(headline(p))}</p>
      <p class="price num">${esc(priceText(p))}</p>
      ${dutyHtml(p)}
      ${restriction ? `<span class="tag restrict">${esc(restriction)}</span>` : ""}
      ${p.tags.length ? `<div aria-label="Property features">${p.tags.map(tag => `<span class="tag">${esc(tag)}</span>`).join(" ")}</div>` : ""}
      ${p.beds || p.baths ? `<div class="keys num">${p.beds ? `<div><b>${p.beds}</b><span>Bedroom${p.beds === 1 ? "" : "s"}</span></div>` : ""}${p.baths ? `<div><b>${p.baths}</b><span>Bathroom${p.baths === 1 ? "" : "s"}</span></div>` : ""}</div>` : ""}
      ${agent ? `<div class="agent-mini">${agent.photo ? `<img src="${esc(agent.photo)}" alt="">` : ""}<div><b>${esc(agent.name)}</b><div class="hint">${esc(agent.role)}</div>${agent.office ? `<div class="num">${telLink(agent.office, "Call ")}</div>` : ""}</div></div>` : ""}
      <p class="src">Marketed by <a href="/about">Hampton Estates</a>, 42 Bath Street, St Helier</p>
      ${interest ? `<p class="interest"><b>${interest} people interested</b> <span class="hint">Upcoming viewings, and those of the last 30 days that went well</span></p>` : ""}
      <div class="btns">${!canBook(p) ? `<a class="btn" href="/#team" data-contact-team>Contact us</a>` : `<a class="btn" href="#detail-book" data-scroll="detail-book">Book a viewing</a>`}
        ${p.tourUrl ? `<button class="btn ghost" type="button" data-go="tour">Open the 3D tour</button>` : ""}</div>
      <div class="share"><button class="btn ghost" type="button" data-share>Share</button>
        <a class="btn ghost" href="https://wa.me/?text=${esc(encodeURIComponent(`${p.title} ${shareUrl}`))}" target="_blank" rel="noopener" aria-label="Share on WhatsApp">WhatsApp</a>
        <p class="hint" id="share-status" role="status" aria-live="polite"></p></div>
    </section>
  </div>
  <div class="wrap detail">
    <div><h2 class="sub">About this property</h2>
      <div class="prose">${p.summary.length ? `<ul class="bullets">${p.summary.map(l => `<li>${esc(l.replace(/^[-•]\s*/, ""))}</li>`).join("")}</ul>` : ""}
        ${desc.map(l => `<p>${esc(l)}</p>`).join("") || (p.summary.length ? "" : "<p>Full particulars available from our office.</p>")}</div></div>
    <div><h2 class="sub">Listing details</h2>
      <dl class="facts-list">${listingFacts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></div>
    ${p.specs.length ? `<div class="full"><h2 class="sub">Property details</h2>
      <div class="specs">${Object.entries(groups).map(([g, rows]) => `<div><h3>${esc(g)}</h3><dl>${rows.map(s =>
        `<div><dt>${esc(s.label)}</dt><dd>${esc(s.value)}</dd></div>`).join("")}</dl></div>`).join("")}</div></div>` : ""}
    ${p.floorplans.length ? `<div class="full"><h2 class="sub">Floor plans</h2><div class="plans">${p.floorplans.map(f =>
      `<a href="${esc(f.src)}" target="_blank" rel="noopener"><img loading="lazy" src="${esc(f.src)}" alt="${esc(f.alt)}"></a>`).join("")}</div></div>` : ""}
    ${canCalc ? `<div class="full"><h2 class="sub" id="mortgage">Mortgage calculator</h2>
      <div class="calc" id="calc">
        <div>
          <label class="field"><span>Purchase price (${esc(cur)})</span><input id="c-price" type="number" min="10000" step="5000" value="${p.salePrice}"></label>
          <div class="field"><div class="lbl"><label for="c-dep">Deposit</label><output id="o-dep" for="c-dep"></output></div><input id="c-dep" type="range" min="5" max="60" value="25"></div>
          <div class="field"><div class="lbl"><label for="c-rate">Interest rate</label><output id="o-rate" for="c-rate"></output></div><input id="c-rate" type="range" min="1" max="9" step="0.05" value="4.6"></div>
          <div class="field"><div class="lbl"><label for="c-term">Term</label><output id="o-term" for="c-term"></output></div><input id="c-term" type="range" min="5" max="35" value="25"></div>
        </div>
        <div class="result num"><div class="eyebrow">Estimated monthly repayment</div><div class="big" id="r-month"></div>
          <div class="bar"><i id="b-p" style="background:var(--ink)"></i><i id="b-i" style="background:var(--bronze)"></i></div>
          <div class="split"><div><span>Loan</span><b id="r-loan"></b></div><div><span>Total interest</span><b id="r-int"></b></div>
            <div><span>Deposit</span><b id="r-dep"></b></div><div><span>Total repaid</span><b id="r-tot"></b></div></div>
          <p class="hint">Indicative capital-and-repayment estimate. Excludes stamp duty and lender fees; your lender's offer will differ.</p>
          ${agent && canBook(p) ? `<div><a class="btn ghost" href="#detail-book" data-scroll="detail-book">Talk to ${esc(agent.name.split(" ")[0])} about finance</a></div>` : ""}</div>
      </div></div>` : ""}
  </div>
  ${similar.length ? `<section class="block" style="background:var(--mist)"><div class="wrap">
    <div class="head"><div><h2>Around ${esc(priceLabel(p))} in ${esc(REGIONS[p.region])}</h2>
      <p>Compared only with other ${p.use} listings ${{sale: "for sale", rent: "to let", business: "offered as businesses"}[p.operation]} in the same market.</p></div></div>
    <div class="grid">${similar.map(s => { const gap = Math.round((amount(s) / amount(p) - 1) * 100); return card(s, {note: gap ? `${Math.abs(gap)}% ${gap < 0 ? "less" : "more"}` : "same price"}); }).join("")}</div>
  </div></section>` : ""}
  ${!canBook(p) ? "" : `<div class="mbar"><span class="price num">${esc(priceText(p))}</span><a class="btn" href="#detail-book" data-scroll="detail-book">Book a viewing</a></div>`}
  ${!canBook(p) ? "" : `<section class="block" id="detail-book" tabindex="-1"><div class="wrap book">
    <div><h2>Book a viewing</h2><p class="hint booking-hint">Choose your agent, the type of viewing and a slot that suits you.</p></div>
    <div id="detail-slot">${bookByPhone}</div></div></section>`}`;
}

const api = {UI_DIMENSIONS, MAX, FEW_MAX, NO_FILTER, TITLES, short, headline, titlePrice, listingTitle, copySize, HOME_DUTY, homeDuty, photoNote, inCategory, listingCrumbs, photoAlt, publicProps, publicTeam, publicTours, agentFor,
  foto, coverOf, portrait, icono, PARISHES, OSM, isla, slug, placeOf, byParish, leadHome, isTrade, THEME, priceText, nameFit, crumbs, ledger, cardLine, statusOf,
  card, gridHtml, heroSlides, homeHtml, kindFilter, opPressed, maxOptions, inOrder, catalogHtml, notFoundHtml, coverIndex, photoView, detailHtml};
if (typeof module === "object") module.exports = api; else Object.assign(root, api);
})(globalThis, typeof module === "object" ? {...require("./lib.js"), ...require("./measurement-dimensions.js"), ...require("./tour-privacy.js")}
  // The globals of the scripts before this one. A cached older lib.js has no photo allowlist (photos are left out until the
  // matching one loads) and no catalogOp, and the two others may not have loaded.
  : {esc, money, amount, priceLabel, isSold, canBook, comparables, homePicks, matches, newestFirst, shownOnSite,
    safeMedia, safeHttps, embedUrl, liveSummary, jerseyToday, CATALOG,
    SEARCH_DIMENSIONS: typeof SEARCH_DIMENSIONS === "undefined" ? null : SEARCH_DIMENSIONS,
    safeTeamPhoto: typeof safeTeamPhoto === "function" ? safeTeamPhoto : () => null,
    catalogOp: typeof catalogOp === "function" ? catalogOp : p => p.use === "commercial" ? "business" : p.operation,
    listingVideoUrl: typeof listingVideoUrl === "function" ? listingVideoUrl : () => null});
