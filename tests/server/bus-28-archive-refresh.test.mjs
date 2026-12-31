// BUS-28: the dedicated Hampton Hermes in the app, on synthetic data. The clock queues the archived listings that fit each new
// search, Hermes's own door hands them out without any applicant data, reports what each page says, proposes a category,
// brings photos and can pause; the matcher crosses a reactivated listing as it does any active one. Off, nothing changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeEnv, seedListing, seedMedia, call, adminCookie, T0 } from './listing-client.mjs';
import worker from '../../server/jobs.js';
import { recomputeForApplicant } from '../../server/match-store.js';
import { archiveRefreshPass } from '../../server/archive-refresh.js';

const GENERAL = 'hermes-general-key-hermes-general-key-01', MAIL = 'hermes-mail-key-hermes-mail-key-0123456789',
  MARKET = 'hermes-market-key-hermes-market-key-0123', REPLY = 'hermes-reply-key-hermes-reply-key-0123456',
  HAMPTON = 'hermes-hampton-key-hermes-hampton-key-0123';
const run = (env, sql, ...a) => env.DB.raw.prepare(sql).run(...a);
const rows = (env, sql, ...a) => env.DB.raw.prepare(sql).all(...a).map(r => ({ ...r }));
const one = (env, sql, ...a) => env.DB.raw.prepare(sql).get(...a);
const n = (env, sql, ...a) => one(env, sql, ...a).n;
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.data)); return r.data; };
const door = (env, method, path, { body, form, key = HAMPTON } = {}) =>
  call(env, method, `/hermes/hampton${path}`, { body, form, bearer: key, origin: null });
const HOST = 'www.agency-a.example.test';
const page = id => `https://${HOST}/properties/${id.toLowerCase()}`;
const fixture = name => readFileSync(new URL(`../fixtures/media-upload/${name}`, import.meta.url));

function world(over = {}) {
  const env = { ...makeEnv(), HERMES_KEY: GENERAL, HERMES_MAIL_KEY: MAIL, HERMES_MARKET_KEY: MARKET, HERMES_REPLY_KEY: REPLY,
    HERMES_HAMPTON_KEY: HAMPTON, BUS28_ARCHIVE_REFRESH_READY: '1', HERMES_MARKET_READY: '1', MSG01_HERMES_DRAFTS_READY: '1', ...over };
  env.DB.raw.prepare("INSERT INTO market_directory_manifests VALUES ('rev-1', ?, ?, 'fixture', 'accepted')").run('a'.repeat(64), T0);
  source(env, 'agency-a', [HOST], ['/properties']);
  return env;
}
const source = (env, ref, hosts, paths, { from = '2000-01-01T00:00:00.000Z', to = '2999-01-01T00:00:00.000Z', status = 'allowed', method = 'http' } = {}) =>
  run(env, `INSERT INTO market_sources(source_ref, channel_id, directory_revision, source_kind, source_class, access_status, method,
    policy_version, evidence_ref, retention_ref, reviewed_at, review_due_at, allowed_hosts, allowed_paths)
    VALUES (?, 'site', 'rev-1', 'external', 'general', ?, ?, 1, 'e', 'r', ?, ?, ?, ?)`, ref, status, method, from, to, JSON.stringify(hosts), JSON.stringify(paths));

