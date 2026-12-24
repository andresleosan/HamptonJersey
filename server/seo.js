// The public pages as the server sends them, for people, crawlers and link previews: their content (site/pages.js, the
// same markup the browser draws), metadata, sitemap and robots (spec 2026-10-25, S2–S6). Builders plus their data; the
// Functions in functions/ only put them into the response.
import { readLive } from "./routes/public.js";
import { publishedTours } from "./routes/tours.js";
import { savedSearchPolicy } from "./saved-searches.js";
import { headTags, listingMeta } from "./listing-meta.js";
import { PAGES } from "./content/index.js";
import { agencyId, crumbsLd, itemListLd, ldScript } from "./ld.js";
import lib from "../site/lib.js";
import pages from "../site/pages.js";
import team from "./team.cjs";
import { rentalClosureEnabled } from './rental-closure.js';
import { countVisit } from "./visits.js";
export { headTags, listingMeta } from "./listing-meta.js";
const TEAM = pages.publicTeam(team);
const base = siteUrl => siteUrl.replace(/\/+$/, "");
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// S5: only SITE_URL's host is indexed; previews and other hosts say noindex.
export function seoHeaders(request, env, type) {
  // _headers doesn't reach Function responses: its site-wide headers are repeated here.
  const h = new Headers({ "cache-control": rentalClosureEnabled(env) ? "no-store" : "public, max-age=300", "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin" });
  if (type) h.set("content-type", type);
  if (new URL(request.url).host !== new URL(env.SITE_URL).host) h.set("x-robots-tag", "noindex");
  return h;
}

// The catalogue's own pages that exist, by choice: {sale: "/properties/for-sale", …}.
const categories = () => Object.fromEntries(PAGES.filter(p => p.op).map(p => [p.op, p.path]));
// Only the public shape (x.pub), as /api/listings sends it, reaches the markup: never a listing's row.
const liveShapes = async env => (await readLive(env)).map(x => x.pub);
// The listings the website shows, ready for site/pages.js.
export const publicListings = async env => pages.publicProps(await liveShapes(env));
const savedSearchesOn = env => savedSearchPolicy(env).then(Boolean, () => false); // as /api/config; failing, not offered

// The home page: always 200, as when it was a static file. If D1 fails, without listings; the browser asks again itself.
export function homePage(request, env) {
  const headers = seoHeaders(request, env);
  headers.set("cache-control", "no-cache");
  return { status: 200, headers, siteUrl: base(env.SITE_URL), async main() {
    const [PUB, tours, savedSearches] = await Promise.all([
      publicListings(env).catch(err => { console.error("home page", err); return []; }),
      publishedTours(env).catch(() => []), savedSearchesOn(env)]);
    return pages.homeHtml({ PUB, TEAM, TOURS: pages.publicTours(tours), savedSearches, filter: pages.NO_FILTER });
  } };
}

// S2: what /p/<id> puts into index.html. Not live (missing, draft, archived) or not shown by the website (no public
// photo): 404 + noindex and no metadata.
export async function listingPage(request, env, id) {
  // Every live listing and not just this one: the page shows others around its price.
  const live = /^HE-[A-Z]\d{3,}$/.test(id) ? await liveShapes(env) : [], PUB = pages.publicProps(live), p = PUB.find(x => x.id === id);
  const headers = seoHeaders(request, env);
  // The ANA-10 switch remains off until its cost and CDN behavior are reviewed.
  // It does not invalidate older copies or control intermediary cache rules.
  const noStore = env.ANA10_QR_NO_STORE === '1' || rentalClosureEnabled(env);
  const siteUrl = base(env.SITE_URL);
  if (!p) { headers.set("cache-control", noStore ? "no-store" : "public, max-age=60");
    return { status: 404, headers, siteUrl, title: pages.TITLES.notFound, head: '<meta name="robots" content="noindex">', main: pages.notFoundHtml() }; }
  if (noStore || p.exactAddress) headers.set("cache-control", "no-store");
  const m = listingMeta(live.find(x => x.id === id), env.SITE_URL);
  return { status: 200, headers, siteUrl, title: m.title,
    head: headTags(m) + "\n" + ldScript({ "@context": "https://schema.org", ...crumbsLd(siteUrl, pages.listingCrumbs(p, categories())) }),
    main: pages.detailHtml({ PUB, TEAM, site: siteUrl, categories: categories() }, p) };
}

