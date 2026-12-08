// BUS-26: the Channels page's reading route. Made-up agencies read by a fixture reader: no real source, network or person.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, adminCookie } from './helpers.mjs';
import { SourceReadError, marketSweepPass } from '../../server/market-daily-sweep.js';

const REVISION = 'rev-1', PAST = '2000-01-01T00:00:00.000Z', FAR = '2999-01-01T00:00:00.000Z';
function world() {
  const env = makeEnv();
  Object.assign(env, { MARKET_INVENTORY_READY: '1', BUS08_SWEEP_READY: '1' });
  env.DB.raw.prepare("INSERT INTO market_directory_manifests VALUES (?,?,?,'fixture','accepted')").run(REVISION, 'a'.repeat(64), PAST);
  return env;
}
const host = source => `${source.replace(/^src-/, '')}.example.test`;
// One channel of the directory as its review left it: pending (not reviewed), or allowed, manual_only, denied or paused.
// site: the host and path reviewed, which a channel read over HTTP always has.
function channel(env, source, id, { status = 'allowed', path = '/', due = FAR, site = status === 'allowed' } = {}) {
  if (status === 'pending') return env.DB.raw.prepare(`INSERT INTO market_sources(source_ref,channel_id,directory_revision,source_kind,
    source_class) VALUES (?,?,?,'external','unclassified')`).run(source, id, REVISION);
  env.DB.raw.prepare(`INSERT INTO market_sources(source_ref,channel_id,directory_revision,source_kind,source_class,access_status,method,
    policy_version,evidence_ref,retention_ref,reviewed_at,review_due_at,allowed_hosts,allowed_paths)
    VALUES (?,?,?,'external','general',?,?,1,'fixture-evidence','fixture-retention',?,?,?,?)`).run(source, id, REVISION, status,
    status === 'allowed' ? 'http' : status === 'manual_only' ? 'manual' : null, PAST, due,
    JSON.stringify(site ? [host(source)] : []), JSON.stringify(site ? [path] : []));
}
const read = async env => (await call(env, 'GET', '/admin/market/channels', { cookie: await adminCookie() }));
const agencies = async env => { const r = await read(env); assert.equal(r.status, 200, r.text); return r.data.agencies; };
const only = async (env, source) => (await agencies(env)).find(a => a.source_ref === source).channels;

// Ticks from two days ahead, 03:00 UTC (after 01:00 in Jersey in any season): leases and pacing compare with D1's clock.
const DAY0 = Date.parse(new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10) + 'T03:00:00.000Z');
const at = (day, minutes = 0) => new Date(DAY0 + day * 86400000 + minutes * 60000).toISOString();
// Between the test's ticks the channels' pace and waits are released, as time would.
const rest = env => env.DB.raw.exec(`UPDATE market_source_activity SET last_acquired_at=NULL;
  UPDATE market_source_runs SET next_due='2000-01-01T00:00:00.000Z' WHERE next_due IS NOT NULL;`);
const advert = (site, key) => ({ external_key: key, raw: { listing_url: `https://${site}/homes/${key}` },
  observation: { country_code: 'JE', territory_evidence: 'Address on the listing: Jersey', operation: 'rent', title: `Made-up flat ${key}`,
    parish: 'St Helier', bedrooms: 2, bathrooms: 1, financial_terms: [{ kind: 'rent', amount_minor: 150000, currency: 'GBP', period: 'month' }] } });
