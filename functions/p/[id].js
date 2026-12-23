import { listingPage, servePage } from "../../server/seo.js";

// S2: the site's index.html with the listing drawn and its own metadata. listingPage (server/seo.js) is unit-tested, the
// rewrite (withPageHead) by the e2e against `wrangler pages dev`.
export const onRequestGet = ctx => servePage(ctx, `listing page ${ctx.params.id}`, () => listingPage(ctx.request, ctx.env, ctx.params.id));
// Link checkers and some preview robots ask with HEAD first: the same answer without the body.
export const onRequestHead = async ctx => new Response(null, await onRequestGet(ctx));
