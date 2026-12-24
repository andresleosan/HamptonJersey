import { serveMedia } from "../../server/media.js";

export const onRequestGet = ({ request, env, params }) => serveMedia(request, env, params.id);
// Some preview robots ask with HEAD first: the same answer, checks included, without the photo.
export const onRequestHead = async ctx => { const r = await onRequestGet(ctx); await r.body?.cancel(); return new Response(null, r); };
