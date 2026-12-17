// BUS-27 (first batch): automatic reader for Bricks & Mortar Jersey (bricksandmortarjersey.com). It reads only the
// property search page (/view-properties/, page by page), one request per page. Each card carries its availability,
// department, type and location as classes; from them and the card's link, title and price as written. No photos, no
// descriptions kept, no detail pages. Only homes for sale or to let: taken, commercial and overseas cards are left out.
// A card is in Jersey only when its title ends in one of the 12 parishes: the site tags its Cyprus homes location-st-helier.
import { SourceReadError } from './errors.js';
import { fetchAllowed } from './fetch.js';
import { parishInText } from './parish.js';

const PER_PAGE = 10, MAX_PAGES = 19, INDEX = '/view-properties/', HOST_RE = /^bricksandmortarjersey\.com$/;
const DEPARTMENTS = { 'residential-sales': ['sale', 'for-sale'], 'residential-lettings': ['rent', 'to-let'] };
const NOT_HOME = /commercial|land|garage|parking|office|retail|plot/i, NOT_ONE_HOME = /guest ?house|bedsits?\b|investment|separate units/i;
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const text = s => s.replace(/<[^>]*>/g, ' ').replace(/&pound;/g, '£').replace(/&#163;/g, '£').replace(/&amp;/g, '&')
  .replace(/&#0?39;|&#8217;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
// ponytail: the cards give no room count of their own; the summary line states it ("2 bedroom apartment", "Large 6 Bedroom
// townhouse") and only that number is kept, never the text. A card that is not one home (a guest house, bedsits, an
// investment of several units) is left out rather than given a wrong count.
const bedroomsOf = s => { const m = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine)\s+(?:double\s+)?bed(?:room)?s?\b/i.exec(s);
  return m ? WORDS[m[1].toLowerCase()] ?? Number(m[1]) : null; };

export function parseBricksIndex(html, pageNo = 1) {
  const items = [];
  let readable = 0; // cards with their id and link, whatever they are: none on a page means its markup changed
  for (const [, cls, body] of html.matchAll(/<li class="([^"]*\btype-property\b[^"]*)">([\s\S]*?)<\/li>/g)) {
    const id = /\bpost-(\d{1,10})\b/.exec(cls), dept = DEPARTMENTS[/\bdepartment-([a-z-]+)/.exec(cls)?.[1]];
    const type = /\bproperty_type-([a-z-]+)/.exec(cls)?.[1] ?? '';
    const link = /<h3><a href="(https:\/\/bricksandmortarjersey\.com\/property\/[a-z0-9-]+\/)">([\s\S]*?)<\/a><\/h3>/.exec(body);
    if (id && link) readable++;
    const price = /class="price">([\s\S]*?)<\/div>/.exec(body), summary = text(/class="summary">([\s\S]*?)<\/div>/.exec(body)?.[1] ?? '');
    if (!id || !dept || !link || !price || !new RegExp(`\\bavailability-${dept[1]}\\b`).test(cls)) continue;
    const title = text(link[2]), parish = parishInText(title);
    if (!parish || NOT_HOME.test(type) || NOT_ONE_HOME.test(summary)) continue;
    const raw = /£\s?[\d,]+(?:\.\d{1,2})?(?:\s?(?:pcm|pw|per (?:calendar )?month|per week))?/i.exec(text(price[1]));
    if (!raw) continue; // POA: nothing to tie the advert to its card
    const operation = dept[0], period = operation === 'sale' ? 'sale' : /pw|per week/i.test(raw[0]) ? 'week' : 'month';
    items.push({ id: id[1], url: link[1], operation, title, parish, bedrooms: bedroomsOf(summary),
      financial_terms: [{ kind: operation === 'rent' ? 'rent' : 'sale_price', amount_minor: Math.round(parseFloat(raw[0].replace(/[^\d.]/g, '')) * 100),
        currency: 'GBP', period, raw_text: raw[0] }] });
  }
  return { items, readable, hasNext: html.includes(`${INDEX}page/${pageNo + 1}/`) };
}

const record = item => ({ external_key: `bricks:${item.id}`, raw: { listing_url: item.url, price_text: item.financial_terms[0].raw_text },
  observation: { country_code: 'JE', territory_evidence: `Bricks & Mortar Jersey listing in Jersey${item.parish ? `: ${item.parish}` : ''}`,
    operation: item.operation, title: item.title, parish: item.parish, bedrooms: item.bedrooms, financial_terms: item.financial_terms } });

export function bricksReader({ fetchImpl = fetch } = {}) {
  return { async readPage({ cursor, allowed_hosts, allowed_paths, signal }) {
    const host = allowed_hosts?.find(h => HOST_RE.test(h)), path = allowed_paths?.find(p => INDEX.startsWith(p));
    if (!host || !path) throw new SourceReadError('access_denied');
    const m = cursor == null ? ['', '1', '0'] : /^(\d{1,2}):(\d{1,2})$/.exec(cursor);
    if (!m) throw new SourceReadError('invalid_response');
    const pageNo = Number(m[1]), offset = Number(m[2]);
    const html = await fetchAllowed(fetchImpl, `https://${host}${INDEX}${pageNo > 1 ? `page/${pageNo}/` : ''}`, { host, path, signal });
    if (!html.includes('propertyhive')) throw new SourceReadError('invalid_response');
    const { items, readable, hasNext } = parseBricksIndex(html, pageNo);
    // No card it can read, or a list going on past the last page it may ask: the channel fails rather than end there.
    if (!readable || (hasNext && pageNo >= MAX_PAGES)) throw new SourceReadError('invalid_response');
    const slice = items.slice(offset, offset + PER_PAGE), more = offset + PER_PAGE < items.length;
    const last = !more && !hasNext;
    return { records: slice.map(record), exhausted: last, next_cursor: last ? null : more ? `${pageNo}:${offset + PER_PAGE}` : `${pageNo + 1}:0` };
  } };
}
