// JSON-LD shared by every public page. The company is one node, printed once in site/index.html with this @id; every
// other page points to it instead of describing it again.
const base = siteUrl => siteUrl.replace(/\/+$/, "");
export const agencyId = siteUrl => `${base(siteUrl)}/#agency`;

// Inside <script>, "<" as \u003c: no value can close the tag.
export const ldScript = obj => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;

// crumbs: [["Home", "/"], ["Guides", "/guides"], …], the same ones the page shows.
export const crumbsLd = (siteUrl, crumbs) => ({ "@type": "BreadcrumbList", itemListElement: crumbs.map(([name, path], i) =>
  ({ "@type": "ListItem", position: i + 1, name, item: base(siteUrl) + path })) });
