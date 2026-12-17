// BUS-27 (first batch): the Bricks & Mortar Jersey reader. The HTML below is synthetic (it only mimics the card structure),
// never a copy of the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bricksReader, parseBricksIndex } from '../../server/market-readers/bricks.js';
import { normalizeObservation } from '../../server/market-extraction.js';
import { SourceReadError } from '../../server/market-readers/errors.js';

const card = ({ id, slug = `home-${id}`, title = 'Vauxhall Street, St Helier', price = '&pound;355,000', summary = '2 bedroom refurbished apartment',
  avail = 'for-sale', dept = 'residential-sales', type = 'flat-apartment', loc = 'st-helier' }) => `<li class="clear post-${id} type-property
  status-publish availability-${avail} property_type-${type} location-${loc} property department-${dept} office-6"> <div class="thumbnail">
  <a href="https://bricksandmortarjersey.com/property/${slug}/"><img src="x.jpg"></a> </div> <div class="details">
  <h3><a href="https://bricksandmortarjersey.com/property/${slug}/">${title}</a></h3> <div class="price"> ${price} </div><div class="summary"> ${summary} </div>
  <div class="actions"><a href="https://bricksandmortarjersey.com/property/${slug}/" class="button">More Details</a></div></div></li>`;
const page = (cards, next) => `<html><body class="propertyhive"><ul class="properties">${cards.join('\n')}</ul>${next ? `<a href="https://bricksandmortarjersey.com/view-properties/page/${next}/">Next</a>` : ''}</body></html>`;

test('parse: homes for sale and to let with the room count the summary states; taken, commercial, overseas and many-unit cards are left out', () => {
  const r = parseBricksIndex(page([
    card({ id: 1 }),
    card({ id: 2, title: 'Grand Vaux, St Saviour', type: 'house', loc: 'st-saviour', summary: 'Beautifully presented three bedroom semi detached house', price: '&pound;665,000' }),
    card({ id: 3, avail: 'to-let', dept: 'residential-lettings', price: '&pound;1,500 pcm', summary: 'One bedroom flat' }),
    card({ id: 4, avail: 'sold-stc' }), card({ id: 5, dept: 'commercial', avail: 'for-sale', type: 'office' }),
    card({ id: 6, title: 'Marina Area Larnaca, Cyprus' }), card({ id: 7, summary: '8 bedsits, 1 x 1 double bedroom caretakers flat.' }),
    card({ id: 8, title: 'La Rue du Crocquet, St Brelade', loc: 'st-brelard', summary: 'Large family home' }), card({ id: 9, price: 'POA' })], 2));
  assert.deepEqual(r.items.map(i => [i.id, i.operation, i.parish, i.bedrooms, i.financial_terms[0].raw_text]), [
    ['1', 'sale', 'St Helier', 2, '£355,000'], ['2', 'sale', 'St Saviour', 3, '£665,000'], ['3', 'rent', 'St Helier', 1, '£1,500 pcm'],
    ['8', 'sale', 'St Brelade', null, '£355,000']]);
  assert.deepEqual(r.items[2].financial_terms, [{ kind: 'rent', amount_minor: 150000, currency: 'GBP', period: 'month', raw_text: '£1,500 pcm' }]);
  assert.equal(r.hasNext, true);
});

const reader = (pages, calls = []) => bricksReader({ fetchImpl: async (url, init) => {
  calls.push([String(url), init?.redirect]); const h = pages.shift();
  return h instanceof Response ? h : new Response(h, { status: 200 });
} });
const ctx = (over = {}) => ({ source_ref: 'src-bricks-mortar-jersey', channel_id: 'c', cursor: null, allowed_hosts: ['bricksandmortarjersey.com'],
  allowed_paths: ['/'], signal: new AbortController().signal, ...over });

test('readPage: the search page by page, 10 records at most a call; the sweep accepts them', async () => {
  const calls = [], twelve = Array.from({ length: 12 }, (_, i) => card({ id: 100 + i }));
  const r = reader([page(twelve, 2), page(twelve, 2), page([card({ id: 200 })])], calls);
  const a = await r.readPage(ctx());
  assert.deepEqual(calls[0], ['https://bricksandmortarjersey.com/view-properties/', 'manual']);
  assert.equal(a.records.length, 10); assert.equal(a.next_cursor, '1:10');
  assert.deepEqual(a.records[0].raw, { listing_url: 'https://bricksandmortarjersey.com/property/home-100/', price_text: '£355,000' });
  assert.equal(normalizeObservation({ ...a.records[0].observation, observed_at: '2026-12-17T02:00:00.000Z' }).operation, 'sale');
  const b = await r.readPage(ctx({ cursor: a.next_cursor })), c = await r.readPage(ctx({ cursor: b.next_cursor }));
  assert.equal(b.next_cursor, '2:0'); assert.equal(calls[2][0], 'https://bricksandmortarjersey.com/view-properties/page/2/');
  assert.equal(c.records[0].external_key, 'bricks:200'); assert.equal(c.exhausted, true);
});

test('readPage: off the reviewed host or path, a bad cursor or a page that is not the search is refused', async () => {
  const code = async (p, over) => (await reader([p]).readPage(ctx(over)).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code)));
  assert.equal(await code('', { allowed_hosts: ['evil.example'] }), 'access_denied');
  assert.equal(await code('', { allowed_paths: ['/contact/'] }), 'access_denied');
  assert.equal(await code('', { cursor: '1' }), 'invalid_response');
  assert.equal(await code('<html>maintenance</html>'), 'invalid_response');
});

test('readPage: a search page with no card it can read, or one going on past the last page it may ask (19), fails rather than ends', async () => {
  const code = async (p, over) => (await reader([p]).readPage(ctx(over)).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code)));
  assert.equal(await code(page([])), 'invalid_response');
  assert.equal(await code(page(['<li class="clear type-property">redesigned</li>'])), 'invalid_response');
  assert.equal(await code(page([card({ id: 1 })], 20), { cursor: '19:0' }), 'invalid_response');
  // A page of only overseas or taken homes is read, not a failure: nothing of it goes on.
  assert.deepEqual((await reader([page([card({ id: 6, title: 'Marina Area Larnaca, Cyprus' }), card({ id: 4, avail: 'sold-stc' })])]).readPage(ctx())).records, []);
});
