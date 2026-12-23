// Every page of server/content/, for its one-line Function. No D1: the words are in the code. An address that is not in
// PAGES goes on to the static files, which answer 404.
import { PAGES } from "./content/index.js";
import { headTags, seoHeaders, servePage } from "./seo.js";
import { agencyId, crumbsLd } from "./ld.js";

export function contentLd(p, siteUrl) {
  const site = siteUrl.replace(/\/+$/, ""), url = site + p.path, agency = { "@id": agencyId(site) };
  const about = { description: p.description, dateModified: p.updated, inLanguage: "en-GB", publisher: agency };
  const nodes = p.type === "Service" ? [
    { "@type": "WebPage", "@id": `${url}#page`, url, name: p.title, ...about, mainEntity: { "@id": `${url}#service` } },
    { "@type": "Service", "@id": `${url}#service`, name: p.h1, serviceType: p.service, description: p.description, url, provider: agency,
      areaServed: { "@type": "Place", name: "Jersey, Channel Islands" } }]
    : p.type === "Article" ? [
    { "@type": "Article", "@id": `${url}#article`, headline: p.h1, ...about, author: agency, mainEntityOfPage: url, image: `${site}/og-image.jpg` }]
    : [{ "@type": p.type, "@id": `${url}#page`, url, name: p.title, ...about,
      ...(p.type === "CollectionPage" ? {} : { mainEntity: agency }),
      ...(p.parts && { hasPart: p.parts.map(([name, path]) => ({ "@type": "Article", name, url: site + path })) }) }];
  return { "@context": "https://schema.org", "@graph": [...nodes, crumbsLd(site, p.crumbs)] };
}

export function contentPage(request, env, p) {
  const siteUrl = env.SITE_URL.replace(/\/+$/, ""), headers = seoHeaders(request, env);
  headers.set("cache-control", "public, max-age=300");
  return { status: 200, headers, siteUrl, title: p.title, shell: true, main: p.html,
    head: `<link rel="stylesheet" href="/content.css">\n` + headTags({ title: p.title, description: p.description, canonical: siteUrl + p.path,
      image: `${siteUrl}/og-image.jpg`, imageAlt: "A country house in Jersey with a courtyard garden and a conservatory",
      jsonLd: JSON.stringify(contentLd(p, siteUrl)).replace(/</g, "\\u003c") }) };
}

export async function onRequestGet(ctx) {
  const path = new URL(ctx.request.url).pathname.replace(/\/$/, ""), p = PAGES.find(x => x.path === path);
  return p ? servePage(ctx, "content page", () => contentPage(ctx.request, ctx.env, p)) : ctx.next();
}
export const onRequestHead = async ctx => new Response(null, await onRequestGet(ctx));
