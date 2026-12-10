import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { makeServer } from "../../hermes/key-proxy.mjs";
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { request } from "node:http";
import { fileURLToPath } from "node:url";

// AUT-13, H4: the key's custodian, outside Hermes's container. Hermes calls it with no key; it forwards only the door.
const KEY = "hermes-test-key-hermes-test-key-0123456789";

async function start(access) {
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push({ url, method: init.method, headers: Object.fromEntries(new Headers(init.headers)), body: init.body && Buffer.from(init.body).toString() });
    return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "content-type": "application/json", "set-cookie": "x=1" } });
  };
  const server = makeServer({ origin: "https://app.example", key: KEY, access, fetchFn });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  return { seen, base, close: () => server.close() };
}

test("forwards the door's GET and POST with the key, and nothing of the caller's credentials", async () => {
  const p = await start();
  try {
    const r = await fetch(`${p.base}/api/hermes/news?after=4`, { headers: { authorization: "Bearer stolen", cookie: "__Host-hs=x" } });
    assert.equal(r.status, 201);
    assert.deepEqual(await r.json(), { ok: true });
    assert.equal(r.headers.get("set-cookie"), null, "only the body and its type come back");
    const post = await fetch(`${p.base}/api/hermes/jobs/7/draft`, { method: "POST", body: '{"title":"T"}', headers: { "content-type": "application/json" } });
    assert.equal(post.status, 201);
    assert.equal(p.seen.length, 2);
    assert.equal(p.seen[0].url, "https://app.example/api/hermes/news?after=4");
    assert.equal(p.seen[0].method, "GET");
    assert.equal(p.seen[0].headers.authorization, `Bearer ${KEY}`);
    assert.equal(p.seen[0].headers.cookie, undefined);
    assert.equal(p.seen[0].headers["cf-access-client-id"], undefined, "no Access headers unless configured (PRE-06)");
    assert.equal(p.seen[1].body, '{"title":"T"}');
    assert.equal(p.seen[1].headers["content-type"], "application/json");
  } finally { p.close(); }
});

test("refuses everything else without calling the app", async () => {
  const p = await start();
  try {
    for (const path of ["/api/admin/listings", "/api/hermes", "/api/hermes/../admin/listings", "/api/hermesx/status", "//evil.example/api/hermes/status", "/"])
      assert.equal((await fetch(`${p.base}${path}`)).status, 404, path);
    assert.equal((await fetch(`${p.base}/api/hermes/jobs/1`, { method: "DELETE" })).status, 405);
    assert.equal((await fetch(`${p.base}/api/hermes/pause`, { method: "POST", body: "x".repeat(163841) })).status, 413);
    assert.equal(p.seen.length, 0);
  } finally { p.close(); }
});

// A raw request: headers sent, then `body` written (or nothing), never ended. Resolves with the answer.
function rawPost(base, headers, body) {
  const { port } = new URL(base);
  let req;
  return new Promise((resolve, reject) => {
    req = request({ host: "127.0.0.1", port, method: "POST", path: "/api/hermes/pause", headers }, res => {
      res.resume();
      res.on("end", () => resolve({ status: res.statusCode, connection: res.headers.connection }));
    });
    req.on("error", reject);
    if (body) req.write(body); else req.flushHeaders();
  }).finally(() => req.destroy());
}

test("over the limit, read or declared: 413 and the connection closed, without reading the rest", { timeout: 5000 }, async () => {
  const p = await start();
  try {
    // Chunked, never ended: a proxy that read to the end would never answer.
    assert.deepEqual(await rawPost(p.base, {}, "x".repeat(163841)), { status: 413, connection: "close" });
    // Declared too big, no body sent at all.
    assert.deepEqual(await rawPost(p.base, { "content-length": "999999" }), { status: 413, connection: "close" });
    assert.equal(p.seen.length, 0);
  } finally { p.close(); }
});

test("a caller that hangs up mid-body does not bring the proxy down", { timeout: 5000 }, async () => {
  const p = await start();
  try {
    const { port } = new URL(p.base);
    await new Promise(resolve => {
      const req = request({ host: "127.0.0.1", port, method: "POST", path: "/api/hermes/pause", headers: { "content-length": "1000" } });
      req.on("error", () => {});
      req.write("x".repeat(100));
      setTimeout(() => { req.destroy(); setTimeout(resolve, 100); }, 50);
    });
    assert.equal((await fetch(`${p.base}/api/hermes/status`)).status, 201, "still answering");
  } finally { p.close(); }
});

