import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { makeEnv, seedListing, seedMedia } from "./helpers.mjs";
import { listingMeta, headTags, listingPage, propertiesPage, sitemapXml, robotsTxt } from "../../server/seo.js";
import pages from "../../site/pages.js";
import { agencyId } from "../../server/ld.js";
import { onRequestGet as sitemap, onRequestHead as sitemapHead } from "../../functions/sitemap.xml.js";
import { onRequestGet as listingFn, onRequestHead as listingHead } from "../../functions/p/[id].js";
import { onRequestGet as robots, onRequestHead as robotsHead } from "../../functions/robots.txt.js";

const L = createRequire(import.meta.url)("../../site/lib.js");
const SITE = "https://www.hamptonestatesjersey.com";
const P = o => ({ id: "HE-R001", title: "Le Bernage", place: "St Saviour", parish: "St Saviour", region: "jersey", operation: "sale",
  currency: "GBP", salePrice: 769000, rent: null, rentPeriod: null, premium: null, summary: ["Three bedrooms"],
  description: [], image: "/media/A00001", thumb: "/media/A00001?thumb",
  photos: [{ src: "/media/A00001", thumb: "/media/A00001?thumb", alt: "Kitchen" }, { src: "/media/A00002", alt: "Garden" }], ...o });

test("title: what it is and where, the price as the website shows it, the listing's name while it fits, brand", () => {
  const title = o => listingMeta(P(o), SITE).title.replace(/ · Hampton Estates Jersey$/, "");
  const rent = P({ operation: "rent", status: "To Let", salePrice: null, rent: 2500, rentPeriod: "month" });
  assert.equal(listingMeta(P({ type: "House", beds: 3 }), SITE).title, "3-bed house for sale in St Saviour · £769,000 · Le Bernage · Hampton Estates Jersey");
  assert.equal(title({ type: "House", title: "Home" }), "House for sale in St Saviour, Jersey · £769,000 · Home");
  assert.equal(title({ ...rent, type: "Family home", beds: 6, title: "61 St Saviour's Road", place: "Bordering the grounds of Victoria College", parish: "St Helier" }),
    "6-bed family home to rent in St Helier, Jersey · £2,500 pcm", "the name goes when it doesn't fit");
  assert.equal(title({ title: "St Clements 3 Bedroom House", type: "Semi-detached house", beds: 3, parish: "St Clement" }), "3-bed semi-detached house for sale in St Clement · £769,000");
  assert.equal(title({ title: "Château La Chaire", type: "Country House", beds: 14, parish: "St Martin", salePrice: 45e5 }), "14-bed country house for sale in St Martin, Jersey · £4,500,000");
  // What the listing doesn't say is left out, never guessed: free text about the place is not a parish.
  assert.equal(title({ parish: null, place: "Tabor Park", type: "Ground-floor apartment", beds: null }), "Ground-floor apartment for sale in Jersey · £769,000 · Le Bernage");
  assert.equal(title({ salePrice: null }), "Property for sale in St Saviour, Jersey · Le Bernage");
  assert.equal(title({ type: "Coffee Shop", use: "commercial", beds: 2, parish: null, salePrice: null, title: "Coffee Shop Opportunity - King Street" }), "Coffee shop for sale in Jersey");
  assert.equal(title({ operation: "business", use: "commercial", status: "Under Offer", parish: null }), "Business under offer in Jersey · Le Bernage");
  assert.equal(title({ type: "Victorian Townhouse", status: "Sold" }), "Victorian townhouse sold in St Saviour · £769,000 · Le Bernage");
  const abroad = { region: "international", parish: null, type: "Former presbytery", beds: 5, currency: "EUR" };
  assert.equal(title({ ...abroad, place: "Le Presbytère, near La Haye-du-Puits, Manche, Normandy" }), "5-bed former presbytery for sale in Normandy · €769,000");
  assert.equal(title({ ...abroad, place: "Close to the beach" }), "5-bed former presbytery for sale · €769,000 · Le Bernage");
  // The price text is site/lib.js's priceLabel itself, so the preview and the page always agree.
  for (const p of [P(), rent, P({ operation: "business", tenureType: "freehold", premium: 90000, currency: "EUR" })])
    assert.ok(listingMeta(p, SITE).title.includes(L.priceLabel(p)));
});

