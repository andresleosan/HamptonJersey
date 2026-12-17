// BUS-27 (first batch): the Columbia Estates reader. The HTML below is synthetic (it only mimics the card structure), never
// a copy of the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { columbiaReader, parseColumbia } from '../../server/market-readers/columbia.js';
import { normalizeObservation } from '../../server/market-extraction.js';
import { SourceReadError } from '../../server/market-readers/errors.js';

const card = ({ slug, title = 'One-bedroom apartment, Bath Street', parish = 'St Helier', type = 'Apartment', rooms = '1 bedroom',
  baths = '1 bathroom', price = '£1,100 pcm', tag = '' }) => `<a class="card reveal" aria-label="${title}, ${rooms}, ${type} in ${parish}, ${price}"
  href="/listings/${slug}"><div class="ph"><img alt="Representative photo"></div>${tag ? `<div class="tag">${tag}</div>` : ''}<div class="meta">
  <div class="register-line"><span>Cover property</span><span>${parish}</span></div><h3>${title}</h3><div class="loc">${type}<!-- --> · <!-- -->${rooms}</div>
  <div class="specs"><span>${baths}</span><span class="price">${price}</span><span aria-hidden="true">View record ↗</span></div></div></a>`;
const page = (cards, total = cards.length) => `<html><body><div class="filter-status" aria-live="polite"><span>Showing <!-- -->${cards.length}<!-- --> of <!-- -->${total}<!-- --> properties</span></div>
  <div class="grid">${cards.join('')}</div></body></html>`;

test('parse: homes to let by the month with their rooms and parish; commercial, parking, taken and other terms are left out', () => {
  const items = parseColumbia(page([
    card({ slug: 'one-bed-bath-street' }),
    card({ slug: 'two-bed-queens-gate', rooms: '2 bedrooms', baths: '2 bathrooms', price: '£1,900 pcm', tag: 'Featured home' }),
    card({ slug: 'retail-unit-g02', type: 'Retail', rooms: '542 sq ft', price: '£43,200 per annum' }),
    card({ slug: 'commercial-the-parade', type: 'Commercial', rooms: '180 sq ft', price: '£950 pcm' }),
    card({ slug: 'parking-oxford-road', type: 'Parking', rooms: 'Parking space', price: '£190 pcm' }),
    card({ slug: 'let-agreed-flat', tag: 'Let agreed' }), card({ slug: 'flat-poa', price: 'POA' })]));
  assert.deepEqual(items.map(i => [i.id, i.parish, i.bedrooms, i.bathrooms, i.financial_terms[0].raw_text]),
    [['one-bed-bath-street', 'St Helier', 1, 1, '£1,100 pcm'], ['two-bed-queens-gate', 'St Helier', 2, 2, '£1,900 pcm']]);
  assert.deepEqual(items[1].financial_terms, [{ kind: 'rent', amount_minor: 190000, currency: 'GBP', period: 'month', raw_text: '£1,900 pcm' }]);
  assert.equal(items[0].url, 'https://www.columbiaestates.je/listings/one-bed-bath-street');
});

const reader = (pages, calls = []) => columbiaReader({ fetchImpl: async (url, init) => {
  calls.push([String(url), init?.redirect]); const h = pages.shift();
  return h instanceof Response ? h : new Response(h, { status: 200 });
} });
const ctx = (over = {}) => ({ source_ref: 'src-columbia-estates', channel_id: 'c', cursor: null, allowed_hosts: ['columbiaestates.je'],
  allowed_paths: ['/'], signal: new AbortController().signal, ...over });

test('readPage: asks /listings on www., 10 records at most, then the rest of the same page, and the sweep accepts them', async () => {
  const calls = [], twelve = page(Array.from({ length: 12 }, (_, i) => card({ slug: `flat-${i}` })));
  const r = reader([twelve, twelve], calls);
  const a = await r.readPage(ctx());
  assert.deepEqual(calls[0], ['https://www.columbiaestates.je/listings', 'manual']);
  assert.equal(a.records.length, 10); assert.equal(a.exhausted, false); assert.equal(a.next_cursor, '10');
  assert.equal(a.records[0].external_key, 'columbia:flat-0');
  assert.deepEqual(a.records[0].raw, { listing_url: 'https://www.columbiaestates.je/listings/flat-0', price_text: '£1,100 pcm' });
  const n = normalizeObservation({ ...a.records[0].observation, observed_at: '2026-12-17T02:00:00.000Z' });
  assert.equal(n.operation, 'rent');
  const b = await r.readPage(ctx({ cursor: a.next_cursor }));
  assert.equal(b.records.length, 2); assert.equal(b.exhausted, true); assert.equal(b.next_cursor, null);
});

test('readPage: off the reviewed host or path, a bad cursor or a page that is not the list is refused', async () => {
  const code = async (p, over) => (await reader([p]).readPage(ctx(over)).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code)));
  assert.equal(await code('', { allowed_hosts: ['evil.example'] }), 'access_denied');
  assert.equal(await code('', { allowed_paths: ['/about'] }), 'access_denied');
  assert.equal(await code('', { cursor: 'x' }), 'invalid_response');
  assert.equal(await code('<html>maintenance</html>'), 'invalid_response');
  assert.equal(await code(new Response('', { status: 429, headers: { 'retry-after': '600' } })), 'rate_limited');
});

test('readPage: the page must hold every property its own count states ("Showing 17 of 17"), or the channel fails', async () => {
  const code = async p => (await reader([p]).readPage(ctx()).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code)));
  const three = [1, 2, 3].map(i => card({ slug: `flat-${i}` }));
  assert.equal(await code(page(three, 30)), 'invalid_response'); // the list now goes on past this page
  assert.equal(await code(page(three).replace(/Showing[\s\S]*?properties/, 'Showing 4 of 4 properties')), 'invalid_response'); // cards it can't read
  assert.equal(await code(page(three).replace(/Showing[\s\S]*?properties/, '')), 'invalid_response'); // no count at all
  assert.equal((await reader([page([])]).readPage(ctx())).exhausted, true); // "Showing 0 of 0": nothing to let today
});
