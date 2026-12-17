// BUS-27: the Slomans reader. The pages below are synthetic (they only mimic the structure), never a copy of the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { slomansReader, parseSlomansCards } from '../../server/market-readers/slomans.js';
import { normalizeObservation } from '../../server/market-extraction.js';
import { SourceReadError } from '../../server/market-readers/errors.js';

const TOP = 99999999999, money = n => `£${String(n).replace(/\B(?=(\d{3})+$)/g, ',')}`;
const fact = (box, v) => v == null ? '' : `<div class="flex"><div class="flex items-center gap-1.5"><svg class="size-4" viewBox="0 0 ${box}"
  fill="none"><path d="M0 0"/></svg> <span> ${v} </span></div></div>`;
const card = ({ n, banner = 'For Sale', price = 300000, unit = '', title = `${n} Sample Road, St. Helier`, type = 'Flat', beds = 2, baths = 1 }) => {
  const link = `https://slomans.co.uk/property/${n}-sample-road`;
  return `<div class="bg-brand-light prop-card carousel-cell fade-in prop-card-cell relative" wire:ignore="" wire:key="00000000-0000-4000-8000-${String(n).padStart(12, '0')}">
  <div class="relative"><!--[if BLOCK]><![endif]--><span class="h3 bg-brand-medium pr-6"> <!--[if BLOCK]><![endif]--> ${banner} <!--[if ENDBLOCK]><![endif]--> </span>
  <section><img src="x.jpg" alt="${title}"><a href="${link}"></a></section><section><article><a href="${link}"></a><section><div>
  <p class="h3">${price == null ? 'POA' : money(price)}</p> <!--[if BLOCK]><![endif]-->${unit ? `<p class="text-sm">${unit}</p>` : ''}<!--[if ENDBLOCK]><![endif]--> </div>
  <div><p class="text-lg">${title}</p><p>Jersey</p></div></section>
  <section>${fact('18 17', type)}${fact('21 15', beds)}${fact('17 17', baths)}${fact('640 512', 1)}${fact('21 17', 1)}</section></article></section></div></div>`;
};
const snap = data => JSON.stringify({ data, memo: { name: 'load-more' } }).replace(/"/g, '&quot;');
const page = (route, total, cards, [lo, hi] = [0, TOP]) => `<html><body><div wire:snapshot="${snap({ routeName: route, showCount: 12,
  totalCount: total, minprice: lo, maxprice: hi })}" wire:id="x">${cards.join('\n')}</div></body></html>`;

// The site: its homes, newest first; a price band keeps the homes priced within it, edges included, and shows 12.
const site = homes => async url => {
  const u = new URL(url), op = { '/buy': 'sale', '/rent': 'rent' }[u.pathname];
  if (!op) return new Response('', { status: 404 });
  const band = u.search ? [Number(u.searchParams.get('minprice')), Number(u.searchParams.get('maxprice'))] : [0, TOP];
  const match = homes.filter(h => h.op === op && (!u.search || (h.price != null && h.price >= band[0] && h.price <= band[1])));
  return new Response(page(op === 'sale' ? 'property.sales' : 'property.lettings', match.length, match.slice(0, 12).map(card), band), { status: 200 });
};
const reader = (fetchImpl, calls = []) => slomansReader({ fetchImpl: async (url, init) => { calls.push([String(url), init?.redirect]); return fetchImpl(String(url)); } });
const ctx = (over = {}) => ({ source_ref: 'src-slomans', channel_id: 'c', cursor: null, allowed_hosts: ['slomans.co.uk'], allowed_paths: ['/'],
  signal: new AbortController().signal, ...over });
const readAll = async (r, over) => { const out = []; for (let cursor = null, n = 0; n < 20; n++) {
  const p = await r.readPage(ctx({ ...over, cursor })); out.push(...p.records); if (p.exhausted) return out; cursor = p.next_cursor; } };

test('parse: each card with its banner, type, price and unit, title, bedrooms and bathrooms; an icon it lacks is null', () => {
  const cards = parseSlomansCards(page('property.lettings', 2, [card({ n: 1, banner: 'To Let', price: 1500, unit: 'pcm', beds: 1 }),
    card({ n: 2, banner: 'Let Agreed', price: 2600, unit: 'pcm', type: 'House', beds: 3, baths: null, title: '2 Sample Lane, St. Clement' })]));
  assert.deepEqual(cards.map(c => [c.banner, c.type, c.price, c.unit, c.title, c.bedrooms, c.bathrooms]), [
    ['To Let', 'Flat', '£1,500', 'pcm', '1 Sample Road, St. Helier', 1, 1], ['Let Agreed', 'House', '£2,600', 'pcm', '2 Sample Lane, St. Clement', 3, null]]);
  assert.equal(cards[0].url, 'https://slomans.co.uk/property/1-sample-road');
});

test('readPage: an index of more than 12 is read in price bands until each fits on a page, and every home is seen', async () => {
  // 30 homes for sale, newest first at rising prices; 4 to let. Under Offer, a 0-bedroom "Other", a let agreed and a
  // POA to let (which no band holds, but the unfiltered page shows) stay out.
  const homes = Array.from({ length: 30 }, (_, i) => ({ n: i + 1, op: 'sale', price: 200000 + i * 25000,
    banner: i === 3 ? 'Under Offer' : 'For Sale', type: i === 5 ? 'Other' : 'Flat', beds: i === 5 ? 0 : 2, unit: i % 2 ? 'Guide Price' : '' }))
    .concat({ n: 91, op: 'rent', price: 1500, unit: 'pcm', banner: 'To Let' }, { n: 92, op: 'rent', price: 1650, unit: 'pcm', banner: 'Let Agreed' },
      { n: 93, op: 'rent', price: 420, unit: 'pw', banner: 'To Let', title: '93 Sample Road, Gorey Village' }, { n: 94, op: 'rent', price: null, banner: 'To Let' });
  const calls = [], got = await readAll(reader(site(homes), calls));
  assert.equal(calls[0][0], 'https://slomans.co.uk/buy');
  assert.equal(calls[0][1], 'manual');
  assert.ok(calls.some(([u]) => /^https:\/\/slomans\.co\.uk\/buy\?minprice=\d+&maxprice=\d+$/.test(u)));
  assert.ok(calls.some(([u]) => u === 'https://slomans.co.uk/rent'));
  assert.equal(new Set(calls.map(c => c[0])).size <= 18, true);
  assert.deepEqual(got.map(r => r.external_key).sort(), [...Array.from({ length: 30 }, (_, i) => i + 1).filter(n => n !== 4 && n !== 6), 91, 93]
    .map(n => `slomans:00000000-0000-4000-8000-${String(n).padStart(12, '0')}`).sort());
  const let91 = got.find(r => r.raw.listing_url.endsWith('/91-sample-road')), let93 = got.find(r => r.raw.listing_url.endsWith('/93-sample-road'));
  assert.deepEqual(let91.raw, { listing_url: 'https://slomans.co.uk/property/91-sample-road', price_text: '£1,500' });
  assert.deepEqual(let91.observation.financial_terms, [{ kind: 'rent', amount_minor: 150000, currency: 'GBP', period: 'month', raw_text: '£1,500' }]);
  assert.deepEqual([let93.observation.financial_terms[0].period, let93.observation.parish, let91.observation.parish], ['week', null, 'St Helier']);
  const sale = got.find(r => r.raw.listing_url.endsWith('/1-sample-road'));
  assert.deepEqual(sale.observation.financial_terms, [{ kind: 'sale_price', amount_minor: 20000000, currency: 'GBP', period: 'sale', raw_text: '£200,000' }]);
  assert.equal(normalizeObservation({ ...sale.observation, observed_at: '2026-12-17T02:00:00.000Z' }).operation, 'sale');
});

test('readPage: a band whose shown homes are all cheap is cut again where it still holds more than 12', async () => {
  // The 12 newest are cheap; 20 older ones cost much more, so the top band holds 21 and is cut by the prices it shows.
  const homes = Array.from({ length: 12 }, (_, i) => ({ n: i + 1, op: 'sale', price: 100000 + i * 1000 }))
    .concat(Array.from({ length: 20 }, (_, i) => ({ n: 50 + i, op: 'sale', price: 1000000 + i * 50000 })));
  const calls = [], got = await readAll(reader(site(homes), calls));
  assert.equal(got.length, 32);
  assert.ok(calls.some(([u]) => /minprice=1\d{6}&/.test(u)), 'a band cut inside the expensive homes');
});

test('readPage: homes that the bands do not add up to the index total fail the channel, never a part of it', async () => {
  // An older home that no band holds (an unpriced one, if the site ever left it out of every band) is counted unfiltered.
  const homes = Array.from({ length: 14 }, (_, i) => ({ n: i + 1, op: 'sale', price: 200000 + i * 10000 })).concat({ n: 40, op: 'sale', price: null });
  await assert.rejects(reader(site(homes)).readPage(ctx()), e => e instanceof SourceReadError && e.code === 'invalid_response');
});

test('readPage: off the reviewed host or path, a bad cursor, a page that is not the index, an ignored filter or a failing site is refused', async () => {
  const code = async (fetchImpl, over) => reader(fetchImpl).readPage(ctx(over)).then(() => null, e => (assert.ok(e instanceof SourceReadError), e.code));
  const ok = site([{ n: 1, op: 'sale' }]);
  assert.equal(await code(ok, { allowed_hosts: ['evil.example'] }), 'access_denied');
  assert.equal(await code(ok, { allowed_paths: ['/contact'] }), 'access_denied');
  assert.equal(await code(ok, { cursor: 'x' }), 'invalid_response');
  assert.equal(await code(async () => new Response('<html>maintenance</html>', { status: 200 })), 'invalid_response');
  // The site shows the unfiltered list whatever the band asks: the band's own filter must come back.
  const homes = Array.from({ length: 15 }, (_, i) => ({ n: i + 1, op: 'sale', price: 200000 + i * 10000 }));
  const deaf = async url => site(homes)(String(url).replace(/\?.*$/, ''));
  assert.equal(await code(deaf), 'invalid_response');
  assert.equal(await code(async () => new Response('', { status: 503 })), 'unavailable');
});
