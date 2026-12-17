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
    if (!id || !operation || !link || !title || !price || !/\bdepartment-residential-/.test(cls)
      || NOT_HOME.test(/\bproperty_type-([a-z-]+)/.exec(cls)?.[1] ?? '')) continue;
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

// WordPress answers a feed page past the last with 404 and an empty feed ("Page not found", seen 17-dic): that is the end,
// so a feed whose last page is full is not a failed channel. Any other 404 still fails it.
const pastEnd = fetchImpl => async (url, init) => {
  const res = await fetchImpl(url, init);
  if (res.status !== 404) return res;
  const body = await res.text();
  return new Response(body, { status: /<rss[\s>]/.test(body) && !body.includes('<item>') ? 200 : 404 });
};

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
    const parts = html.split('<div data-elementor-type="loop-item"').slice(1), cards = parts.length, inFeed = new Map();
    // No card it can read (its id and link, whatever it is) means the list changed: the channel fails rather than end empty.
    if (!parts.some(c => /\bpost-\d{1,10}\b/.test(c) && LINK.test(c))) throw new SourceReadError('invalid_response');
    // The feed holds every card, newest first, a fixed number a page: enough pages for all the cards, ending early at a
    // short page or at the empty answer past the last.
    // ponytail: a feed of one page (10 homes or fewer) puts every advert on both pages read, and the custodian takes a link
    // on every page for navigation: the channel then fails closed. 22 on 17-dic; below 11 it needs a third kind of page.
    let ended = false;
    for (let n = 1, size = 0; n <= MAX_FEED_PAGES && !ended; n++) {
      const xml = await fetchAllowed(n > 1 ? pastEnd(fetchImpl) : fetchImpl, `https://${host}${FEED}${n > 1 ? `?paged=${n}` : ''}`, { host, path, signal });
      if (!/<rss[\s>]/.test(xml)) throw new SourceReadError('invalid_response');
      const items = parseFeed(xml);
      for (const [link, value] of items) if (link) inFeed.set(link, value);
      if (n === 1) size = items.length;
      ended = !items.length || items.length < size || n * size >= cards;
    }
    if (!ended) throw new SourceReadError('invalid_response'); // a feed longer than the pages it may ask: never a part
    // A feed holding fewer than half of the homes the list shows no longer matches it (moved, broken): fail, never lose them.
    const homes = parseRollandIndex(html), items = homes.filter(i => inFeed.has(i.url) && inFeed.get(i.url) === amount(i.price));
    if (items.length * 2 < homes.length) throw new SourceReadError('invalid_response');
    const more = offset + PER_PAGE < items.length;
    return { records: items.slice(offset, offset + PER_PAGE).map(record), exhausted: !more, next_cursor: more ? String(offset + PER_PAGE) : null };
  } };
}
