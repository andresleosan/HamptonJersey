import { fail, json, readJson } from '../http.js';
import { acceptDirectoryManifest, claimSourcePage, closeInventoryRun, createInventoryRun, getInventoryCoverage,
  listDirectoryManifests, listInventoryRuns, transitionInventoryRun } from '../market-inventory-store.js';
import { getSourceAccess, reviewSourceAccess } from '../market-source-policy.js';
import { manualScopeAllows, prepareManualObservationPage } from '../market-manual-contract.js';
import { ingestManualObservationPage } from '../market-observation-ingest.js';
import { decideIdentity, readIdentityReview, readMarketHomesPage, undoIdentityDecision } from '../market-identity.js';
import { marketHomeFacts, marketMatchingEnabled } from '../match-store.js';
import { activeSql } from '../applicants.js';
import { SUB_CHANNEL, sweepReady } from '../market-daily-sweep.js';

const uuid = '[0-9a-fA-F-]{36}';
const allowedKeys = (object, keys) => object && typeof object === 'object' && !Array.isArray(object) &&
  Object.keys(object).every(key => keys.includes(key));

async function runs({ request, env }) {
  const after = new URL(request.url).searchParams.get('after');
  return json(await listInventoryRuns(env, after));
}

async function create({ request, env, admin }) {
  const body = await readJson(request, 16384);
  if (!allowedKeys(body, ['kind','manifest_revision','operation_id'])) fail(400, 'Invalid inventory request');
  const { id, kind, jersey_day, status, version, created_at } = await createInventoryRun(env, body, admin);
  return json({ run: { id, kind, jersey_day, status, version, created_at } }, 201);
}

async function coverage({ request, env, params }) {
  const after = new URL(request.url).searchParams.get('after');
  return json(await getInventoryCoverage(env, { run_id: params[0], after }));
}

async function transition({ request, env, params, admin }) {
  const body = await readJson(request, 16384);
  if (!allowedKeys(body, ['version','operation_id'])) fail(400, 'Invalid inventory request');
  const run = params[1] === 'close' ? await closeInventoryRun(env, { version: body.version, run_id: params[0] })
    : await transitionInventoryRun(env, { ...body, run_id: params[0], action: params[1] }, admin);
  return json({ run });
}

// BUS-06: the directory enters only here, as the exact text an admin confirmed by its fingerprint.
async function manifests({ env }) {
  return json(await listDirectoryManifests(env));
}
async function acceptManifest({ request, env, admin }) {
  const body = await readJson(request, 1048576);
  if (!allowedKeys(body, ['manifest','sha256'])) fail(400, 'Invalid inventory request');
  const { replayed, ...manifest } = await acceptDirectoryManifest(env, body, admin);
  return json({ manifest }, replayed ? 200 : 201);
}

// BUS-06/BUS-09: a batch of listings typed in by staff for one reviewed channel. Never a reader: it
// fetches nothing, and it cannot declare a channel fully read.
async function manualPage({ request, env, admin }) {
  const body = await readJson(request, 131072);
  if (!allowedKeys(body, ['schema_version','run_id','source_ref','channel_id','policy_version','page_key','observed_at','records']) ||
      body.schema_version !== 1 || typeof body.run_id !== 'string' || !new RegExp(`^${uuid}$`).test(body.run_id))
    fail(400, 'Invalid manual observation page');
  const { run_id, source_ref, channel_id } = body;
  // BUS-19 decides: the version the admin saw must still be the effective manual decision.
  const decision = await getSourceAccess(env, source_ref, channel_id);
  const sourceRun = await primary(env.DB).prepare('SELECT cursor FROM market_source_runs WHERE run_id=? AND source_ref=? AND channel_id=?')
    .bind(run_id, source_ref, channel_id).first();
  if (!sourceRun) fail(404, 'Inventory run or channel not found');
  const page = { page_key: body.page_key, cursor: sourceRun.cursor, next_cursor: body.page_key, exhausted: false,
    observed_at: body.observed_at, records: body.records };
  // Everything is checked before the channel is taken, so a refused batch does not use up its interval.
  const urls = prepareManualObservationPage(page).records.map(record => record.raw.listing_url);
  if (decision.version !== body.policy_version || decision.method !== 'manual' || !['allowed','manual_only'].includes(decision.status))
    fail(409, 'This channel is not open for manual upload');
  if (!manualScopeAllows(JSON.stringify(decision.allowed_hosts), JSON.stringify(decision.allowed_paths), urls))
    fail(400, 'Listing links must be on the hosts and paths reviewed for this channel');
  const lease = await claimSourcePage(env, { run_id, source_ref, channel_id });
  await ingestManualObservationPage(env, { lease, page }, admin);
  return json({ accepted: true, records: urls.length }, 201);
}

