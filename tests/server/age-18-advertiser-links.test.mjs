// AGE-18: a listing no advertiser has yet joins the directory's agency its photos name. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeEnv, seedListing, seedMedia } from './helpers.mjs';
import { advertiserLinkPass, advertiserSyncPass, linksReady } from '../../server/advertiser-sync.js';

const DAY1 = '2026-12-17T06:00:00.000Z', DAY2 = '2026-12-18T06:00:00.000Z', T = '2026-12-15T10:00:00.000Z';
let media = 0;
const photo = (env, listing_id, provider, over = {}) => seedMedia(env, { id: `M${++media}`, listing_id, provider,
  origin: 'external', created_by: 'hampton:archive', r2_key: `x/${media}.jpg`, thumb_key: `t/${media}.jpg`, public: 0, ...over });
const advertiser = (env, name, { kind = 'agency', listing_ids = [] } = {}) => Number(env.DB.raw.prepare(`INSERT INTO advertisers
  (name, kind, details, activity_on, created_at, updated_at, updated_by) VALUES (?, ?, ?, '2026-12-15', ?, ?, 'staff@example.test')`)
  .run(name, kind, JSON.stringify({ contacts: [{ name: 'Office', email: 'info@example.test', phones: [] }], channels: [],
    source_ids: [], listing_ids, commission: '', photo_permission: '' }), T, T).lastInsertRowid);
const row = (env, id) => { const r = env.DB.raw.prepare('SELECT * FROM advertisers WHERE id = ?').get(id); return { ...r, details: JSON.parse(r.details) }; };
const links = (env, id) => row(env, id).details.listing_ids;
const relink = (env, id, list) => env.DB.raw.prepare(`UPDATE advertisers SET details = json_set(details, '$.listing_ids', json(?)),
  version = version + 1 WHERE id = ?`).run(JSON.stringify(list), id);

function world() {
  const env = makeEnv(); env.AGE18_ADVERTISER_LINKS_READY = '1';
  const ids = { broad: advertiser(env, 'Broadlands'), living: advertiser(env, 'Livingroom Estate Agents'),
    reside: advertiser(env, 'Reside', { listing_ids: ['HE-R1002'] }), portal: advertiser(env, 'Places.je'),
    person: advertiser(env, 'Jane Private', { kind: 'individual' }), twin: advertiser(env, 'Twin Homes'), twin2: advertiser(env, 'twin homes'),
    hampton: advertiser(env, 'Hampton Estates'), savills: advertiser(env, 'Savills'), savillsJersey: advertiser(env, 'Savills Jersey') };
  for (const [id, provider, over = {}] of [['HE-R1001', 'Broadlands'], ['HE-R1002', 'Reside'], ['HE-R1003', ' BROADLANDS '],
    ['HE-R1004', 'Livingroom Property'], ['HE-R1005', 'Livingroom'], ['HE-R1006', 'Places.je'], ['HE-R1007', 'Jane Private'],
    ['HE-R1008', 'Unknown Agency'], ['HE-R1009', 'Broadlands', { published: 1 }], ['HE-R1010', 'Broadlands', { hampton: 1 }],
    ['HE-R1011', 'Twin Homes'], ['HE-R1012', 'Reside'], ['HE-R1013', 'Hampton Estates'], ['HE-R1014', 'Savills']]) {
    seedListing(env, { id, published: over.published ?? 0 }); photo(env, id, provider);
    if (over.hampton) photo(env, id, 'Hampton Estates', { origin: 'hampton' });
  }
  photo(env, 'HE-R1002', 'Broadlands'); // a person linked it to Reside already
  photo(env, 'HE-R1012', 'Broadlands'); // nobody did: both agencies its photos name
  return { env, ids };
}

test('off unless switched on; only the clock reads the switch', () => {
  assert.equal(linksReady({}), false); assert.equal(linksReady({ AGE18_ADVERTISER_LINKS_READY: '1' }), true);
  const flag = f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').match(/^AGE18_ADVERTISER_LINKS_READY = "([01])"$/m)?.[1];
  assert.ok(flag('jobs/wrangler.toml')); assert.equal(flag('wrangler.toml'), undefined);
});

