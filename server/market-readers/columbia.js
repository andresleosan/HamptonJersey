// BUS-27 (first batch): automatic reader for Columbia Estates (columbiaestates.je). One request a pass: /listings shows
// every property on one page ("Showing 17 of 17"). From the cards alone: link, parish, type, rooms and the price as the
// card writes it. No photos, no descriptions, no detail pages. Commercial units, parking and taken homes are left out.
// The site answers from www., so the page is asked there, saving the redirect's request.
import { SourceReadError } from './errors.js';
import { fetchAllowed } from './fetch.js';

const PER_PAGE = 10, INDEX = '/listings', HOST_RE = /^(?:www\.)?columbiaestates\.je$/;
const NOT_HOME = /retail|commercial|office|parking|garage|storage|land|warehouse|industrial/i, TAKEN = /let agreed|under offer|\bsold\b|\bsstc\b|\breserved\b/i;
const text = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/&pound;/g, '£').replace(/&amp;/g, '&')
  .replace(/&#0?39;|&#x27;/g, "'").replace(/\s+/g, ' ').trim();
const count = (s, word) => { const m = new RegExp(`(\\d{1,2})\\s*${word}s?\\b`, 'i').exec(s); return m ? Number(m[1]) : null; };

export function parseColumbia(html) {
  const items = [];
  for (const [, card] of html.matchAll(/<a class="card[^"]*"([\s\S]*?)<\/a>/g)) {
    const link = /href="\/listings\/([a-z0-9-]{1,160})"/.exec(card), title = /<h3>([\s\S]*?)<\/h3>/.exec(card);
    const loc = /class="loc">([\s\S]*?)<\/div>/.exec(card), price = /class="price">([\s\S]*?)<\/span>/.exec(card);
    const place = /class="register-line">[\s\S]*?<span>[\s\S]*?<\/span>\s*<span>([\s\S]*?)<\/span>/.exec(card);
    const tag = /class="tag">([\s\S]*?)<\/div>/.exec(card);
    if (!link || !title || !loc || !price || (tag && TAKEN.test(text(tag[1])))) continue;
    const [type = ''] = text(loc[1]).split(' · '), raw = text(price[1]);
    if (NOT_HOME.test(type)) continue;
    // Columbia lets by the calendar month ("£1,150 pcm"); a price in other terms (per annum, a sale) is not a home to let.
    const m = /^£\s?([\d,]+(?:\.\d{1,2})?)\s?pcm$/i.exec(raw);
    if (!m) continue;
    items.push({ id: link[1], url: `https://www.columbiaestates.je${INDEX}/${link[1]}`, title: text(title[1]),
      parish: place ? text(place[1]) : null, bedrooms: count(text(loc[1]), 'bedroom'), bathrooms: count(text(card), 'bathroom'),
      financial_terms: [{ kind: 'rent', amount_minor: Math.round(parseFloat(m[1].replace(/,/g, '')) * 100), currency: 'GBP',
        period: 'month', raw_text: raw }] });
  }
  return items;
}

const record = item => ({ external_key: `columbia:${item.id}`, raw: { listing_url: item.url, price_text: item.financial_terms[0].raw_text },
  observation: { country_code: 'JE', territory_evidence: `Columbia Estates listing in Jersey${item.parish ? `: ${item.parish}` : ''}`,
    operation: 'rent', title: item.title, parish: item.parish, bedrooms: item.bedrooms, bathrooms: item.bathrooms,
    financial_terms: item.financial_terms } });

export function columbiaReader({ fetchImpl = fetch } = {}) {
  return { async readPage({ cursor, allowed_hosts, allowed_paths, signal }) {
    const host = allowed_hosts?.find(h => HOST_RE.test(h)), path = allowed_paths?.find(p => INDEX.startsWith(p));
    if (!host || !path) throw new SourceReadError('access_denied');
    const offset = cursor == null ? 0 : /^\d{1,3}$/.test(cursor) ? Number(cursor) : NaN;
    if (!Number.isInteger(offset)) throw new SourceReadError('invalid_response');
    const html = await fetchAllowed(fetchImpl, `https://www.${host.replace(/^www\./, '')}${INDEX}`, { host, path, signal });
    if (!/class="filter-status"/.test(html)) throw new SourceReadError('invalid_response');
    // The site's own count, "Showing 17 of 17 properties": every property must be on this one page, as a card it reads,
    // or the channel fails rather than hand over a part.
    const shown = /Showing\s+(\d{1,4})\s+of\s+(\d{1,4})/.exec(text(html)), cards = html.match(/<a class="card[^"]*"/g)?.length ?? 0;
    if (!shown || shown[1] !== shown[2] || cards !== Number(shown[2])) throw new SourceReadError('invalid_response');
    const items = parseColumbia(html), slice = items.slice(offset, offset + PER_PAGE), last = offset + PER_PAGE >= items.length;
    return { records: slice.map(record), exhausted: last, next_cursor: last ? null : String(offset + PER_PAGE) };
  } };
}