// An archived listing that was on the market when imported, with the page URL the CSV import writes in its description.
let seq = 100;
const archived = (env, over = {}) => {
  const id = over.id ?? `HE-R${++seq}`;
  return seedListing(env, { id, title: `Flat ${id}`, operation: 'rent', availability: 'to_let', rent: 1800, rent_period: 'month', sale_price: null,
    bedrooms: 2, bathrooms: 1, parish: 'St Helier', location: 'St Helier', housing_category: 'registered', published: 0, matchable: 0,
    archived_at: T0, description: `Two bedroom flat.\nOriginal listing ${page(id)}`, ...over });
};
let people = 0;
const search = (env, over = {}) => {
  const k = ++people, c = run(env, `INSERT INTO contacts (name, email, phone, last_activity_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
    `Ana Le Gros ${k}`, `bus28-${k}@example.test`, `+4477009003${String(k).padStart(2, '0')}`, T0, T0, T0);
  const cols = { contact_id: Number(c.lastInsertRowid), operation: 'rent', stage: 'searching', source: 'phone', budget_max: 2000, bedrooms_min: 2,
    created_at: T0, updated_at: T0, ...over };
  return Number(run(env, `INSERT INTO applicants (${Object.keys(cols).join(', ')}) VALUES (${Object.keys(cols).map(() => '?').join(', ')})`,
    ...Object.values(cols)).lastInsertRowid);
};
// The pass crosses one search a tick: this runs it until every residential search has been crossed.
const cross = async env => {
  for (let i = 0; i < 12; i++) {
    await archiveRefreshPass(env);
    if (!n(env, "SELECT COUNT(*) AS n FROM applicants a WHERE a.search_category = 'residential' AND NOT EXISTS (SELECT 1 FROM bus28_applicants b WHERE b.applicant_id = a.id)")) break;
  }
};
const queue = (env, who, id, at = T0) => run(env, 'INSERT INTO bus28_queue (applicant_id, listing_id, queued_at, url, host) VALUES (?, ?, ?, ?, ?)', who, id, at, page(id), HOST.replace(/^www\./, ''));
const queued = env => rows(env, 'SELECT applicant_id, listing_id FROM bus28_queue ORDER BY applicant_id, listing_id');
const next = async env => ok(await door(env, 'GET', '/next'));
const check = (env, id, state, url = page(id)) => door(env, 'POST', `/listings/${id}/check`, { body: { url, state } });
const listing = (env, id) => one(env, 'SELECT * FROM listings WHERE id = ?', id);
const matchesOf = env => rows(env, 'SELECT applicant_id, listing_id, status FROM matches ORDER BY applicant_id, listing_id');
const tasks = (env, like) => rows(env, 'SELECT id, title, task_reason, task_key, resolved_at, resolved_by, closed_by_source FROM notifications WHERE task_key LIKE ? ORDER BY id', like);
const done = async (env, id) => {
  const { revision } = one(env, 'SELECT revision FROM notifications WHERE id = ?', id);
  return ok(await call(env, 'PUT', `/admin/notification-tasks/${id}`, { cookie: await adminCookie(), body: { operation_id: crypto.randomUUID(), revision, action: 'done' } }));
};
// A change to a source bumps its policy version, as the table requires.
const edit = (env, set, where = '1') => run(env, `UPDATE market_sources SET ${set}, policy_version = policy_version + 1 WHERE ${where}`);
const KEYS = ['listing_id', 'title', 'location', 'road_name', 'parish', 'operation', 'photos_missing', 'url', 'due'].sort();

test('switched off (absent or "0"): the door answers 404 before any key, the pass reads nothing and the clock does not touch the archive', async () => {
  for (const over of [{ BUS28_ARCHIVE_REFRESH_READY: undefined }, { BUS28_ARCHIVE_REFRESH_READY: '0' }]) {
    const env = world(over);
    const home = archived(env); search(env);
    for (const key of [HAMPTON, GENERAL, 'wrong-key-wrong-key-wrong-key-wrong-key-1'])
      for (const [m, p] of [['GET', '/next'], ['POST', '/pause'], [`POST`, `/listings/${home.id}/check`], ['POST', `/listings/${home.id}/category`],
        ['POST', `/listings/${home.id}/photos`]]) assert.equal((await door(env, m, p, { key, ...(m === 'POST' && { body: {} }) })).status, 404, `${m} ${p}`);
    assert.equal(n(env, "SELECT COUNT(*) AS n FROM app_settings WHERE key LIKE 'hermes%'"), 0);
    assert.equal(await archiveRefreshPass(env), null);
    await worker.scheduled({ cron: '*/10 * * * *', scheduledTime: Date.now() }, env, { waitUntil() {} });
    for (const t of ['bus28_queue', 'bus28_applicants', 'bus28_checks']) assert.equal(n(env, `SELECT COUNT(*) AS n FROM ${t}`), 0, t);
    assert.equal(listing(env, home.id).archived_at, T0);
    // The other doors answer as they did, and a Hampton-looking key has no more reach than any other.
    assert.equal((await call(env, 'GET', '/hermes/status', { bearer: GENERAL, origin: null })).status, 200);
    assert.equal((await call(env, 'GET', '/hermes/status', { bearer: HAMPTON, origin: null })).status, 401);
  }
});

test('keys: no other key opens the Hampton door, the Hampton key opens no other door, and a shared value opens none', async () => {
  const env = world();
  archived(env);
  for (const key of [GENERAL, MAIL, MARKET, REPLY, 'x'.repeat(40), 'short']) assert.equal((await door(env, 'GET', '/next', { key })).status, 401, key);
  assert.equal((await call(env, 'GET', '/hermes/hampton/next', { origin: null })).status, 401);
  assert.equal((await call(env, 'GET', '/hermes/hampton/next', { bearer: `${HAMPTON}x`, origin: null })).status, 401);
  assert.equal((await door(env, 'GET', '/next')).status, 200);
  assert.equal(n(env, "SELECT COUNT(*) AS n FROM app_settings WHERE key = 'hermes_hampton_seen'"), 1);
  for (const [m, p] of [['GET', '/hermes/status'], ['GET', '/hermes/news'], ['POST', '/hermes/pause'], ['POST', '/hermes/market/claim'],
    ['GET', '/hermes/market/work'], ['POST', '/hermes/mail/selected'], ['POST', '/hermes/replies/next']])
    assert.equal((await call(env, m, p, { bearer: HAMPTON, origin: null, ...(m === 'POST' && { body: {} }) })).status, 401, p);
  // Each of the other keys still opens its own door.
  assert.equal((await call(env, 'GET', '/hermes/status', { bearer: GENERAL, origin: null })).status, 200);
  assert.equal((await call(env, 'GET', '/hermes/market/work', { bearer: MARKET, origin: null })).status, 200);
  // The same value on two doors opens neither of them, whichever way round.
  for (const clash of ['HERMES_KEY', 'HERMES_MAIL_KEY', 'HERMES_MARKET_KEY', 'HERMES_REPLY_KEY']) {
    const e = world({ [clash]: HAMPTON });
    assert.equal((await door(e, 'GET', '/next')).status, 401, clash);
    const path = { HERMES_KEY: '/hermes/status', HERMES_MAIL_KEY: '/hermes/mail/selected', HERMES_MARKET_KEY: '/hermes/market/work',
      HERMES_REPLY_KEY: '/hermes/replies/next' }[clash];
    assert.equal((await call(e, path === '/hermes/status' ? 'GET' : path.includes('work') ? 'GET' : 'POST', path,
      { bearer: HAMPTON, origin: null, ...(!path.includes('status') && !path.includes('work') && { body: {} }) })).status, 401, clash);
  }
  // No key at all on the Hampton side: the door stays closed.
  assert.equal((await door(world({ HERMES_HAMPTON_KEY: undefined }), 'GET', '/next')).status, 401);
});

test('the clock pass queues the archived listings that fit a new search: reviewed channel, usable URL, best fit first, at most 20', async () => {
  const env = world();
  const good = archived(env), noUrl = archived(env, { description: 'No page given.' }), over = archived(env, { rent: 2600 });
  const sold = archived(env, { availability: 'sold' }), wrongHost = archived(env, { description: 'x\nOriginal listing https://other.example.test/properties/x' });
  const wrongPath = archived(env, { description: `x\nSource: https://${HOST}/about/x` }), sale = archived(env, { operation: 'sale', availability: 'for_sale', rent: null, sale_price: 400000 });
  const fewBeds = archived(env, { bedrooms: 1 }), foreign = archived(env, { country: 'France' }), active = archived(env, { archived_at: null, matchable: 1 });
  // The two fall-backs for the URL: the research source, then the CSV import's claim.
  const viaSource = archived(env, { description: 'No page.' }), viaClaim = archived(env, { description: 'No page.' });
  run(env, "INSERT INTO research_sources (source_id, property_id, url) VALUES ('s1', ?, ?)", viaSource.id, page(viaSource.id));
  run(env, "INSERT INTO listing_csv_import_keys (kind, identity, listing_id) VALUES ('url', ?, ?)", `${HOST}/properties/${viaClaim.id.toLowerCase()}`, viaClaim.id);
  const a = search(env);
  const out = await archiveRefreshPass(env);
  assert.deepEqual(out, { searches: 1, queued: 3, resolved: 0 });
  assert.deepEqual(queued(env).map(q => q.listing_id), [good.id, viaSource.id, viaClaim.id].sort());
  assert.ok(![noUrl, over, sold, wrongHost, wrongPath, sale, fewBeds, foreign, active].some(l => queued(env).some(q => q.listing_id === l.id)));
  assert.deepEqual({ ...one(env, 'SELECT applicant_id, listings FROM bus28_applicants') }, { applicant_id: a, listings: 3 });
  // Each search is crossed once: a second pass adds nothing, even when a new listing would fit.
  archived(env);
  assert.deepEqual(await archiveRefreshPass(env), { searches: 0, queued: 0, resolved: 0 });
  assert.equal(queued(env).length, 3);
});

test('the pass crosses one new search a tick, newest first; a search with no fit is still crossed once; no reviewed channel crosses none', async () => {
  const env = world();
  const ids = Array.from({ length: 3 }, () => search(env));
  search(env, { search_category: 'commercial', operation: 'rent' }); // not a residential search
  archived(env);
  const crossed = () => rows(env, 'SELECT applicant_id FROM bus28_applicants ORDER BY applicant_id').map(r => r.applicant_id);
  assert.equal((await archiveRefreshPass(env)).searches, 1);
  assert.deepEqual(crossed(), [ids[2]]);
  await archiveRefreshPass(env);
  assert.deepEqual(crossed(), [ids[1], ids[2]]);
  await archiveRefreshPass(env);
  assert.deepEqual(crossed(), ids);
  assert.deepEqual(await archiveRefreshPass(env), { searches: 0, queued: 0, resolved: 0 });
  // A search that nothing fits still gets its row, with no listing.
  const late = world(), lapsed = search(late, { budget_max: 500 });
  archived(late);
  await archiveRefreshPass(late);
  assert.deepEqual({ ...one(late, 'SELECT applicant_id, listings FROM bus28_applicants') }, { applicant_id: lapsed, listings: 0 });
  // No channel usable now (its review has lapsed): the tick does nothing, and the search is not marked crossed.
  const old = world();
  edit(old, "review_due_at = '2000-06-01T00:00:00.000Z'");
  archived(old); search(old);
  assert.deepEqual(await archiveRefreshPass(old), { searches: 0, queued: 0, resolved: 0 });
  assert.equal(n(old, 'SELECT COUNT(*) AS n FROM bus28_queue'), 0);
  assert.equal(n(old, 'SELECT COUNT(*) AS n FROM bus28_applicants'), 0);
  edit(old, "review_due_at = '2999-01-01T00:00:00.000Z'");
  await archiveRefreshPass(old);
  assert.equal(n(old, 'SELECT COUNT(*) AS n FROM bus28_queue'), 1);
});

