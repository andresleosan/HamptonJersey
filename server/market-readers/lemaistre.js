// BUS-27 (first batch): automatic reader for Le Maistre Estates (estates.je). It reads only the two listing indexes, homes
// for sale (/properties-for-sale) and to let (/properties-to-let), 12 cards a page (?start=12, 24…), one request per page,
// from the cards alone: link, price as the card writes it, rooms and the parish the title names. No photos, no
// descriptions, no detail pages. A card whose banner says it is taken (Sold STC, Let agreed…; not "New") is left out, and
// so is one with no bedrooms (a plot, a garage). The site answers from www., so the pages are asked there, saving the
// redirect's request.
import { SourceReadError } from './errors.js';
import { fetchAllowed } from './fetch.js';
import { parishInText } from './parish.js';

const PER_PAGE = 10, STEP = 12, MAX_PAGES = 9, HOST_RE = /^(?:www\.)?estates\.je$/;
const TAKEN = /sold|\bstc\b|let agreed|under offer|reserved|withdrawn/i;
const INDEXES = [['/properties-for-sale', 'sale'], ['/properties-to-let', 'rent']];
const text = s => s.replace(/<[^>]*>/g, ' ').replace(/&pound;/g, '£').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'")
  .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
// The site's own count on every page of a list ("Results 13 - 24 of 37"); an empty list says "no records were found".
const COUNT = /Results\s+(\d{1,4})\s*-\s*(\d{1,4})\s+of\s+(\d{1,4})/;
const icon = (card, name) => { const m = new RegExp(`fa-${name}"></i><span class="IconNum">\\s*(\\d{1,2})\\s*<`).exec(card); return m ? Number(m[1]) : null; };

export function parseLeMaistreIndex(html, index, operation, start = 0) {
  const items = [], cards = html.split(/<div class="col agency\d+ eapow-row\d eapow-overview-row/).slice(1);
  for (const part of cards) {
    // A card ends with its "View Full Details" link: anything after it (a sidebar, the footer) is not the card's.
    const end = /eapow-mod-readmore">\s*<a href="[^"]*"[^>]*>[^<]*<\/a>/.exec(part);
    const card = end ? part.slice(0, end.index + end[0].length) : '';
    const id = /id="eapow-listing-(\d{1,12})"/.exec(card), link = new RegExp(`href="(${index}/property/(\\d{1,12})-[a-z0-9-]{1,160})"`).exec(card);
    const title = /<h3>([\s\S]*?)<\/h3>/.exec(card), price = /class="eapow-overview-price propPrice">([\s\S]*?)<\/span>/.exec(card);
    const banners = [...card.matchAll(/eapow-banner[a-z]*">\s*<img[^>]*alt="([^"]*)"/g)].map(m => m[1]);
    if (!id || !link || link[2] !== id[1] || !title || !price || banners.some(b => TAKEN.test(b))) continue;
    const bedrooms = icon(card, 'bed');
    // The amount as the card writes it, without "Asking price" or "Offers invited": what the market custodian finds.
    const raw = /£\s?[\d,]+(?:\.\d{1,2})?(?:\s?(?:pcm|pw|per (?:calendar )?month|per week))?/i.exec(text(price[1]));
    if (!raw || !bedrooms) continue;
    const period = operation === 'sale' ? 'sale' : /pw|per week/i.test(raw[0]) ? 'week' : 'month';
    items.push({ id: id[1], url: `https://www.estates.je${link[1]}`, operation, title: text(title[1]), parish: parishInText(text(title[1])),
      bedrooms, bathrooms: icon(card, 'bath'), financial_terms: [{ kind: operation === 'rent' ? 'rent' : 'sale_price',
        amount_minor: Math.round(parseFloat(raw[0].replace(/[^\d.]/g, '')) * 100), currency: 'GBP', period, raw_text: raw[0] }] });
  }
  // A page is whole when it holds the cards its count says, from where it was asked; the list goes on while the count does.
  // With neither a count nor "no records", the page changed: the channel fails rather than end there.
  const count = COUNT.exec(text(html)), [from, to, total] = (count ?? []).slice(1).map(Number);
  const whole = count ? from === start + 1 && to <= total && cards.length === to - start
    : start === 0 && cards.length === 0 && /Sorry, no records were found/.test(html);
  return { items, whole, hasNext: !!count && to < total };
}

const record = item => ({ external_key: `lemaistre:${item.id}`, raw: { listing_url: item.url, price_text: item.financial_terms[0].raw_text },
  observation: { country_code: 'JE', territory_evidence: `Le Maistre Estates listing in Jersey${item.parish ? `: ${item.parish}` : ''}`,
    operation: item.operation, title: item.title, parish: item.parish, bedrooms: item.bedrooms, bathrooms: item.bathrooms,
    financial_terms: item.financial_terms } });

// Cursor "<index>:<start>:<offset>": the sale list first, then the let list, each page by page.
export function leMaistreReader({ fetchImpl = fetch } = {}) {
  return { async readPage({ cursor, allowed_hosts, allowed_paths, signal }) {
    const host = allowed_hosts?.find(h => HOST_RE.test(h)), path = allowed_paths?.find(p => p === '/');
    if (!host || !path) throw new SourceReadError('access_denied');
    const m = cursor == null ? ['', '0', '0', '0'] : /^([01]):(\d{1,3}):(\d{1,2})$/.exec(cursor);
    if (!m) throw new SourceReadError('invalid_response');
    const [i, start, offset] = [Number(m[1]), Number(m[2]), Number(m[3])], [index, operation] = INDEXES[i];
    const html = await fetchAllowed(fetchImpl, `https://www.${host.replace(/^www\./, '')}${index}${start ? `?start=${start}` : ''}`,
      { host, path, signal });
    if (!html.includes('eapow-')) throw new SourceReadError('invalid_response');
    const { items, whole, hasNext: nextPage } = parseLeMaistreIndex(html, index, operation, start);
    // A list longer than the pages the reader may ask fails whole: never a part handed over as the whole.
    if (!whole || (nextPage && start / STEP + 1 >= MAX_PAGES)) throw new SourceReadError('invalid_response');
    const slice = items.slice(offset, offset + PER_PAGE), more = offset + PER_PAGE < items.length;
    const last = !more && !nextPage && i === INDEXES.length - 1;
    const next = more ? `${i}:${start}:${offset + PER_PAGE}` : nextPage ? `${i}:${start + STEP}:0` : last ? null : `${i + 1}:0:0`;
    return { records: slice.map(record), exhausted: last, next_cursor: next };
  } };
}
