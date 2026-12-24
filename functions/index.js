import { homePage } from "../server/seo.js";
import { publicPage } from "../server/public-page.js";

// The home page with its content already drawn, for crawlers that run no JavaScript and for a faster first view.
export const onRequestGet = ctx => publicPage(ctx, "home page", () => homePage(ctx.request, ctx.env));
export const onRequestHead = async ctx => new Response(null, await onRequestGet(ctx));