test('a search that cannot be crossed is logged and recorded as failed (-1), never blocks the pass, and is tried again after 24 hours', async t => {
  const env = world();
  archived(env);
  const good = search(env), bad = search(env, { parishes_wanted: 'not json' }); // newest first: the bad one goes first
  const log = t.mock.method(console, 'error', () => {});
  await archiveRefreshPass(env);
  assert.deepEqual({ ...one(env, 'SELECT applicant_id, listings FROM bus28_applicants') }, { applicant_id: bad, listings: -1 });
  assert.ok(log.mock.callCount() >= 1);
  await archiveRefreshPass(env);
  assert.deepEqual(rows(env, 'SELECT applicant_id, listings FROM bus28_applicants ORDER BY applicant_id'), [{ applicant_id: good, listings: 1 }, { applicant_id: bad, listings: -1 }]);
  // Less than 24 hours on, it is left alone; the failure was a temporary one, so after 24 hours it is crossed and its row replaced.
  assert.deepEqual(await archiveRefreshPass(env), { searches: 0, queued: 0, resolved: 0 });
  run(env, "UPDATE applicants SET parishes_wanted = NULL WHERE id = ?", bad);
  run(env, 'UPDATE bus28_applicants SET queued_at = ? WHERE applicant_id = ?', new Date(Date.now() - 25 * 3600e3).toISOString(), bad);
  assert.equal((await archiveRefreshPass(env)).searches, 1);
  assert.deepEqual({ ...one(env, 'SELECT listings FROM bus28_applicants WHERE applicant_id = ?', bad) }, { listings: 1 });
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM bus28_queue WHERE applicant_id = ?', bad), 1);
  // A crossing that worked is never redone.
  run(env, 'UPDATE bus28_applicants SET queued_at = ?', '2000-01-01T00:00:00.000Z');
  assert.deepEqual(await archiveRefreshPass(env), { searches: 0, queued: 0, resolved: 0 });
});

test('a listing on a channel whose review has lapsed is queued, and served only once the review is renewed', async () => {
  const env = world();
  source(env, 'agency-b', ['www.agency-b.example.test'], ['/properties'], { to: '2000-06-01T00:00:00.000Z' }); // lapsed
  const onB = archived(env, { description: 'x\nOriginal listing https://www.agency-b.example.test/properties/b1' });
  const onA = archived(env);
  search(env);
  await cross(env);
  assert.deepEqual(queued(env).map(q => q.listing_id), [onA.id, onB.id].sort());
  assert.deepEqual((await next(env)).items.map(i => i.listing_id), [onA.id]);
  assert.equal((await check(env, onB.id, 'listed', 'https://www.agency-b.example.test/properties/b1')).status, 404);
  edit(env, "review_due_at = '2999-01-01T00:00:00.000Z'", "source_ref = 'agency-b'");
  assert.deepEqual((await next(env)).items.map(i => i.listing_id).sort(), [onA.id, onB.id].sort());
  ok(await check(env, onB.id, 'listed', 'https://www.agency-b.example.test/properties/b1'));
  // A channel that is not allowed at all (manual only) still queues nothing.
  const env2 = world();
  source(env2, 'agency-m', ['www.agency-m.example.test'], ['/'], { status: 'manual_only', method: 'manual' });
  archived(env2, { description: 'x\nOriginal listing https://www.agency-m.example.test/p/1' });
  search(env2);
  await cross(env2);
  assert.equal(n(env2, 'SELECT COUNT(*) AS n FROM bus28_queue'), 0);
});

test('check accepts the URL next handed out even after a person corrects the listing\'s own Original listing line', async () => {
  const env = world();
  const home = archived(env);
  search(env);
  await cross(env);
  const handed = (await next(env)).items[0].url;
  run(env, 'UPDATE listings SET description = ? WHERE id = ?', `Corrected.\nOriginal listing https://${HOST}/properties/corrected-page`, home.id);
  assert.equal((await check(env, home.id, 'listed', 'https://evil.example.test/x')).status, 400);
  assert.equal(ok(await check(env, home.id, 'listed', handed)).reactivated, true);
  assert.equal(one(env, 'SELECT url FROM bus28_checks WHERE listing_id = ?', home.id).url, handed);
  // The corrected page is accepted too, and a later check with the stored URL still is.
  ok(await check(env, home.id, 'listed', `https://${HOST}/properties/corrected-page`));
  ok(await check(env, home.id, 'listed', handed));
});

test('listings a page check found let, sold, withdrawn or gone are not queued again; an unreadable one is', async () => {
  const env = world();
  const [let_, gone, unread, fresh] = [archived(env), archived(env), archived(env), archived(env)];
  for (const [l, state] of [[let_, 'let'], [gone, 'gone'], [unread, 'unreadable']])
    run(env, 'INSERT INTO bus28_checks (listing_id, url, state, checked_at) VALUES (?, ?, ?, ?)', l.id, page(l.id), state, T0);
  search(env);
  await cross(env);
  assert.deepEqual(queued(env).map(q => q.listing_id), [unread.id, fresh.id].sort());
});

test('a closed verdict is terminal: once a page says let, sold, withdrawn or gone, a later check of that queued listing is 404 and changes nothing', async () => {
  const env = world();
  const homes = [archived(env), archived(env), archived(env), archived(env)], states = ['let', 'sold', 'withdrawn', 'gone'];
  search(env);
  await cross(env);
  for (const [i, l] of homes.entries()) {
    ok(await check(env, l.id, states[i]));
    const before = listing(env, l.id);
    assert.equal((await check(env, l.id, 'listed')).status, 404); // never reactivated by a second reading
    assert.deepEqual(listing(env, l.id), before);
    assert.equal(one(env, 'SELECT state FROM bus28_checks WHERE listing_id = ?', l.id).state, states[i]);
  }
});

test('at most 20 are queued, the best fit first (the matcher\'s own order)', async () => {
  const env = world();
  const homes = Array.from({ length: 23 }, (_, i) => archived(env, { rent: i < 3 ? 1000 : 1800 })); // 3 below the price band score 12 less
  search(env, { budget_max: 2000 });
  await cross(env);
  const q = queued(env).map(r => r.listing_id);
  assert.equal(q.length, 20);
  for (const low of homes.slice(0, 3)) assert.ok(!q.includes(low.id), `${low.id} (below the price band) comes last`);
});

test('a listing with no category is queued so Hermes can propose one; the pass never changes a listing', async () => {
  const env = world();
  const bare = archived(env, { housing_category: null });
  search(env, { housing_status: 'entitled_work_only' });
  const before = listing(env, bare.id);
  await cross(env);
  assert.deepEqual(queued(env).map(q => q.listing_id), [bare.id]);
  assert.deepEqual(listing(env, bare.id), before);
});

