// Every page of server/content/, for its one-line Function. The words are in the code; only the property categories read
// D1, for their listings, and the pages with a `today`, for what they show of them. An address that is not in PAGES goes on to the static files, which answer 404.
import { PAGES } from "./content/index.js";
import { withListings } from "./content/categories.js";
import { headTags, publicListings, savedSearchesOn, seoHeaders } from "./seo.js";
import { publicPage } from "./public-page.js";
import { agencyId, crumbsLd, itemListLd } from "./ld.js";
import lib from "../site/lib.js";
import pages from "../site/pages.js";

export function contentLd(p, siteUrl, listings = []) {
  const site = siteUrl.replace(/\/+$/, ""), url = site + p.path, agency = { "@id": agencyId(site) };
  const about = { description: p.description, dateModified: p.updated, inLanguage: "en-GB", publisher: agency };
  const nodes = p.type === "Service" ? [
    { "@type": "WebPage", "@id": `${url}#page`, url, name: p.title, ...about, mainEntity: { "@id": `${url}#service` } },
    { "@type": "Service", "@id": `${url}#service`, name: p.h1, serviceType: p.service, description: p.description, url, provider: agency,
      areaServed: { "@type": "Place", name: "Jersey, Channel Islands" } }]
    : p.type === "Article" ? [
    { "@type": "Article", "@id": `${url}#article`, headline: p.h1, ...about, author: agency, datePublished: p.published, mainEntityOfPage: url, image: `${site}/og-image.jpg` }]
    : [{ "@type": p.type, "@id": `${url}#page`, url, name: p.title, ...about,
      ...(/^(About|Contact)Page$/.test(p.type) && { mainEntity: agency }), // the others are about a form or the notice
      ...(p.op && { mainEntity: itemListLd(site, listings) }),
      ...(p.parts && { hasPart: p.parts.map(([name, path]) => ({ "@type": "Article", name, url: site + path })) }) }];
  return { "@context": "https://schema.org", "@graph": [...nodes, crumbsLd(site, p.crumbs)] };
}

// From these pages a listing or the catalogue is a new page (they carry no app), so it is worth fetching when the link is
// pressed. The rules for links to these pages are in index.html, for the whole site.
const PREFETCH = `\n<script type="speculationrules">{"prefetch":[{"where":{"or":[{"href_matches":"/p/*"},{"href_matches":"/properties"}]},"eagerness":"conservative"}]}</script>`;

export async function contentPage(request, env, p) {
  const siteUrl = env.SITE_URL.replace(/\/+$/, ""), headers = seoHeaders(request, env);
  // A listing can be withdrawn at any moment; the words can wait five minutes.
  headers.set("cache-control", p.op || p.today ? "no-store" : "public, max-age=300");
  const [PUB, savedSearches] = p.op ? await Promise.all([publicListings(env), savedSearchesOn(env)]) : [[]], listings = pages.inOrder(PUB.filter(x => pages.inCategory(x, p.op)));
  // The two pages of businesses are in their darker blue, as each of their listings is.
  return { status: 200, headers, siteUrl, title: p.title, shell: true, trade: p.op === "business" || p.path === "/sell-a-business", sheets: p.op ? ["/catalog.css"] : [],
    main: !p.today ? lib.nbHtml(p.op ? withListings(p, PUB, savedSearches) : p.html)
    // Without D1 it says the same, without them.
    : async () => lib.nbHtml(p.today(await publicListings(env).catch(err => { console.error(p.path, err); return []; }), new URL(request.url))),
    // An empty category still answers, but a search result should not lead to it.
    head: (p.op && !listings.length ? '<meta name="robots" content="noindex">\n' : "") + headTags({ title: p.title, description: p.description, canonical: siteUrl + p.path,
      image: `${siteUrl}/og-image.jpg`, imageAlt: "The Hampton Estates logo on a map of Jersey",
      jsonLd: JSON.stringify(contentLd(p, siteUrl, listings)).replace(/</g, "\\u003c") }) + PREFETCH };
}

export async function onRequestGet(ctx) {
  const path = new URL(ctx.request.url).pathname.replace(/\/+$/, ""), p = PAGES.find(x => x.path === path);
  return p ? publicPage(ctx, "content page", () => contentPage(ctx.request, ctx.env, p)) : ctx.next();
}
export const onRequestHead = async ctx => new Response(null, await onRequestGet(ctx));
