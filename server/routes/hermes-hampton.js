// BUS-28 (plan of 10-dic-2026, decisions of Luis of 9-dic): the door of the dedicated Hampton Hermes (/hermes/hampton/...), with
// its own key, opened by routes/hermes.js only while BUS28_ARCHIVE_REFRESH_READY is "1". Hermes asks which archived listings to
// read, reports what each page says, proposes a housing category, brings the web photos the listing lacks, and can pause. It
// never publishes, accepts or rejects a match, sends, deletes, resumes or writes a housing category, and it never receives
// anything of an applicant: the cross with the searches is the app's (server/archive-refresh.js).
import { json, fail, readJson, now } from '../http.js';
import { listingBatch, listingClock } from '../listing-events.js';
import { afterSave, recomputeForListing } from '../match-store.js';
import { housingCategoryFromText } from '../housing-category-text.js';
import { inspectUploadImage } from '../upload-image.js';
import { allowedChannels, listingUrls, normaliseUrl, urlAllowed } from '../archive-refresh.js';

const BY = 'hermes:hampton';
const ID = 'HE-[A-Z]\\d{3,}';
const STATES = ['listed', 'let', 'sold', 'withdrawn', 'gone', 'unreadable'];
const CANDIDATE = ['for_sale', 'to_let', 'lease'];
const OPEN = [...CANDIDATE, 'under_offer', 'not_stated']; // availabilities a page check may close; a finer one stays
const ITEMS = 20, RECHECK_MS = 20 * 3600e3, PHOTOS_MAX = 30, MAX_BYTES = 10 * 1024 * 1024, PAGE = 50, PAGES = 10;
// V16 as the panel's archive keeps it: an open offer or a sale in progress keeps a listing out of the archive.
const BUSY = `(EXISTS (SELECT 1 FROM offers WHERE listing_id = listings.id AND status IN ('pending', 'countered'))
  OR EXISTS (SELECT 1 FROM sales WHERE listing_id = listings.id AND status = 'in_progress'))`;

const paused = async env => !!(await env.DB.prepare(`SELECT 1 FROM notifications WHERE task_key GLOB 'bus28:pause:*'
  AND resolved_at IS NULL LIMIT 1`).first());

// ---- next: the listings to read ------------------------------------------------------------------------------------------
const NEXT = `l.id AS listing_id, l.title, l.location, l.road_name, l.parish, l.operation, l.description,
  NOT EXISTS (SELECT 1 FROM media m WHERE m.listing_id = l.id AND m.kind = 'photo') AS photos_missing`;
const GROUPS = [
  // 1. Queued and never checked, oldest queue first; one Hermes read of a page that could not be read comes back after 20 hours.
  ['check', `SELECT ${NEXT} FROM listings l JOIN (SELECT listing_id, MIN(queued_at) AS first FROM bus28_queue GROUP BY listing_id) q
      ON q.listing_id = l.id LEFT JOIN bus28_checks c ON c.listing_id = l.id
    WHERE l.archived_at IS NOT NULL AND (c.listing_id IS NULL OR (c.state = 'unreadable' AND c.reactivated_at IS NULL AND c.checked_at <= ?1))
    ORDER BY q.first, l.id`],
  // 2. Reactivated by Hermes, still active, last checked more than 20 hours ago (an unreadable one waits the same).
  ['recheck', `SELECT ${NEXT} FROM bus28_checks c JOIN listings l ON l.id = c.listing_id
    WHERE c.reactivated_at IS NOT NULL AND l.archived_at IS NULL AND c.checked_at <= ?1 ORDER BY c.checked_at, l.id`],
  // 3. Reactivated and still without a photo.
  ['photos', `SELECT ${NEXT} FROM bus28_checks c JOIN listings l ON l.id = c.listing_id
    WHERE c.reactivated_at IS NOT NULL AND l.archived_at IS NULL AND c.checked_at > ?1
      AND NOT EXISTS (SELECT 1 FROM media m WHERE m.listing_id = l.id AND m.kind = 'photo') ORDER BY c.checked_at, l.id`],
];