// One Jersey day of the sweep, ticks ten minutes apart until the day is compared. adverts[source]: how many adverts its
// site shows that day, ten a page, or the error its reader meets. Like the real readers, a channel reviewed on a
// sub-page reads nothing of its own: the agency's channel at "/" reads the whole site.
async function sweepDay(env, day, adverts) {
  const reader = { async readPage({ source_ref, cursor, allowed_hosts, allowed_paths }) {
    const n = adverts[source_ref];
    if (n instanceof Error) throw n;
    if (!allowed_paths.includes('/')) return { records: [], exhausted: true, next_cursor: null };
    const start = Number(cursor ?? 0), end = Math.min(start + 10, n);
    return { exhausted: end >= n, next_cursor: end >= n ? null : String(end),
      records: Array.from({ length: end - start }, (_, i) => advert(allowed_hosts[0], `ad-${start + i + 1}`)) };
  } };
  const readers = Object.fromEntries(Object.keys(adverts).map(source => [source, reader]));
  for (let tick = 0; tick < 12; tick++) {
    rest(env);
    if ((await marketSweepPass(env, at(day, tick * 10), { readers })).compared) return;
  }
  assert.fail('the day was not compared');
}

test('the route is read-only, for signed-in staff, and absent while the market inventory is off', async () => {
  const env = world(), cookie = await adminCookie();
  channel(env, 'src-norvandry-estates', 'site');
  assert.equal((await call(env, 'GET', '/admin/market/channels')).status, 401);
  assert.equal((await call(env, 'POST', '/admin/market/channels', { cookie, body: {} })).status, 404);
  const answer = await read(env);
  assert.equal(answer.status, 200);
  assert.equal(answer.headers.get('cache-control'), 'no-store');
  env.MARKET_INVENTORY_READY = '0';
  assert.equal((await read(env)).status, 404);
});

test('a channel never read says why with its access and method, and never a count', async () => {
  const env = world();
  channel(env, 'src-tivvenmoor-rooms', 'web', { status: 'pending' });
  channel(env, 'src-stelvanny-agency', 'web', { status: 'manual_only' });
  channel(env, 'src-mirrowby-estates', 'web', { status: 'denied' });
  channel(env, 'src-oxterby-homes', 'web', { status: 'paused' });
  channel(env, 'src-halvorn-row-lettings', 'site');
  channel(env, 'src-halvorn-row-lettings', 'lettings', { path: '/to-let' });
  const never = { sub: false, last_full_pass_at: null, listings: null, recorded: null, last_attempt: null };
  assert.deepEqual(await agencies(env), [
    { source_ref: 'src-halvorn-row-lettings', advertiser: null, channels: [
      { channel_id: 'lettings', status: 'allowed', method: 'http', hosts: ['halvorn-row-lettings.example.test'], paths: ['/to-let'], ...never, sub: true },
      { channel_id: 'site', status: 'allowed', method: 'http', hosts: ['halvorn-row-lettings.example.test'], paths: ['/'], ...never }] },
    { source_ref: 'src-mirrowby-estates', advertiser: null, channels: [
      { channel_id: 'web', status: 'denied', method: null, hosts: [], paths: [], ...never }] },
    { source_ref: 'src-oxterby-homes', advertiser: null, channels: [
      { channel_id: 'web', status: 'paused', method: null, hosts: [], paths: [], ...never }] },
    { source_ref: 'src-stelvanny-agency', advertiser: null, channels: [
      { channel_id: 'web', status: 'manual_only', method: 'manual', hosts: [], paths: [], ...never }] },
    { source_ref: 'src-tivvenmoor-rooms', advertiser: null, channels: [
      { channel_id: 'web', status: 'pending', method: null, hosts: [], paths: [], ...never }] },
  ]);
});

test("a channel is as open as its review: lapsed, or on a directory no longer accepted, it waits for review again; Hampton's own source is not an agency", async () => {
  const env = world();
  channel(env, 'src-norvandry-estates', 'site', { due: '2001-01-01T00:00:00.000Z' });
  channel(env, 'src-quorvale-homes', 'site');
  env.DB.raw.prepare(`INSERT INTO market_sources(source_ref,channel_id,source_kind,source_class) VALUES ('own-listings','panel','internal','internal')`).run();
  assert.deepEqual((await agencies(env)).map(a => [a.source_ref, a.channels[0].status, a.channels[0].method]),
    [['src-norvandry-estates', 'pending', null], ['src-quorvale-homes', 'allowed', 'http']]);
  env.DB.raw.prepare("UPDATE market_directory_manifests SET status='revoked'").run();
  assert.deepEqual((await only(env, 'src-quorvale-homes')).map(c => [c.status, c.method, c.sub]), [['pending', null, false]]);
});

