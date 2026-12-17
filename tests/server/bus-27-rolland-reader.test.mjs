// BUS-27: the Rolland Estates reader. The HTML and the feed below are synthetic (they only mimic the structure), never a
// copy of the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rollandReader, parseRollandIndex } from '../../server/market-readers/rolland.js';
import { normalizeObservation } from '../../server/market-extraction.js';
import { SourceReadError } from '../../server/market-readers/errors.js';

const card = ({ id, slug = `home-${id}`, avail = 'for-sale', dept = 'residential-sales', type = 'apartment', title = 'Sample Court',
  line = '£345,000 | 1 Bed | 1 Bath | St Helier' }) => `<div data-elementor-type="loop-item" data-elementor-id="1" class="elementor
  e-loop-item post-${id} type-property status-publish availability-${avail} property_type-${type} property department-${dept}">
  <a class="e-con" href="https://rollandestates.je/property/${slug}/"><div class="elementor-widget-image"><img src="x.jpg"></div>
  <div class="elementor-widget-availability">For Sale</div><div class="elementor-widget-heading"><h2 class="elementor-heading-title">${title}</h2></div>
  <div class="elementor-element elementor-widget-theme-post-excerpt" data-widget_type="theme-post-excerpt.default"> ${line} </div></a></div>`;
const listing = cards => `<html><body class="propertyhive">${cards.join('\n')}</body></html>`;
const item = (slug, line = '£345,000 &#124; 1 Bed &#124; 1 Bath &#124; St Helier') => `<item><title>Sample</title>
  <link>https://rollandestates.je/property/${slug}/</link><description><![CDATA[${line} Words about the home.]]></description></item>`;
const feed = items => `<?xml version="1.0"?><rss version="2.0"><channel><title>Properties</title><link>https://rollandestates.je</link>${items.join('')}</channel></rss>`;

test('parse: homes for sale and to let with the facts of their line; taken, commercial and unpriced cards are left out', () => {
  const items = parseRollandIndex(listing([
    card({ id: 1 }), card({ id: 2, avail: 'to-let', dept: 'residential-lettings', line: '£1,500 pcm | 2 Bed | 1 Bath | St Saviour' }),
    card({ id: 3, avail: 'sold-stc' }), card({ id: 4, avail: 'sold' }), card({ id: 5, type: 'commercial' }),
    card({ id: 6, line: 'POA | 3 Bed | 2 Bath | Trinity' }), card({ id: 7, line: '£399,000 | 2 Bed | 1 Bath | Gorey Village' })]));
  assert.deepEqual(items.map(i => [i.id, i.operation, i.parish, i.bedrooms, i.bathrooms, i.price]), [
    ['1', 'sale', 'St Helier', 1, 1, '£345,000'], ['2', 'rent', 'St Saviour', 2, 1, '£1,500 pcm'], ['7', 'sale', null, 2, 1, '£399,000']]);
  assert.deepEqual(items[1].financial_terms, [{ kind: 'rent', amount_minor: 150000, currency: 'GBP', period: 'month', raw_text: '£1,500 pcm' }]);
});

const reader = (pages, calls = []) => rollandReader({ fetchImpl: async (url, init) => {
  calls.push([String(url), init?.redirect]); const h = pages.shift();
  return h instanceof Response ? h : new Response(h, { status: 200 });
} });
const ctx = (over = {}) => ({ source_ref: 'src-rolland-estates', channel_id: 'c', cursor: null, allowed_hosts: ['rollandestates.je'],
  allowed_paths: ['/'], signal: new AbortController().signal, ...over });

test('readPage: the listing page, then every feed page; only homes whose link sits in the feed with the same price', async () => {
  const cards = Array.from({ length: 12 }, (_, i) => card({ id: 100 + i })).concat(card({ id: 200, avail: 'sold' }), card({ id: 201 }));
  // 14 cards, 6 items a feed page: three pages. 111 is not in the feed and 201's feed price differs, so neither goes on.
  const ids = [...Array.from({ length: 11 }, (_, i) => 100 + i), 200];
  const items = ids.map(id => item(`home-${id}`)).concat(item('home-201', '£350,000 &#124; 1 Bed'));
  const pages = () => [listing(cards), feed(items.slice(0, 6)), feed(items.slice(6, 12)), feed(items.slice(12))];
  const calls = [], a = await reader(pages(), calls).readPage(ctx());
  assert.deepEqual(calls.map(c => c[0]), ['https://rollandestates.je/properties/', 'https://rollandestates.je/properties/feed/',
    'https://rollandestates.je/properties/feed/?paged=2', 'https://rollandestates.je/properties/feed/?paged=3']);
  assert.equal(calls[0][1], 'manual');
  assert.deepEqual([a.records.length, a.exhausted, a.next_cursor], [10, false, '10']);
  assert.deepEqual(a.records[0].raw, { listing_url: 'https://rollandestates.je/property/home-100/', price_text: '£345,000' });
  assert.equal(a.records[0].external_key, 'rolland:100');
  assert.equal(normalizeObservation({ ...a.records[0].observation, observed_at: '2026-12-17T02:00:00.000Z' }).operation, 'sale');
  const b = await reader(pages()).readPage(ctx({ cursor: a.next_cursor }));
  assert.deepEqual([b.records.map(r => r.external_key), b.exhausted, b.next_cursor], [['rolland:110'], true, null]);
});