async function next({ env }) {
  if (await paused(env)) return json({ paused: true, items: [] });
  const cutoff = new Date(Date.now() - RECHECK_MS).toISOString(), channels = await allowedChannels(env), items = [];
  for (const [due, sql] of GROUPS) {
    // Pages of candidates until the group is read out: one whose page is no longer on a reviewed channel is left out.
    for (let page = 0; page < PAGES && items.length < ITEMS; page++) {
      const { results } = await env.DB.prepare(`${sql} LIMIT ${PAGE} OFFSET ?2`).bind(cutoff, page * PAGE).all();
      const urls = await listingUrls(env, results.map(r => ({ id: r.listing_id, description: r.description })));
      for (const { description, ...r } of results) {
        const url = urls.get(r.listing_id);
        if (items.length < ITEMS && url && urlAllowed(url, channels)) items.push({ ...r, photos_missing: !!r.photos_missing, url, due });
      }
      if (results.length < PAGE) break;
    }
  }
  return json({ paused: false, items });
}

// ---- what a handed-out listing is --------------------------------------------------------------------------------------------
// Only a listing the queue or an earlier check names: Hermes never reaches any other. The same answer for a listing that does not
// exist, so the door confirms nothing.
async function handedOut(env, id) {
  const l = await env.DB.prepare(`SELECT l.id, l.title, l.summary, l.description, l.operation, l.availability, l.archived_at, l.published,
      l.updated_at, l.housing_category, c.reactivated_at, (c.listing_id IS NOT NULL OR EXISTS (SELECT 1 FROM bus28_queue q
        WHERE q.listing_id = l.id)) AS handed FROM listings l LEFT JOIN bus28_checks c ON c.listing_id = l.id WHERE l.id = ?`).bind(id).first();
  return l?.handed ? l : fail(404, 'Not found');
}
// The listing's own page URL; the one Hermes sends must be it, and the page must still be on a reviewed channel.
async function pageUrl(env, l, sent) {
  const own = (await listingUrls(env, [l])).get(l.id);
  if (!own || !urlAllowed(own, await allowedChannels(env))) fail(404, 'Not found');
  if (typeof sent !== 'string' || sent.length > 2048 || normaliseUrl(sent)?.key !== normaliseUrl(own).key) fail(400, 'url is not this listing\'s page');
  return own;
}

// ---- check ----------------------------------------------------------------------------------------------------------------------
const RECORD = `INSERT INTO bus28_checks (listing_id, url, state, checked_at) VALUES (?, ?, ?, ?) ON CONFLICT (listing_id)
  DO UPDATE SET url = excluded.url, state = excluded.state, checked_at = excluded.checked_at`;
// Same upsert inside a listing's batch, only when the listing write before it changed a row; reactivated: its own updated_at now.
const recordAfter = (env, id, url, state, ts, reactivated) => env.DB.prepare(`INSERT INTO bus28_checks (listing_id, url, state, checked_at,
    reactivated_at) SELECT ?, ?, ?, ?, ${reactivated ? 'updated_at' : 'NULL'} FROM listings WHERE id = ? AND changes() > 0
  ON CONFLICT (listing_id) DO UPDATE SET url = excluded.url, state = excluded.state, checked_at = excluded.checked_at,
    reactivated_at = excluded.reactivated_at`).bind(id, url, state, ts, id);
// What a listing becomes when its page says it is gone: a rental let, a sale sold; anything else, or a mismatch, withdrawn.
const closedAs = (operation, state) => (operation === 'rent' && state === 'let' ? 'let' : operation === 'sale' && state === 'sold' ? 'sold' : 'withdrawn');

