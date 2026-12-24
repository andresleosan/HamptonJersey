// The way out of every public HTML page: one address for each (no final slash) and the headers they all share.
// Functions answer before site/_redirects and site/_headers are read, so neither file can do this for them.
import { seoHeaders, servePage } from "./seo.js";

// Kept equal to site/_headers, which covers the static files. One week, for this host only: if the domain ever has to be
// served without HTTPS (it is still managed at Wix), browsers forget it in days. Raise it to a year once that is settled.
export const HSTS = "max-age=604800";

export async function publicPage(ctx, label, build) {
  const url = new URL(ctx.request.url), path = url.pathname.replace(/\/+$/, "");
  let response;
  if (path && path !== url.pathname) {
    url.pathname = path;
    response = new Response(null, { status: 301, headers: seoHeaders(ctx.request, ctx.env) });
    response.headers.set("location", url.href);
  } else {
    response = await servePage(ctx, label, build);
    response.headers.set("content-language", "en-GB");
  }
  response.headers.set("strict-transport-security", HSTS);
  return response;
}
