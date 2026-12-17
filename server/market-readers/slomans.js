// BUS-27: automatic reader for Slomans (slomans.co.uk). Its two indexes, homes for sale (/buy) and to let (/rent), show
// 12 homes each; the rest arrive by a "Load more" POST, which is not read. The site's own search filters them by price
// over GET (?minprice=…&maxprice=…), and every index page states in its Livewire snapshot how many homes match. So an
// index with more than 12 is read in price bands, each cut again until it fits on one page, and the homes seen must add
// up to the index's own total, or the channel fails: never a part handed over as the whole. From the cards alone: link,
// price as written, bedrooms, bathrooms and the parish the title names. Only "For Sale" and "To Let" cards go on (not Let
// Agreed, Under Offer, Sold STC…), and only homes with bedrooms. No photos, no descriptions, no detail pages.
import { SourceReadError } from './errors.js';
import { fetchAllowed } from './fetch.js';
import { parishInText } from './parish.js';

const PER_PAGE = 10, SHOW = 12, MAX_PAGES = 18, TOP = 99999999999, HOST_RE = /^slomans\.co\.uk$/;
const INDEXES = [['/buy', 'sale', 'property.sales', 'For Sale'], ['/rent', 'rent', 'property.lettings', 'To Let']];
const NOT_HOME = /commercial|land|garage|parking|office|retail|plot/i, PERIOD = { pcm: 'month', pw: 'week' };
const text = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'")
  .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
// The value beside an icon of the card, known by its drawing's box: 18×17 the type, 21×15 bedrooms, 17×17 bathrooms (the
// icons checked 17-dic against a home's own page).
const icon = (card, box) => new RegExp(`viewBox="0 0 ${box}"[\\s\\S]*?<\\/svg>\\s*<span>([^<]{1,40})<\\/span>`).exec(card)?.[1].trim() ?? null;
const count = (card, box) => { const v = icon(card, box); return v && /^\d{1,2}$/.test(v) ? Number(v) : null; };

export function parseSlomansCards(html) {
  return html.split(/<div class="[^"]*\bprop-card-cell\b[^"]*"/).slice(1).map(card => {
    // The price, then its unit ("pcm", "Guide Price") when it has one, Livewire's markers between them; then the title.
    const price = /<p[^>]*>\s*(£[\d,]{1,12}(?:\.\d{2})?)\s*<\/p>(?:(?:\s|<!--[\s\S]*?-->)*<p[^>]*>([^<]{0,40})<\/p>)?/.exec(card);
    const title = price && /<p[^>]*>([^<]{1,200})<\/p>/.exec(card.slice(price.index + price[0].length));
    return { id: /wire:key="([0-9a-f-]{36})"/.exec(card)?.[1], url: /href="(https:\/\/slomans\.co\.uk\/property\/[a-z0-9-]{1,200})"/.exec(card)?.[1],
      banner: text(/<span class="h3[^"]*">([\s\S]*?)<\/span>/.exec(card)?.[1] ?? ''), type: icon(card, '18 17') ?? '',
      price: price?.[1] ?? null, amount: price ? Number(price[1].replace(/[£,]/g, '')) : null, unit: text(price?.[2] ?? '').toLowerCase(),
      title: title ? text(title[1]) : null, bedrooms: count(card, '21 15'), bathrooms: count(card, '17 17') };
  });
}

// The listing's own state, from its Livewire snapshot (HTML-escaped JSON): its route, its price filter and how many match.
const snapshot = html => [...html.matchAll(/wire:snapshot="([^"]{1,20000})"/g)].map(([, raw]) => {
  try { return JSON.parse(raw.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).data; }
  catch { return null; }
}).find(d => d && typeof d === 'object' && 'totalCount' in d) ?? null;