test('readPage: a short feed page is the last one asked', async () => {
  const calls = [], cards = Array.from({ length: 10 }, (_, i) => card({ id: i }));
  await reader([listing(cards), feed([0, 1, 2, 3].map(i => item(`home-${i}`))), feed([item('home-4'), item('home-5')])], calls).readPage(ctx());
  assert.equal(calls.length, 3);
});

test('readPage: a feed page past the last answers 404 with an empty feed, read as the end; any other 404 still fails', async () => {
  // 14 cards and 12 feed items, 6 a page: the third page is asked, and the site answers it as WordPress does.
  const cards = Array.from({ length: 14 }, (_, i) => card({ id: i })), items = Array.from({ length: 12 }, (_, i) => item(`home-${i}`));
  const gone = () => new Response(feed([]).replace('Properties', 'Page not found'), { status: 404 });
  const calls = [], a = await reader([listing(cards), feed(items.slice(0, 6)), feed(items.slice(6)), gone()], calls).readPage(ctx());
  assert.deepEqual([calls.length, a.records.length, a.next_cursor], [4, 10, '10']);
  const code = async p => reader(p).readPage(ctx()).then(() => null, e => e.code);
  assert.equal(await code([listing(cards), feed(items.slice(0, 6)), feed(items.slice(6)), new Response('<html>gone</html>', { status: 404 })]), 'unavailable');
  assert.equal(await code([listing(cards), gone()]), 'unavailable');
});

test('readPage: off the reviewed host or path, a bad cursor, a page that is not the listing or a feed that is not one is refused', async () => {
  const code = async (p, over) => (await reader(p).readPage(ctx(over)).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code)));
  assert.equal(await code([''], { allowed_hosts: ['evil.example'] }), 'access_denied');
  assert.equal(await code([''], { allowed_paths: ['/contact/'] }), 'access_denied');
  assert.equal(await code([''], { cursor: 'x' }), 'invalid_response');
  assert.equal(await code(['<html>maintenance</html>']), 'invalid_response');
  assert.equal(await code([listing([card({ id: 1 })]), '<html>not a feed</html>']), 'invalid_response');
  assert.equal(await code([listing([card({ id: 1 })]), new Response('', { status: 503 })]), 'unavailable');
});

test('parse: a commercial department card is left out whatever its type', () => {
  assert.deepEqual(parseRollandIndex(listing([card({ id: 1, avail: 'to-let', dept: 'commercial-lettings', type: 'warehouse' }),
    card({ id: 2, avail: 'for-sale', dept: 'commercial-sales', type: 'shop' }), card({ id: 3 })])).map(i => i.id), ['3']);
});

test('readPage: a feed longer than the pages it may ask, a feed that no longer matches the list, or no card it can read fails the channel', async () => {
  const code = async p => reader(p).readPage(ctx()).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code));
  // 61 cards, and ten full feed pages of 6 still not reaching them.
  const many = Array.from({ length: 61 }, (_, i) => card({ id: i })), full = n => feed(Array.from({ length: 6 }, (_, i) => item(`home-${n * 6 + i}`)));
  assert.equal(await code([listing(many), ...Array.from({ length: 10 }, (_, n) => full(n))]), 'invalid_response');
  // 10 homes on the list, and a feed that holds none of them.
  const ten = Array.from({ length: 10 }, (_, i) => card({ id: i }));
  assert.equal(await code([listing(ten), feed([item('elsewhere-1'), item('elsewhere-2')])]), 'invalid_response');
  assert.equal(await code([listing(['<div data-elementor-type="loop-item" class="e-loop-item type-property">redesigned</div>'])]), 'invalid_response');
});
