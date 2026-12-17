// BUS-27 (first batch): automatic reader for Atelier Property (atelierproperty.je). It reads only the listing index
// (/properties/, /properties/page/N/), one request per page, from the cards alone: link, price as the card writes it,
// operation, type, rooms and the parish the title names. No photos, no descriptions, no detail pages. Taken homes (SSTC,
// sold, let agreed, under offer) and non-homes are left out. Facts only; the advert's link goes in raw.
import { SourceReadError } from './errors.js';
import { fetchAllowed } from './fetch.js';
import { parishInText } from './parish.js';

const PER_PAGE = 10, MAX_PAGES = 19, INDEX = '/properties/', HOST_RE = /^atelierproperty\.je$/;
const TAKEN = /\b(sstc|sold|let agreed|under offer|under contract|reserved|offer accepted)\b/i;
const NOT_HOME = /commercial|office|retail|shop|land|garage|parking|warehouse|industrial|plot/i;
const text = s => s.replace(/<[^>]*>/g, ' ').replace(/&pound;/g, '£').replace(/&amp;/g, '&').replace(/&#0?39;|&#8217;/g, "'")
  .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const room = (lis, name) => { const m = new RegExp(`^${name}s?:\\s*(\\d{1,2})$`, 'i').exec(lis.find(l => new RegExp(`^${name}s?:`, 'i').test(l)) ?? ''); return m ? Number(m[1]) : null; };

export function parseAtelierIndex(html, pageNo = 1) {
  const items = [];
  let readable = 0; // cards with their id and link, whatever they are: none on a page means its markup changed
  for (const card of html.split('<div class="item-listing-wrap').slice(1)) {
    const id = /data-hz-id="(\d{1,10})"/.exec(card), link = /href="(https:\/\/atelierproperty\.je\/property\/[a-z0-9_-]+\/)"/.exec(card);
    if (id && link) readable++;
    const title = /<h2 class="item-title[^"]*">\s*<a[^>]*>([\s\S]*?)<\/a>/.exec(card), price = /class="item-v5-price[^"]*">([\s\S]*?)<\/div>/.exec(card);
    const labels = [...card.matchAll(/class="label[^"]*"[^>]*>([^<]{0,60})</g)].map(m => text(m[1])).filter(Boolean);
    if (!id || !link || !title || !price || labels.some(l => TAKEN.test(l))) continue;
    const operation = labels.some(l => /^for sale$/i.test(l)) ? 'sale' : labels.some(l => /^(for rent|to let|for let)$/i.test(l)) ? 'rent' : null;
    const type = /class="item-v5-type[^"]*">([\s\S]*?)<\/div>/.exec(card), kind = type ? text(type[1]) : '';
    if (!operation || NOT_HOME.test(kind)) continue;
    // The amount as the card writes it, without the "Asking" prefix: what the market custodian finds on the page.
    const raw = /£\s?[\d,]+(?:\.\d{1,2})?(?:\s?(?:pcm|pw))?/i.exec(text(price[1].replace(/<span class="price-prefix">[\s\S]*?<\/span>/, '')));
    if (!raw) continue; // POA or no price: nothing to tie the advert to its card
    const amount = Math.round(parseFloat(raw[0].replace(/[£,\s]|pcm|pw/gi, '')) * 100);
    const period = operation === 'sale' ? 'sale' : /pw/i.test(raw[0]) ? 'week' : 'month';
    const lis = [...card.matchAll(/<li class="h-[a-z-]+[^"]*"[^>]*>([\s\S]*?)<\/li>/g)].map(m => text(m[1]));
    items.push({ id: id[1], url: link[1], operation, title: text(title[1]), parish: parishInText(text(title[1])),
      bedrooms: room(lis, 'Bed'), bathrooms: room(lis, 'Bath'),
      financial_terms: [{ kind: operation === 'rent' ? 'rent' : 'sale_price', amount_minor: amount, currency: 'GBP', period, raw_text: raw[0] }] });
  }
  return { items, readable, hasNext: html.includes(`${INDEX}page/${pageNo + 1}/`) };
}

const record = item => ({ external_key: `atelier:${item.id}`, raw: { listing_url: item.url, price_text: item.financial_terms[0].raw_text },
  observation: { country_code: 'JE', territory_evidence: `Atelier Property listing in Jersey${item.parish ? `: ${item.parish}` : ''}`,
    operation: item.operation, title: item.title, parish: item.parish, bedrooms: item.bedrooms, bathrooms: item.bathrooms,
    financial_terms: item.financial_terms } });

export function atelierReader({ fetchImpl = fetch } = {}) {
  return { async readPage({ cursor, allowed_hosts, allowed_paths, signal }) {
    const host = allowed_hosts?.find(h => HOST_RE.test(h)), path = allowed_paths?.find(p => INDEX.startsWith(p));
    if (!host || !path) throw new SourceReadError('access_denied');
    const m = cursor == null ? ['', '1', '0'] : /^(\d{1,2}):(\d{1,2})$/.exec(cursor);
    if (!m) throw new SourceReadError('invalid_response');
    const pageNo = Number(m[1]), offset = Number(m[2]);
    const html = await fetchAllowed(fetchImpl, `https://${host}${INDEX}${pageNo > 1 ? `page/${pageNo}/` : ''}`, { host, path, signal });
    if (!html.includes('item-listing-wrap') && !html.includes('houzez')) throw new SourceReadError('invalid_response');
    const { items, readable, hasNext } = parseAtelierIndex(html, pageNo);
    // No card it can read, or a list going on past the last page it may ask: the channel fails rather than end there.
    if (!readable || (hasNext && pageNo >= MAX_PAGES)) throw new SourceReadError('invalid_response');
    const slice = items.slice(offset, offset + PER_PAGE), more = offset + PER_PAGE < items.length;
    const last = !more && !hasNext;
    return { records: slice.map(record), exhausted: last, next_cursor: last ? null : more ? `${pageNo}:${offset + PER_PAGE}` : `${pageNo + 1}:0` };
  } };
}