// Cursor contains only public source/channel identifiers, never evidence references.
const identifier = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value);
const encodeCursor = pair => btoa(encodeURIComponent(JSON.stringify(pair))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function decodeCursor(raw) {
  if (raw === null) return null;
  if (typeof raw !== 'string' || raw.length > 8192 || !/^[A-Za-z0-9_-]+$/.test(raw)) fail(400, 'Invalid source cursor');
  try {
    const pair = JSON.parse(decodeURIComponent(atob(raw.replace(/-/g, '+').replace(/_/g, '/'))));
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(identifier) || encodeCursor(pair) !== raw) throw new Error();
    return pair;
  } catch { fail(400, 'Invalid source cursor'); }
}
const primary = db => typeof db.withSession === 'function' ? db.withSession('first-primary') : db;
// BUS-19: a channel is as open as its review is today: in force, not yet due again and on an accepted directory.
// On s (market_sources) and m (its directory).
const OPEN_STATUS = `CASE WHEN s.access_status IN ('allowed','manual_only') AND
        (s.reviewed_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') OR s.review_due_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
         OR (s.source_kind='external' AND (m.status IS NULL OR m.status<>'accepted')))
        THEN 'pending' ELSE s.access_status END`;
const OPEN_METHOD = `CASE WHEN s.access_status IN ('allowed','manual_only') AND
        s.reviewed_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') AND s.review_due_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (s.source_kind='internal' OR m.status='accepted') THEN s.method ELSE NULL END`;
async function sources({ request, env }) {
  const after = decodeCursor(new URL(request.url).searchParams.get('after'));
  const db = primary(env.DB);
  const { results } = await db.prepare(`SELECT s.source_ref,s.channel_id,s.source_kind,s.source_class,s.next_action,s.policy_version AS version,
      ${OPEN_STATUS} AS status,
      ${OPEN_METHOD} AS method,
      s.reviewed_at AS checked_at,s.review_due_at
    FROM market_sources s LEFT JOIN market_directory_manifests m ON m.revision=s.directory_revision
    WHERE (? IS NULL OR s.source_ref>? OR (s.source_ref=? AND s.channel_id>?))
    ORDER BY s.source_ref,s.channel_id LIMIT 51`).bind(after?.[0] ?? null, after?.[0] ?? null, after?.[0] ?? null, after?.[1] ?? null).all();
  const page = results.slice(0, 50), last = page.at(-1);
  return json({ sources: page, next: results.length > 50 ? encodeCursor([last.source_ref,last.channel_id]) : null });
}