async function check({ request, env, params: [id] }) {
  const b = await readJson(request);
  if (!b || typeof b !== 'object' || !STATES.includes(b.state)) fail(400, `Send url and a state: ${STATES.join(', ')}`);
  const l = await handedOut(env, id), url = await pageUrl(env, l, b.url), ts = now();
  const result = { state: b.state, reactivated: false, archived: false, housing_category: null };
  const record = () => env.DB.prepare(RECORD).bind(id, url, b.state, ts).run();
  const stale = () => fail(409, 'The listing changed meanwhile. Check it again.');

  if (b.state === 'listed' && l.archived_at) {
    // The page still lists it: active again (never published). One UPDATE and one revision, so the listing's updated_at is
    // the moment recorded as Hermes's, and a later edit by a person shows as another. The fixed rule may fill the category.
    const hit = l.housing_category == null ? housingCategoryFromText([l.title, l.summary, l.description].filter(Boolean).join('\n')) : null;
    // A listing Hermes closed earlier is open again on the page's word.
    const availability = CANDIDATE.includes(l.availability) ? l.availability : l.operation === 'rent' ? 'to_let' : l.operation === 'sale' ? 'for_sale' : l.availability;
    const [res] = await listingBatch(env, id, { actor: BY, source: 'recalculate', action: 'restored' }, [
      env.DB.prepare(`UPDATE listings SET archived_at = NULL, matchable = 1, published = 0, availability = ?${hit ? ', housing_category = ?' : ''},
        updated_at = ${listingClock}, updated_by = ? WHERE id = ? AND updated_at = ? AND archived_at IS NOT NULL`)
        .bind(availability, ...(hit ? [hit.category] : []), ts, BY, id, l.updated_at),
      recordAfter(env, id, url, b.state, ts, true),
      ...(hit ? [env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) SELECT ?, ?, 'listing', ?,
        'listing.housing_category_rule', json_object('version', 1, 'fields', json('[]'), 'category', ?, 'phrase', ?, 'url', ?)
        WHERE changes() > 0`).bind(ts, BY, id, hit.category, hit.phrase, url)] : []),
    ]);
    if (!res.meta.changes) stale();
    Object.assign(result, { reactivated: true, housing_category: hit?.category ?? null });
    await afterSave(recomputeForListing, env, id, 'system');
  } else if (['listed', 'unreadable'].includes(b.state)) {
    await record(); // still listed on an active listing, or a page that could not be read: only the check
  } else if (l.archived_at) {
    // Still in the archive: its availability follows the page, unless a person already gave it a finer one.
    if (OPEN.includes(l.availability)) await listingBatch(env, id, { actor: BY, source: 'recalculate', action: 'availability_changed' }, [
      env.DB.prepare(`UPDATE listings SET availability = ?, updated_at = ${listingClock}, updated_by = ? WHERE id = ? AND updated_at = ?
        AND archived_at IS NOT NULL`).bind(closedAs(l.operation, b.state), ts, BY, id, l.updated_at)]);
    await record();
  } else if (l.reactivated_at && l.reactivated_at === l.updated_at && l.published === 0) {
    // Active, reactivated by Hermes and untouched since (updated_at is still the moment it was reactivated): back to the archive.
    const [res] = await listingBatch(env, id, { actor: BY, source: 'recalculate', action: 'archived' }, [
      env.DB.prepare(`UPDATE listings SET archived_at = ?, matchable = 0, published = 0, availability = ?, updated_at = ${listingClock},
        updated_by = ? WHERE id = ? AND updated_at = ? AND archived_at IS NULL AND published = 0 AND NOT ${BUSY}`)
        .bind(ts, closedAs(l.operation, b.state), ts, BY, id, l.updated_at),
      recordAfter(env, id, url, b.state, ts, false)]);
    if (res.meta.changes) { result.archived = true; await afterSave(recomputeForListing, env, id, 'system'); } else await record();
  } else await record(); // a person has touched it, or it was never Hermes's: only the check
  return json(result);
}

// ---- category -------------------------------------------------------------------------------------------------------------------
async function category({ request, env, params: [id] }) {
  const b = await readJson(request), phrase = typeof b?.phrase === 'string' ? b.phrase.trim() : '';
  if (!['qualified', 'registered'].includes(b?.category) || !phrase || phrase.length > 300) fail(400, 'Send category (qualified or registered), a phrase of 1 to 300 characters and url');
  const l = await handedOut(env, id), url = await pageUrl(env, l, b.url), key = `bus28:category:${id}`;
  // One proposal per listing: one already made (open, or dismissed with Done) is not made again, and a category stands.
  if (l.housing_category != null || await env.DB.prepare('SELECT 1 FROM notifications WHERE task_key = ?').bind(key).first())
    fail(409, 'This listing already has a category or a proposal');
  const ts = now(), title = `Housing category proposed for ${id}: ${b.category === 'qualified' ? 'Qualified' : 'Registered'}`;
  const reason = `Hermes read "${phrase}" on ${normaliseUrl(url).host}. If it is right, set the housing category in the listing and this task closes by itself. `
    + 'Done without setting it dismisses the proposal. Hermes never sets the category.';
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) VALUES (?, ?, 'listing', ?,
        'listing.housing_category_proposed', json_object('version', 1, 'fields', json('[]'), 'category', ?, 'phrase', ?, 'url', ?))`)
        .bind(ts, BY, id, b.category, phrase, url),
      env.DB.prepare(`INSERT INTO notifications (event_id, category, title, task_reason, action_required, created_at, task_key)
        VALUES (last_insert_rowid(), 'task', ?, ?, 1, ?, ?)`).bind(title, reason, ts, key)]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message))) fail(409, 'This listing already has a category or a proposal');
    throw e;
  }
  return json({ ok: true }, 201);
}

