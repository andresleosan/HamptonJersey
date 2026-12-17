// BUS-27 (first batch): the Le Maistre Estates reader. The HTML below is synthetic (it only mimics the card structure),
// never a copy of the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leMaistreReader, parseLeMaistreIndex } from '../../server/market-readers/lemaistre.js';
import { normalizeObservation } from '../../server/market-extraction.js';
import { SourceReadError } from '../../server/market-readers/errors.js';
import { parishInText } from '../../server/market-readers/parish.js';

const card = ({ id, index = '/properties-for-sale', title = 'La Rue des Pres, St. Saviour, Jersey', price = 'Asking price £1,795,000',
  banner = '', beds = 4, baths = 3 }) => `<div class="col agency36505 eapow-row0 eapow-overview-row mb-3 card" id="eapow-listing-${id}">
  <div class="card-body"><div class="eapow-property-thumb-holder"><a href="${index}/property/${id}-la-rue-des-pres"><img src="x.jpg"></a>
  ${banner ? `<div class="eapow-bannertopright"><img class="svg" src="/media/banner.svg" alt="${banner}" /></div>` : ''}</div>
  <div class="col-12 eapow-overview-title"><h3>${title}</h3><p><span class="eapow-overview-price propPrice">${price}</span></p></div>
  <ul class="col-12 eapow-listings-icons">${beds == null ? '' : `<li><i class="fas fa-bed"></i><span class="IconNum">${beds} </span></li>`}
  <li><i class="fas fa-bath"></i><span class="IconNum">${baths} </span></li></ul>
  <div class="eapow-overview-short-desc"><p>We are delighted to present…</p></div><div class="eapow-mod-readmore">
  <a href="${index}/property/${id}-la-rue-des-pres" class="btn btn-primary">View Full Details</a></div></div></div>`;
// A page of the index with the site's own count ("Results 13 - 24 of 37") and its link to the next page.
const page = (cards, index = '/properties-for-sale', { start = 0, total = start + cards.length, count = true } = {}) => `<html><body>
  ${count ? `<div class="eapow-results"><span>Results ${start + 1} - ${start + cards.length}</span> of ${total}</div>` : ''}${cards.join('\n')}
  ${start + cards.length < total ? `<a href="${index}?start=${start + 12}">Next</a>` : ''}<div class="sidebar"><div class="eapow-bannertopright"><img alt="Sold STC"></div></div></body></html>`;

test('the parish is the title\'s own last part, one of the 12; a road or a village named after one is not it', () => {
  assert.deepEqual(['La Route de St Aubin, St Lawrence, Jersey', 'Le Mont de Gouray, St. Martin', 'No.1 Isla Villas, St. Saviours hill',
    'Gorey Village', 'Rue de Trinity, Saint Helier', 'La Vallee de St Peter, St Peter', 'Les Champs, La Grande Route de St Martin',
    'Flat 2, St Helier, JE2 4UH', 'Marina Area Larnaca, Cyprus'].map(parishInText),
  ['St Lawrence', 'St Martin', null, null, 'St Helier', 'St Peter', null, 'St Helier', null]);
});

test('parse: price as written, rooms, the parish of the title; taken (by its banner) and no-bedroom cards are left out', () => {
  const r = parseLeMaistreIndex(page([card({ id: 1 }), card({ id: 2, banner: 'Sold STC' }), card({ id: 3, beds: null, title: 'Building plot, Trinity' }),
    card({ id: 4, price: 'Offers invited £2,200,000', title: 'La Ruelle du Coin, St. Ouen' }), card({ id: 5, price: 'POA' }),
    card({ id: 6, banner: 'New', title: 'Les Champs, La Grande Route de St Martin' }), card({ id: 7, banner: 'Let Agreed' })], '/properties-for-sale', { total: 19 }),
  '/properties-for-sale', 'sale', 0);
  assert.deepEqual(r.items.map(i => [i.id, i.operation, i.parish, i.bedrooms, i.bathrooms, i.financial_terms[0].raw_text]),
    [['1', 'sale', 'St Saviour', 4, 3, '£1,795,000'], ['4', 'sale', 'St Ouen', 4, 3, '£2,200,000'], ['6', 'sale', null, 4, 3, '£1,795,000']]);
  assert.deepEqual(r.items[0].financial_terms, [{ kind: 'sale_price', amount_minor: 179500000, currency: 'GBP', period: 'sale', raw_text: '£1,795,000' }]);
  assert.equal(r.items[0].url, 'https://www.estates.je/properties-for-sale/property/1-la-rue-des-pres');
  assert.equal(r.hasNext, true);
  const lets = parseLeMaistreIndex(page([card({ id: 9, index: '/properties-to-let', price: '£2,450 pcm', beds: 2 })], '/properties-to-let'),
    '/properties-to-let', 'rent', 0);
  assert.deepEqual(lets.items[0].financial_terms, [{ kind: 'rent', amount_minor: 245000, currency: 'GBP', period: 'month', raw_text: '£2,450 pcm' }]);
  assert.equal(lets.hasNext, false);
});

