// BUS-28 (BUS28_ARCHIVE_REFRESH_READY): the archive the dedicated Hampton Hermes refreshes. This file holds what the clock
// pass and Hermes's door (routes/hermes-hampton.js) share: a listing's page URL, whether Hermes may read that page, and the
// clock pass that queues, for each new search, the archived listings that fit it (spec: docs/roadmap/work/BUS-28/plan.md).
// The matcher is evaluate() as it is, without the housing gate: a listing with no category can be queued so Hermes can
// propose its category. Nothing here publishes, accepts or sends anything.
import { now } from './http.js';
import { activeSql } from './applicants.js';
import { APPLICANT, LISTING, operationFor } from './match-store.js';
import { evaluate, archiveRefreshReady } from './matching.js';
import { areaPreferenceRank, compareRequirements } from './requirements.js';

export { archiveRefreshReady };
export const RETRY_MS = 24 * 3600e3, SEARCHES_PER_PASS = 1, LISTINGS_PER_SEARCH = 20, URL_CHUNK = 40;
const bare = host => host.toLowerCase().replace(/^www\./, '');

// { host, path, key } of an http(s) page URL, or null: no credentials, no port. key is what two URLs of one page share
// (host without www., path without a trailing slash, query; scheme and fragment left out).
export function normaliseUrl(value) {
  let u; try { u = new URL(String(value).trim()); } catch { return null; }
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port || !u.hostname.includes('.')) return null;
  const path = u.pathname.replace(/\/+$/, '');
  return { host: bare(u.hostname), path, key: `${bare(u.hostname)}${path}${u.search}` };
}

// The line «Original listing <url>» or «Source: <url>» the CSV import writes (server/listing-csv-batch.js).
const ORIGINAL = /^(?:Original listing|Source)[: \t]+(https?:\/\/\S+)[ \t]*$/gmi;
const CHUNK = 90;
// id -> page URL of each listing, by the first source that has one: its description's line, then its research source, then
// the URL claim of the CSV import. rows: { id, description }.
export async function listingUrls(env, rows) {
  const out = new Map();
  for (const r of rows) for (const m of (r.description ?? '').matchAll(ORIGINAL)) if (normaliseUrl(m[1])) { out.set(r.id, m[1]); break; }
  const rest = rows.map(r => r.id).filter(id => !out.has(id));
  for (let i = 0; i < rest.length; i += CHUNK) {
    const ids = JSON.stringify(rest.slice(i, i + CHUNK));
    const [sources, claims] = (await env.DB.batch([
      env.DB.prepare(`SELECT property_id AS id, url FROM research_sources WHERE property_id IN (SELECT value FROM json_each(?))
        AND url IS NOT NULL ORDER BY property_id, source_id`).bind(ids),
      env.DB.prepare(`SELECT listing_id AS id, 'https://' || identity AS url FROM listing_csv_import_keys WHERE kind = 'url'
        AND listing_id IN (SELECT value FROM json_each(?)) ORDER BY listing_id, identity`).bind(ids),
    ])).map(r => r.results);
    for (const r of [...sources, ...claims]) if (!out.has(r.id) && normaliseUrl(r.url)) out.set(r.id, r.url.trim());
  }
  return out;
}

// The channels Hermes may read automatically: reviewed for it (allowed, http) with the review in date. Same test as the
// market sweep's REVIEWED and review dates (server/market-daily-sweep.js). dated = false leaves the dates out: the channels
// that are allowed at all, which is where a listing may be queued; the door serves it only while the review is in date.
export async function allowedChannels(env, ts = now(), dated = true) {
  const { results } = await env.DB.prepare(`SELECT allowed_hosts, allowed_paths FROM market_sources WHERE access_status = 'allowed'
    AND method = 'http'${dated ? ' AND reviewed_at <= ?1 AND review_due_at > ?1' : ' AND ?1 IS NOT NULL'}`).bind(ts).all();
  return results.map(r => ({ hosts: JSON.parse(r.allowed_hosts).map(bare), paths: JSON.parse(r.allowed_paths) }));
}
// Whether the page is on a channel's host and under one of its paths ('/' is all of them).
export function urlAllowed(url, channels) {
  const n = normaliseUrl(url);
  return !!n && channels.some(c => c.hosts.includes(n.host) && c.paths.some(p => {
    const base = String(p).replace(/\/+$/, '');
    return !base || n.path === base || n.path.startsWith(`${base}/`);
  }));
}

