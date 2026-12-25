// Pure helpers (no DOM): loaded by index.html as a classic script and by tests/lib.test.js via require().
const searchDimensionDefs = typeof module === "object" ? require("./measurement-dimensions.js")
  : typeof SEARCH_DIMENSIONS !== "undefined" && typeof searchPriceCode === "function" ? {SEARCH_DIMENSIONS, searchPriceCode} : null;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

// Words that do not part at the end of a line: St and its saint, a number and its street or its unit, a name and its surname, the hyphens
// of La Haye-du-Puits, a day and its month, an article and its place. For what is read on the page only: titles, descriptions, structured data and links keep the ordinary space.
const nb = text => String(text).replace(/\b42 Bath Street\b/g, "42\u00a0Bath\u00a0Street")
  .replace(/\b(\d{1,3}[a-z]?) (?=(?:\p{Lu}[^\s<,]* ){1,3}(?:Street|Road|Avenue|Lane|Close|Hill|Place|Parade|Square|Terrace|Gardens)\b)/gu, "$1\u00a0")
  .replace(/\bSt (?=\p{Lu})/gu, "St\u00a0").replace(/\b(Gilberto|Joshua) (?=Franco\b)/g, "$1\u00a0")
  .replace(/(\d) (?=(?:bed|bath|reception|home|photo|people|sq|ft|m²|metre|km|mile|minute|hour|day|week|month|year|acre|car|vehicle|storey|kwh|per cent|pcm|pw|p\.a\.|vergée)[a-z]*(?![\p{L}\d]))/giu, "$1\u00a0").replace(/\bsq (?=ft\b|m\b)/g, "sq\u00a0")
  .replace(/\b(\d{1,2}) (?=(?:January|February|March|April|May|June|July|August|September|October|November|December)\b)/g, "$1\u00a0")
  .replace(/\b(Le|La|Les) (?=\p{L})/gu, "$1\u00a0")
  .replace(/\bover (?=\d)/g, "over\u00a0").replace(/\b(JE\d|0\d{4}) (?=\d)/g, "$1\u00a0")
  .replace(/\p{L}+(?:-(?:du|de|des|la|le|les|sur|en))+-\p{L}+/gu, place => place.replace(/-/g, "\u2011"));
