// The content the server puts inside <main>: complete without JavaScript, never private, and with its own answer when D1
// is down. What the browser does with it: tests/pages.test.js; the real rewrite: tests/ssr.e2e.cjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, seedListing, seedMedia } from "./helpers.mjs";
import { homePage, listingPage, propertiesPage, sitemapResponse } from "../../server/seo.js";
import { onRequestGet as propertiesFn } from "../../functions/properties.js";

const SITE = "https://www.hamptonestatesjersey.com", SECRET = "PRIVATE-SENTINEL";
const req = (path, host = SITE) => new Request(host + path);
const down = () => { throw new Error("D1 is down"); };

function world() {
  const env = { ...makeEnv(), SITE_URL: SITE, PUB08_CONTENT_READY: "1" };
  seedListing(env, { summary: "Three bedrooms\nGarden", description: "A <quiet> home.", tour_url: "https://my.matterport.com/show/?m=x" });
  seedListing(env, { id: "HE-R002", title: "Trinity rental", operation: "rent", availability: "to_let", sale_price: null, rent: 1900, rent_period: "month", location: "Trinity" });
  seedListing(env, { id: "HE-R003", title: `Draft ${SECRET}`, published: 0 });
  seedMedia(env);
  seedMedia(env, { id: "A00002", listing_id: "HE-R002" });
  env.DB.raw.prepare("INSERT INTO tours (title, url, published, position, created_at, updated_at) VALUES ('Bath Street tour', 'https://my.matterport.com/show/?m=t', 1, 1, '', '')").run();
  return env;
}
const mains = async env => ({ home: await homePage(req("/"), env).main(), properties: (await propertiesPage(req("/properties"), env)).main,
  sale: (await listingPage(req("/p/HE-R001"), env, "HE-R001")).main, rent: (await listingPage(req("/p/HE-R002"), env, "HE-R002")).main });
const count = (s, re) => (s.match(re) || []).length;

test("each page has one H1, its listings as links and its text, with no JavaScript", async () => {
  const m = await mains(world());
  for (const [name, html] of Object.entries(m)) assert.equal(count(html, /<h1\b/g), 1, name);
  for (const name of ["home", "properties"]) for (const id of ["HE-R001", "HE-R002"]) assert.ok(m[name].includes(`<a class="card" href="/p/${id}">`), name);
  assert.match(m.home, /Gilberto Franco[\s\S]*Joshua Franco/);
  assert.match(m.home, /id="tour3d"/);
  assert.match(m.properties, /<span id="count" class="num">2 properties<\/span>/);
  for (const text of ["<h1>Le Bernage</h1>", "£779,000", "<li>Three bedrooms</li>", '<p class="lead">A &lt;quiet&gt; home.</p>', 'src="/media/A00001?web"', "St Saviour"])
    assert.ok(m.sale.includes(text), text);
  assert.match(m.rent, /£1,900 pcm/);
});

test("/properties is drawn with the choice of its address", async () => {
  const env = world(), { main } = await propertiesPage(req("/properties?op=rent"), env);
  assert.ok(main.includes('href="/p/HE-R002"') && !main.includes('href="/p/HE-R001"'));
  assert.match(main, /href="\/properties\/to-rent" data-op="rent" aria-current="true"/);
  assert.ok(!(await propertiesPage(req('/properties?op="><script>'), env)).main.includes("<script>"));
});

test("private fields, drafts and an address without a valid approval never reach a page or the sitemap", async () => {
  const env = world(), db = env.DB.raw;
  db.prepare(`UPDATE listings SET updated_by=?1, road_name=?1, feat_evidence=?1, feat_outdoor=?1, drive_folder_id=?1,
    rental_licence_ref=?1, energy_certificate_ref=?1`).run(SECRET);
  for (const id of ["HE-R001", "HE-R002"]) db.prepare(`INSERT INTO listing_details (listing_id, building_name_or_number, postcode, developer_name, public_address_snapshot,
    public_address_snapshot_hash, public_address_evidence_ref, public_address_reviewed_by, public_address_reviewed_at)
    VALUES (?1, ?2, ?2, ?2, ?2, ?3, ?2, ?2, ?2)`).run(id, SECRET, "0".repeat(64));
  db.prepare("UPDATE media SET r2_key=id || ?1, thumb_key=id || ?1, source_url=?1, provider=?1, rights_status=?1, created_by=?1").run(SECRET);
  seedMedia(env, { id: "A00009", label: SECRET, public: 0, position: 1 });
  db.prepare("INSERT INTO tours (title, url, published, position, created_at, updated_at) VALUES (?, 'https://my.matterport.com/show/?m=u', 0, 2, '', '')").run(SECRET);
  const pages = { ...await mains(env), sitemap: await (await sitemapResponse(req("/sitemap.xml"), env)).text(),
    head: (await listingPage(req("/p/HE-R001"), env, "HE-R001")).head };
  for (const [name, html] of Object.entries(pages)) {
    assert.ok(html.length > 100, name);
    assert.ok(!html.includes(SECRET), name);
  }
});

test("caching: the home page is checked every time and other hosts are not indexed", async () => {
  assert.equal(homePage(req("/"), world()).headers.get("cache-control"), "no-cache");
  assert.equal(homePage(req("/"), world()).headers.get("x-robots-tag"), null);
  assert.equal(homePage(req("/", "https://preview.pages.dev"), world()).headers.get("x-robots-tag"), "noindex");
  const env = { ...world(), PUB16_TIMED_CLOSURE_READY: "1" };
  assert.equal((await propertiesPage(req("/properties"), env)).headers.get("cache-control"), "no-store", "a listing can be withdrawn on time");
});

test("D1 down: the home page still answers 200 with its H1 and team; /properties answers 503 and is not stored", async t => {
  const env = { ...world(), DB: { prepare: () => ({ bind: down, all: async () => down(), first: async () => down() }), batch: async () => down() },
    ASSETS: { fetch: async () => new Response("<!doctype html><title>plain</title>", { headers: { "content-type": "text/html" } }) } };
  const errors = t.mock.method(console, "error", () => {});
  const page = homePage(req("/"), env), html = await page.main();
  assert.equal(page.status, 200);
  assert.equal(count(html, /<h1\b/g), 1);
  assert.match(html, /Gilberto Franco/);
  assert.ok(!/class="(card|slide|hero)"/.test(html), "no empty carousel");
  const r = await propertiesFn({ request: req("/properties"), env });
  assert.equal(r.status, 503);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(await r.text(), "<!doctype html><title>plain</title>");
  assert.equal(errors.mock.callCount(), 2);
});

test("the home page reads D1 only when its body is read, so HEAD costs nothing", async () => {
  let reads = 0;
  const empty = { bind: () => empty, all: async () => ({ results: [] }), first: async () => null };
  const env = { SITE_URL: SITE, DB: { prepare() { reads++; return empty; }, batch: async () => [{ results: [] }, { results: [] }] } };
  const page = homePage(req("/"), env);
  assert.equal(reads, 0, "main is a function, called when the stream is read");
  await page.main();
  assert.ok(reads > 0);
});