test("description: what, where and how much, then the summary, trimmed at a word boundary to 160 characters", () => {
  const LEAD = "Property for sale in St Saviour, Jersey, £769,000. ";
  assert.equal(listingMeta(P({ summary: ["Three bedrooms", "Garden"] }), SITE).description, LEAD + "Three bedrooms. Garden.");
  assert.equal(listingMeta(P({ salePrice: null, parish: null, type: "House" }), SITE).description, "House for sale in Jersey. Three bedrooms.");
  assert.equal(listingMeta(P({ summary: [] }), SITE).description, LEAD + "Le Bernage. Hampton Estates Jersey.");
  const long = "Tucked away in a small private development this immaculately presented three bedroom semi detached home offers excellent family living with a garden garage and parking";
  const d = listingMeta(P({ summary: [long] }), SITE).description;
  assert.ok(d.length <= 160, d.length);
  assert.ok(d.endsWith("…"));
  assert.ok((LEAD + long).startsWith(d.slice(0, -1)) && (LEAD + long)[d.length - 1] === " ", "cut before a space, not inside a word");
  // A past open viewing is left out, as on the page; no summary falls back to the description.
  assert.equal(listingMeta(P({ summary: ["Open viewing: Thursday 1 January, 10:30 to 12:00", "Garden"] }), SITE).description
    .includes("Open viewing"), false);
  assert.equal(listingMeta(P({ summary: [], description: ["A fine home."] }), SITE).description, LEAD + "A fine home.");
  // A line that already ends a sentence with "!" or "?" gets no extra period.
  assert.equal(listingMeta(P({ summary: ["Must be seen!", "Why wait?", "Garden;"] }), SITE).description, LEAD + "Must be seen! Why wait? Garden.");
});