// A band with more homes than a page shows is cut at the prices of the homes it does show (its newest), into as many bands
// as its total needs at about 8 each. A cut price is the edge of both bands beside it, so no home falls between them
// however the site counts an edge; if it counted neither, the totals would not add up and the channel fails.
const cut = ([lo, hi], { total, cards }) => {
  const inside = [...new Set(cards.map(c => c.amount).filter(a => a > lo && a < hi))].sort((a, b) => a - b);
  const n = Math.min(Math.ceil(total / 8), inside.length + 1);
  const at = [...new Set(Array.from({ length: n - 1 }, (_, i) => inside[Math.floor((i + 1) * inside.length / n)]))];
  if (!at.length) throw new SourceReadError('invalid_response'); // every home it shows sits on its edges: nowhere to cut
  return [lo, ...at].map((a, i) => [a, at[i] ?? hi]);
};

const home = (c, banner) => c.banner === banner && c.id && c.price && c.title && c.bedrooms && !NOT_HOME.test(c.type);
const record = c => ({ external_key: `slomans:${c.id}`, raw: { listing_url: c.url, price_text: c.price },
  observation: { country_code: 'JE', territory_evidence: `Slomans listing in Jersey${c.parish ? `: ${c.parish}` : ''}`,
    operation: c.operation, title: c.title, parish: c.parish, bedrooms: c.bedrooms, bathrooms: c.bathrooms,
    financial_terms: [{ kind: c.operation === 'rent' ? 'rent' : 'sale_price', amount_minor: Math.round(c.amount * 100), currency: 'GBP',
      period: c.operation === 'rent' ? PERIOD[c.unit] : 'sale', raw_text: c.price }] } });

export function slomansReader({ fetchImpl = fetch } = {}) {
  return { async readPage({ cursor, allowed_hosts, allowed_paths, signal }) {
    const host = allowed_hosts?.find(h => HOST_RE.test(h)), path = allowed_paths?.find(p => p === '/');
    if (!host || !path) throw new SourceReadError('access_denied');
    const offset = cursor == null ? 0 : /^\d{1,3}$/.test(cursor) ? Number(cursor) : NaN;
    if (Number.isNaN(offset)) throw new SourceReadError('invalid_response');
    // ponytail: every call reads the same pages again; Hermes's reader serves them from its own copy after the first.
    let asked = 0;
    const items = [];
    for (const [index, operation, route, banner] of INDEXES) {
      const page = async band => {
        if (++asked > MAX_PAGES) throw new SourceReadError('invalid_response'); // too many bands for one channel: never a part
        const html = await fetchAllowed(fetchImpl, `https://${host}${index}${band ? `?minprice=${band[0]}&maxprice=${band[1]}` : ''}`,
          { host, path, signal });
        const data = snapshot(html), cards = parseSlomansCards(html);
        if (data?.routeName !== route || !Number.isSafeInteger(data.totalCount) || cards.length !== Math.min(data.totalCount, SHOW)
          || cards.some(c => !c.url) || (band && (Number(data.minprice) !== band[0] || Number(data.maxprice) !== band[1])))
          throw new SourceReadError('invalid_response');
        return { total: data.totalCount, cards };
      };
      const root = await page(null), seen = new Map(root.cards.map(c => [c.url, c]));
      for (const bands = root.total > SHOW ? cut([0, TOP], root) : []; bands.length;) {
        const band = bands.shift(), p = await page(band);
        if (p.total > SHOW) bands.unshift(...cut(band, p));
        else for (const c of p.cards) seen.set(c.url, c);
      }
      // The site files a home with no price (POA) in the lowest band (17-dic: one in 0–289,000), so it is counted too. If it
      // ever left one out of every band, the totals would not add up and the channel would fail, never go on short.
      if (seen.size !== root.total) throw new SourceReadError('invalid_response');
      for (const c of seen.values()) if (home(c, banner) && (operation === 'sale' || PERIOD[c.unit]))
        items.push({ ...c, operation, parish: parishInText(c.title) });
    }
    const more = offset + PER_PAGE < items.length;
    return { records: items.slice(offset, offset + PER_PAGE).map(record), exhausted: !more, next_cursor: more ? String(offset + PER_PAGE) : null };
  } };
}