// PUB-22: what /properties puts into index.html. The canonical of ?op=… is that category's page while it has
// listings (empty, it is not indexed); any other choice is /properties itself, so the catalogue is one page for search engines and not many near copies.
const PROPERTIES = { title: pages.TITLES.properties,
  description: "See every home, business and commercial property currently with Hampton Estates Jersey, for sale and to rent. Book a viewing in person or by live video." };
export async function propertiesPage(request, env) {
  const siteUrl = base(env.SITE_URL);
  const [PUB, savedSearches] = await Promise.all([publicListings(env), savedSearchesOn(env)]);
  const filter = lib.catalogFilter(new URL(request.url).search, PUB.length > pages.FEW_MAX, pages.MAX);
  const category = filter.region !== "international" && PUB.some(p => pages.inCategory(p, filter.op)) && categories()[filter.op];
  const canonical = siteUrl + (category || "/properties");
  const ld = { "@context": "https://schema.org", "@type": "CollectionPage", name: PROPERTIES.title, url: canonical, description: PROPERTIES.description,
    publisher: { "@id": agencyId(siteUrl) }, mainEntity: itemListLd(siteUrl, PUB.filter(p => lib.matches(p, filter))) };
  const headers = seoHeaders(request, env);
  headers.set("cache-control", "no-store"); // it carries listings: a withdrawn one must go at once
  return { status: 200, headers, siteUrl, title: PROPERTIES.title, main: pages.catalogHtml({ PUB, savedSearches, filter, categories: categories() }),
    head: headTags({ ...PROPERTIES, canonical, image: `${siteUrl}/og-image.jpg`, imageSize: [1200, 630],
      imageAlt: "A country house in Jersey with a courtyard garden and a conservatory", jsonLd: JSON.stringify(ld).replace(/</g, "\\u003c") }) };
}

// Tags the static page carries for the home page (S4); a page's own replace them. HTMLRewriter only exists on Workers:
// the pages that use this are tested by the e2e against `wrangler pages dev`.
const HOME_TAGS = 'meta[name="description"], meta[name="robots"], meta[property^="og:"], meta[name^="twitter:"], link[rel="canonical"]';
// html: the Response of index.html (HTMLRewriter transforms a Response).
// page: { status, headers, siteUrl, title, head, headEnd, main, shell }
//   head   absent: the page keeps the home page's own tags.
//   headEnd  goes last in <head>, after index.html's own style sheets: a sheet here wins their ties.
//   main   what goes inside <main id="app">: a string, or a function returning one (or its promise), so HEAD reads nothing.
//   shell  true: a content page. The website's app is left out: its scripts, except those marked data-shell, and the sheets
//          only it uses, marked data-app.
// sheet: href → the text of that style sheet, or null. The sheets are separate files to work on and travel inside the page:
// as links, the first paint waited for one more round trip (0.4 s on a slow phone).
export function withPageHead(html, page, sheet = async () => null) {
  const rw = new HTMLRewriter();
  if (page.head) rw.on(HOME_TAGS, { element: e => e.remove() });
  if (page.shell) rw.on("body script:not([data-shell]), .chat-btn, link[data-app]", { element: e => e.remove() });
  if (page.headEnd) rw.on("head", { async element(e) { e.append(await withSheets(page.headEnd, sheet), { html: true }); } });
  rw.on('link[rel="stylesheet"][href^="/"]', { async element(e) {
    const css = e.removed ? null : await sheet(e.getAttribute("href"));
    if (css) e.replace(`<style>${css}</style>`, { html: true });
  } });
  // Any page that answers 200 lets a search result show its photos large.
  const head = [page.status === 200 && '<meta name="robots" content="max-image-preview:large">', page.head].filter(Boolean).join("\n");
  if (page.main) rw.on("main#app", { element: e => e.setInnerContent(streamed(page.main), { html: true }) });
  const body = rw
    .on("title", { element: e => { if (page.title) e.setInnerContent(page.title); } })
    // S7: the base of the links the page shares, from this deployment's SITE_URL. The page's tags go right after it,
    // near the top of <head>: some preview robots read only the first bytes, and the CSS below is some 50 KB.
    .on('meta[name="site-url"]', { element: e => { e.setAttribute("content", page.siteUrl); e.setAttribute("data-categories", JSON.stringify(categories())); if (head) e.after(head, { html: true }); } })
    .transform(html).body;
  page.headers.set("content-type", "text/html; charset=utf-8");
  return new Response(body, { status: page.status, headers: page.headers });
}
// The same for the links in a string of ours, which the rewriter does not read again.
export async function withSheets(markup, sheet) {
  for (const [link, href] of markup.matchAll(/<link rel="stylesheet" href="(\/[^"]+)">/g)) {
    const css = await sheet(href);
    if (css) markup = markup.replace(link, () => `<style>${css}</style>`);
  }
  return markup;
}
// Read once per deployment: a new one starts with this empty.
const SHEETS = new Map();
const sheetReader = ({ request, env }) => async href => {
  if (!SHEETS.has(href)) {
    const r = await env.ASSETS.fetch(new URL(href, request.url)).catch(() => null);
    if (!r?.ok || !/^text\/css/.test(r.headers.get("content-type"))) return null; // the link stays and the browser asks for it
    SHEETS.set(href, await r.text());
  }
  return SHEETS.get(href);
};
// A stream and not a string: the head, with its CSS, leaves before D1 answers.
const streamed = main => new Response(new ReadableStream({ async start(c) {
  c.enqueue(new TextEncoder().encode(typeof main === "function" ? await main() : main)); c.close();
} }));