test("canonical, image (the light copy, S3) with the copy's own size, and alt are absolute from SITE_URL", () => {
  const m = listingMeta(P(), SITE + "/"), sized = (width, height) => listingMeta(P({ photos: [{ src: "/media/A00001", alt: "", width, height }] }), SITE);
  assert.deepEqual([sized(4618, 3464).imageSize, sized(957, 1644).imageSize, sized(800, 600).imageSize], [[1600, 1200], [931, 1600], [800, 600]]);
  assert.match(headTags(sized(4618, 3464)), /og:image:width" content="1600">\n<meta property="og:image:height" content="1200">/);
  assert.doesNotMatch(headTags(m), /og:image:(width|height)/, "a size that is not known is not declared");
  assert.equal(m.canonical, `${SITE}/p/HE-R001`);
  assert.equal(m.image, `${SITE}/media/A00001?web`);
  assert.equal(m.imageAlt, "Kitchen");
  assert.equal(listingMeta(P({ image: null, thumb: null, photos: [] }), SITE).image, null);
  assert.equal(listingMeta(P({ photos: [{ src: "/media/A00001", alt: "Cover image" }] }), SITE).imageAlt, "Le Bernage, photo 1");
});

test("JSON-LD: RealEstateListing with offer and place; </script> in a title can't close the script", () => {
  const m = listingMeta(P({ title: 'Le "Bernage" </script><script>alert(1)</script> & co' }), SITE);
  assert.ok(!m.jsonLd.includes("<"));
  const ld = JSON.parse(m.jsonLd);
  assert.equal(ld["@type"], "RealEstateListing");
  assert.equal(ld.name, 'Le "Bernage" </script><script>alert(1)</script> & co');
  assert.equal(ld.url, `${SITE}/p/HE-R001`);
  assert.deepEqual(ld.provider, { "@id": `${SITE}/#agency` }, "the company is the home page's node, not described again");
  assert.equal(ld.mainEntity, undefined, "no rooms to tell");
  assert.deepEqual(JSON.parse(listingMeta(P({ beds: 3, baths: 2, type: "House" }), SITE).jsonLd).mainEntity,
    { "@type": "Accommodation", name: "Le Bernage", accommodationCategory: "House", numberOfBedrooms: 3, numberOfBathroomsTotal: 2 });
  assert.deepEqual(ld.offers, { "@type": "Offer", price: 769000, priceCurrency: "GBP" });
  assert.deepEqual(ld.contentLocation.address, { "@type": "PostalAddress", addressLocality: "St Saviour", addressCountry: "JE" });
  assert.deepEqual(ld.image, [`${SITE}/media/A00001?web`, `${SITE}/media/A00002?web`], "the addresses the page shows");
  const loc = o => JSON.parse(listingMeta(P(o), SITE).jsonLd).contentLocation;
  assert.deepEqual(loc({ parish: null, place: "Tabor Park" }).address, { "@type": "PostalAddress", addressCountry: "JE" }, "free text is not a locality");
  assert.equal(loc({ parish: null, region: "international" }), undefined);
  assert.equal(JSON.parse(listingMeta(P({ salePrice: null }), SITE).jsonLd).offers, undefined);
  const rent = JSON.parse(listingMeta(P({ operation: "rent", salePrice: null, rent: 2500, rentPeriod: "month" }), SITE).jsonLd);
  assert.equal(rent.offers.priceSpecification.unitCode, "MON");
});

test("head tags escape every value for its attribute", () => {
  const m = listingMeta(P({ title: `"><b>x</b>&'`, photos: [{ src: "/media/A00001", alt: `a"b<c` }] }), SITE);
  const html = headTags(m);
  assert.ok(!html.includes("<b>x"));
  assert.ok(html.includes('content="Property for sale in St Saviour, Jersey · £769,000 · &quot;&gt;&lt;b&gt;x&lt;/b&gt;&amp;&#39; · Hampton Estates Jersey"'));
  assert.ok(html.includes('<meta property="og:image:alt" content="a&quot;b&lt;c">'));
  assert.equal(html.match(/<script/g).length, 1); // only the JSON-LD
  for (const t of [`<link rel="canonical" href="${SITE}/p/HE-R001">`, 'property="og:type" content="website"',
    'property="og:site_name" content="Hampton Estates Jersey"', 'name="twitter:card" content="summary_large_image"'])
    assert.ok(html.includes(t), t);
});

test("sitemap: home, catalogue and each listing with its lastmod; robots keeps out /api/ but the page's reads, and lets /admin/ say noindex", () => {
  const xml = sitemapXml([{ id: "HE-R001", updated_at: "2026-10-20T09:00:00.000Z" }, { id: "HE-C002", updated_at: "2026-10-21T09:00:00.000Z" }], SITE);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9" xmlns:image="http:\/\/www.google.com\/schemas\/sitemap-image\/1.1">/);
  assert.ok(xml.includes(`<url><loc>${SITE}/</loc><lastmod>2026-10-21</lastmod></url>\n<url><loc>${SITE}/properties</loc><lastmod>2026-10-21</lastmod></url>`),
    "PUB-22: the Properties page, after home; both change with their newest listing");
  assert.ok(sitemapXml([], SITE).includes(`<url><loc>${SITE}/</loc></url>`), "no date is made up");
  assert.ok(xml.includes(`<url><loc>${SITE}/p/HE-R001</loc><lastmod>2026-10-20</lastmod></url>`));
  assert.ok(xml.includes(`<url><loc>${SITE}/p/HE-C002</loc><lastmod>2026-10-21</lastmod></url>`));
  // A search engine renders the pages, so the public reads they are built from stay open (the longest rule wins).
  assert.equal(robotsTxt(SITE + "/"), "User-agent: *\nAllow: /api/listings\nAllow: /api/config\nAllow: /api/tours\n" +
    `Disallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\nSitemap: ${SITE}/sitemap-old-addresses.xml\n`);
});

test("sitemap: content pages with their review date, categories with the newer of their text and their listings, or not at all", () => {
  const content = [{ path: "/sell", updated: "2026-12-23" }, { path: "/properties/for-sale", op: "sale", updated: "2026-12-23" }, { path: "/properties/to-rent", op: "rent", updated: "2026-12-23" }];
  const xml = sitemapXml([{ id: "HE-R001", updated_at: "2026-10-20T09:00:00.000Z", ops: ["sale"] }, { id: "HE-R002", updated_at: "2026-10-18T09:00:00.000Z", ops: ["sale", "business"] }], SITE, content);
  assert.ok(xml.includes(`<loc>${SITE}/sell</loc><lastmod>2026-12-23</lastmod>`));
  assert.ok(xml.includes(`<loc>${SITE}/properties/for-sale</loc><lastmod>2026-12-23</lastmod>`), "the text is newer");
  assert.ok(sitemapXml([{ id: "HE-R001", updated_at: "2026-12-24T09:00:00.000Z", ops: ["sale"] }], SITE, content)
    .includes(`<loc>${SITE}/properties/for-sale</loc><lastmod>2026-12-24</lastmod>`), "the listing is newer");
  assert.ok(!xml.includes("to-rent"), "no homes to rent now");
});

function world() {
  const env = { ...makeEnv(), SITE_URL: SITE };
  seedListing(env, { title: "Le Bernage", sale_price: 769000, summary: "Three bedrooms", updated_at: "2026-10-20T09:00:00.000Z" });
  seedListing(env, { id: "HE-R002", title: "Draft", published: 0 });
  seedListing(env, { id: "HE-R003", title: "Old", archived_at: "2026-10-07" });
  seedListing(env, { id: "HE-R004", title: "No photo yet" }); // published, but the website doesn't show it
  seedMedia(env);
  return env;
}
const req = (path, host = SITE) => new Request(host + path);

test("listing page: a published listing gets its tags, 200, cached five minutes by default", async () => {
  const r = await listingPage(req("/p/HE-R001"), world(), "HE-R001");
  assert.equal(r.status, 200);
  assert.match(r.title, /^\d-bed .* for sale in St Saviour.* · £769,000 · .*Hampton Estates Jersey$/);
  assert.equal(r.headers.get("cache-control"), "public, max-age=300");
  assert.equal(r.headers.get("x-robots-tag"), null);
  assert.equal(r.siteUrl, SITE, "the base of the page's shared links (meta site-url)");
  for (const t of ['property="og:title"', `property="og:image" content="${SITE}/media/A00001?web"`, 'application/ld+json',
    `<link rel="canonical" href="${SITE}/p/HE-R001">`, 'St Saviour, Jersey, £769,000. Three bedrooms."'])
    assert.ok(r.head.includes(t), t);
  assert.ok(!r.head.includes("noindex"));
});

test("listing page: missing, unpublished, archived or not shown by the website is 404 + noindex, with no metadata", async () => {
  const env = world();
  for (const id of ["HE-R999", "HE-R002", "HE-R003", "HE-R004", "../admin", "he-r001"]) {
    const r = await listingPage(req(`/p/${id}`), env, id);
    assert.equal(r.status, 404, id);
    assert.equal(r.title, "Property not found · Hampton Estates Jersey");
    assert.match(r.main, /<h1>This property is no longer available<\/h1>/);
    assert.equal(r.head, '<meta name="robots" content="noindex">');
    // Default behavior keeps a short cache for a 404.
    assert.equal(r.headers.get("cache-control"), "public, max-age=60", id);
  }
});

test("ANA-10: listing page sends no-store before and after unpublish and republish", async () => {
  const env = world();
  env.ANA10_QR_NO_STORE = '1';
  for (const published of [1, 0, 1]) {
    env.DB.raw.prepare("UPDATE listings SET published = ? WHERE id = ?").run(published, "HE-R001");
    const page = await listingPage(req("/p/HE-R001"), env, "HE-R001");
    assert.equal(page.status, published ? 200 : 404);
    assert.equal(page.headers.get("cache-control"), "no-store");
    if (!published) assert.match(page.title, /^Property not found/);
  }
});

test("ANA-10: GET and HEAD preserve default and gated cache policy for live and missing listings", async () => {
  const env = { ...world(), ASSETS: { fetch: async () => new Response("<!doctype html><title>fixture</title>",
    { headers: { "cache-control": "public, max-age=600" } }) } };
  const previous = globalThis.HTMLRewriter;
  globalThis.HTMLRewriter = class { on() { return this; } transform(response) { return response; } };
  try {
    for (const setting of [undefined, '1']) {
      env.ANA10_QR_NO_STORE = setting;
      for (const [id, status, defaultCache] of [["HE-R001", 200, "public, max-age=300"], ["HE-R002", 404, "public, max-age=60"]]) {
        for (const handler of [listingFn, listingHead]) {
          const method = handler === listingHead ? "HEAD" : "GET";
          const ctx = { request: new Request(`${SITE}/p/${id}`, { method }), env, params: { id } };
          const response = await handler(ctx);
          assert.equal(response.status, status);
          assert.equal(response.headers.get("cache-control"), setting === '1' ? 'no-store' : defaultCache);
          if (handler === listingHead) assert.equal(await response.text(), "");
        }
      }
    }
  } finally {
    if (previous === undefined) delete globalThis.HTMLRewriter;
    else globalThis.HTMLRewriter = previous;
  }
});

test("ANA-10: only the explicit setting changes default listing and missing-page caches", async () => {
  const env = world();
  for (const setting of [undefined, null, '0', 'true', 1]) {
    env.ANA10_QR_NO_STORE = setting;
    const visible = await listingPage(req("/p/HE-R001"), env, "HE-R001");
    const missing = await listingPage(req("/p/HE-R002"), env, "HE-R002");
    assert.equal(visible.headers.get("cache-control"), "public, max-age=300");
    assert.equal(missing.headers.get("cache-control"), "public, max-age=60");
  }
});

test("another host (preview, old domain, the bare domain) is never indexed; URLs still point at SITE_URL", async () => {
  for (const host of ["https://abc123.hamptonjersey.pages.dev", "https://hamptonestatesjersey.com"]) {
    const r = await listingPage(req("/p/HE-R001", host), world(), "HE-R001");
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("x-robots-tag"), "noindex", host);
    assert.ok(r.head.includes(`<link rel="canonical" href="${SITE}/p/HE-R001">`));
  }
});