// BUS-26: the directory names a source src-<its name in lower case, without accents or apostrophes, words joined by
// hyphens>. A name written that way.
const sourceName = name => name.normalize('NFD').replace(/[\u0300-\u036f'\u2019]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');
// The agency's record in the advertisers directory (AGE-04), which no table links to its source: the advertiser with
// the same name or, failing that, the only one whose name starts the source's or is started by it, word by word. Two
// candidates link none, and a person is never matched. Only id and name: its contacts stay in the directory.
function advertiserOf(sourceRef, advertisers) {
  const name = sourceRef.replace(/^src-/, ''), same = advertisers.filter(a => a.key === name);
  const found = same.length ? same : advertisers.filter(a => a.key && (name.startsWith(`${a.key}-`) || a.key.startsWith(`${name}-`)));
  return found.length === 1 ? { id: found[0].id, name: found[0].name } : null;
}
// The Channels page. Every agency of the directory (a source_ref) with its channels, in one answer. For each channel:
// its access as reviewed, its last full read with the adverts that read gave (0 when it found none), the adverts
// recorded so far when it was never read in full (uploaded by hand, a read not finished), and the sweep's last result
// on it. A channel never read has no count (NULL), never 0. sub: a sub-page of a site the agency's channel at "/"
// reads whole. market_source_runs has no index by channel: one grouped scan finds each channel's last full pass
// (SQLite takes run_id from the row of the MAX). The sweep's attempts are read only while it is on (migration 0095).
async function channels({ env }) {
  const sweep = sweepReady(env), db = primary(env.DB);
  const [{ results }, { results: advertisers }] = await db.batch([db.prepare(`SELECT s.source_ref,s.channel_id,${OPEN_STATUS} AS status,
      ${OPEN_METHOD} AS method,s.allowed_hosts,s.allowed_paths,${SUB_CHANNEL} AS sub,f.at AS last_full_pass_at,
      CASE WHEN f.run_id IS NOT NULL THEN (SELECT COUNT(DISTINCT o.external_key) FROM market_pages p JOIN market_observations o ON o.page_id=p.id
        WHERE p.run_id=f.run_id AND p.source_ref=s.source_ref AND p.channel_id=s.channel_id AND o.deleted_tombstone=0) END AS listings,
      CASE WHEN f.run_id IS NULL THEN (SELECT COUNT(DISTINCT o.external_key) FROM market_observations o
        WHERE o.source_ref=s.source_ref AND o.channel_id=s.channel_id AND o.deleted_tombstone=0) END AS recorded,
      ${sweep ? 'a.outcome,a.at' : 'NULL'} AS attempted_at
    FROM market_sources s LEFT JOIN market_directory_manifests m ON m.revision=s.directory_revision
    LEFT JOIN (SELECT source_ref,channel_id,run_id,MAX(last_full_pass_at) AS at FROM market_source_runs WHERE status='complete'
      GROUP BY source_ref,channel_id) f ON f.source_ref=s.source_ref AND f.channel_id=s.channel_id
    ${sweep ? `LEFT JOIN (SELECT source_ref,channel_id,outcome,MAX(attempted_at) AS at FROM market_sweep_attempts
      GROUP BY source_ref,channel_id) a ON a.source_ref=s.source_ref AND a.channel_id=s.channel_id` : ''}
    WHERE s.source_kind='external' ORDER BY s.source_ref,s.channel_id`),
    db.prepare("SELECT id,name FROM advertisers WHERE kind<>'individual' ORDER BY id")]);
  for (const a of advertisers) a.key = sourceName(a.name);
  const agencies = [];
  for (const c of results) {
    if (agencies.at(-1)?.source_ref !== c.source_ref)
      agencies.push({ source_ref: c.source_ref, advertiser: advertiserOf(c.source_ref, advertisers), channels: [] });
    agencies.at(-1).channels.push({ channel_id: c.channel_id, status: c.status, method: c.method, hosts: JSON.parse(c.allowed_hosts),
      paths: JSON.parse(c.allowed_paths), sub: c.method === 'http' && !!c.sub, last_full_pass_at: c.last_full_pass_at,
      listings: c.listings, recorded: c.recorded || null,
      last_attempt: c.attempted_at ? { outcome: c.outcome, at: c.attempted_at } : null });
  }
  return json({ agencies });
}
async function sourceDetail({ request, env }) {
  const query = new URL(request.url).searchParams;
  const source = query.get('source_ref'), channel = query.get('channel_id');
  const decision = await getSourceAccess(env, source, channel);
  if (decision.version === null) fail(404, 'Source channel not found');
  return json({ decision });
}
async function sourceReview({ request, env, admin }) {
  const body = await readJson(request, 16384);
  const fields = ['source_ref','channel_id','version','operation_id','source_class','status','method','allowed_hosts','allowed_paths',
    'allowed_redirect_hosts','min_interval_s','evidence_ref','retention_ref','review_due_at'];
  if (!allowedKeys(body, fields)) fail(400, 'Invalid source access review');
  const { version, ...input } = body;
  const receipt = await reviewSourceAccess(env, input, admin, version);
  // An idempotent replay can refer to a historical grant after revocation. Return
  // the current effective decision and retain the committed version separately.
  const decision = await getSourceAccess(env, input.source_ref, input.channel_id);
  return json({ decision, recorded_version: receipt.version });
}

// BUS-10: possible duplicate homes across sources, decided by a person. These routes are absent unless the
// deployment has migrations 0050 and 0068 and sets BUS10_IDENTITY_READY.
const identity = handler => context => context.env.BUS10_IDENTITY_READY === '1' ? handler(context) : fail(404, 'Not found');
const identityBody = async (request, keys) => {
  const body = await readJson(request, 4096);
  if (!allowedKeys(body, keys)) fail(400, 'Invalid identity request');
  return body;
};
async function identityReview({ env }) {
  return json(await readIdentityReview(env));
}
async function identityDecision({ request, env, admin }) {
  const body = await identityBody(request, ['action','left_observation_id','right_observation_id','operation_id']);
  const { replayed, ...receipt } = await decideIdentity(env, body, admin);
  return json(receipt, replayed ? 200 : 201);
}
async function identityUndo({ request, env, admin }) {
  const { replayed, ...receipt } = await undoIdentityDecision(env, await identityBody(request, ['decision_id','operation_id']), admin);
  return json(receipt);
}

// BUS-03: the homes of the common inventory, newest reading first, 25 a page, each with its adverts, the facts they
// agree on, the listing a person linked it to (BUS-07, which is matched instead) and every active home search that kept
// a result for it (meets, to confirm or alternative), with what it does not meet. The page is worked out in SQL; the
// inventory is never read whole. Absent unless market matching is on.
const HOMES_PAGE = 25;
function homeCursor(raw) {
  if (raw === null) return null;
  try {
    if (raw.length > 8192 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw new Error();
    const c = JSON.parse(decodeURIComponent(atob(raw.replace(/-/g, '+').replace(/_/g, '/'))));
    if (Array.isArray(c) && c.length === 3 && c.every(v => typeof v === 'string' && v.length <= 4096) && encodeCursor(c) === raw) return c;
  } catch { /* refused below */ }
  fail(400, 'Invalid inventory cursor');
}
async function marketHomes({ request, env }) {
  if (!marketMatchingEnabled(env)) fail(404, 'Not found');
  const query = new URL(request.url).searchParams;
  if ([...query.keys()].some(k => k !== 'after') || query.getAll('after').length > 1) fail(400, 'Invalid inventory request');
  const after = homeCursor(query.get('after'));
  // Switched on before migration 0083: the screen is absent, as when off.
  const { homes, open_sources, more } = await readMarketHomesPage(env, after, HOMES_PAGE)
    .catch(e => { if (/no such table/.test(e?.message ?? '')) fail(404, 'Not found'); throw e; });
  const { results } = homes.length ? await primary(env.DB).prepare(`SELECT m.home_key,m.operation,m.applicant_id,c.name,m.result,
      m.score,m.checks,m.observed_at,m.changed_at,a.search_category FROM market_matches m JOIN applicants a ON a.id=m.applicant_id
      JOIN contacts c ON c.id=a.contact_id WHERE ${activeSql('a')}
      AND (m.home_key,m.operation) IN (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))
    ORDER BY m.requirements_rank,m.score DESC,m.applicant_id`).bind(JSON.stringify(homes.map(h => [h.home, h.operation]))).all() : { results: [] };
  const last = homes.at(-1);
  return json({ summary: { open_sources },
    homes: homes.map(h => {
      const { facts, disagree } = marketHomeFacts(h);
      // A home linked to a listing is matched through the listing; a result from before the link is not shown, nor one
      // of a search of another kind than the home (BUS-12).
      const kind = h.commercial ? 'commercial' : 'residential';
      const searches = h.listing_id ? [] : results.filter(r => r.home_key === h.home && r.operation === h.operation && r.search_category === kind)
        .map(({ home_key, operation, checks, search_category, ...r }) => ({ ...r, checks: JSON.parse(checks).filter(c => c.result !== 'meets') }));
      return { key: h.home, operation: h.operation, listing_id: h.listing_id, observed_at: h.observed_at, facts, disagree,
        publications: h.publications, searches };
    }),
    next: more ? encodeCursor([last.observed_at ?? '', last.home, last.operation]) : null });
}

export default [
  ['GET', /^\/admin\/market\/homes$/, marketHomes, true],
  ['GET', /^\/admin\/market\/sources$/, sources, true],
  ['GET', /^\/admin\/market\/channels$/, channels, true],
  ['GET', /^\/admin\/market\/sources\/detail$/, sourceDetail, true],
  ['POST', /^\/admin\/market\/sources\/review$/, sourceReview, true],
  ['GET', /^\/admin\/market\/runs$/, runs, true],
  ['POST', /^\/admin\/market\/runs$/, create, true],
  ['GET', new RegExp(`^/admin/market/runs/(${uuid})/coverage$`), coverage, true],
  ['POST', new RegExp(`^/admin/market/runs/(${uuid})/(pause|resume|close)$`), transition, true],
  ['GET', /^\/admin\/market\/manifests$/, manifests, true],
  ['POST', /^\/admin\/market\/manifests$/, acceptManifest, true],
  ['POST', /^\/admin\/market\/manual-pages$/, manualPage, true],
  ['GET', /^\/admin\/market\/identity$/, identity(identityReview), true],
  ['POST', /^\/admin\/market\/identity\/decisions$/, identity(identityDecision), true],
  ['POST', /^\/admin\/market\/identity\/undo$/, identity(identityUndo), true],
];