// ---- photos ---------------------------------------------------------------------------------------------------------------------
const hex = buffer => [...new Uint8Array(buffer)].map(x => x.toString(16).padStart(2, '0')).join('');
// The rights of a web version nobody has cleared: private reference only, like every external photo.
const RIGHTS = 'agency_web_version_to_confirm';

async function photos({ request, env, params: [id] }) {
  let form;
  try { form = await request.formData(); } catch { fail(400, 'Invalid form'); }
  const file = form.get('file'), thumb = form.get('thumb'), source = form.get('source_url');
  if (!(file instanceof File) || !(thumb instanceof File)) fail(400, 'Photo missing');
  const from = typeof source === 'string' && source.length <= 2048 ? normaliseUrl(source) : null;
  if (!from) fail(400, 'Send source_url, the http(s) address of the photo');
  await handedOut(env, id);
  if (file.size > MAX_BYTES || thumb.size > MAX_BYTES) fail(413, 'The photo is larger than 10 MB');
  const [buf, tbuf] = await Promise.all([file.arrayBuffer(), thumb.arrayBuffer()]);
  const image = inspectUploadImage(buf), thumbnail = inspectUploadImage(tbuf, { thumbnail: true });
  const sha = hex(await crypto.subtle.digest('SHA-256', buf)), key = `external/bus28/${id}/${sha}.${image.extension}`;
  const tkey = `thumbs/external/bus28/${id}/${sha}.${thumbnail.extension}`;
  // The same photo again is the same file: answered with the row it already has.
  const same = await env.DB.prepare('SELECT id FROM media WHERE listing_id = ? AND r2_key = ?').bind(id, key).first();
  if (same) return json({ media_id: same.id, duplicate: true });
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM media WHERE listing_id = ? AND created_by = ?').bind(id, BY).first();
  if (n >= PHOTOS_MAX) fail(409, `At most ${PHOTOS_MAX} photos for a listing`);
  const mid = 'U' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  await env.MEDIA.put(key, buf, { httpMetadata: { contentType: image.contentType } });
  await env.MEDIA.put(tkey, tbuf, { httpMetadata: { contentType: thumbnail.contentType } });
  try {
    await env.DB.prepare(`INSERT INTO media (id, listing_id, r2_key, thumb_key, origin, kind, public, position, content_type, width, height,
        bytes, source_url, provider, rights_status, created_at, created_by) VALUES (?, ?, ?, ?, 'external', 'photo', 0,
        (SELECT COALESCE(MAX(position), -1) + 1 FROM media WHERE listing_id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(mid, id, key, tkey, id, image.contentType, image.width, image.height, file.size, source.trim(), from.host, RIGHTS, now(), BY).run();
  } catch (e) {
    await env.MEDIA.delete([key, tkey]); // no orphan files when the row cannot be written
    throw e;
  }
  return json({ media_id: mid, duplicate: false }, 201);
}

// ---- pause ----------------------------------------------------------------------------------------------------------------------
// One open task while paused; a person's Done on it is the only way back. Its key repeats nothing (task_key is unique), so
// a later pause opens a new task. The event belongs to the collection 'hermes-hampton' (routes/notification-query.js).
async function pause({ request, env }) {
  const reason = (await readJson(request))?.reason;
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 200) fail(400, 'Send reason, up to 200 characters');
  if (await paused(env)) return json({ paused: true });
  const ts = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) VALUES (?, ?, 'collection', 'hermes-hampton',
      'hermes_hampton.paused', json_object('reason', ?))`).bind(ts, BY, reason.trim()),
    env.DB.prepare(`INSERT INTO notifications (event_id, category, title, task_reason, action_required, created_at, task_key)
      SELECT e.id, 'task', ?, ?, 1, e.at, 'bus28:pause:' || e.id FROM events e WHERE e.id = last_insert_rowid()`)
      .bind(`Hampton Hermes paused: ${reason.trim()}`, 'Hermes stopped asking for work and cannot start again by itself. Press Done on this task to let it work again.')]);
  return json({ paused: true }, 201);
}

export const hamptonDoor = [
  ['GET', /^\/hampton\/next$/, next],
  ['POST', new RegExp(`^/hampton/listings/(${ID})/check$`), check],
  ['POST', new RegExp(`^/hampton/listings/(${ID})/category$`), category],
  ['POST', new RegExp(`^/hampton/listings/(${ID})/photos$`), photos],
  ['POST', /^\/hampton\/pause$/, pause],
];