const reader = (table, calls = []) => leMaistreReader({ fetchImpl: async (url, init) => {
  calls.push([String(url), init?.redirect]); const h = table[url];
  return h instanceof Response ? h : h === undefined ? new Response('', { status: 404 }) : new Response(h, { status: 200 });
} });
const ctx = (over = {}) => ({ source_ref: 'src-le-maistre-estates', channel_id: 'c', cursor: null, allowed_hosts: ['estates.je'],
  allowed_paths: ['/'], signal: new AbortController().signal, ...over });

test('readPage: the sale list page by page on www., then the let list, 10 records at most a call; the sweep accepts them', async () => {
  const sale = n => Array.from({ length: n }, (_, i) => card({ id: 100 + i })), calls = [];
  const r = reader({ 'https://www.estates.je/properties-for-sale': page(sale(12), '/properties-for-sale', { total: 13 }),
    'https://www.estates.je/properties-for-sale?start=12': page([card({ id: 300 })], '/properties-for-sale', { start: 12 }),
    'https://www.estates.je/properties-to-let': page([card({ id: 400, index: '/properties-to-let', price: '£1,950 pcm', beds: 1 })], '/properties-to-let') }, calls);
  const seen = [];
  for (let cursor = null, n = 0; n < 10; n++) {
    const p = await r.readPage(ctx({ cursor }));
    seen.push([p.records.map(x => x.external_key).length, p.next_cursor]);
    if (p.records[0]) assert.ok(normalizeObservation({ ...p.records[0].observation, observed_at: '2026-12-17T02:00:00.000Z' }).operation);
    if (p.exhausted) { assert.equal(p.records.at(-1).external_key, 'lemaistre:400'); break; }
    cursor = p.next_cursor;
  }
  assert.deepEqual(seen, [[10, '0:0:10'], [2, '0:12:0'], [1, '1:0:0'], [1, null]]);
  assert.deepEqual([...new Set(calls.map(c => c[0]))], ['https://www.estates.je/properties-for-sale',
    'https://www.estates.je/properties-for-sale?start=12', 'https://www.estates.je/properties-to-let']);
  assert.ok(calls.every(c => c[1] === 'manual'));
});

test('readPage: off the reviewed host or root, a bad cursor or a page that is not an index is refused', async () => {
  const code = async (over, table = {}) => (await reader(table).readPage(ctx(over)).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code)));
  assert.equal(await code({ allowed_hosts: ['evil.example'] }), 'access_denied');
  assert.equal(await code({ allowed_paths: ['/properties-for-sale'] }), 'access_denied');
  assert.equal(await code({ cursor: '2:0:0' }), 'invalid_response');
  assert.equal(await code({}, { 'https://www.estates.je/properties-for-sale': '<html>maintenance</html>' }), 'invalid_response');
  assert.equal(await code({}), 'unavailable');
});

test('readPage: an empty let list ("no records were found") ends the channel after the sale list, not a failure', async () => {
  const r = reader({ 'https://www.estates.je/properties-for-sale': page([card({ id: 1 })]),
    'https://www.estates.je/properties-to-let': '<html><body><div class="eapow-mainheader">To let</div><p>Sorry, no records were found.</p></body></html>' });
  const a = await r.readPage(ctx()), b = await r.readPage(ctx({ cursor: a.next_cursor }));
  assert.deepEqual([a.records.length, a.next_cursor, b.records.length, b.exhausted], [1, '1:0:0', 0, true]);
});

test('readPage: the list goes on while the site\'s own count says so; a page that disagrees with its count fails the channel', async () => {
  const sale = (n, from = 100) => Array.from({ length: n }, (_, i) => card({ id: from + i })), code = async (table, cursor = null) =>
    reader(table).readPage(ctx({ cursor })).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code));
  // The count says 13 but the page has no link to the next: the next page is still asked.
  const calls = [], noLink = page(sale(12), '/properties-for-sale', { total: 13 }).replace(/<a href="[^"]*start=12">Next<\/a>/, '');
  const r = reader({ 'https://www.estates.je/properties-for-sale': noLink,
    'https://www.estates.je/properties-for-sale?start=12': page([card({ id: 300 })], '/properties-for-sale', { start: 12 }),
    'https://www.estates.je/properties-to-let': page([], '/properties-to-let', { count: false }).replace('<body>', '<body><p>Sorry, no records were found.</p>') }, calls);
  for (let cursor = null, n = 0; n < 6; n++) { const p = await r.readPage(ctx({ cursor })); if (p.exhausted) break; cursor = p.next_cursor; }
  assert.ok(calls.some(c => c[0] === 'https://www.estates.je/properties-for-sale?start=12'));
  // Fewer cards than its count, no count at all, or a count still going on past the last page it may read (the 9th).
  assert.equal(await code({ 'https://www.estates.je/properties-for-sale': page(sale(5), '/properties-for-sale').replace('Results 1 - 5', 'Results 1 - 12') }), 'invalid_response');
  assert.equal(await code({ 'https://www.estates.je/properties-for-sale': page(sale(3), '/properties-for-sale', { count: false }) }), 'invalid_response');
  assert.equal(await code({ 'https://www.estates.je/properties-for-sale?start=96': page(sale(12), '/properties-for-sale', { start: 96, total: 130 }) }, '0:96:0'), 'invalid_response');
});