test("refuses to listen on every interface, however it is written", () => {
  const dir = mkdtempSync(`${tmpdir()}/kp-`), file = `${dir}/key`;
  try {
    writeFileSync(file, KEY);
    const script = fileURLToPath(new URL("../../hermes/key-proxy.mjs", import.meta.url));
    for (const host of ["0.0.0.0", "::", "[::]", "0", "::0", "0:0:0:0:0:0:0:0", ""]) {
      const r = spawnSync(process.execPath, [script], { timeout: 5000, encoding: "utf8",
        env: { APP_ORIGIN: "https://app.example", HERMES_KEY_FILE: file, LISTEN_HOST: host, LISTEN_PORT: "0" } });
      assert.equal(r.status, 1, `LISTEN_HOST=${host}`);
      assert.match(r.stderr, /LISTEN_HOST/, `LISTEN_HOST=${host} says why`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// PRE-06: with Hermes's Access service token configured, every forwarded call carries it; half a configuration stops it.
const ACCESS_ID = `${"a".repeat(32)}.access`, ACCESS_SECRET = "service-secret-for-tests-only-0123456789";
test("adds Hermes's Access service token when configured", async () => {
  const p = await start({ id: ACCESS_ID, secret: ACCESS_SECRET });
  try {
    assert.equal((await fetch(`${p.base}/api/hermes/status`, { headers: { "cf-access-client-id": "caller" } })).status, 201);
    assert.equal(p.seen[0].headers["cf-access-client-id"], ACCESS_ID);
    assert.equal(p.seen[0].headers["cf-access-client-secret"], ACCESS_SECRET);
    assert.equal(p.seen[0].headers.authorization, `Bearer ${KEY}`, "the door's key still goes");
  } finally { p.close(); }
});

test("refuses half an Access configuration", () => {
  const dir = mkdtempSync(`${tmpdir()}/kp-`), file = `${dir}/key`, secret = `${dir}/secret`;
  try {
    writeFileSync(file, KEY); writeFileSync(secret, ACCESS_SECRET);
    const script = fileURLToPath(new URL("../../hermes/key-proxy.mjs", import.meta.url));
    for (const extra of [{ ACCESS_CLIENT_ID: ACCESS_ID }, { ACCESS_CLIENT_SECRET_FILE: secret },
      { ACCESS_CLIENT_ID: "bad", ACCESS_CLIENT_SECRET_FILE: secret }]) {
      const r = spawnSync(process.execPath, [script], { timeout: 5000, encoding: "utf8",
        env: { APP_ORIGIN: "https://app.example", HERMES_KEY_FILE: file, LISTEN_HOST: "127.0.0.1", LISTEN_PORT: "0", ...extra } });
      assert.equal(r.status, 1, JSON.stringify(Object.keys(extra)));
      assert.match(r.stderr, /ACCESS_CLIENT_ID/);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// BUS-28 phase 2: the Hampton Hermes's custodian forwards its photo forms (two images of up to 10 MB) with their boundary.
test("a POST that is a form keeps its boundary; anything else still goes as JSON", async () => {
  const p = await start();
  try {
    const form = new FormData();
    form.append("source_url", "https://agency.example/p/1");
    form.append("file", new Blob([Buffer.from([0xff, 0xd8, 0xff])], { type: "image/jpeg" }), "a.jpg");
    assert.equal((await fetch(`${p.base}/api/hermes/hampton/listings/HE-R001/photos`, { method: "POST", body: form })).status, 201);
    assert.match(p.seen[0].headers["content-type"], /^multipart\/form-data; ?boundary=/);
    assert.match(p.seen[0].body, /name="source_url"\r\n\r\nhttps:\/\/agency\.example\/p\/1/);
    for (const type of ["text/plain", "multipart/form-data", "multipart/form-data; boundary=\"q\"", "multipart/mixed; boundary=x"])
      await fetch(`${p.base}/api/hermes/pause`, { method: "POST", body: "{}", headers: { "content-type": type } });
    assert.deepEqual(p.seen.slice(1).map(s => s.headers["content-type"]), Array(4).fill("application/json"));
  } finally { p.close(); }
});

test("a custodian given a larger limit takes a body up to it, and only up to it", { timeout: 5000 }, async () => {
  const seen = [];
  const server = makeServer({ origin: "https://app.example", key: KEY, maxBody: 300000,
    fetchFn: async (url, init) => { seen.push(init.body.length); return new Response("{}", { status: 201 }); } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/api/hermes/hampton/pause`, { method: "POST", body: "x".repeat(200000) })).status, 201);
    assert.equal((await fetch(`${base}/api/hermes/hampton/pause`, { method: "POST", body: "x".repeat(300001) })).status, 413);
    assert.deepEqual(seen, [200000]);
  } finally { server.close(); }
});
