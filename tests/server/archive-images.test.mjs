import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seedListing, seedMedia, makeEnv, call, adminCookie, T0 } from './helpers.mjs';
import { serveStaffMedia, serveMedia } from '../../server/media.js';

const photo = readFileSync(new URL('../fixtures/media-upload/lossy.webp', import.meta.url));
const original = readFileSync(new URL('../fixtures/media-upload/baseline.jpg', import.meta.url));
const get = (env, search = '', method = 'GET') => serveStaffMedia(
  new Request('https://hampton.test/api/admin/media/M1/content' + search, { method }), env, 'M1');
function setup() {
  const env = makeEnv();
  seedListing(env, { published: 0, archived_at: T0 });
  return env;
}
const ext = { origin: 'external', public: 0, source_url: 'https://agency.example.test/photo.jpg' };

test('Staff covers skip an explicit link, blanks, documents, foreign IDs and tie-break by id', async () => {
  const env = setup(), cookie = await adminCookie();
  const list = async () => (await call(env, 'GET', '/admin/listings', { cookie })).data.listings[0];
  const cover = id => env.DB.raw.prepare("UPDATE listings SET cover_media_id=? WHERE id='HE-R001'").run(id);
  for (const [id,key] of [['L1',null],['L2',''],['L3',' \t '],['L4','private-docs/x'],['L5','https://host/image.jpg']])
    seedMedia(env, { ...ext, id, r2_key:key, thumb_key:null });
  seedMedia(env, { id:'L6', kind:'floorplan' });
  seedListing(env, { id:'HE-R002' });
  seedMedia(env, { id:'L7', listing_id:'HE-R002' });
  cover('L1');
  assert.equal((await list()).cover_id, null);
  seedMedia(env, { ...ext, id:'M2', position:9 });
  seedMedia(env, { ...ext, id:'M1', position:9, thumb_key:null });
  for (const id of ['L1','L2','L3','L4','L5','L6','L7']) {
    cover(id);
    assert.equal((await list()).cover_id, 'M1');
  }
  cover('M2');
  assert.equal((await list()).cover_id, 'M2');
  assert.equal((await list()).has_public_photo, 0);
  const path = '/admin/listings/HE-R001/photo-ids';
  assert.notEqual((await call(env, 'GET', path)).status, 200);
  assert.deepEqual((await call(env, 'GET', path, { cookie })).data, { ids:['M1','M2'] });
});

test('Staff request recovers a lost thumbnail, serves web preview, keeps original and never publishes it', async () => {
  const env = setup();
  seedMedia(env, { ...ext, id:'M1', r2_key:'archive/orig.jpg', thumb_key:'thumbs/orig.webp' });
  assert.equal((await get(env, '?thumb')).status, 404);
  await env.MEDIA.put('archive/orig.jpg', original, { httpMetadata:{ contentType:'image/jpeg' } });
  const thumb = await get(env, '?thumb');
  assert.equal(thumb.status, 200);
  assert.deepEqual(Buffer.from(await thumb.arrayBuffer()), original);
  await env.MEDIA.put('web/archive/orig.jpg', photo, { httpMetadata:{ contentType:'image/webp' } });
  const web = await get(env, '?web');
  assert.equal(web.headers.get('content-type'), 'image/webp');
  assert.match(web.headers.get('cache-control'), /^private/);
  assert.deepEqual(Buffer.from(await web.arrayBuffer()), photo);
  assert.deepEqual(Buffer.from(await (await get(env)).arrayBuffer()), original);
  assert.equal((await get(env, '?web', 'HEAD')).body, null);
  assert.equal((await serveMedia(new Request('https://hampton.test/media/M1?web'), env, 'M1')).status, 404);
  assert.equal(env.MEDIA.store.size, 2);
});

test('A private document key, blank reference or missing original is not a Staff photo', async () => {
  const env = setup();
  seedMedia(env, { ...ext, id:'M1', r2_key:'archive/gone.jpg', thumb_key:'thumbs/still.webp' });
  await env.MEDIA.put('thumbs/still.webp', photo, { httpMetadata:{ contentType:'image/webp' } });
  assert.equal((await get(env, '?thumb')).status, 404);
  env.MEDIA.get = env.MEDIA.head = () => assert.fail('unusable key must not access R2');
  for (const key of ['private-docs/hidden', '  ', '\t', 'https://host/file', null]) {
    env.DB.raw.prepare("UPDATE media SET r2_key=? WHERE id='M1'").run(key);
    assert.equal((await get(env, '?web')).status, 404);
  }
});