test("GET /sitemap.xml lists only live listings; GET /robots.txt names it", async () => {
  const env = world();
  seedMedia(env, { id: "A00002", public: 0, position: 1 });
  const s = await sitemap({ request: req("/sitemap.xml"), env });
  assert.equal(s.headers.get("content-type"), "application/xml; charset=utf-8");
  const xml = await s.text();
  assert.ok(xml.includes(`<loc>${SITE}/p/HE-R001</loc><lastmod>2026-10-20</lastmod><image:image><image:loc>${SITE}/media/A00001?web</image:loc></image:image></url>`), "with its public photos");
  assert.equal(xml.match(/<image:loc>/g).length, 1, "a private photo is not listed");
  assert.ok(!xml.includes("HE-R002") && !xml.includes("HE-R003"));
  assert.ok(!xml.includes("HE-R004"), "a listing the website doesn't show (no public photo) is left out, as /p/ 404s it");
  const r = await robots({ request: req("/robots.txt", "http://localhost:8788"), env });
  assert.equal(r.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(r.headers.get("x-robots-tag"), "noindex");
  assert.ok((await r.text()).includes(`Sitemap: ${SITE}/sitemap.xml`));
});

test("home page (S4): its static tags use wrangler.toml's SITE_URL and are the ones the listing page replaces", () => {
  const read = f => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
  const site = read("wrangler.toml").match(/^SITE_URL = "(.+)"$/m)[1];
  assert.equal(site, "https://www.hamptonestatesjersey.com", "PUB-14: the domain serves the app since 1-nov-2026");
  const html = read("site/index.html"), head = html.slice(0, html.indexOf("</head>"));
  // A change of domain changes SITE_URL; the home page's absolute URLs must follow it.
  assert.ok(!head.includes("pages.dev"), "no URL of the old host is left");
  for (const u of head.match(/https:\/\/[^"]*hamptonestatesjersey\.com[^"]*/g))
    assert.ok(u === site || u.startsWith(site + "/"), u);
  assert.ok(head.includes(`<link rel="canonical" href="${site}/">`));
  assert.ok(head.includes(`<title>${pages.TITLES.home}</title>`), "the title the browser sets again on its way back");
  assert.ok(head.includes(`<meta name="site-url" content="${site}">`), "the base of shared links");
  assert.ok(head.includes(`<meta property="og:url" content="${site}/">`));
  assert.ok(head.includes(`<meta property="og:image" content="${site}/og-image.jpg">`));
  const [ld, web] = JSON.parse(head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])["@graph"];
  assert.equal(ld["@type"], "RealEstateAgent");
  assert.equal(ld["@id"], agencyId(site), "the node every other page points to");
  assert.equal(ld.url, site + "/");
  assert.deepEqual([web["@type"], web.publisher], ["WebSite", { "@id": agencyId(site) }]);
  // Only what Hampton has confirmed and the page shows.
  for (const k of ["openingHours", "openingHoursSpecification", "geo", "aggregateRating", "review"]) assert.ok(!(k in ld), k);
  assert.deepEqual(ld.address, { "@type": "PostalAddress", streetAddress: "42 Bath Street", addressLocality: "St Helier",
    addressRegion: "Jersey", postalCode: "JE2 4ST", addressCountry: "JE" });
  // Every metadata tag in the head is one server/seo.js withPageHead removes on a listing or /properties (HOME_TAGS), so none is doubled.
  const tags = head.match(/<(meta|link)\b[^>]*>/g).filter(t => !/charset|viewport|name="(site-url|theme-color)"|rel="(icon|apple-touch-icon|preload)"/.test(t));
  const removed = /<meta name="(description|robots)"|<meta property="og:|<meta name="twitter:|<link rel="canonical"/;
  const sheets = tags.filter(t => /rel="stylesheet"/.test(t));
  assert.deepEqual(tags.filter(t => !removed.test(t)), sheets);
  // The shared one first and the forms' last, to win a tie; between them the app's three views and the content pages' own:
  // each kind of page leaves the other's out (withPageHead; the pages themselves: tests/ssr.e2e.cjs).
  assert.deepEqual(sheets, ['<link rel="stylesheet" href="/base.css">', ...["home", "catalog", "listing"].map(f => `<link rel="stylesheet" href="/${f}.css" data-app>`),
    '<link rel="stylesheet" href="/content.css" data-content>', '<link rel="stylesheet" href="/forms.css">']);
  assert.match(read("server/seo.js"), /page\.shell \? "data-app" : "data-content"/);
  assert.match(read("server/seo.js"), /meta\[name="description"\], meta\[name="robots"\], meta\[property\^="og:"\], meta\[name\^="twitter:"\], link\[rel="canonical"\]/);
});