test('next: hands out the queue with no applicant data, each listing once, and only on a reviewed channel', async () => {
  const env = world();
  const first = archived(env), second = archived(env), third = archived(env);
  const a = search(env), b = search(env);
  await cross(env);
  // The listing queued for both searches is one item; the oldest queue goes first.
  run(env, 'UPDATE bus28_queue SET queued_at = ? WHERE listing_id = ?', '2026-10-01T00:00:00.000Z', third.id);
  const { paused, items } = await next(env);
  assert.equal(paused, false);
  assert.deepEqual(items.map(i => i.listing_id), [third.id, first.id, second.id]);
  for (const item of items) {
    assert.deepEqual(Object.keys(item).sort(), KEYS);
    assert.equal(item.due, 'check');
    assert.equal(item.photos_missing, true);
    assert.equal(item.url, page(item.listing_id));
  }
  assert.deepEqual({ ...items[0], listing_id: 0, title: 0, url: 0 }, { listing_id: 0, title: 0, location: 'St Helier', road_name: null,
    parish: 'St Helier', operation: 'rent', photos_missing: true, url: 0, due: 'check' });
  assert.doesNotMatch(JSON.stringify(items), /Ana Le|@example|bus28-|applicant|budget|\+4477/i);
  assert.ok(a && b);
  // The channel's review lapses: nothing is handed out.
  edit(env, "review_due_at = '2000-06-01T00:00:00.000Z'");
  assert.deepEqual(await next(env), { paused: false, items: [] });
});

test('a listing whose host is not allowed is never served, however it got into the queue', async () => {
  const env = world();
  const stray = archived(env, { description: 'x\nOriginal listing https://stray.example.test/properties/s1' });
  const a = search(env);
  run(env, 'INSERT INTO bus28_queue (applicant_id, listing_id, queued_at, url, host) VALUES (?, ?, ?, ?, ?)', a, stray.id, T0, 'https://stray.example.test/properties/s1', 'stray.example.test');
  assert.deepEqual((await next(env)).items, []);
  assert.equal((await check(env, stray.id, 'listed', 'https://stray.example.test/properties/s1')).status, 404);
  assert.equal(listing(env, stray.id).archived_at, T0);
  // A channel on that host that is only manual (not read automatically) does not count either.
  source(env, 'agency-m', ['stray.example.test'], ['/'], { status: 'manual_only', method: 'manual' });
  assert.deepEqual((await next(env)).items, []);
  // A channel allowing the host with the path '/' opens every page of it, and www. is not told apart.
  source(env, 'agency-s', ['STRAY.example.test'], ['/']);
  assert.deepEqual((await next(env)).items.map(i => i.listing_id), [stray.id]);
});

test('check listed: reactivates the archived listing unpublished, the matcher crosses it, and the history records it', async () => {
  const env = world();
  const home = archived(env), a = search(env), b = search(env, { budget_max: 1000 });
  await cross(env);
  assert.deepEqual(matchesOf(env), []);
  const r = ok(await check(env, home.id, 'listed'));
  assert.deepEqual(r, { state: 'listed', reactivated: true, archived: false, housing_category: null });
  const l = listing(env, home.id);
  assert.deepEqual([l.archived_at, l.matchable, l.published, l.availability, l.updated_by], [null, 1, 0, 'to_let', 'hermes:hampton']);
  assert.deepEqual(matchesOf(env), [{ applicant_id: a, listing_id: home.id, status: 'found' }]); // b's budget does not fit
  assert.ok(b);
  const c = one(env, 'SELECT * FROM bus28_checks WHERE listing_id = ?', home.id);
  assert.deepEqual([c.url, c.state, c.reactivated_at], [page(home.id), 'listed', l.updated_at]);
  const ev = rows(env, "SELECT actor, type, data FROM events WHERE entity_type = 'listing' AND entity_id = ? ORDER BY id", home.id);
  assert.deepEqual(ev.map(e => [e.actor, e.type]), [['hermes:hampton', 'listing.restored']]);
  assert.deepEqual(JSON.parse(ev[0].data).after.published, undefined); // published was already 0: not a change
  assert.equal(JSON.parse(ev[0].data).after.archived_at, null);
  // It is active now: not handed out as new; with no photo it comes back for photos, and with one, for a recheck after 20 hours.
  assert.deepEqual((await next(env)).items.map(i => i.due), ['photos']);
  seedMedia(env, { id: 'M00001', listing_id: home.id, origin: 'external', public: 0 });
  assert.deepEqual((await next(env)).items, []);
  run(env, "UPDATE bus28_checks SET checked_at = ?", new Date(Date.now() - 21 * 3600e3).toISOString());
  const again = (await next(env)).items;
  assert.deepEqual(again.map(i => [i.listing_id, i.due]), [[home.id, 'recheck']]);
  // The page still lists it: only the check moves; the listing is not written again.
  const before = listing(env, home.id);
  assert.equal(ok(await check(env, home.id, 'listed')).reactivated, false);
  assert.deepEqual(listing(env, home.id), before);
  assert.deepEqual((await next(env)).items, []);
  // Once a person edits it, a check could never archive it again: it is not handed out for a recheck any more.
  run(env, "UPDATE listings SET updated_at = ?, updated_by = 'admin@example.test' WHERE id = ?", new Date().toISOString(), home.id);
  run(env, "UPDATE bus28_checks SET checked_at = ?", new Date(Date.now() - 21 * 3600e3).toISOString());
  assert.deepEqual((await next(env)).items, []);
});

test('check let / sold / withdrawn / gone: Hermes\'s untouched reactivation goes back to the archive; a person\'s edit is only recorded', async () => {
  const env = world();
  const flat = archived(env), house = archived(env, { operation: 'sale', availability: 'for_sale', rent: null, sale_price: 400000, bedrooms: 3 });
  const w = archived(env), g = archived(env), edited = archived(env);
  search(env, { operation: 'rent' }); search(env, { operation: 'buy', budget_max: 500000 });
  await cross(env);
  for (const l of [flat, house, w, g, edited]) ok(await check(env, l.id, 'listed'));
  assert.equal(matchesOf(env).length, 5);
  // let on a rental, sold on a sale; a mismatch (sold on a rental) and the others are withdrawn.
  assert.equal(ok(await check(env, flat.id, 'let')).archived, true);
  assert.equal(ok(await check(env, house.id, 'sold')).archived, true);
  assert.equal(ok(await check(env, w.id, 'sold')).archived, true);
  assert.equal(ok(await check(env, g.id, 'gone')).archived, true);
  for (const [l, availability] of [[flat, 'let'], [house, 'sold'], [w, 'withdrawn'], [g, 'withdrawn']]) {
    const row = listing(env, l.id);
    assert.deepEqual([row.archived_at !== null, row.matchable, row.published, row.availability], [true, 0, 0, availability], l.id);
    assert.equal(one(env, 'SELECT reactivated_at FROM bus28_checks WHERE listing_id = ?', l.id).reactivated_at, null);
  }
  assert.deepEqual(matchesOf(env).map(m => m.listing_id), [edited.id]);
  // The recompute leaves a trace of each: restored, then archived, by Hermes.
  assert.deepEqual(rows(env, "SELECT type FROM events WHERE entity_type = 'listing' AND entity_id = ? ORDER BY id", flat.id).map(e => e.type),
    ['listing.restored', 'listing.archived']);
  // A person saved it since (updated_at moved): Hermes only records what the page says.
  const cookie = await adminCookie();
  ok(await call(env, 'PUT', `/admin/listings/${edited.id}`, { cookie, body: { updated_at: listing(env, edited.id).updated_at, title: 'Edited by a person' } }));
  const r = ok(await check(env, edited.id, 'let'));
  assert.equal(r.archived, false);
  assert.deepEqual([listing(env, edited.id).archived_at, listing(env, edited.id).title], [null, 'Edited by a person']);
  assert.equal(one(env, 'SELECT state FROM bus28_checks WHERE listing_id = ?', edited.id).state, 'let');
  assert.equal(matchesOf(env).length, 1);
});

