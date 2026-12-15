// BUS-27 and BUS-09, phase 3 of the Hampton Hermes (plan docs/roadmap/work/BUS-27/fase3.md; Luis's decision 11 of
// 9-dic-2026): the nightly market reading moves from Hermes 2 to this fixed program, with no model and no key of the
// app's door. Every round it asks the market custodian (hermes/mercado.mjs) for the day's channels and reads each one with
// the app's own code reader (server/market-readers), through squid: one request at a time per site, at least the channel's
// min_interval_s (never under 60 s) apart, and each page fetched once. It hands the custodian the whole channel, the pages
// and their adverts in the custodian's contract, or why it could not be read after three tries. The custodian checks
// every advert against the live pages and feeds the app, as it did for Hermes 2. A channel with no code reader is left
// to the app. Logs carry ids, counts and reason codes only. Node 24, no dependencies.
//
// CUSTODIO=http://<custodian>:8789 CUSTODIO_KEY_FILE=<file> NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://<squid>:3128
//   NO_PROXY=<custodian's address> node hermes/lector-mercado.mjs
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { READER_FACTORIES } from "../server/market-readers/index.js";
import { plain } from "./mercado.mjs";

// The custodian refuses a channel that fills its 20 page slots (it may go on beyond them): 19 is the most handed over.
const ROUND_MS = 30 * 60_000, MAX_PAGES = 19, MAX_ADVERTS = 400, MAX_PAGE = 5 * 1024 * 1024, ATTEMPTS = 3, MAX_SLICES = 200;
const PARISHES = ["Grouville", "St Brelade", "St Clement", "St Helier", "St John", "St Lawrence", "St Martin", "St Mary",
  "St Ouen", "St Peter", "St Saviour", "Trinity"];
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const bare = h => h.replace(/^www\./, "");

// One of the 12 parishes as the custodian spells them ("St. Helier" too), else unknown: the custodian refuses a whole
// advert whose parish it does not know.
const parishOf = v => {
  const s = String(v ?? "").trim().replace(/^st\.?\s+/i, "st ").replace(/\s+/g, " ").toLowerCase();
  return PARISHES.find(p => p.toLowerCase() === s) ?? null;
};

// A reader's record in the custodian's contract (hermes/mercado.mjs advert()). The three readers keep homes only.
export const toAdvert = ({ raw = {}, observation: o = {} }) => ({ listing_url: raw.listing_url, price_text: raw.price_text,
  operation: o.operation, use: "residential", parish: parishOf(o.parish), bedrooms: o.bedrooms ?? null,
  bathrooms: o.bathrooms ?? null, parking: o.parking === true ? true : null,
  title: typeof o.title === "string" ? o.title.replace(/\s+/g, " ").trim().slice(0, 120) : null });

