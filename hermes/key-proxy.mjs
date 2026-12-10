// AUT-13, decision H4 (spec 2026-10-31): the custodian of Hampton App's key for Hermes. It runs on the VPS outside
// Hermes's container, on a private network Hermes can reach; Hermes calls it with no key and it forwards only the
// door's GET and POST requests (/api/hermes/...) to the app, adding the key. Node, no dependencies.
//
// APP_ORIGIN=https://<app host> HERMES_KEY_FILE=/run/secrets/hermes_key LISTEN_HOST=<private address> \
//   LISTEN_PORT=8787 node hermes/key-proxy.mjs
// PRE-06: once Cloudflare Access guards the door, add ACCESS_CLIENT_ID=<id>.access and ACCESS_CLIENT_SECRET_FILE=<file>
// (the service token of Hermes's Access application); both or neither.
// BUS-28 phase 2: the Hampton Hermes's custodian also forwards its photo uploads (multipart/form-data, two images of up
// to 10 MB): MAX_BODY_BYTES raises that custodian's limit; every other custodian keeps the default and JSON only.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DOOR = /^\/api\/hermes\/[A-Za-z0-9_/-]+(\?[A-Za-z0-9=&_-]*)?$/; // the raw request line: no "..", "//" or host
const MAX_BODY = 163840; // the door's own limit for a draft
// A form's boundary as browsers and Node write it (RFC 2046: 1-70 of these characters, no quotes needed).
const MULTIPART = /^multipart\/form-data; ?boundary=[0-9A-Za-z'()+_,./:=?-]{1,70}$/;

export function makeServer({ origin, key, access, fetchFn = fetch, maxBody = MAX_BODY }) {
  return createServer(async (req, res) => {
    const reply = (status, body = "", type = "text/plain; charset=utf-8") => res.writeHead(status, { "content-type": type }).end(body);
    if (!DOOR.test(req.url) || req.url.includes("//")) return reply(404, "Not found");
    if (req.method !== "GET" && req.method !== "POST") return reply(405, "Method not allowed");
    // Past the limit (declared or read), 413 and the connection closed: the rest of the body is never read.
    const tooBig = () => { res.writeHead(413, { "content-type": "text/plain; charset=utf-8", connection: "close" })
      .end("Request too large", () => req.destroy()); };
    if (Number(req.headers["content-length"]) > maxBody) return tooBig();
    const chunks = [];
    let size = 0;
    try {
      for await (const c of req) {
        if ((size += c.length) > maxBody) return tooBig();
        chunks.push(c);
      }
    } catch { return res.destroy(); } // the caller hung up mid-body
    try {
      const r = await fetchFn(origin + req.url, {
        method: req.method, redirect: "manual", signal: AbortSignal.timeout(15000),
        headers: { authorization: `Bearer ${key}`, "user-agent": "hampton-hermes-key-proxy",
          ...(access ? { "cf-access-client-id": access.id, "cf-access-client-secret": access.secret } : {}),
          ...(req.method === "POST" ? { "content-type": MULTIPART.test(req.headers["content-type"] ?? "")
            ? req.headers["content-type"] : "application/json" } : {}) },
        body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
      });
      reply(r.status, Buffer.from(await r.arrayBuffer()), r.headers.get("content-type") ?? "application/json");
    } catch { reply(502, "Hampton App did not answer"); }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { APP_ORIGIN: origin, HERMES_KEY_FILE: file, LISTEN_HOST: host, LISTEN_PORT: port = "8787",
    ACCESS_CLIENT_ID: accessId, ACCESS_CLIENT_SECRET_FILE: accessFile, MAX_BODY_BYTES: maxBytes } = process.env;
  const key = file ? readFileSync(file, "utf8").trim() : "";
  if (!/^https:\/\/[^/]+$/.test(origin ?? "") || key.length < 32 || !host) {
    console.error("Set APP_ORIGIN (https://host), HERMES_KEY_FILE (a key of 32+ characters) and LISTEN_HOST (a private address)");
    process.exit(1);
  }
  const access = accessId || accessFile ? { id: accessId ?? "", secret: accessFile ? readFileSync(accessFile, "utf8").trim() : "" } : null;
  if (access && (!/^[0-9a-f]{32}\.access$/.test(access.id) || !access.secret)) {
    console.error("Set both ACCESS_CLIENT_ID (<32 hex>.access) and ACCESS_CLIENT_SECRET_FILE, or neither");
    process.exit(1);
  }
  const stop = why => { console.error(`LISTEN_HOST ${host}: ${why}`); process.exit(1); };
  const maxBody = maxBytes ? Number(maxBytes) : MAX_BODY;
  if (!Number.isInteger(maxBody) || maxBody < 1024 || maxBody > 32 * 1024 * 1024) {
    console.error("MAX_BODY_BYTES must be a whole number of bytes from 1024 to 33554432");
    process.exit(1);
  }
  const server = makeServer({ origin, key, access, maxBody }).on("error", e => stop(e.message));
  server.listen(Number(port), host, () => {
    // Only the private network shared with Hermes: whatever LISTEN_HOST says ("0", "::0", a name…), it exits if it
    // ended up listening on every interface.
    if (["0.0.0.0", "::", "::ffff:0.0.0.0"].includes(server.address().address)) stop("listens on every interface; use the private address");
    console.log(`Forwarding /api/hermes/ to ${origin}`);
  });
}