test('check on a listing a person published or a sale in progress is only recorded; one still archived follows the page', async () => {
  const env = world();
  const live = archived(env), busy = archived(env), shut = archived(env), finer = archived(env, { availability: 'under_offer' });
  const who = search(env);
  await cross(env);
  queue(env, who, finer.id); // under offer: queued by hand
  ok(await check(env, live.id, 'listed')); ok(await check(env, busy.id, 'listed'));
  // Published by a person afterwards: updated_at moves (the panel's own write), so Hermes does not archive it.
  run(env, "UPDATE listings SET published = 1, updated_at = '2999-01-01T00:00:00.000Z' WHERE id = ?", live.id);
  assert.equal(ok(await check(env, live.id, 'gone')).archived, false);
  assert.equal(listing(env, live.id).archived_at, null);
  // An offer in progress keeps the listing out of the archive, as for the panel's archive.
  const a = rows(env, 'SELECT id FROM applicants')[0].id;
  run(env, "INSERT INTO offers (listing_id, applicant_id, amount, status, created_at, updated_at) VALUES (?, ?, 1, 'pending', ?, ?)", busy.id, a, T0, T0);
  assert.equal(ok(await check(env, busy.id, 'let')).archived, false);
  assert.equal(listing(env, busy.id).archived_at, null);
  assert.equal(one(env, 'SELECT state FROM bus28_checks WHERE listing_id = ?', busy.id).state, 'let');
  // Still archived and never reactivated by Hermes: only the check is recorded; the availability is a person's.
  for (const l of [shut, finer]) {
    const before = listing(env, l.id);
    assert.equal(ok(await check(env, l.id, 'let')).archived, false);
    assert.deepEqual(listing(env, l.id), before);
    assert.equal(one(env, 'SELECT state FROM bus28_checks WHERE listing_id = ?', l.id).state, 'let');
    assert.deepEqual(rows(env, "SELECT type FROM events WHERE entity_type = 'listing' AND entity_id = ?", l.id), []);
  }
});

test('a listing that is not for sale or to let when it is checked, or that Hermes reactivated once already, is never reactivated: listed is only recorded', async () => {
  const env = world();
  const under = archived(env, { availability: 'under_offer' }), again = archived(env);
  const who = search(env);
  await cross(env);
  queue(env, who, under.id);
  const r = ok(await check(env, under.id, 'listed'));
  assert.equal(r.reactivated, false);
  assert.deepEqual([listing(env, under.id).archived_at, listing(env, under.id).availability], [T0, 'under_offer']);
  assert.equal(one(env, 'SELECT state FROM bus28_checks WHERE listing_id = ?', under.id).state, 'listed');
  // Reactivated, then archived by a person: the page saying listed again does not undo their decision.
  ok(await check(env, again.id, 'listed'));
  run(env, "UPDATE listings SET archived_at = ?, matchable = 0, updated_at = '2999-01-01T00:00:00.000Z' WHERE id = ?", T0, again.id);
  assert.equal(ok(await check(env, again.id, 'listed')).reactivated, false);
  assert.equal(listing(env, again.id).archived_at, T0);
});

test('next: a search that is no longer active hands out nothing for its queue', async () => {
  const env = world();
  const home = archived(env), two = archived(env);
  const a = search(env), b = search(env);
  await cross(env);
  assert.equal((await next(env)).items.length, 2);
  run(env, 'UPDATE applicants SET archived_at = ? WHERE id = ?', T0, a);
  assert.equal((await next(env)).items.length, 2); // b still queues both
  run(env, 'UPDATE applicants SET archived_at = ? WHERE id = ?', T0, b);
  assert.deepEqual((await next(env)).items, []);
  run(env, 'UPDATE applicants SET archived_at = NULL WHERE id = ?', b);
  assert.deepEqual((await next(env)).items.map(i => i.listing_id).sort(), [home.id, two.id].sort());
});

test('the writes accept only what next could hand out: a listing queued only by a search no longer active is 404', async () => {
  const env = world();
  const home = archived(env), kept = archived(env);
  const a = search(env);
  await cross(env);
  ok(await check(env, kept.id, 'listed')); // reactivated by Hermes: it stays Hermes's to recheck
  run(env, 'UPDATE applicants SET archived_at = ? WHERE id = ?', T0, a);
  assert.equal((await check(env, home.id, 'listed')).status, 404);
  assert.equal((await door(env, 'POST', `/listings/${home.id}/category`, { body: { category: 'registered', phrase: 'Registered property', url: page(home.id) } })).status, 404);
  assert.equal(listing(env, home.id).archived_at, T0);
  ok(await check(env, kept.id, 'listed'));
  run(env, 'UPDATE listings SET archived_at = ? WHERE id = ?', T0, kept.id); // a person archives it again
  assert.equal((await check(env, kept.id, 'listed')).status, 404);
});

test('next: 600 queued listings on an unreviewed host never stall the ones on a reviewed one', async () => {
  const env = world();
  const a = search(env), real = archived(env);
  await cross(env);
  for (let i = 0; i < 600; i++) {
    const stray = archived(env, { description: 'x' });
    run(env, 'INSERT INTO bus28_queue (applicant_id, listing_id, queued_at, url, host) VALUES (?, ?, ?, ?, ?)', a, stray.id,
      '2020-01-01T00:00:00.000Z', `https://stray.example.test/p/${i}`, 'stray.example.test');
  }
  assert.deepEqual((await next(env)).items.map(i => i.listing_id), [real.id]);
});

test('next: the photos group is handed out once every 20 hours', async () => {
  const env = world();
  const home = archived(env);
  search(env);
  await cross(env);
  ok(await check(env, home.id, 'listed'));
  assert.deepEqual((await next(env)).items.map(i => i.due), ['photos']);
  assert.deepEqual((await next(env)).items, []); // just served
  run(env, 'UPDATE bus28_checks SET photos_served_at = ?', new Date(Date.now() - 21 * 3600e3).toISOString());
  assert.deepEqual((await next(env)).items.map(i => i.due), ['photos']);
});

test('archiving a reactivated listing needs no later confirmation, star or person\'s listing event; otherwise it is only recorded', async () => {
  const env = world();
  const [confirmed, starred, edited, clean] = [archived(env), archived(env), archived(env), archived(env)];
  search(env);
  await cross(env);
  const cookie = await adminCookie();
  for (const l of [confirmed, starred, edited, clean]) ok(await check(env, l.id, 'listed'));
  const same = id => listing(env, id).updated_at === one(env, 'SELECT reactivated_at FROM bus28_checks WHERE listing_id = ?', id).reactivated_at;
  // Still available (the panel's own route) and the star write a person's event and leave updated_at where it was.
  ok(await call(env, 'POST', `/admin/listings/${confirmed.id}/confirm`, { cookie, body: {} }));
  ok(await call(env, 'PUT', `/admin/listings/${starred.id}/featured`, { cookie, body: { featured: true } }));
  assert.ok(same(confirmed.id) && same(starred.id));
  for (const l of [confirmed, starred]) {
    assert.equal(ok(await check(env, l.id, 'let')).archived, false, l.id);
    assert.equal(listing(env, l.id).archived_at, null);
    assert.equal(one(env, 'SELECT state FROM bus28_checks WHERE listing_id = ?', l.id).state, 'let');
  }
  // A confirmation older than the reactivation does not stop it.
  run(env, "UPDATE listings SET confirmed_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", clean.id);
  assert.equal(ok(await check(env, clean.id, 'let')).archived, true);
  // A person's listing edit after it does.
  ok(await call(env, 'PUT', `/admin/listings/${edited.id}`, { cookie, body: { updated_at: listing(env, edited.id).updated_at, title: 'Changed' } }));
  assert.equal(ok(await check(env, edited.id, 'let')).archived, false);
});

