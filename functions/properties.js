import { propertiesPage } from "../server/seo.js";
import { publicPage } from "../server/public-page.js";

// PUB-22: /properties is the site's index.html with the catalogue drawn and its own title, description and canonical.
export const onRequestGet = ctx => publicPage(ctx, "properties page", () => propertiesPage(ctx.request, ctx.env));
export const onRequestHead = async ctx => new Response(null, await onRequestGet(ctx));
