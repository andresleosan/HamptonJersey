// BUS-27 (first batch): the Atelier Property reader. The HTML below is synthetic (it only mimics the card structure), never
// a copy of the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { atelierReader, parseAtelierIndex } from '../../server/market-readers/atelier.js';
import { normalizeObservation } from '../../server/market-extraction.js';
import { SourceReadError } from '../../server/market-readers/errors.js';

export const atelierCard = ({ id, slug = `home-${id}`, title = `Home ${id}, St. Helier`, price = '£749,000', label = 'For Sale',
  type = 'House', beds = 'Beds: 3', baths = 'Baths: 2' }) => `<div class="item-listing-wrap hz-item-gallery-js item-wrap-v5" data-hz-id="${id}"
  data-images="[{&quot;image&quot;:&quot;https:\\/\\/atelierproperty.je\\/wp-content\\/uploads\\/x.webp&quot;}]">
  <span class="label-featured label">Featured</span><a href="#" class="label-status label">${label}</a>
  <a target="_self" href="https://atelierproperty.je/property/${slug}/" class="listing-featured-thumb"><img src="x.jpg"></a>
  <div class="item-body"><h2 class="item-title mb-2 "> <a target="_self" href="https://atelierproperty.je/property/${slug}/" role="link">${title}</a> </h2>
  <div class="item-v5-price mb-1"> <span class="price-prefix">Asking</span> ${price} </div>
  <div class="item-v5-type d-flex flex-grow-1 text-center mb-3"> ${type} </div>
  <ul class="item-amenities"><li class="h-rooms d-flex"><span>Rooms: 4</span></li><li class="h-beds d-flex"><span>${beds}</span></li>
  <li class="h-baths d-flex"><span>${baths}</span></li><li class="h-area d-flex"><span>1,550 ft²</span></li></ul></div></div>`;
export const atelierPage = (cards, next) => `<html><body class="houzez"><div class="listing-view">${cards.join('\n')}</div>${next ? `<a href="https://atelierproperty.je/properties/page/${next}/">Next</a>` : ''}</body></html>`;

test('parse: sale and let, price as written, rooms, the parish the title names; taken homes and non-homes are left out', () => {
  const r = parseAtelierIndex(atelierPage([
    atelierCard({ id: 1, title: 'Clos du Vallon, La Rue du Cap Verde, St. Lawrence', price: '£3,500,000' }),
    atelierCard({ id: 2, title: 'Apt 4, Thornton Hall', price: '£1,950 pcm', label: 'For Rent', type: 'Apartment', beds: 'Bed: 1', baths: 'Bath: 1' }),
    atelierCard({ id: 3, label: 'SSTC' }), atelierCard({ id: 4, type: 'Commercial' }), atelierCard({ id: 5, price: 'POA' }),
    atelierCard({ id: 6, title: 'No.1 Isla Villas, St. Saviours hill', beds: 'Beds: 7-8' }), '<div class="item-listing-wrap">broken</div>'], 2));
  assert.deepEqual(r.items.map(i => [i.id, i.operation, i.parish, i.bedrooms, i.bathrooms, i.financial_terms[0].raw_text]), [
    ['1', 'sale', 'St Lawrence', 3, 2, '£3,500,000'], ['2', 'rent', null, 1, 1, '£1,950 pcm'], ['6', 'sale', null, null, 2, '£749,000']]);
  assert.deepEqual(r.items[0].financial_terms, [{ kind: 'sale_price', amount_minor: 350000000, currency: 'GBP', period: 'sale', raw_text: '£3,500,000' }]);
  assert.deepEqual(r.items[1].financial_terms, [{ kind: 'rent', amount_minor: 195000, currency: 'GBP', period: 'month', raw_text: '£1,950 pcm' }]);
  assert.equal(r.items[0].url, 'https://atelierproperty.je/property/home-1/');
  assert.equal(r.hasNext, true);
  assert.equal(parseAtelierIndex(atelierPage([atelierCard({ id: 1 })])).hasNext, false);
});

const reader = (pages, calls = []) => atelierReader({ fetchImpl: async (url, init) => {
  calls.push([String(url), init?.redirect]); const h = pages.shift();
  return h instanceof Response ? h : new Response(h, { status: 200 });
} });
const ctx = (over = {}) => ({ source_ref: 'src-atelier-property', channel_id: 'c', cursor: null, allowed_hosts: ['atelierproperty.je'],
  allowed_paths: ['/'], signal: new AbortController().signal, ...over });

test('readPage: reads the index under the reviewed path, 10 records at most, then the next page, and the sweep accepts them', async () => {
  const calls = [], twelve = Array.from({ length: 12 }, (_, i) => atelierCard({ id: 100 + i }));
  const r = reader([atelierPage(twelve, 2), atelierPage(twelve, 2), atelierPage([atelierCard({ id: 200 })])], calls);
  const a = await r.readPage(ctx());
  assert.deepEqual(calls[0], ['https://atelierproperty.je/properties/', 'manual']);
  assert.equal(a.records.length, 10); assert.equal(a.exhausted, false); assert.equal(a.next_cursor, '1:10');
  const rec = a.records[0];
  assert.equal(rec.external_key, 'atelier:100');
  assert.deepEqual(rec.raw, { listing_url: 'https://atelierproperty.je/property/home-100/', price_text: '£749,000' });
  assert.equal(normalizeObservation({ ...rec.observation, observed_at: '2026-12-17T02:00:00.000Z' }).operation, 'sale');
  const b = await r.readPage(ctx({ cursor: a.next_cursor }));
  assert.equal(b.records.length, 2); assert.equal(b.next_cursor, '2:0');
  const c = await r.readPage(ctx({ cursor: b.next_cursor }));
  assert.equal(calls[2][0], 'https://atelierproperty.je/properties/page/2/');
  assert.equal(c.exhausted, true); assert.equal(c.next_cursor, null);
});

test('readPage: off the reviewed host or path, a bad cursor or a page that is not the index is refused', async () => {
  const code = async (p, over) => (await reader([p]).readPage(ctx(over)).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code)));
  assert.equal(await code('', { allowed_hosts: ['evil.example'] }), 'access_denied');
  assert.equal(await code('', { allowed_paths: ['/about'] }), 'access_denied');
  assert.equal(await code('', { cursor: 'x' }), 'invalid_response');
  assert.equal(await code('<html>maintenance</html>'), 'invalid_response');
  assert.equal(await code(new Response('', { status: 403 })), 'access_denied');
  // A sub-channel at /properties/ reads the same index.
  assert.equal((await reader([atelierPage([atelierCard({ id: 1 })])]).readPage(ctx({ allowed_paths: ['/properties/'] }))).records.length, 1);
});

test('parse: reserved, offer-accepted and shop cards are left out too', () => {
  const r = parseAtelierIndex(atelierPage([atelierCard({ id: 1, label: 'Reserved' }), atelierCard({ id: 2, label: 'Offer Accepted' }),
    atelierCard({ id: 3, type: 'Shop' }), atelierCard({ id: 4 })]));
  assert.deepEqual(r.items.map(i => i.id), ['4']);
});

test('readPage: an index with no card it can read, or one going on past the last page it may ask (19), fails rather than ends', async () => {
  const code = async (p, over) => (await reader([p]).readPage(ctx(over)).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code)));
  assert.equal(await code(atelierPage([])), 'invalid_response');
  assert.equal(await code(atelierPage(['<div class="item-listing-wrap hz-item-gallery-js">redesigned</div>'])), 'invalid_response');
  assert.equal(await code(atelierPage([atelierCard({ id: 1 })], 20), { cursor: '19:0' }), 'invalid_response');
});