test('the rule is not applied at reactivation while Hermes\'s own proposal for that listing is open', async () => {
  const env = world();
  const home = archived(env, { housing_category: null, description: `Residential status: Qualified\nOriginal listing ${page('HE-R501')}`, id: 'HE-R501' });
  search(env);
  await cross(env);
  ok(await door(env, 'POST', `/listings/${home.id}/category`, { body: { category: 'registered', phrase: 'Seen on the page', url: page(home.id) } }), 201);
  assert.equal(ok(await check(env, home.id, 'listed')).housing_category, null);
  assert.equal(listing(env, home.id).housing_category, null);
  await archiveRefreshPass(env);
  assert.equal(tasks(env, 'bus28:category:%')[0].resolved_at, null); // the clock did not close it because of the rule
});

test('paused: check, category and photos answer 409 and write nothing; a person\'s Done lets them work again', async () => {
  const env = world();
  const home = archived(env);
  search(env);
  await cross(env);
  ok(await door(env, 'POST', '/pause', { body: { reason: 'Rate limit' } }), 201);
  const before = rows(env, 'SELECT * FROM listings');
  const calls = [() => check(env, home.id, 'listed'), () => door(env, 'POST', `/listings/${home.id}/category`, { body: { category: 'qualified', phrase: 'x', url: page(home.id) } }),
    () => door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm() })];
  for (const go of calls) { const r = await go(); assert.equal(r.status, 409, JSON.stringify(r.data)); assert.match(r.data.error, /Paused/); }
  assert.deepEqual(rows(env, 'SELECT * FROM listings'), before);
  for (const t of ['bus28_checks', 'media']) assert.equal(n(env, `SELECT COUNT(*) AS n FROM ${t}`), 0);
  assert.equal(tasks(env, 'bus28:category:%').length, 0);
  await done(env, tasks(env, 'bus28:pause%')[0].id);
  ok(await check(env, home.id, 'listed'));
});

test('photos: the page must still be on a reviewed channel; a request over 21 MB is refused unread; two uploads at once make one row', async () => {
  const env = world();
  const home = archived(env);
  search(env);
  await cross(env);
  assert.equal((await door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm() })).status, 201);
  // Declared length over the limit: refused before the form is read.
  const { handleApi } = await import('../../server/api.js');
  const req = new Request(`https://hampton.test/api/hermes/hampton/listings/${home.id}/photos`, { method: 'POST',
    headers: { authorization: `Bearer ${HAMPTON}`, 'content-length': String(22 * 1024 * 1024), 'content-type': 'multipart/form-data; boundary=x' }, body: 'x' });
  assert.equal((await handleApi(req, env, ['hermes', 'hampton', 'listings', home.id, 'photos'], () => {})).status, 413);
  // Two at once: one row.
  const both = await Promise.all([1, 2].map(() => door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm('progressive.jpg') })));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 201]);
  assert.equal(new Set(both.map(r => r.data.media_id)).size, 1);
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM media WHERE listing_id = ?', home.id), 2);
  // The channel's review lapses: no more photos for it.
  edit(env, "review_due_at = '2000-06-01T00:00:00.000Z'");
  assert.equal((await door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm('rgb.png') })).status, 404);
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM media WHERE listing_id = ?', home.id), 2);
});

test('check: unreadable is only recorded and waits 20 hours; the url must be the listing\'s own; bad bodies and unknown listings are refused', async () => {
  const env = world();
  const home = archived(env), other = archived(env);
  search(env);
  await cross(env);
  assert.equal((await check(env, home.id, 'listed', page(other.id))).status, 400);
  assert.equal((await check(env, home.id, 'listed', 'https://evil.example.test/x')).status, 400);
  assert.equal((await check(env, home.id, 'listed', 'javascript:alert(1)')).status, 400);
  assert.equal((await check(env, home.id, 'maybe')).status, 400);
  assert.equal((await door(env, 'POST', `/listings/${home.id}/check`, { body: {} })).status, 400);
  assert.equal((await check(env, 'HE-R999', 'listed')).status, 404); // not there
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM bus28_checks'), 0);
  // The same page with another spelling (scheme, www., case, slash, fragment) is the same page.
  ok(await check(env, home.id, 'unreadable', `HTTP://AGENCY-A.example.test/properties/${home.id.toLowerCase()}/#top`));
  assert.deepEqual({ ...one(env, 'SELECT state, reactivated_at FROM bus28_checks WHERE listing_id = ?', home.id) }, { state: 'unreadable', reactivated_at: null });
  assert.equal(listing(env, home.id).archived_at, T0);
  assert.deepEqual((await next(env)).items.map(i => i.listing_id), [other.id]);
  run(env, 'UPDATE bus28_checks SET checked_at = ?', new Date(Date.now() - 21 * 3600e3).toISOString());
  assert.deepEqual((await next(env)).items.map(i => [i.listing_id, i.due]), [[home.id, 'check'], [other.id, 'check']]);
  // A listing the queue never named is not Hermes's to touch.
  const stranger = archived(env);
  assert.equal((await check(env, stranger.id, 'listed')).status, 404);
  assert.equal(listing(env, stranger.id).archived_at, T0);
});

test('the fixed rule fills the category on reactivation and the phrase is recorded; one filled that way is still Hermes\'s to archive', async () => {
  const env = world();
  const clear = archived(env, { housing_category: null, description: `Flat.\nResidential status: Qualified\nOriginal listing ${page('HE-R201')}`, id: 'HE-R201' });
  const doubt = archived(env, { housing_category: null, description: `Qualified or Registered property\nOriginal listing ${page('HE-R202')}`, id: 'HE-R202' });
  const has = archived(env, { housing_category: 'registered', description: `Qualified accommodation\nOriginal listing ${page('HE-R203')}`, id: 'HE-R203' });
  search(env, { housing_status: 'standard' });
  await cross(env);
  assert.deepEqual(queued(env).map(q => q.listing_id), [clear.id, doubt.id, has.id]);
  assert.equal(ok(await check(env, clear.id, 'listed')).housing_category, 'qualified');
  assert.equal(listing(env, clear.id).housing_category, 'qualified');
  ok(await check(env, doubt.id, 'listed'));
  assert.equal(listing(env, doubt.id).housing_category, null);
  ok(await check(env, has.id, 'listed'));
  assert.equal(listing(env, has.id).housing_category, 'registered'); // never overwritten
  const ev = rows(env, "SELECT type, data FROM events WHERE entity_type = 'listing' AND entity_id = ? ORDER BY id", clear.id);
  assert.deepEqual(ev.map(e => e.type), ['listing.restored', 'listing.housing_category_rule']);
  assert.deepEqual(JSON.parse(ev[0].data).after.housing_category, 'qualified');
  assert.deepEqual({ ...JSON.parse(ev[1].data), url: 0 }, { version: 1, fields: [], category: 'qualified', phrase: 'Residential status: Qualified', url: 0 });
  // One write, so the moment it was reactivated is still the listing's own: a page that is gone archives it again.
  assert.equal(ok(await check(env, clear.id, 'gone')).archived, true);
  assert.equal(listing(env, clear.id).availability, 'withdrawn');
});

