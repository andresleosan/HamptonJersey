import { PAGES } from "../server/content/index.js";
import { PHONE } from "../server/content/layout.js";
import { seoHeaders } from "../server/seo.js";

// A plain index of the site in the llms.txt format: facts and links, the same ones the pages show.
export const llmsTxt = siteUrl => {
  const site = siteUrl.replace(/\/+$/, "");
  const line = p => `- [${p.h1}](${site}${p.path}): ${p.summary}`;
  const guides = PAGES.filter(p => p.path.startsWith("/guides")), property = PAGES.filter(p => p.op), rest = PAGES.filter(p => !guides.includes(p) && !p.op);
  return `# Hampton Estates Jersey

> Family-run estate agency in St Helier, Jersey, Channel Islands, founded in 1982. It sells homes, lets homes, sells businesses and gives free valuations.

- Address: 42 Bath Street, St Helier, Jersey JE2 4ST, Channel Islands
- Telephone: ${PHONE} (from abroad +44 1534 727582)
- Viewings: Monday to Saturday, in person or by live video

## Property

- [Current properties](${site}/properties): homes for sale, homes to rent and businesses for sale, updated as they change.
${property.map(line).join("\n")}

## Services and company

${rest.map(line).join("\n")}

## Guides

${guides.map(line).join("\n")}
`;
};

export function onRequestGet({ request, env }) {
  const headers = seoHeaders(request, env, "text/plain; charset=utf-8");
  headers.set("cache-control", "public, max-age=300");
  return new Response(llmsTxt(env.SITE_URL), { headers });
}
export const onRequestHead = async ctx => new Response(null, await onRequestGet(ctx));