// A short word with a hyphen in one piece, in markup that is alone in its box: in a row (flex) the span would lose the spaces beside it.
const unbroken = html => html.replace(/<[^>]*>|[^<]+/g, piece => piece[0] === "<" ? piece
  : piece.replace(/(?<![@\w.&#])[\p{L}\d]+(?:-[\p{L}\d]+)+(?![@\w-]|\.\w)/gu, word => word.length < 16 ? `<span class="whole">${word}</span>` : word));
// The same as nb on a page's markup: only its words, never an attribute, a script or what a form sends. And unbroken in
// paragraphs and headings, but not in a link or a button, which are often a row.
const nbHtml = html => { let text = false, row = false;
  return html.replace(/<(script|style|option|textarea)\b[\s\S]*?<\/\1>|<[^>]*>|[^<]+/g, piece => {
    const [, end, tag] = piece.match(/^<(\/?)(p|h[1-3]|a|button|label)\b/) || [];
    if (tag) /^[ph]/.test(tag) ? text = !end : row = !end;
    if (piece[0] === "<") return piece;
    return !text || row ? nb(piece) : unbroken(nb(piece));
  }); };

// Only https URLs under a known prefix are allowed into src/href attributes.
const IMG_HOST = "https://static.wixstatic.com/media/";
const safeUrl = (u, prefix) => {
  // ' ( ) are percent-encoded too, so a URL can't break out of a CSS url('...') value.
  try { const x = new URL(u); return x.protocol === "https:" && x.href.startsWith(prefix) ? x.href.replace(/['()]/g, c => "%" + c.charCodeAt(0).toString(16)) : null; }
  catch { return null; }
};
const TEAM_PHOTOS = new Set(["/assets/team/gilberto-franco.jpg", "/assets/team/joshua-franco.jpg"]);
const safeTeamPhoto = u => typeof u === "string" && TEAM_PHOTOS.has(u) ? u : null;
// Listing media come from our own /media endpoint.
const safeMedia = u => (typeof u === "string" && /^\/media\/[A-Za-z0-9]+(\?thumb)?$/.test(u) ? u : null);
const safeHttps = u => { try { const x = new URL(u); return x.protocol === "https:" ? x.href : null; } catch { return null; } };
// Only for a cached older page, which embedded tours on the home page (tests/search-compat.e2e.cjs).
const EMBED_HOSTS = ["my.matterport.com", "player.vimeo.com", "www.youtube-nocookie.com"];
const embedUrl = u => { const s = safeHttps(u); return s && EMBED_HOSTS.includes(new URL(s).hostname) ? s : null; };

// Today on the office's calendar (Jersey), as the server counts it.
const jerseyToday = (d = new Date()) => new Intl.DateTimeFormat("en-CA", {timeZone: "Europe/Jersey"}).format(d);
// "Open viewing: Saturday 10 October, 10:30 to 12:00" summary lines hide themselves once that day has passed (Jersey time).
// ponytail: the year is taken from `today`, so a line typed in December for a January date hides early; add the year then.
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const liveSummary = (lines, today) => lines.filter(l => {
  const m = /^open viewing:.*?\b(\d{1,2})\s+([a-z]+)/i.exec(l), mi = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  return mi < 0 || `${today.slice(0, 4)}-${String(mi + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}` >= today;
});

// Booking form, on GET /api/availability's slots: a negotiator's free times on a day.
const freeTimes = (day, id) => (day?.slots[id] || []).filter(s => !s.booked).map(s => s.time);
// The day and time the form shows as chosen: the visitor's, while they are free. Nobody chooses for them.
function pickSlot(days, id, want = {}) {
  const free = freeTimes(days.find(d => d.date === want.date), id);
  return {date: free.length ? want.date : null, time: free.includes(want.time) ? want.time : null};
}
// Only well-formed negotiators, days and slots reach the page; slots are kept per negotiator in the answer.
function parseAvailability(x) {
  if (!x || !Array.isArray(x.negotiators) || !Array.isArray(x.days)) return null;
  const negotiators = x.negotiators.filter(n => n && Number.isInteger(n.id) && n.id > 0 && typeof n.name === "string" && n.name)
    .map(n => ({id: n.id, name: n.name, role: typeof n.role === "string" ? n.role : null}));
  const days = x.days.filter(d => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date)).map(d => ({date: d.date, ...(d.holiday === true && {holiday: true}),
    slots: Object.fromEntries(negotiators.map(({id}) => [id, (Array.isArray(d.slots?.[id]) ? d.slots[id] : [])
      .filter(s => s && /^\d{2}:\d{2}$/.test(s.time)).map(s => ({time: s.time, booked: s.booked !== false}))]))}));
  return {negotiators, days};
}

const SYM = {GBP: "£", EUR: "€"};
const money = (n, cur) => (SYM[cur] ?? (cur ? `${cur} ` : "")) + Math.round(n).toLocaleString("en-GB");

// Keep in step with server/listing-pricing.js; this file is also a classic browser script.
const priceOperation = p => p.operation !== "business" ? p.operation
  : String(p.tenureType || p.tenure_type || p.tenure || "").trim().toLowerCase() === "freehold" ? "sale" : "rent";
const amount = p => ({sale: p.salePrice, rent: p.rent})[priceOperation(p)] ?? null;
// The category buttons: Commercial is every commercial property (always for sale); Buy and Rent are the rest. "business"
// stays the catalogue's key for it (SEARCH_DIMENSIONS), so links and measurements keep their meaning.
const catalogOp = p => p.use === "commercial" ? "business" : p.operation;
const priceLabel = p => {
  const a = amount(p);
  if (a == null) return "Price not published";
  return money(a, p.currency) + (priceOperation(p) === "rent" ? ({month: " pcm", year: " p.a."}[p.rentPeriod] ?? "") : "");
};
const isSold = p => /^(?:sold|let(?: agreed)?|withdrawn)$/i.test(p.status);
// A closed booking policy does not make the property unavailable for other purposes.
const canBook = p => !isSold(p) && p.viewingsEnabled !== false;
// The listings the website shows: without a public photo a listing stays out of the public pages. The server uses it
// too (server/seo.js), so the sitemap and /p/<id> list and answer exactly what the page can show.
const shownOnSite = p => safeMedia(p.image) != null;

// filter = {region, op, beds, max}; max is in GBP and only applies once an operation is chosen. As on the categories' own
// pages, an operation alone means in Jersey, and a lodging house for sale is commercial too. "international" is anywhere else.
function matches(p, f) {
  if (f.region === "all" ? f.op !== "all" && p.region !== "jersey" : f.region === "international" ? p.region === "jersey" : p.region !== f.region) return false;
  if (f.op === "business" && p.operation === "rent") return false; // businesses for sale: premises to rent have a place under them (pages.js)
  if (f.op !== "all" && catalogOp(p) !== f.op && !(f.op === "business" && p.operation === "sale" && /lodging house/i.test(p.type || ""))) return false;
  if (f.beds && !(p.beds >= f.beds)) return false;
  if (f.max && f.op !== "all") {
    const a = amount(p);
    if (a == null || p.currency !== "GBP" || (p.operation === "rent" && p.rentPeriod !== "month") || a > f.max) return false;
  }
  return true;
}

// Same region, operation, use, currency and rent period; within 2x of the price. Fewer results beat bad ones.
function comparables(p, all, n = 3) {
  const a = amount(p);
  if (a == null) return [];
  const gap = x => Math.abs(Math.log(amount(x) / a));
  return all.filter(x => x.id !== p.id && !isSold(x) && x.region === p.region && x.operation === p.operation
      && x.use === p.use && x.currency === p.currency && (p.operation !== "rent" || x.rentPeriod === p.rentPeriod) && amount(x) != null
      && gap(x) <= Math.LN2)
    .sort((x, y) => gap(x) - gap(y)).slice(0, n);
}

// Monthly repayment for an amortising mortgage
const pmt = (principal, annualRate, years) => {
  const r = annualRate / 12, n = years * 12;
  return r === 0 ? principal / n : principal * r / (1 - (1 + r) ** -n);
};

// PUB-22: newest on the website first (publishedAt, migration 0021); listings without a date after. Ties return 0,
// so a stable sort keeps the order they had (the site sorts by region first).
const newestFirst = (a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "");
// The home page's latest: the first n still on the market, from a list already newest first.
const homePicks = (pub, n = 5) => pub.filter(p => !isSold(p)).slice(0, n);
// /properties?op=…&region=…&beds=…&max=…: anything unknown falls back to "all" / 0, never to an empty page.
// Keep catalogue navigation usable with cached older HTML or an unavailable measurement resource.
// The compatibility values are checked against the canonical dimensions in tests.
const CATALOG = searchDimensionDefs ? {op: searchDimensionDefs.SEARCH_DIMENSIONS.operations, region: searchDimensionDefs.SEARCH_DIMENSIONS.regions,
  beds: searchDimensionDefs.SEARCH_DIMENSIONS.bedrooms} : {op: ["sale", "rent", "business"], region: ["jersey", "uk", "international"], beds: [2, 3, 4]};
function readCatalogQuery(search) {
  const q = new URLSearchParams(search), beds = +q.get("beds"), max = q.get("max");
  return {op: CATALOG.op.includes(q.get("op")) ? q.get("op") : "all", region: CATALOG.region.includes(q.get("region")) ? q.get("region") : "all",
    beds: CATALOG.beds.includes(beds) ? beds : 0, max: /^[1-9]\d{0,9}$/.test(max ?? "") ? +max : 0};
}
const catalogQuery = f => {
  const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v && v !== "all"));
  return String(q) ? `?${q}` : ""; // not q.size: Safari 16 has no size
};
// The filter /properties applies: only what its page shows. With few listings (no filters on the page) just the
// operation and the International choice; a max price only when offered for that operation.
function catalogFilter(search, full, max) {
  const f = readCatalogQuery(search);
  if (!full) return {op: f.region === "international" ? "all" : f.op, region: f.region === "international" ? f.region : "all", beds: 0, max: 0};
  if (f.op === "business") f.beds = 0; // a business is not asked for bedrooms
  if (f.region === "international") f.op = "all"; // one choice of the four on the page: an old address with two showed only this one
  return {...f, max: (max[f.op] || []).includes(f.max) ? f.max : 0};
}
// Only the filters actually shown after navigation, and an already loaded result set, may be measured.
function searchAction(f, visible, loaded) {
  if (!searchDimensionDefs) return null; // never measure using compatibility values
  const D = searchDimensionDefs.SEARCH_DIMENSIONS;
  if (loaded !== true || !Array.isArray(visible) || !f ||
      !(f.op === "all" || D.operations.includes(f.op)) || !(f.region === "all" || D.regions.includes(f.region)) ||
      !(f.beds === 0 || D.bedrooms.includes(f.beds)) ||
      !(f.max === 0 || (D.max[f.op] || []).includes(f.max))) return null;
  return {event: "search_applied", version: D.version, op: f.op === "all" ? null : f.op,
    region: f.region === "all" ? null : f.region, beds: f.beds === 0 ? null : String(f.beds),
    max: f.max === 0 ? null : searchDimensionDefs.searchPriceCode(f.op, f.max), zero_results: visible.length === 0};
}
// Only for a cached older page, whose categories still had a photo (tests/search-compat.e2e.cjs).
const buttonPhoto = (pub, op) => { const p = [...pub].sort(newestFirst).find(p => op === "international" ? p.region === op : catalogOp(p) === op); return p?.thumb || p?.image || null; };

if (typeof module === "object") module.exports = {catalogOp, searchAction, newestFirst, homePicks, readCatalogQuery, catalogQuery, catalogFilter, buttonPhoto, shownOnSite, jerseyToday, liveSummary, freeTimes, pickSlot, parseAvailability, esc, nb, nbHtml, unbroken, safeUrl, safeTeamPhoto, safeMedia, safeHttps, embedUrl, EMBED_HOSTS, IMG_HOST, money, priceOperation, amount, priceLabel, isSold, canBook, matches, comparables, pmt};
