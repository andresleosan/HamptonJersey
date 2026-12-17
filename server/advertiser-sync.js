// AGE-15: the agencies of the import of 8 Oct 2026 enter the Advertisers directory (AGE-04) by themselves, with the
// generic address each publishes on its own website, so an enquiry (AGE-03) can be prepared without typing them in.
// Which listing is an agency's: the same rule as BUS-07's provenance (its imported photos name it). Once a Jersey day,
// on the clock, behind AGE15_AUTO_ADVERTISERS_READY. Sends nothing. Add-only: a listing or contact a person removed is
// not put back, a renamed advertiser is not duplicated, and one whose data was removed (AGE-14) is never touched again.
import { now } from './http.js';
import { jerseyToday } from './viewings.js';

// Reviewed list: name, provider as the import's photos name it (media.provider), and the generic address (never a
// person's) read on the agency's own page, with that page and the date. Only these five agencies appear in the import;
// the other providers are on Hampton's own listings (HE-R001 to HE-R027, HE-C) and stay out.
export const AGENCIES = [
  { key: 'hunt', name: 'Hunt Estates', providers: ['Hunt Estates'], email: 'enquiries@huntestates.com', url: 'https://huntestates.com/', read_on: '2026-11-24' },
  { key: 'red', name: 'Red Properties', providers: ['Red Properties'], email: 'info@redproperties.je', url: 'https://www.redproperties.je/', read_on: '2026-11-24' },
  { key: 'slomans', name: 'Slomans Estate Agents', providers: ['Slomans Estate Agents'], email: 'hello@slomans.co.uk', url: 'https://slomans.co.uk/contact', read_on: '2026-11-24' },
  { key: 'prestige', name: 'Prestige Properties', providers: ['Prestige Properties'], email: 'help@prestige.je', url: 'https://www.prestige.je/', read_on: '2026-11-24' },
  { key: 'columbia', name: 'Columbia Estates', providers: ['Columbia Estates'], email: 'info@columbia.je', url: 'https://www.columbiaestates.je/contact-us/', read_on: '2026-11-24' },
];

export const syncReady = env => env?.AGE15_AUTO_ADVERTISERS_READY === '1';
const KEY = 'advertiser_sync'; // app_settings: { day, agencies: { <key>: { id, listings: [ids already given] } } }
const WHO = 'AGE-15 sync';
// The state is written in the same transaction as each advertiser it records, so a pass cut short never creates an
// agency twice nor puts back a listing a person removed. when: SQL that must hold for the state to be written.
const upsert = (env, value, when = '1') => env.DB.prepare(`INSERT INTO app_settings (key, value, updated_at, updated_by)
    SELECT ?, ${value}, ?, 'system' WHERE ${when}
    ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`);

// ponytail: no claim of the day; two ticks are 10 minutes apart and a pass takes ms, and every write is idempotent.
export async function advertiserSyncPass(env, ts, today = jerseyToday(new Date(ts))) {
  const row = await env.DB.prepare('SELECT value FROM app_settings WHERE key = ?').bind(KEY).first();
  const state = row ? JSON.parse(row.value) : { agencies: {} };
  if (state.day === today) return;
  // Photos the import of 8 Oct uploaded (HE-R028 to HE-R285, HE-C018 to HE-C021, HE-I002, HE-I003): Hampton's own
  // listings carry origin 'hampton' or external references, never these.
  const photos = (await env.DB.prepare(`SELECT DISTINCT m.provider, m.listing_id FROM media m JOIN listings l ON l.id = m.listing_id
    WHERE m.origin = 'upload' AND m.created_by = 'import' AND m.provider IS NOT NULL ORDER BY m.listing_id`).all()).results;
  const t = now();
  for (const a of AGENCIES) {
    const seen = state.agencies[a.key] ??= { id: null, listings: [] };
    const fresh = [...new Set(photos.filter(p => a.providers.includes(p.provider)).map(p => p.listing_id))]
      .filter(id => !seen.listings.includes(id));
    if (!fresh.length) continue;
    if (seen.id == null) {
      const details = { contacts: [{ name: 'General enquiries', email: a.email, phones: [] }], channels: [{ label: 'Website', url: a.url }],
        source_ids: [], listing_ids: fresh, commission: '', photo_permission: '' };
      seen.listings.push(...fresh);
      const [r] = await env.DB.batch([
        env.DB.prepare('INSERT INTO advertisers(name,kind,details,activity_on,created_at,updated_at,updated_by) VALUES(?,?,?,?,?,?,?)')
          .bind(a.name, 'agency', JSON.stringify(details), today, t, t, WHO),
        upsert(env, `json_set(?, '$.agencies.${a.key}.id', last_insert_rowid())`).bind(KEY, JSON.stringify(state), t),
      ]);
      seen.id = r.meta.last_row_id;
      continue;
    }
    const ad = await env.DB.prepare('SELECT details, version, suppressed_at FROM advertisers WHERE id = ?').bind(seen.id).first();
    if (!ad || ad.suppressed_at) continue;
    const details = JSON.parse(ad.details);
    details.listing_ids = [...new Set([...details.listing_ids, ...fresh])];
    seen.listings.push(...fresh);
    const [r] = await env.DB.batch([
      env.DB.prepare(`UPDATE advertisers SET details=?, updated_at=?, updated_by=?, version=version+1
        WHERE id=? AND version=? AND suppressed_at IS NULL`).bind(JSON.stringify(details), t, WHO, seen.id, ad.version),
      upsert(env, '?', 'changes() = 1').bind(KEY, JSON.stringify(state), t),
    ]);
    if (!r.meta.changes) seen.listings.splice(-fresh.length); // a person saved meanwhile: tomorrow's pass adds them
  }
  state.day = today;
  await upsert(env, '?').bind(KEY, JSON.stringify(state), t).run();
}