test('category: a proposal opens one Inbox task with the phrase, never writes the category; a second is 409; setting it closes the task by its source', async () => {
  const env = world();
  const home = archived(env, { housing_category: null });
  search(env);
  await cross(env);
  const body = { category: 'qualified', phrase: 'Suitable for Qualified applicants only', url: page(home.id) };
  for (const bad of [{ ...body, category: 'standard' }, { ...body, phrase: '' }, { ...body, phrase: 'x'.repeat(301) }, { ...body, url: 'https://evil.example.test/x' }])
    assert.ok([400, 404].includes((await door(env, 'POST', `/listings/${home.id}/category`, { body: bad })).status));
  assert.equal(n(env, "SELECT COUNT(*) AS n FROM notifications WHERE task_key LIKE 'bus28:%'"), 0);
  ok(await door(env, 'POST', `/listings/${home.id}/category`, { body }), 201);
  assert.equal(listing(env, home.id).housing_category, null);
  const [task] = tasks(env, 'bus28:category:%');
  assert.equal(task.task_key, `bus28:category:${home.id}`);
  assert.equal(task.resolved_at, null);
  assert.match(task.title, new RegExp(`${home.id}.*Qualified`));
  assert.match(task.task_reason, /Suitable for Qualified applicants only/);
  assert.match(task.task_reason, /Done without setting it dismisses/);
  const ev = one(env, "SELECT actor, type, data FROM events WHERE type = 'listing.housing_category_proposed'");
  assert.deepEqual([ev.actor, JSON.parse(ev.data).category, JSON.parse(ev.data).phrase], ['hermes:hampton', 'qualified', 'Suitable for Qualified applicants only']);
  assert.equal((await door(env, 'POST', `/listings/${home.id}/category`, { body })).status, 409);
  assert.equal(tasks(env, 'bus28:category:%').length, 1);
  // The pass leaves it open while the listing has no category; a person setting it closes the task by its source.
  await cross(env);
  assert.equal(tasks(env, 'bus28:category:%')[0].resolved_at, null);
  const cookie = await adminCookie();
  ok(await call(env, 'PUT', `/admin/listings/${home.id}`, { cookie, body: { updated_at: listing(env, home.id).updated_at, housing_category: 'qualified' } }));
  assert.deepEqual(await archiveRefreshPass(env), { searches: 0, queued: 0, resolved: 1 });
  const [closed] = tasks(env, 'bus28:category:%');
  assert.deepEqual([closed.resolved_by, closed.closed_by_source], ['system', 1]);
  assert.equal(one(env, "SELECT task_action FROM notifications WHERE task_key = ?", closed.task_key).task_action, null);
  // A listing that has its category refuses a proposal; one dismissed with Done is not proposed again.
  assert.equal((await door(env, 'POST', `/listings/${home.id}/category`, { body })).status, 409);
  const dismissed = archived(env, { housing_category: null });
  search(env);
  await cross(env);
  ok(await door(env, 'POST', `/listings/${dismissed.id}/category`, { body: { ...body, url: page(dismissed.id) } }), 201);
  await done(env, tasks(env, `bus28:category:${dismissed.id}`)[0].id);
  assert.equal((await door(env, 'POST', `/listings/${dismissed.id}/category`, { body: { ...body, url: page(dismissed.id) } })).status, 409);
  assert.equal(listing(env, dismissed.id).housing_category, null);
  await cross(env);
  assert.equal(tasks(env, `bus28:category:${dismissed.id}`)[0].closed_by_source, 0); // a person's Done stays theirs
});

const photoForm = (file = 'baseline.jpg', over = {}) => {
  const f = new FormData();
  f.append('file', new File([fixture(file)], file, { type: file.endsWith('png') ? 'image/png' : 'image/jpeg' }));
  f.append('thumb', new File([fixture('thumb.jpg')], 'thumb.jpg', { type: 'image/jpeg' }));
  f.append('source_url', over.source_url ?? 'https://cdn.agency-a.example.test/img/1.jpg');
  return f;
};
const sha = async file => [...new Uint8Array(await crypto.subtle.digest('SHA-256', fixture(file)))].map(b => b.toString(16).padStart(2, '0')).join('');

test('photos: private external rows keyed by the file\'s SHA-256, the same photo is not stored twice, at most 30, only for a handed-out listing', async () => {
  const env = world();
  const home = archived(env), stranger = archived(env);
  search(env);
  await cross(env);
  stranger.id && run(env, 'DELETE FROM bus28_queue WHERE listing_id = ?', stranger.id);
  const r = ok(await door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm() }), 201);
  assert.equal(r.duplicate, false);
  const m = one(env, 'SELECT * FROM media WHERE id = ?', r.media_id), hash = await sha('baseline.jpg');
  assert.deepEqual([m.origin, m.kind, m.public, m.position, m.created_by, m.provider, m.source_url, m.listing_id],
    ['external', 'photo', 0, 0, 'hermes:hampton', 'cdn.agency-a.example.test', 'https://cdn.agency-a.example.test/img/1.jpg', home.id]);
  assert.equal(m.r2_key, `external/bus28/${home.id}/${hash}.jpg`);
  assert.match(m.thumb_key, new RegExp(`^thumbs/external/bus28/${home.id}/${hash}\\.jpg$`));
  assert.ok(m.rights_status);
  assert.ok(env.MEDIA.store.has(m.r2_key) && env.MEDIA.store.has(m.thumb_key));
  // The same file again: 200 with the same row, nothing added.
  const dup = ok(await door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm() }), 200);
  assert.deepEqual(dup, { media_id: r.media_id, duplicate: true });
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM media WHERE listing_id = ?', home.id), 1);
  // Another photo is the next position; the listing no longer shows as missing photos.
  const second = ok(await door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm('progressive.jpg') }), 201);
  assert.equal(one(env, 'SELECT position FROM media WHERE id = ?', second.media_id).position, 1);
  // Refused: a listing nobody handed out, a file that is not an image, a missing part, a bad source URL.
  assert.equal((await door(env, 'POST', `/listings/${stranger.id}/photos`, { form: photoForm() })).status, 404);
  const notImage = photoForm(); notImage.set('file', new File([new Uint8Array(200)], 'x.jpg', { type: 'image/jpeg' }));
  assert.equal((await door(env, 'POST', `/listings/${home.id}/photos`, { form: notImage })).status, 400);
  const noThumb = photoForm(); noThumb.delete('thumb');
  assert.equal((await door(env, 'POST', `/listings/${home.id}/photos`, { form: noThumb })).status, 400);
  assert.equal((await door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm('rgb.png', { source_url: 'ftp://x/y' }) })).status, 400);
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM media'), 2);
  // At most 30 from this door; a duplicate of one already there is still answered, not refused.
  for (let i = 2; i < 30; i++) run(env, `INSERT INTO media (id, listing_id, r2_key, origin, kind, public, position, created_at, created_by)
    VALUES (?, ?, ?, 'external', 'photo', 0, ?, ?, 'hermes:hampton')`, `UX${i}`, home.id, `external/bus28/${home.id}/fake${i}.jpg`, i, T0);
  assert.equal((await door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm('rgb.png') })).status, 409);
  assert.equal(ok(await door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm() })).duplicate, true);
  assert.equal(n(env, "SELECT COUNT(*) AS n FROM media WHERE listing_id = ? AND created_by = 'hermes:hampton'", home.id), 30);
});

test('next: a reactivated listing with no photo comes back for photos, then not once it has one', async () => {
  const env = world();
  const home = archived(env);
  search(env);
  await cross(env);
  assert.equal((await next(env)).items[0].photos_missing, true);
  ok(await check(env, home.id, 'listed'));
  assert.deepEqual((await next(env)).items.map(i => [i.listing_id, i.due, i.photos_missing]), [[home.id, 'photos', true]]);
  ok(await door(env, 'POST', `/listings/${home.id}/photos`, { form: photoForm() }), 201);
  assert.deepEqual((await next(env)).items, []);
});