// One channel, whole: every slice its reader returns. paced: the last request's time per site, shared by the round.
export async function readChannel(item, { factories = READER_FACTORIES, fetchFn = fetch, wait = sleep, now = Date.now,
  paced = new Map() } = {}) {
  const make = factories[item.source_ref];
  if (!make) return { skip: "no_reader" };
  const gap = Math.max(60, Number(item.min_interval_s) || 60) * 1000, read = new Map();
  const fetchImpl = async (url, init) => {
    if (read.has(url)) return new Response(read.get(url), { status: 200 });
    const site = bare(new URL(url).hostname), since = now() - (paced.get(site) ?? -Infinity);
    if (since < gap) await wait(gap - since);
    paced.set(site, now());
    const res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(30_000) });
    if (res.status !== 200) return res;
    const chunks = [];
    let size = 0;
    for await (const c of res.body ?? []) { // counted as it arrives: a huge answer is cut off, never held whole
      if ((size += c.length) > MAX_PAGE) throw new Error("page too large");
      chunks.push(c);
    }
    const body = new TextDecoder().decode(Buffer.concat(chunks)); // UTF-8 without a BOM, as res.text() reads it
    read.set(url, body);
    return new Response(body, { status: 200, headers: res.headers });
  };
  const reader = make({ fetchImpl }), records = [];
  let cursor = null;
  for (let slice = 0; slice < MAX_SLICES && read.size <= MAX_PAGES; slice++) {
    let page = null;
    for (let attempt = 1; !page; attempt++) {
      const before = new Set(read.keys());
      try { page = await reader.readPage({ cursor, allowed_hosts: item.hosts, allowed_paths: item.paths }); }
      catch (e) {
        for (const url of read.keys()) if (!before.has(url)) read.delete(url); // a retry fetches again what this try read
        if (attempt >= ATTEMPTS) return { fail: e?.code ?? "invalid_response" }; // a SourceReadError's code; a bug reads as invalid
        if (e?.retryAfterS) await wait(Math.min(e.retryAfterS, 900) * 1000); // the site's own Retry-After, 15 minutes at most
      }
    }
    records.push(...page.records);
    if (!page.exhausted) { cursor = page.next_cursor; continue; }
    if (!read.size) return { skip: "no_pages" }; // a sub-channel its root reads
    if (read.size > MAX_PAGES) break;
    // The custodian finds a price only as the page writes it (entities decoded, tags kept): a reader's "£1,460 pcm" from
    // "£1,460 <abbr>pcm</abbr>" goes as "£1,460", or the custodian would refuse the whole channel.
    const texts = [...read.values()].map(plain), literal = p => typeof p === "string" && texts.some(t => t.includes(p));
    const adverts = [...new Map(records.map(toAdvert).map(a => {
      const amount = /^£\s?[\d,]+(?:\.\d{1,2})?/.exec(a.price_text ?? "")?.[0];
      return [a.listing_url, literal(a.price_text) || !literal(amount) ? a : { ...a, price_text: amount }];
    })).values()];
    if (adverts.length > MAX_ADVERTS) break;
    return { pages: [...read.keys()], adverts };
  }
  return { fail: "invalid_response", why: "too_long" }; // never a part of a channel handed over as the whole of it
}

async function custodian(cfg, method, path, body) {
  const r = await cfg.fetchFn(`${cfg.custodio}/mercado/${path}`, { method, signal: AbortSignal.timeout(10 * 60_000),
    headers: { authorization: `Bearer ${cfg.key}`, ...(body && { "content-type": "application/json" }) }, body: body && JSON.stringify(body) });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`custodian answered ${r.status}`), { status: r.status });
  return json;
}

// One round: today's channels the custodian has not queued yet, one after another; each handed over once.
export async function round(cfg) {
  const w = await custodian(cfg, "GET", "trabajo");
  cfg.paced ??= new Map();
  for (const item of w.items ?? []) {
    const name = `${item.source_ref}/${item.channel_id}`, r = await readChannel(item, cfg);
    if (r.skip) { cfg.log(`${name} left to the app: ${r.skip}`); continue; }
    const body = { run_id: w.run_id, source_ref: item.source_ref, channel_id: item.channel_id,
      ...(r.fail ? { fail: r.fail } : { pages: r.pages, adverts: r.adverts }) };
    try {
      const a = await custodian(cfg, "POST", "entregar", body);
      cfg.log(r.fail ? `${name} reported as ${r.fail}${r.why ? ` (${r.why})` : ""}`
        : `${name} read ${r.pages.length} pages, ${r.adverts.length} adverts: queued ${a.queued}, rejected ${a.rejected}`
          + `${a.fail ? `, reported as ${a.fail}` : ""} ${JSON.stringify(a.reasons ?? {})}`);
    } catch (e) { cfg.log(`${name} not handed over (${e.status ?? e.name})`); }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { CUSTODIO: custodio, CUSTODIO_KEY_FILE: keyFile } = process.env;
  const key = keyFile ? readFileSync(keyFile, "utf8").trim() : "";
  if (!/^http:\/\/(10|172\.(1[6-9]|2\d|3[01])|192\.168)(\.\d{1,3}){2,3}:\d{2,5}$/.test(custodio ?? "") || key.length < 32) {
    console.error("Set CUSTODIO (http://<private address>:<port>) and CUSTODIO_KEY_FILE (a key of 32+)");
    process.exit(1);
  }
  const cfg = { custodio, key, fetchFn: fetch, log: m => console.log(`lector-mercado: ${m}`) };
  console.log("Market reader started");
  for (;;) {
    await round(cfg).catch(e => console.error(`lector-mercado: round failed (${e.status ?? e.name})`));
    await sleep(ROUND_MS);
  }
}
