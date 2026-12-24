// The website's light copy of a photo (/media/<id>?web): who may see it, what is served without one, and its life with the
// original's. Synthetic images only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { makeEnv, seedListing, seedMedia, call, adminCookie, ORIGIN } from './helpers.mjs';
import { serveMedia } from '../../server/media.js';
import { onRequestGet, onRequestHead } from '../../functions/media/[id].js';
import { buildPublicAddressReview } from '../../server/public-address.js';
import { PRIVATE_DOCS } from '../../server/listing-documents.js';
import { inspectUploadImage } from '../../server/upload-image.js';
import { lightCopy } from '../../scripts/web-photos.mjs';

const bytes = s => new TextEncoder().encode(s);
function world() {
  const env = makeEnv();
  seedListing(env); seedMedia(env, { width: 4032, height: 3024 });
  for (const [k, body] of [['media/hampton/a.jpg', 'original'], ['thumbs/hampton/a.jpg', 'thumb'], ['web/media/hampton/a.jpg', 'light']])
    env.MEDIA.store.set(k, { body: bytes(body), type: 'image/jpeg' });
  return env;
}
const get = (env, q, cookie) => serveMedia(new Request(`${ORIGIN}/media/A00001${q}`, { headers: cookie ? { cookie } : {} }), env, 'A00001');
const text = async (env, q) => (await get(env, q)).text();

test('?web serves the light copy, and the original when there is none', async () => {
  const env = world();
  assert.deepEqual([await text(env, '?web'), await text(env, '?thumb'), await text(env, '')], ['light', 'thumb', 'original']);
  assert.equal((await get(env, '?web')).headers.get('cache-control'), 'public, max-age=86400');
  env.MEDIA.store.delete('web/media/hampton/a.jpg');
  assert.equal(await text(env, '?web'), 'original');
});

test('?web answers 404 exactly where the original does, without reading storage', async t => {
  for (const [name, change] of [
    ['private photo', "UPDATE media SET public = 0"], ['draft', "UPDATE listings SET published = 0"],
    ['withdrawn', "UPDATE listings SET published = 0, archived_at = '2026-10-07'"], ['document', "UPDATE media SET kind = 'document'"],
    ['external reference', "UPDATE media SET public = 0, origin = 'external'"], ['deleted', "DELETE FROM media"],
    ['private document', `UPDATE media SET r2_key = '${PRIVATE_DOCS}x.jpg'`],
  ]) await t.test(name, async () => {
    const env = world(), reads = [], real = env.MEDIA.get.bind(env.MEDIA);
    env.DB.raw.exec(change);
    env.MEDIA.get = k => { reads.push(k); return real(k); };
    for (const q of ['', '?web', '?thumb&web']) {
      const r = await get(env, q);
      assert.equal(r.status, 404, q); assert.equal(r.headers.get('cache-control'), 'private, no-store');
    }
    assert.deepEqual(reads, []);
  });
});

test('HEAD answers like GET, without the photo: public, light copy and private', async () => {
  const env = world();
  for (const [q, change, status] of [['', null, 200], ['?web', null, 200], ['?web', 'UPDATE media SET public = 0', 404]]) {
    if (change) env.DB.raw.exec(change);
    const ctx = method => ({ request: new Request(`${ORIGIN}/media/A00001${q}`, { method }), env, params: { id: 'A00001' } });
    const [g, h] = [await onRequestGet(ctx('GET')), await onRequestHead(ctx('HEAD'))];
    assert.deepEqual([h.status, [...h.headers], await h.text()], [status, [...g.headers], '']);
    assert.equal(g.status, status);
  }
});

test('?web: staff see a private photo uncached, and a photo withdrawn while it is read is not sent', async () => {
  const env = world(), real = env.MEDIA.get.bind(env.MEDIA);
  env.MEDIA.get = async k => { const o = await real(k); env.DB.raw.exec('UPDATE listings SET published = 0'); return o; };
  assert.equal((await get(env, '?web')).status, 404);
  const staff = await get(env, '?web', await adminCookie());
  assert.equal(staff.status, 200); assert.equal(staff.headers.get('cache-control'), 'private, no-store');
});