// Every page made from index.html. build(): the page above, or its promise. If it fails (D1 is down): the plain page,
// whose own "Try again" covers the outage. 503 so a search engine comes back later instead of keeping this answer.
export async function servePage(ctx, label, build) {
  const { request, env } = ctx;
  const home = () => env.ASSETS.fetch(new URL("/", request.url));
  let page, html;
  try { [page, html] = await Promise.all([build(), home()]); }
  catch (err) {
    console.error(label, err);
    const r = await home(), headers = new Headers(r.headers);
    headers.set("cache-control", "no-store");
    return new Response(r.body, { status: 503, headers });
  }
  countVisit(ctx, page.status); // the day's totals by source; never delays or breaks the page
  return withPageHead(html, page, sheetReader(ctx));
}

// S6: the home page, the catalogue, the content pages and each live listing. listings: [{id, updated_at, ops}], ops the
// categories that show it. A page made of
// listings changed when the newest of them did, a category also when its text did; a category without any is left out.
export function sitemapXml(listings, siteUrl, content = PAGES) {
  const newest = list => list.map(l => l.updated_at.slice(0, 10)).sort().at(-1);
  const url = (path, day, photos = []) => `<url><loc>${esc(base(siteUrl) + path)}</loc>${day ? `<lastmod>${esc(day)}</lastmod>` : ""}${
    photos.map(src => `<image:image><image:loc>${esc(base(siteUrl) + src)}</image:loc></image:image>`).join("")}</url>`;
  const urls = [url("/", newest(listings)), url("/properties", newest(listings)),
    ...content.map(p => { const shown = listings.filter(l => l.ops?.includes(p.op));
      return !p.op ? url(p.path, p.updated) : shown.length ? url(p.path, [newest(shown), p.updated].sort().at(-1)) : ""; }).filter(Boolean),
    ...listings.map(l => url(`/p/${l.id}`, l.updated_at.slice(0, 10), l.photos))];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join("\n")}\n</urlset>\n`;
}

// The public reads the pages are built from stay open, so a search engine can render them (the longest rule wins).
// /admin/ is not here: every answer under it says noindex, and a robot kept out could not read that.
// Until 31 March 2027: sitemap-old-addresses.xml, the Wix addresses that redirect. Then delete its line and its file.
export const robotsTxt = siteUrl => `User-agent: *\nAllow: /api/listings\nAllow: /api/config\nAllow: /api/tours\n` +
  `Disallow: /api/\n\nSitemap: ${base(siteUrl)}/sitemap.xml\nSitemap: ${base(siteUrl)}/sitemap-old-addresses.xml\n`;

// S6: the listings the website shows, with their last change and the photos their page shows.
const sitemapListings = async env => (await readLive(env)).filter(x => lib.shownOnSite(x.pub))
  .map(x => ({ id: x.row.id, updated_at: x.row.updated_at, photos: x.pub.photos.map(f => `${f.src}?web`), ops: Object.keys(categories()).filter(op => pages.inCategory(x.pub, op)) }));
export const sitemapResponse = async (request, env) =>
  new Response(sitemapXml(await sitemapListings(env), env.SITE_URL), { headers: seoHeaders(request, env, "application/xml; charset=utf-8") });
export const robotsResponse = (request, env) =>
  new Response(robotsTxt(env.SITE_URL), { headers: seoHeaders(request, env, "text/plain; charset=utf-8") });