// AGE-18 (Luis, 17-dic-2026): a listing no advertiser has yet joins the directory's agency its photos name (the rule
// above, for every agency people entered), once a Jersey day, behind AGE18_ADVERTISER_LINKS_READY; so a match on it shows
// who to call and an Accept can ask that agency (AGE-17). It only fills gaps: a listing linked when a pass looks, or by
// one, is never touched again (a link a person removes stays removed), nor is an advertiser whose data was removed.
// Never Hampton's own listings (on its website, or with its own photos), a portal, a person or a name two entries share.
export const linksReady = env => env?.AGE18_ADVERTISER_LINKS_READY === '1';
// Reviewed on production's photo providers, 17-dic-2026: other names the photos give an agency of the directory. A
// directory name the photos use exactly wins over an alias.
const ALIASES = new Map([['livingroom property', 'livingroom estate agents'], ['livingroom', 'livingroom estate agents'],
  ['slomans', 'slomans estate agents'], ['savills', 'savills jersey']]);
const NEVER = ['places.je', 'hampton estates']; // a portal names the site, not who advertises; Hampton advertises its own
const LINKS = 'advertiser_links'; // app_settings: { day, seen: [listings linked when a pass looked, or by it] }
const MAX_LISTINGS = 1000; // what a person can save on one advertiser (server/routes/advertisers.js)
const name = s => s.trim().toLowerCase();

export async function advertiserLinkPass(env, ts, today = jerseyToday(new Date(ts))) {
  const read = key => env.DB.prepare('SELECT value FROM app_settings WHERE key = ?').bind(key).first();
  const row = await read(LINKS);
  if (row && JSON.parse(row.value).day === today) return;
  const [sync, { results: ads }, { results: linked }, { results: photos }] = await Promise.all([read(KEY),
    env.DB.prepare("SELECT id, name, details, version FROM advertisers WHERE suppressed_at IS NULL AND kind <> 'individual' ORDER BY id").all(),
    // Every listing some advertiser has, itself or through one of its sources (OF_PROPERTY in server/consultations.js).
    env.DB.prepare(`SELECT j.value AS id FROM advertisers a, json_each(a.details, '$.listing_ids') j WHERE a.suppressed_at IS NULL
      UNION SELECT s.property_id FROM advertisers a, json_each(a.details, '$.source_ids') j
      JOIN research_sources s ON s.source_id = j.value WHERE a.suppressed_at IS NULL`).all(),
    env.DB.prepare(`SELECT DISTINCT m.provider, m.listing_id FROM media m JOIN listings l ON l.id = m.listing_id
      WHERE m.provider IS NOT NULL AND l.published = 0
        AND NOT EXISTS (SELECT 1 FROM media h WHERE h.listing_id = m.listing_id AND h.origin = 'hampton') ORDER BY m.listing_id`).all()]);
  // Linked now, linked when a pass looked (a link a person removed stays removed) and AGE-15's record of what it gave.
  const seen = new Set([...(row ? JSON.parse(row.value).seen : []), ...linked.map(l => l.id),
    ...Object.values(sync ? JSON.parse(sync.value).agencies : {}).flatMap(a => a.listings)]);
  const owners = new Map(), byName = new Map(), saves = [], t = now();
  for (const a of ads) owners.set(name(a.name), (owners.get(name(a.name)) ?? 0) + 1);
  for (const p of photos) if (!seen.has(p.listing_id)) {
    const raw = name(p.provider), n = owners.has(raw) ? raw : ALIASES.get(raw) ?? raw;
    byName.set(n, (byName.get(n) ?? new Set()).add(p.listing_id));
  }
  for (const a of ads) {
    const n = name(a.name), details = JSON.parse(a.details), had = details.listing_ids;
    // Past what a person can save, the rest wait unseen until there is room.
    const fresh = [...(byName.get(n) ?? [])].slice(0, MAX_LISTINGS - (had?.length ?? 0));
    if (!fresh.length || !Array.isArray(had) || NEVER.includes(n) || owners.get(n) > 1) continue;
    details.listing_ids = [...had, ...fresh];
    saves.push({ fresh, stmt: env.DB.prepare(`UPDATE advertisers SET details=?, updated_at=?, updated_by=?, version=version+1
      WHERE id=? AND version=? AND suppressed_at IS NULL`).bind(JSON.stringify(details), t, 'AGE-18 links', a.id, a.version) });
  }
  // ponytail: 10 advertisers a batch keeps each request small. A batch that fails leaves the day open for the next tick,
  // which finds what this one saved already linked. A save that lost to a person's (another version) leaves its listings
  // unseen: tomorrow's pass adds them.
  for (let i = 0; i < saves.length; i += 10) {
    const part = saves.slice(i, i + 10);
    (await env.DB.batch(part.map(s => s.stmt))).forEach((r, j) => { if (r.meta.changes) for (const id of part[j].fresh) seen.add(id); });
  }
  await upsert(env, '?').bind(LINKS, JSON.stringify({ day: today, seen: [...seen] }), t).run();
}
