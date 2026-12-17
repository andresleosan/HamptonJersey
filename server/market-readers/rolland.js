// BUS-27: automatic reader for Rolland Estates (rollandestates.je). Its listing page (/properties/) holds every card,
// with its availability as a class and the line "£345,000 | 1 Bed | 1 Bath | St Helier". On that page each price sits
// nearer the next card's link than its own, so the site's own feed (/properties/feed/, a few items a page) is read too:
// there each link has its price right after it, and the custodian ties them there. Only homes for sale or to let whose
// link the feed holds with the same price go on. No descriptions, no photos, no detail pages.
import { SourceReadError } from './errors.js';
import { fetchAllowed } from './fetch.js';
import { parishInText } from './parish.js';

const PER_PAGE = 10, MAX_FEED_PAGES = 10, INDEX = '/properties/', FEED = '/properties/feed/', HOST_RE = /^rollandestates\.je$/;
const OPERATION = { 'for-sale': 'sale', 'to-let': 'rent' }, NOT_HOME = /commercial|land|garage|parking|office|retail|plot/i;
const LINK = /https:\/\/rollandestates\.je\/property\/[a-z0-9-]+\//;
const text = s => s.replace(/<!\[CDATA\[|\]\]>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&pound;|&#163;/g, '£').replace(/&#124;/g, '|')
  .replace(/&amp;/g, '&').replace(/&#0?39;|&#8217;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const amount = s => /£\s?([\d,]+(?:\.\d{1,2})?)/.exec(s)?.[1].replace(/,/g, '');

export function parseRollandIndex(html) {
  const items = [];
  for (const card of html.split('<div data-elementor-type="loop-item"').slice(1)) {
    const cls = /class="([^"]*)"/.exec(card)?.[1] ?? '', id = /\bpost-(\d{1,10})\b/.exec(cls)?.[1];
    const operation = OPERATION[/\bavailability-([a-z-]+)/.exec(cls)?.[1]], link = LINK.exec(card)?.[0];
    const title = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(card), line = text(/theme-post-excerpt\.default">([\s\S]*?)<\/div>/.exec(card)?.[1] ?? '').split('|');
    const price = /^£\s?[\d,]+(?:\.\d{1,2})?(?:\s?(?:pcm|pw))?$/i.exec(line[0].trim())?.[0]; // POA: nothing to tie the advert to its card
    if (!id || !operation || !link || !title || !price || NOT_HOME.test(/\bproperty_type-([a-z-]+)/.exec(cls)?.[1] ?? '')) continue;
    const rooms = word => Number(line.map(s => new RegExp(`^(\\d{1,2})\\s*${word}`, 'i').exec(s.trim())?.[1]).find(Boolean)) || null;
    const period = operation === 'sale' ? 'sale' : /pw/i.test(price) ? 'week' : 'month';
    items.push({ id, url: link, operation, title: text(title[1]), parish: parishInText(line.at(-1)), bedrooms: rooms('Bed'), bathrooms: rooms('Bath'),
      price, financial_terms: [{ kind: operation === 'rent' ? 'rent' : 'sale_price', amount_minor: Math.round(parseFloat(amount(price)) * 100),
        currency: 'GBP', period, raw_text: price }] });
  }
  return items;
}

// Each feed item's link and the first amount of its description, the same line as the card's.
const parseFeed = xml => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => [
  /<link>\s*(https:\/\/rollandestates\.je\/property\/[a-z0-9-]+\/)\s*<\/link>/.exec(it)?.[1], amount(text(/<description>([\s\S]*?)<\/description>/.exec(it)?.[1] ?? ''))]);

const record = item => ({ external_key: `rolland:${item.id}`, raw: { listing_url: item.url, price_text: item.price },
  observation: { country_code: 'JE', territory_evidence: `Rolland Estates listing in Jersey${item.parish ? `: ${item.parish}` : ''}`,
    operation: item.operation, title: item.title, parish: item.parish, bedrooms: item.bedrooms, bathrooms: item.bathrooms,
    financial_terms: item.financial_terms } });

export function rollandReader({ fetchImpl = fetch } = {}) {
  return { async readPage({ cursor, allowed_hosts, allowed_paths, signal }) {
    const host = allowed_hosts?.find(h => HOST_RE.test(h)), path = allowed_paths?.find(p => INDEX.startsWith(p));
    if (!host || !path) throw new SourceReadError('access_denied');
    const offset = cursor == null ? 0 : /^\d{1,3}$/.test(cursor) ? Number(cursor) : NaN;
    if (Number.isNaN(offset)) throw new SourceReadError('invalid_response');
    // ponytail: every call asks the same pages again; Hermes's reader serves them from its own copy after the first.
    const html = await fetchAllowed(fetchImpl, `https://${host}${INDEX}`, { host, path, signal });
    if (!html.includes('type-property')) throw new SourceReadError('invalid_response');
    const cards = html.split('<div data-elementor-type="loop-item"').length - 1, inFeed = new Map();
    // The feed holds every card, newest first, a fixed number a page: enough pages for all the cards, ending early at a
    // short page, so no page past the last is asked.
    for (let n = 1, size = 0; n <= MAX_FEED_PAGES; n++) {
      const xml = await fetchAllowed(fetchImpl, `https://${host}${FEED}${n > 1 ? `?paged=${n}` : ''}`, { host, path, signal });
      if (!/<rss[\s>]/.test(xml)) throw new SourceReadError('invalid_response');
      const items = parseFeed(xml);
      for (const [link, value] of items) if (link) inFeed.set(link, value);
      if (n === 1) size = items.length;
      if (!items.length || items.length < size || n * size >= cards) break;
    }
    const items = parseRollandIndex(html).filter(i => inFeed.has(i.url) && inFeed.get(i.url) === amount(i.price));
    const more = offset + PER_PAGE < items.length;
    return { records: items.slice(offset, offset + PER_PAGE).map(record), exhausted: !more, next_cursor: more ? String(offset + PER_PAGE) : null };
  } };
}
