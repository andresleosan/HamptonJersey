import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { PAGES } from "../../server/content/index.js";
import { onRequest } from "../../functions/rental-application.js";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const rules = read("site/_redirects").split("\n").filter(line => line && !line.startsWith("#")).map(line => line.split(/\s+/));

// Like Pages: the first rule that matches wins, and * takes the rest of the path.
const target = path => rules.find(([from]) => from.endsWith("*") ? path.startsWith(from.slice(0, -1)) : from === path)?.[1];

// The listing pages a redirect may name: published on 2026-12-23. The other fifteen old ones answer 404.
const PUBLISHED = ["HE-C005"];
const answers = to => {
  const { pathname } = new URL(to, "https://hampton.test");
  if (pathname === "/") return true;
  if (PAGES.some(p => p.path === pathname)) return true;
  if (pathname.startsWith("/p/")) return PUBLISHED.includes(pathname.slice(3));
  return [`site${pathname}.html`, `functions${pathname}.js`, `functions${pathname}/index.js`]
    .some(file => existsSync(new URL(`../../${file}`, import.meta.url)));
};

test("every redirect is a single 301 to a page that exists", () => {
  assert.ok(rules.length);
  for (const [from, to, status, ...rest] of rules) {
    assert.equal(status, "301", from);
    assert.deepEqual(rest, [], from);
    assert.ok(answers(to), `${from} ends in a 404 at ${to}`);
    assert.equal(target(new URL(to, "https://hampton.test").pathname), undefined, `${from} chains through ${to}`);
  }
});

test("the old Wix pages land where a visitor can carry on", () => {
  const business = "/properties/commercial";
  for (const slug of ["caf%C3%A9-and-accommodation", "newsagents-corner-shop-", "princess-garden---town-centre-restaurant",
    "casa-mia", "corniche-apartments", "22-cleveland-road", "pension-kim-hostel", "retirement-sale", "33-la-colomberie",
    "5-6-peter-street", "sold---bar-cafe-in-historic-central-market", "fully-equipped-cafe", "sid's-continental-takeaway",
    "sold---fish-%26-chip-takeaway", "funchal-paradise", "margarita-stores", "59-62-bath-street",
    "turn-key-ready-salon-in-town-centre", "beresford-market-restaurant", "35-midvale-road"])
    assert.equal(target(`/commercial-properties/${slug}`), business, slug);
  assert.equal(target("/commercial-properties"), business);
  assert.equal(target("/enquiry-commercial"), business);
  assert.equal(target("/enquiry-buying"), "/properties/for-sale");
  assert.equal(target("/enquiry-renting"), "/properties/to-rent");
  assert.equal(target("/commercial-properties/town-restaurant"), "/p/HE-C005");
  assert.equal(target("/residential-dataset/25-roseville-street"), "/properties");
  assert.equal(target("/commercial-dataset/anything"), "/properties");
  for (const live of ["/", "/properties", "/properties/commercial", "/p/HE-C005", "/admin/", "/presentation"]) assert.equal(target(live), undefined, live);
});

test("every address of the temporary sitemap is an old one that redirects, and every exact rule is in it", () => {
  const old = [...read("site/sitemap-old-addresses.xml").matchAll(/<loc>https:\/\/www\.hamptonestatesjersey\.com([^<]+)<\/loc>/g)].map(m => m[1]);
  for (const path of old) assert.ok(target(path), path);
  assert.equal(new Set(old).size, old.length);
  for (const [from] of rules) if (!from.endsWith("*")) assert.ok(old.includes(from), from);
});

test("the not-found page stays out of search, has one heading and links only to pages that exist", () => {
  const html = read("site/404.html");
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.equal(html.match(/<h1/g).length, 1);
  const links = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map(([, href]) => href);
  for (const wanted of ["/", "/properties", "tel:+441534727582"]) assert.ok(links.includes(wanted), wanted);
  for (const href of links) assert.ok(/^(tel:|mailto:|#app$|https:\/\/www\.openstreetmap\.org\/copyright$|\/admin\/$)/.test(href) || answers(href), href);
});

test("the not-found page has the website's menu", () => {
  const menu = html => [...html.match(/<nav[^>]*aria-label="Main">([\s\S]*?)<\/nav>/)[1].matchAll(/<a href="([^"]+)">([^<]+)/g)].map(m => m.slice(1));
  assert.deepEqual(menu(read("site/404.html")), menu(read("site/index.html")));
});

test("the rental application, switched off, is a real 404 with the not-found page", async () => {
  const request = new Request("https://hampton.test/rental-application");
  const env = flag => ({ ADM18_APPLICATION_READY: flag, ASSETS: { fetch: async url => new Response(new URL(url).pathname) } });
  for (const flag of ["0", undefined]) {
    const off = await onRequest({ request, env: env(flag), next: () => assert.fail("the page is off") });
    assert.equal(off.status, 404);
    assert.equal(await off.text(), "/404");
  }
  assert.equal(await onRequest({ request, env: env("1"), next: () => "page" }), "page");
});