test('a channel read in full gives the date of that read and the adverts it gave; one not read says the last result', async () => {
  const env = world();
  channel(env, 'src-norvandry-estates', 'site');
  channel(env, 'src-halvorn-row-lettings', 'site');
  channel(env, 'src-quorvale-homes', 'site');
  await sweepDay(env, 0, { 'src-norvandry-estates': 12, 'src-quorvale-homes': new SourceReadError('unavailable') });
  // Twelve adverts are two pages: the second tick ends the full read.
  assert.deepEqual((await only(env, 'src-norvandry-estates')).map(({ last_full_pass_at, listings, recorded, last_attempt }) =>
    ({ last_full_pass_at, listings, recorded, last_attempt })),
  [{ last_full_pass_at: at(0, 10), listings: 12, recorded: null, last_attempt: { outcome: 'complete', at: at(0, 10) } }]);
  // No reader exists for the source: never read, and it says so instead of a count.
  assert.deepEqual((await only(env, 'src-halvorn-row-lettings')).map(({ last_full_pass_at, listings, recorded, last_attempt }) =>
    ({ last_full_pass_at, listings, recorded, last_attempt })),
  [{ last_full_pass_at: null, listings: null, recorded: null, last_attempt: { outcome: 'no_reader', at: at(0) } }]);
  // The site did not answer, three times: the last failure is kept.
  assert.deepEqual((await only(env, 'src-quorvale-homes')).map(({ last_full_pass_at, listings, recorded, last_attempt }) =>
    ({ last_full_pass_at, listings, recorded, last_attempt })),
  [{ last_full_pass_at: null, listings: null, recorded: null, last_attempt: { outcome: 'unavailable', at: at(0, 20) } }]);
});

test('a failed day keeps the last full read and adds the failure; the next full read replaces both, with its own count', async () => {
  const env = world();
  channel(env, 'src-norvandry-estates', 'site');
  const state = async () => { const [{ last_full_pass_at, listings, last_attempt }] = await only(env, 'src-norvandry-estates');
    return { last_full_pass_at, listings, last_attempt }; };
  await sweepDay(env, 0, { 'src-norvandry-estates': 12 });
  await sweepDay(env, 1, { 'src-norvandry-estates': new SourceReadError('access_denied') });
  assert.deepEqual(await state(), { last_full_pass_at: at(0, 10), listings: 12, last_attempt: { outcome: 'access_denied', at: at(1) } });
  await sweepDay(env, 2, { 'src-norvandry-estates': 3 });
  assert.deepEqual(await state(), { last_full_pass_at: at(2), listings: 3, last_attempt: { outcome: 'complete', at: at(2) } });
});

test('a full read that found no advert is told apart from a channel never read, and a sub-page of a site read whole is marked', async () => {
  const env = world();
  channel(env, 'src-norvandry-estates', 'site');
  channel(env, 'src-norvandry-estates', 'to-let', { path: '/to-let' });
  channel(env, 'src-quorvale-homes', 'site');
  await sweepDay(env, 0, { 'src-norvandry-estates': 4, 'src-quorvale-homes': 0 });
  assert.deepEqual((await agencies(env)).flatMap(a => a.channels.map(c => [a.source_ref, c.channel_id, c.sub, c.last_full_pass_at, c.listings, c.recorded])), [
    ['src-norvandry-estates', 'site', false, at(0), 4, null],
    ['src-norvandry-estates', 'to-let', true, at(0), 0, null],
    ['src-quorvale-homes', 'site', false, at(0), 0, null]]);
});