test('?web: a document stored as the light copy is not public', async () => {
  const env = world();
  env.MEDIA.store.set('web/media/hampton/a.jpg', { body: bytes('%PDF-1.7 synthetic'), type: 'image/jpeg' });
  assert.equal((await get(env, '?web')).status, 404);
});

const JPEG = readFileSync(new URL('../fixtures/media-upload/baseline.jpg', import.meta.url));
const THUMB = readFileSync(new URL('../fixtures/media-upload/thumb.jpg', import.meta.url));
const upload = async (env, web) => {
  const form = new FormData();
  form.append('file', new File([JPEG], 'photo.jpg', { type: 'image/jpeg' })); form.append('thumb', new File([THUMB], 'thumb.jpg', { type: 'image/jpeg' }));
  if (web) form.append('web', new File([web], 'web.jpg', { type: 'image/jpeg' }));
  return call(env, 'POST', '/admin/listings/HE-R001/media', { cookie: await adminCookie(), form });
};
const flat = (width, height) => sharp({ create: { width, height, channels: 3, background: '#888' } }).jpeg().toBuffer();

test('the panel stores the light copy beside the photo, and both go together', async () => {
  const env = makeEnv(); seedListing(env);
  const web = await flat(1600, 1200), { status, data } = await upload(env, web);
  assert.equal(status, 201);
  assert.deepEqual(Buffer.from(env.MEDIA.store.get(`web/${data.media.r2_key}`).body), web);
  assert.equal(data.media.width, 32, "the row keeps the original's size");
  assert.equal((await call(env, 'DELETE', `/admin/media/${data.media.id}`, { cookie: await adminCookie() })).status, 200);
  assert.equal(env.MEDIA.store.size, 0);
});

test('an upload without a light copy still works; a wrong one stores nothing', async () => {
  const env = makeEnv(); seedListing(env);
  assert.equal((await upload(env, await flat(1601, 900))).status, 400);
  assert.equal((await upload(env, bytes('not an image'))).status, 400);
  assert.equal(env.MEDIA.store.size, 0);
  assert.equal((await upload(env, null)).status, 201);
  assert.equal(env.MEDIA.store.size, 2);
});

test('GET /listings gives the size of each photo when it is known, and the address review does not see it', async () => {
  const env = world();
  seedMedia(env, { id: 'A00002', r2_key: 'media/hampton/b.jpg', position: 1 });
  const [p] = (await call(env, 'GET', '/listings')).data;
  assert.deepEqual(p.photos.map(f => [f.src, f.width, f.height]), [['/media/A00001', 4032, 3024], ['/media/A00002', undefined, undefined]]);
  const media = env.DB.raw.prepare('SELECT * FROM media ORDER BY position').all(), listing = env.DB.raw.prepare('SELECT * FROM listings').get();
  const hash = async rows => (await buildPublicAddressReview(listing, {}, rows, null, ORIGIN)).public_snapshot_hash;
  assert.equal(await hash(media), await hash(media.map(m => ({ ...m, width: null, height: null }))), 'authorizations already given stay valid');
});

test('the copy made for an older photo: 1600 px, turned upright, on white, accepted by the upload check; none if it saves nothing', async () => {
  // Noise, the hardest thing to compress, held sideways by its EXIF.
  const noise = await sharp({ create: { width: 3000, height: 2000, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 12 }, background: '#888' } })
    .withMetadata({ orientation: 6 }).jpeg({ quality: 95 }).toBuffer();
  const copy = await lightCopy(noise), info = inspectUploadImage(copy);
  assert.deepEqual([info.width, info.height, info.contentType], [1067, 1600, 'image/jpeg']);
  assert.ok(copy.length < noise.length);
  const clear = await sharp({ create: { width: 2000, height: 1000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png({ compressionLevel: 0 }).toBuffer();
  assert.ok((await sharp(await lightCopy(clear)).stats()).channels[0].min > 250);
  assert.equal(await lightCopy(await sharp(JPEG).jpeg({ quality: 20, mozjpeg: true }).toBuffer()), null);
});