test("HEAD answers like GET without a body: sitemap, robots, and a listing page whose read failed", async () => {
  for (const [get, head, path] of [[sitemap, sitemapHead, "/sitemap.xml"], [robots, robotsHead, "/robots.txt"]]) {
    const ctx = { request: req(path), env: world() };
    const [g, h] = [await get(ctx), await head(ctx)];
    assert.equal(h.status, g.status);
    assert.deepEqual([...h.headers], [...g.headers]);
    assert.equal(await h.text(), "");
  }
});

test("listing page: if D1 fails, the plain page with a 503, never cached, instead of a platform error", async () => {
  const env = { ...world(), ASSETS: { fetch: async () => new Response("<!doctype html><title>spa</title>",
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=600" } }) } };
  env.DB = { ...env.DB, batch: async () => { throw new Error("D1 is down"); }, prepare: env.DB.prepare.bind(env.DB) };
  const errors = [], log = console.error;
  console.error = (...a) => errors.push(a.join(" "));
  try {
    for (const setting of [undefined, '1']) {
      env.ANA10_QR_NO_STORE = setting;
      const ctx = { request: req("/p/HE-R001"), env, params: { id: "HE-R001" } };
      const r = await listingFn(ctx);
      assert.equal(r.status, 503);
      assert.equal(r.headers.get("cache-control"), "no-store");
      assert.equal(r.headers.get("content-type"), "text/html; charset=utf-8");
      assert.equal(await r.text(), "<!doctype html><title>spa</title>");
      const h = await listingHead(ctx);
      assert.equal(h.status, 503);
      assert.equal(h.headers.get("cache-control"), "no-store");
      assert.equal(await h.text(), "");
    }
  } finally { console.error = log; }
  assert.match(errors[0], /listing page HE-R001 .*D1 is down/);
});

test("PUB-22: /properties has its own title, description and canonical, not the home page's", async () => {
  const env = world(), page = await propertiesPage(new Request(`${SITE}/properties?op=rent`), env);
  assert.equal(page.status, 200);
  assert.equal(page.title, "Jersey Property for Sale and to Rent | Hampton Estates");
  assert.ok(page.head.includes(`<link rel="canonical" href="${SITE}/properties">`), "a choice with nothing to show has no page of its own to point to");
  assert.ok(page.head.includes(`<meta property="og:url" content="${SITE}/properties">`));
  assert.match(page.head, /<meta name="description" content="See every home, business and commercial property/);
  assert.ok(page.head.includes(`<meta property="og:image" content="${SITE}/og-image.jpg">`));
  assert.equal(page.headers.get("x-robots-tag"), null, "indexed on the site's own host");
  assert.equal((await propertiesPage(new Request("https://preview.pages.dev/properties"), env)).headers.get("x-robots-tag"), "noindex");
});

const lds = head => [...head.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(m => JSON.parse(m[1]));
test("/properties lists what it shows, and ?op= points to its category while that has listings", async () => {
  const env = world(), at = async q => { const { head } = await propertiesPage(req("/properties" + q), env); return { canonical: head.match(/rel="canonical" href="([^"]+)"/)[1], ld: lds(head)[0] }; };
  const all = await at("");
  assert.deepEqual(all.ld.mainEntity.itemListElement, [{ "@type": "ListItem", position: 1, url: `${SITE}/p/HE-R001`, name: "Le Bernage" }]);
  assert.equal((await at("?op=rent")).ld.mainEntity.itemListElement.length, 0);
  assert.equal((await at("?op=sale")).canonical, `${SITE}/properties/for-sale`);
  assert.equal((await at("?op=rent")).canonical, `${SITE}/properties`, "an empty category is not indexed");
  for (const q of ["?region=international", "?op=sale&region=international"]) assert.equal((await at(q)).canonical, `${SITE}/properties`, q);
  assert.ok((await listingPage(req("/p/HE-R001"), env, "HE-R001")).main.includes('<a href="/properties/for-sale">Homes for sale</a>'));
  // A house abroad is not on the Jersey page, so its path does not say it is.
  env.DB.raw.prepare("UPDATE listings SET country = 'France' WHERE id = 'HE-R001'").run();
  assert.ok((await listingPage(req("/p/HE-R001"), env, "HE-R001")).main.replace(/\u00a0/g, " ").includes('<li><a href="/properties">Properties</a></li><li aria-current="page">Le Bernage</li>'));
});

test("a listing's breadcrumbs say the same on the page and in its data", async () => {
  const { head, main } = await listingPage(req("/p/HE-R001"), world(), "HE-R001"), [listing, trail] = lds(head);
  assert.equal(listing["@type"], "RealEstateListing");
  assert.equal(trail["@type"], "BreadcrumbList");
  const shown = main.match(/<nav class="wrap crumbs" aria-label="Breadcrumb"><ol>(.*?)<\/ol>/s)[1];
  assert.deepEqual(trail.itemListElement.map(x => x.name), [...shown.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(m => m[1].replace(/<[^>]+>/g, "").replace(/\u00a0/g, " ")));
  assert.deepEqual([...shown.matchAll(/href="([^"]+)"/g)].map(m => SITE + m[1]), trail.itemListElement.slice(0, 2).map(x => x.item));
  assert.equal(trail.itemListElement[2].item, `${SITE}/p/HE-R001`);
});

test("business rent appears in titles without a fictitious structured offer", () => {
  for (const premium of [null, 90000]) {
    const p = P({operation:"business", salePrice:null, premium, rent:1200, rentPeriod:"month"});
    const meta = listingMeta(p, SITE);
    assert.ok(meta.title.includes(L.priceLabel(p)));
    assert.equal(JSON.parse(meta.jsonLd).offers, undefined);
  }
});