// The pass, for the clock (server/jobs.js): switched off it reads and writes nothing. It never changes a listing.
export async function archiveRefreshPass(env, ts = now()) {
  if (!archiveRefreshReady(env)) return null;
  const out = { searches: 0, queued: 0, resolved: 0 };
  // A proposed category that a person has set (the listing has one now) closes its task by its source. Done without setting
  // one is a person's dismissal and stays as it is. 'bus28:category:' is 15 characters.
  out.resolved = (await env.DB.prepare(`UPDATE notifications SET resolved_at = ?, resolved_by = 'system', closed_by_source = 1,
      task_actor = 'system', task_action = 'source_resolved' WHERE resolved_at IS NULL AND task_key GLOB 'bus28:category:*'
      AND EXISTS (SELECT 1 FROM listings l WHERE l.id = substr(notifications.task_key, 16) AND l.housing_category IS NOT NULL)`)
    .bind(ts).run()).meta.changes;
  // No reviewed channel to read now: nothing is crossed this tick, and no search is marked crossed without a chance of a listing.
  if (!(await allowedChannels(env, ts)).length) return out;
  // A listing is queued on any channel that is allowed, in or out of review: one queued during a lapse is served once the review
  // is renewed. A search whose crossing failed (listings = -1) is tried again once its row is 24 hours old.
  const channels = await allowedChannels(env, ts, false), retry = new Date(Date.parse(ts) - RETRY_MS).toISOString();
  const { results: searches } = await env.DB.prepare(`SELECT ${APPLICANT} WHERE ${activeSql('a')} AND a.search_category = 'residential'
    AND NOT EXISTS (SELECT 1 FROM bus28_applicants b WHERE b.applicant_id = a.id AND (b.listings >= 0 OR b.queued_at > ?))
    ORDER BY a.id DESC LIMIT ?`).bind(retry, SEARCHES_PER_PASS).all();
  const archived = new Map(), usable = new Map();
  for (const a of searches) {
    try {
      const op = operationFor(a);
      // Not those a page check already found let, sold, withdrawn or gone.
      if (op && !archived.has(op)) archived.set(op, (await env.DB.prepare(`SELECT ${LISTING} FROM listings WHERE archived_at IS NOT NULL
        AND use = 'residential' AND availability IN ('for_sale', 'to_let') AND operation = ? AND (country IS NULL OR country = 'Jersey')
        AND (currency IS NULL OR currency IN ('GBP', 'EUR')) AND id NOT IN (SELECT listing_id FROM bus28_checks
          WHERE state IN ('let', 'sold', 'withdrawn', 'gone'))`).bind(op).all()).results);
      // As the matcher would see them live (archived_at null, which every current search needs to pass), with no must-have
      // failing, best fit first by the matcher's own order.
      const ranked = (archived.get(op) ?? []).flatMap(l => {
        const r = evaluate(a, { ...l, archived_at: null });
        return r.pass && r.requirements_rank < 2
          ? [{ listing_id: l.id, requirements_rank: r.requirements_rank, score: r.score, area_preference_rank: areaPreferenceRank(a, l) }] : [];
      }).sort(compareRequirements);
      // Only those Hermes could read: a usable URL on a reviewed channel. Read in chunks, so the whole archive is not.
      const picked = [];
      for (let i = 0; i < ranked.length && picked.length < LISTINGS_PER_SEARCH; i += URL_CHUNK) {
        const chunk = ranked.slice(i, i + URL_CHUNK).filter(x => !usable.has(x.listing_id));
        if (chunk.length) {
          const { results } = await env.DB.prepare('SELECT id, description FROM listings WHERE id IN (SELECT value FROM json_each(?))')
            .bind(JSON.stringify(chunk.map(x => x.listing_id))).all();
          const urls = await listingUrls(env, results);
          for (const x of chunk) usable.set(x.listing_id, urls.has(x.listing_id) && urlAllowed(urls.get(x.listing_id), channels) ? urls.get(x.listing_id) : null);
        }
        for (const x of ranked.slice(i, i + URL_CHUNK)) if (usable.get(x.listing_id) && picked.length < LISTINGS_PER_SEARCH) picked.push(x.listing_id);
      }
      await env.DB.batch([...picked.map(id => env.DB.prepare(`INSERT INTO bus28_queue (applicant_id, listing_id, queued_at, url, host)
          VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`).bind(a.id, id, ts, usable.get(id), normaliseUrl(usable.get(id)).host)),
        // A row of a failed crossing (-1) is replaced by the result; any other stands.
        env.DB.prepare(`INSERT INTO bus28_applicants (applicant_id, queued_at, listings) VALUES (?, ?, ?) ON CONFLICT (applicant_id)
          DO UPDATE SET queued_at = excluded.queued_at, listings = excluded.listings WHERE bus28_applicants.listings < 0`)
          .bind(a.id, ts, picked.length)]);
      out.searches++; out.queued += picked.length;
    } catch {
      // One search that cannot be crossed never blocks the pass: it is recorded as failed (-1), and tried again after 24 hours.
      console.error('Archive refresh not recorded for one search'); // no person or listing in the logs
      try { await env.DB.prepare(`INSERT INTO bus28_applicants (applicant_id, queued_at, listings) VALUES (?, ?, -1) ON CONFLICT (applicant_id)
        DO UPDATE SET queued_at = excluded.queued_at WHERE bus28_applicants.listings < 0`).bind(a.id, ts).run(); }
      catch { console.error('Archive refresh could not mark a search'); }
    }
  }
  return out;
}