test('one pass gives each listing nobody has the agency its photos name, and nothing else', async () => {
  const { env, ids } = world();
  await advertiserLinkPass(env, DAY1);
  assert.deepEqual(links(env, ids.broad), ['HE-R1001', 'HE-R1003', 'HE-R1012']); // case and spaces do not matter
  assert.deepEqual(links(env, ids.living), ['HE-R1004', 'HE-R1005']); // reviewed names for the same agency
  assert.deepEqual(links(env, ids.reside), ['HE-R1002', 'HE-R1012']); // a person's link stays the only one on HE-R1002
  assert.deepEqual(links(env, ids.savills), ['HE-R1014']); // the exact name wins over its alias
  for (const id of [ids.portal, ids.person, ids.twin, ids.twin2, ids.hampton, ids.savillsJersey]) assert.deepEqual(links(env, id), []);
  const b = row(env, ids.broad), r = row(env, ids.reside);
  assert.equal(b.version, 2); assert.equal(b.updated_by, 'AGE-18 links'); assert.equal(b.activity_on, '2026-12-15');
  assert.deepEqual(b.details.contacts, [{ name: 'Office', email: 'info@example.test', phones: [] }]);
  assert.equal(r.version, 2); assert.equal(row(env, ids.portal).version, 1);
});

test('later passes only fill gaps: a removed link stays removed, a new listing joins, a removed advertiser is left alone', async () => {
  const { env, ids } = world();
  await advertiserLinkPass(env, DAY1);
  relink(env, ids.broad, ['HE-R1003']); relink(env, ids.reside, ['HE-R1012']); // a person takes HE-R1001 and HE-R1002 away
  env.DB.raw.prepare("UPDATE advertisers SET suppressed_at = '2026-12-17' WHERE id = ?").run(ids.living); // its name stays (AGE-14)
  for (const [id, provider] of [['HE-R1020', 'Broadlands'], ['HE-R1021', 'Livingroom']]) { seedListing(env, { id, published: 0 }); photo(env, id, provider); }
  await advertiserLinkPass(env, DAY1); // the same Jersey day: nothing
  assert.deepEqual(links(env, ids.broad), ['HE-R1003']);
  await advertiserLinkPass(env, DAY2);
  assert.deepEqual(links(env, ids.broad), ['HE-R1003', 'HE-R1020']);
  assert.deepEqual(links(env, ids.reside), ['HE-R1012']);
  assert.deepEqual(links(env, ids.living), ['HE-R1004', 'HE-R1005']);
});

test('a listing AGE-15 gave and a person took away is not put back; the agency\'s other listings join', async () => {
  const env = makeEnv(); env.AGE15_AUTO_ADVERTISERS_READY = '1';
  for (const id of ['HE-R028', 'HE-R029']) { seedListing(env, { id, published: 0 }); photo(env, id, 'Hunt Estates', { origin: 'upload', created_by: 'import' }); }
  seedListing(env, { id: 'HE-R1500', published: 0 }); photo(env, 'HE-R1500', 'Hunt Estates');
  await advertiserSyncPass(env, DAY1);
  const hunt = env.DB.raw.prepare("SELECT id FROM advertisers WHERE name = 'Hunt Estates'").get().id;
  assert.deepEqual(links(env, hunt), ['HE-R028', 'HE-R029']);
  relink(env, hunt, ['HE-R029']);
  await advertiserLinkPass(env, DAY1);
  assert.deepEqual(links(env, hunt), ['HE-R029', 'HE-R1500']);
});

test('a person saving the same advertiser meanwhile wins; the others go on and the next day adds the rest', async () => {
  const { env, ids } = world();
  const batch = env.DB.batch.bind(env.DB);
  let first = true;
  env.DB.batch = stmts => { // Broadlands is saved first: a person saves it just before
    if (first) { first = false; env.DB.raw.prepare('UPDATE advertisers SET version = version + 1 WHERE id = ?').run(ids.broad); }
    return batch(stmts);
  };
  await advertiserLinkPass(env, DAY1);
  assert.deepEqual(links(env, ids.broad), []);
  assert.deepEqual(links(env, ids.living), ['HE-R1004', 'HE-R1005']);
  env.DB.batch = batch;
  await advertiserLinkPass(env, DAY2);
  assert.deepEqual(links(env, ids.broad), ['HE-R1001', 'HE-R1003']); // HE-R1012 has Reside since the first day
});

test('more advertisers than one batch holds are all saved', async () => {
  const env = makeEnv(), ref = i => `HE-R2${String(i).padStart(3, '0')}`;
  const ids = Array.from({ length: 12 }, (_, i) => advertiser(env, `Agency ${i}`));
  ids.forEach((_, i) => { seedListing(env, { id: ref(i), published: 0 }); photo(env, ref(i), `Agency ${i}`); });
  await advertiserLinkPass(env, DAY1);
  ids.forEach((id, i) => assert.deepEqual(links(env, id), [ref(i)]));
});
