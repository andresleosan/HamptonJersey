// BUS-28 phase 2 (10-dic-2026): the Hampton Hermes's custodian lets through only its own door. Loaded before key-proxy.mjs
// with `node --import`, like the VPS's solo-cola.mjs: GET next, and POST check, category and photos of one listing, and
// pause. Never another door (news, status, jobs, imports, mail, market, replies), so its key opens nothing else either.
const ID = "HE-[A-Z]\\d{3,}";
const ROUTES = {
  GET: /^\/api\/hermes\/hampton\/next$/,
  POST: new RegExp(`^/api/hermes/hampton/(?:listings/${ID}/(?:check|category|photos)|pause)$`),
};

export function allowed(url, options = {}, origin = process.env.APP_ORIGIN) {
  const route = ROUTES[(options.method ?? "GET").toUpperCase()];
  if (!route || typeof url !== "string" || !origin || !url.startsWith(`${origin}/`)) return false;
  return route.test(url.slice(origin.length));
}

const realFetch = globalThis.fetch;
globalThis.fetch = (url, options) => allowed(url, options) ? realFetch(url, options)
  : Promise.resolve(new Response("Not allowed: only the Hampton Hermes's door\n", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } }));
