import { homePage, servePage } from "../server/seo.js";

// The home page with its content already drawn, for crawlers that run no JavaScript and for a faster first view.
export const onRequestGet = ctx => servePage(ctx, "home page", () => homePage(ctx.request, ctx.env));
export const onRequestHead = async ctx => new Response(null, await onRequestGet(ctx));