test('pause: next stops, Hermes cannot resume, a person\'s Done lets it work again, and a later pause opens a new task', async () => {
  const env = world();
  archived(env); search(env);
  await cross(env);
  assert.equal((await next(env)).items.length, 1);
  assert.equal((await door(env, 'POST', '/pause', { body: {} })).status, 400);
  assert.equal((await door(env, 'POST', '/pause', { body: { reason: 'x'.repeat(201) } })).status, 400);
  ok(await door(env, 'POST', '/pause', { body: { reason: 'Agency site blocks reads' } }), 201);
  ok(await door(env, 'POST', '/pause', { body: { reason: 'again' } })); // already paused: no second task
  const [task] = tasks(env, 'bus28:pause%');
  assert.equal(tasks(env, 'bus28:pause%').length, 1);
  assert.equal(task.title, 'Hampton Hermes paused: Agency site blocks reads');
  assert.match(task.task_reason, /Done/);
  assert.deepEqual(await next(env), { paused: true, items: [] });
  // Nothing on this door can resume it, and the other doors' keys cannot either.
  for (const [m, p] of [['POST', '/resume'], ['DELETE', '/pause'], ['GET', '/pause'], ['POST', '/listings/HE-R101/publish'], ['POST', '/matches/1/accept']])
    assert.equal((await door(env, m, p, m === 'GET' ? {} : { body: {} })).status, 404, p);
  assert.deepEqual(await next(env), { paused: true, items: [] });
  await done(env, task.id);
  assert.equal((await next(env)).paused, false);
  assert.equal((await next(env)).items.length, 1);
  ok(await door(env, 'POST', '/pause', { body: { reason: 'second time' } }), 201);
  assert.equal(tasks(env, 'bus28:pause%').length, 2);
  assert.equal((await next(env)).paused, true);
});

test('the housing gate: off by default a listing with no category is still found for Entitled for Work Only; on, it is not stored as a match', async () => {
  const build = flags => {
    const env = world(flags);
    seedListing(env, { id: 'HE-R301', operation: 'rent', availability: 'to_let', rent: 1800, rent_period: 'month', sale_price: null, bedrooms: 2,
      parish: 'St Helier', housing_category: null, archived_at: null, matchable: 1, published: 1 });
    seedListing(env, { id: 'HE-R302', operation: 'rent', availability: 'to_let', rent: 1800, rent_period: 'month', sale_price: null, bedrooms: 2,
      parish: 'St Helier', housing_category: 'qualified', archived_at: null, matchable: 1, published: 1 });
    return env;
  };
  for (const [flags, expected] of [[{ BUS28_ARCHIVE_REFRESH_READY: undefined }, ['HE-R301']], [{ BUS28_ARCHIVE_REFRESH_READY: '0' }, ['HE-R301']],
    [{}, []]]) {
    const env = build(flags);
    const ewo = search(env, { housing_status: 'entitled_work_only' }), standard = search(env, { housing_status: 'standard' }), entitled = search(env, { housing_status: 'entitled' });
    for (const a of [ewo, standard, entitled]) await recomputeForApplicant(env, a, 'system');
    const found = id => matchesOf(env).filter(m => m.applicant_id === id).map(m => m.listing_id);
    // HE-R302 is Qualified: not for these two statuses whatever the gate says; HE-R301 has no category.
    assert.deepEqual(found(ewo), expected, JSON.stringify(flags));
    assert.deepEqual(found(standard), expected, JSON.stringify(flags));
    // Entitled status, and a search with no status, are never held back by the gate.
    assert.deepEqual(found(entitled), ['HE-R301', 'HE-R302'], JSON.stringify(flags));
  }
});

test('simulated end to end: queued for a new search, handed out, listed reactivates and the matcher crosses it, let archives it again', async () => {
  const env = world();
  const home = archived(env, { housing_category: null, description: `A flat.\nResidential status: Registered\nOriginal listing ${page('HE-R401')}`, id: 'HE-R401' });
  const entitledWork = search(env, { housing_status: 'entitled_work_only' }), registered = search(env, { housing_status: 'standard' });
  for (let i = 0; i < 2; i++) // the clock does the pass, one search a tick
    await worker.scheduled({ cron: '*/10 * * * *', scheduledTime: Date.now() + i }, env, { waitUntil() {} });
  assert.deepEqual(queued(env).map(q => q.applicant_id), [entitledWork, registered].map(Number).sort((x, y) => x - y));
  const { items } = await next(env);
  assert.deepEqual(items.map(i => i.listing_id), [home.id]); // one item for two searches
  assert.deepEqual(Object.keys(items[0]).sort(), KEYS);
  ok(await check(env, home.id, 'listed'));
  assert.equal(listing(env, home.id).housing_category, 'registered'); // the fixed rule read «Residential status: Registered»
  assert.equal(listing(env, home.id).published, 0);
  assert.deepEqual(matchesOf(env).map(m => m.applicant_id).sort((x, y) => x - y), [entitledWork, registered].sort((x, y) => x - y));
  const notice = rows(env, "SELECT title FROM notifications WHERE category = 'matched'");
  assert.equal(notice.length, 2);
  assert.equal(ok(await check(env, home.id, 'let')).archived, true);
  assert.deepEqual(matchesOf(env), []);
  assert.equal(listing(env, home.id).availability, 'let');
});

test('two pauses at once open one task and one event', async () => {
  const env = world();
  const both = await Promise.all([1, 2].map(i => door(env, 'POST', '/pause', { body: { reason: `Reason ${i}` } })));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 201]);
  assert.equal(tasks(env, 'bus28:pause%').length, 1);
  assert.equal(n(env, "SELECT COUNT(*) AS n FROM events WHERE type = 'hermes_hampton.paused'"), 1);
});

test('link-only photos stay missing in both queue branches. A retry restores storage without duplicating a row', async () => {
  const env = world(), home = archived(env);
  for (const [id, key] of [['L1', null], ['L2', ''], ['L3', '  '], ['L4', 'https://agency.example.test/a']])
    seedMedia(env, { id, listing_id:home.id, origin:'external', public:0, r2_key:key, thumb_key:null });
  search(env);
  await cross(env);
  assert.equal((await next(env)).items[0].photos_missing, true);
  ok(await check(env, home.id, 'listed'));
  assert.deepEqual((await next(env)).items.map(i => [i.due,i.photos_missing]), [['photos',true]]);
  const upload = () => door(env, 'POST', '/listings/' + home.id + '/photos', { form:photoForm() });
  const a = ok(await upload(), 201);
  const m = one(env, 'SELECT * FROM media WHERE id=?', a.media_id);
  await env.MEDIA.delete(m.thumb_key);
  run(env, "UPDATE bus28_checks SET checked_at = ?", new Date(Date.now() - 21 * 3600e3).toISOString());
  assert.equal((await next(env)).items[0].photos_missing, true);
  assert.equal(ok(await upload()).media_id, a.media_id);
  assert.ok(await env.MEDIA.head(m.thumb_key));
  await env.MEDIA.delete(m.r2_key);
  assert.equal(ok(await upload()).media_id, a.media_id);
  assert.ok(await env.MEDIA.head(m.r2_key));
  assert.equal((await next(env)).items[0].photos_missing, false);
  run(env, "UPDATE media SET thumb_key = '   ' WHERE id=?", a.media_id);
  assert.equal((await next(env)).items[0].photos_missing, true);
  assert.equal(ok(await upload()).media_id, a.media_id);
  assert.equal(one(env, "SELECT thumb_key FROM media WHERE id=?", a.media_id).thumb_key, m.thumb_key);
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM media WHERE listing_id=?', home.id), 5);
});