test('listings typed in by hand are counted as recorded, never as a full read', async () => {
  const env = world(), cookie = await adminCookie(), seen = new Date(Date.now() - 5000).toISOString();
  channel(env, 'src-stelvanny-agency', 'web', { status: 'manual_only', site: true });
  const post = async (path, body) => { const r = await call(env, 'POST', `/admin/market/${path}`, { cookie, body }); assert.equal(r.status, 201, r.text); return r.data; };
  const { run } = await post('runs', { kind: 'initial', manifest_revision: REVISION, operation_id: crypto.randomUUID() });
  await post('manual-pages', { schema_version: 1, run_id: run.id, source_ref: 'src-stelvanny-agency', channel_id: 'web', policy_version: 1,
    page_key: 'batch-1', observed_at: seen, records: ['ad-1', 'ad-2'].map(key => { const { raw, ...record } = advert(host('src-stelvanny-agency'), key);
      return { ...record, source_at: seen, listing_url: raw.listing_url, observation: { ...record.observation, observed_at: seen } }; }) });
  assert.deepEqual((await only(env, 'src-stelvanny-agency')).map(c => [c.status, c.method, c.last_full_pass_at, c.listings, c.recorded, c.last_attempt]),
    [['manual_only', 'manual', null, null, 2, null]]);
});

test("with the sweep switched off its attempts are not read, as before its migration", async () => {
  const env = world();
  channel(env, 'src-norvandry-estates', 'site');
  await sweepDay(env, 0, { 'src-norvandry-estates': 2 });
  env.BUS08_SWEEP_READY = '0';
  env.DB.raw.exec('DROP TABLE market_sweep_attempts');
  assert.deepEqual((await only(env, 'src-norvandry-estates')).map(c => [c.last_full_pass_at, c.listings, c.last_attempt]), [[at(0), 2, null]]);
});

test('an agency links to its record in the advertisers directory by name, and the answer carries none of its contacts', async () => {
  const env = world(), cookie = await adminCookie();
  const advertiser = async (name, kind = 'agency') => { const r = await call(env, 'POST', '/admin/advertisers', { cookie, body: { name, kind,
    contacts: [{ name: 'Made-up Contact', email: 'office@contact.example.test', phones: [{ label: 'Office', number: '00000 000000' }] }],
    channels: [], source_ids: [], listing_ids: [], commission: 'Made-up commission note', photo_permission: 'Made-up permission note' } });
    assert.equal(r.status, 201, r.text); return { id: r.data.advertiser.id, name }; };
  const linked = {
    'src-norvandry-estates': await advertiser('Norvandry Estates'),   // the same name
    'src-halvorn-row': await advertiser('Halvorn Row Lettings'),      // the advertiser's name starts with the source's, word by word
    'src-quorvale-homes-social': await advertiser('Quorvale Homes'),  // the source's name starts with the advertiser's
    'src-mirrowby': await advertiser('Mirrowby'),                     // the same name wins over a longer one
    'src-clos-zevra-estates': await advertiser('Clôs Zévra Estates'), // accents, as the directory writes names
    'src-fizzles-yard-co': await advertiser("Fizzle's Yard & Co."),   // apostrophes and signs too
    'src-stelvanny': null,                                            // two candidates: neither is linked
    'src-gribbleway-lets': null,                                      // "Gribble" is not a whole word of it
    'src-tivvenmoor-rooms': null,                                     // a person is never matched
    'src-oxterby-homes': null,                                        // not in the directory
  };
  for (const name of ['Mirrowby Estates', 'Stelvanny Agency', 'Stelvanny Lettings', 'Gribble']) await advertiser(name);
  await advertiser('Tivvenmoor Rooms', 'individual');
  for (const source of Object.keys(linked)) channel(env, source, 'web', { status: 'pending' });
  const answer = await read(env);
  assert.deepEqual(Object.fromEntries(answer.data.agencies.map(a => [a.source_ref, a.advertiser])), linked);
  for (const personal of ['Made-up Contact', 'contact.example.test', '00000', 'commission note', 'permission note', 'Tivvenmoor Rooms'])
    assert.ok(!answer.text.includes(personal), personal);
});
