// BUS-28 (plan of 10-dic-2026, decisions of Luis of 9-dic): the door of the dedicated Hampton Hermes (/hermes/hampton/...), with
// its own key, opened by routes/hermes.js only while BUS28_ARCHIVE_REFRESH_READY is "1". Hermes asks which archived listings to
// read, reports what each page says, proposes a housing category, brings the web photos the listing lacks, and can pause. It
// never publishes, accepts or rejects a match, sends, deletes, resumes or writes a housing category, and it never receives
// anything of an applicant: the cross with the searches is the app's (server/archive-refresh.js).
import { photoPairSql } from '../stored-photo.js';
import { json, fail, readJson, now } from '../http.js';
import { listingBatch, listingClock } from '../listing-events.js';
import { afterSave, recomputeForListing } from '../match-store.js';
import { housingCategoryFromText } from '../housing-category-text.js';
import { inspectUploadImage } from '../upload-image.js';
import { activeSql } from '../applicants.js';
import { allowedChannels, listingUrls, normaliseUrl, urlAllowed } from '../archive-refresh.js';

const BY = 'hermes:hampton';
const ID = 'HE-[A-Z]\\d{3,}';
const STATES = ['listed', 'let', 'sold', 'withdrawn', 'gone', 'unreadable'];
const REACTIVABLE = "('for_sale', 'to_let')"; // what an archived listing was when it was queued; any other availability is a person's
const ITEMS = 20, RECHECK_MS = 20 * 3600e3, PHOTOS_MAX = 30, MAX_BYTES = 10 * 1024 * 1024, PAGE = 50, PAGES = 10;
const FORM_MAX = 2 * MAX_BYTES + 1024 * 1024; // two images and their form fields: a larger request is refused unread
// V16 as the panel's archive keeps it: an open offer or a sale in progress keeps a listing out of the archive.
const BUSY = `(EXISTS (SELECT 1 FROM offers WHERE listing_id = listings.id AND status IN ('pending', 'countered'))
  OR EXISTS (SELECT 1 FROM sales WHERE listing_id = listings.id AND status = 'in_progress'))`;

const paused = async env => !!(await env.DB.prepare(`SELECT 1 FROM notifications WHERE task_key GLOB 'bus28:pause:*'
  AND resolved_at IS NULL LIMIT 1`).first());

// ---- next: the listings to read ------------------------------------------------------------------------------------------
const bareSql = x => `CASE WHEN lower(${x}) LIKE 'www.%' THEN substr(lower(${x}), 5) ELSE lower(${x}) END`;
// ?1: 20 hours ago, ?2: now. The reviewed channels' hosts (as the market sweep reads them); the path is checked in JS.
const REVIEWED_HOSTS = `SELECT ${bareSql('h.value')} FROM market_sources s, json_each(s.allowed_hosts) h WHERE s.access_status = 'allowed'
  AND s.method = 'http' AND s.reviewed_at <= ?2 AND s.review_due_at > ?2`;
const NEXT = `l.id AS listing_id, l.title, l.location, l.road_name, l.parish, l.operation,
  NOT EXISTS (SELECT 1 FROM media m WHERE m.listing_id = l.id AND ${photoPairSql('m')}) AS photos_missing`;
const GROUPS = [
  // 1. Queued for a search that is still active, archived as it was queued, and never checked or reactivated, oldest queue first;
  // a page that could not be read comes back after 20 hours. The URL and host were kept when it was queued.
  ['check', `SELECT ${NEXT}, q.url FROM listings l JOIN (SELECT q.listing_id, MIN(q.queued_at) AS first, MIN(q.url) AS url
      FROM bus28_queue q JOIN applicants a ON a.id = q.applicant_id WHERE ${activeSql('a')} AND q.host IN (${REVIEWED_HOSTS})
      GROUP BY q.listing_id) q ON q.listing_id = l.id LEFT JOIN bus28_checks c ON c.listing_id = l.id
    WHERE l.archived_at IS NOT NULL AND l.availability IN ${REACTIVABLE} AND (c.listing_id IS NULL
      OR (c.state = 'unreadable' AND c.reactivated_at IS NULL AND c.checked_at <= ?1)) ORDER BY q.first, l.id`],
  // 2. Reactivated by Hermes, still active and untouched since (unpublished, not edited: only then can a check archive it
  // again), last checked more than 20 hours ago (an unreadable one waits the same).
  ['recheck', `SELECT ${NEXT}, c.url FROM bus28_checks c JOIN listings l ON l.id = c.listing_id
    WHERE c.reactivated_at IS NOT NULL AND l.archived_at IS NULL AND l.published = 0 AND l.updated_at = c.reactivated_at
      AND c.checked_at <= ?1 AND ?2 IS NOT NULL ORDER BY c.checked_at, l.id`],
  // 3. Reactivated and still without a photo, handed out for it once every 20 hours.
  ['photos', `SELECT ${NEXT}, c.url FROM bus28_checks c JOIN listings l ON l.id = c.listing_id
    WHERE c.reactivated_at IS NOT NULL AND l.archived_at IS NULL AND c.checked_at > ?1 AND ?2 IS NOT NULL
      AND (c.photos_served_at IS NULL OR c.photos_served_at <= ?1)
      AND NOT EXISTS (SELECT 1 FROM media m WHERE m.listing_id = l.id AND ${photoPairSql('m')}) ORDER BY c.checked_at, l.id`],
];

async function next({ env }) {
  if (await paused(env)) return json({ paused: true, items: [] });
  const ts = now(), cutoff = new Date(Date.now() - RECHECK_MS).toISOString(), channels = await allowedChannels(env, ts), items = [];
  for (const [due, sql] of GROUPS) {
    // Pages of candidates until the group is read out: one whose page is no longer on a reviewed channel is left out.
    for (let page = 0; page < PAGES && items.length < ITEMS; page++) {
      const { results } = await env.DB.prepare(`${sql} LIMIT ${PAGE} OFFSET ${page * PAGE}`).bind(cutoff, ts).all();
      for (const r of results) if (items.length < ITEMS && urlAllowed(r.url, channels)) items.push({ ...r, photos_missing: !!r.photos_missing, due });
      if (results.length < PAGE) break;
    }
  }
  // Probe only items being handed out. Never scan R2 for the archive, or treat a storage outage as absence.
  const candidates = items.filter(i => !i.photos_missing);
  if (candidates.length) {
    const { results } = await env.DB.prepare(`SELECT m.listing_id, m.r2_key, m.thumb_key FROM media m
      WHERE m.listing_id IN (SELECT value FROM json_each(?)) AND ${photoPairSql('m')} ORDER BY m.position,m.id`)
      .bind(JSON.stringify(candidates.map(i => i.listing_id))).all();
    for (const item of candidates) {
      item.photos_missing = true;
      for (const row of results) {
        if (row.listing_id !== item.listing_id) continue;
        if ((await env.MEDIA.head(row.r2_key))?.size && (await env.MEDIA.head(row.thumb_key))?.size) {
          item.photos_missing = false;
          break;
        }
      }
    }
  }
  const served = items.filter(i => i.due === 'photos').map(i => i.listing_id);
  if (served.length) await env.DB.prepare('UPDATE bus28_checks SET photos_served_at = ? WHERE listing_id IN (SELECT value FROM json_each(?))')
    .bind(ts, JSON.stringify(served)).run();
  return json({ paused: false, items });
}

// ---- what a handed-out listing is --------------------------------------------------------------------------------------------
// Only what next could hand out: a listing queued by a search still active, or one Hermes reactivated that is still active.
// Hermes never reaches any other. The same answer for a listing that does not exist, so the door confirms nothing. A closed
// verdict is terminal: a queued listing whose page was found let, sold, withdrawn or gone is no longer Hermes's to read.
async function handedOut(env, id) {
  const l = await env.DB.prepare(`SELECT l.id, l.title, l.summary, l.description, l.operation, l.availability, l.archived_at, l.published,
      l.updated_at, l.housing_category, c.reactivated_at, ((c.reactivated_at IS NOT NULL AND l.archived_at IS NULL) OR (
        COALESCE(c.state, '') NOT IN ('let', 'sold', 'withdrawn', 'gone') AND EXISTS (
        SELECT 1 FROM bus28_queue q JOIN applicants a ON a.id = q.applicant_id WHERE q.listing_id = l.id AND ${activeSql('a')}))) AS handed
      FROM listings l LEFT JOIN bus28_checks c ON c.listing_id = l.id WHERE l.id = ?`).bind(id).first();
  return l?.handed ? l : fail(404, 'Not found');
}
// The page URLs a listing is known by: the one its text gives now, and those the door handed out (the queue's and the last
// check's). A person's later correction of the "Original listing" line must not strand an item the door already handed out.
async function pages(env, l) {
  const own = (await listingUrls(env, [l])).get(l.id);
  const { results } = await env.DB.prepare(`SELECT url FROM bus28_queue WHERE listing_id = ? UNION SELECT url FROM bus28_checks
    WHERE listing_id = ?`).bind(l.id, l.id).all();
  return [...new Set([own, ...results.map(r => r.url)].filter(Boolean))];
}
// One of them must still be on a reviewed channel, or the listing is no longer Hermes's to touch.
async function ownPage(env, l) {
  const channels = await allowedChannels(env);
  return (await pages(env, l)).find(u => urlAllowed(u, channels)) ?? fail(404, 'Not found');
}
// ... and the one Hermes sends must be one of them that is.
async function pageUrl(env, l, sent) {
  const channels = await allowedChannels(env), known = (await pages(env, l)).filter(u => urlAllowed(u, channels));
  if (!known.length) fail(404, 'Not found');
  const hit = typeof sent === 'string' && sent.length <= 2048 ? normaliseUrl(sent) : null;
  const own = hit && known.find(u => normaliseUrl(u).key === hit.key);
  return own ?? fail(400, 'url is not this listing\'s page');
}

// ---- check ----------------------------------------------------------------------------------------------------------------------
const RECORD = `INSERT INTO bus28_checks (listing_id, url, state, checked_at) VALUES (?, ?, ?, ?) ON CONFLICT (listing_id)
  DO UPDATE SET url = excluded.url, state = excluded.state, checked_at = excluded.checked_at`;
// Same upsert inside a listing's batch, only when the listing write before it changed a row; reactivated: its own updated_at now.
const recordAfter = (env, id, url, state, ts, reactivated) => env.DB.prepare(`INSERT INTO bus28_checks (listing_id, url, state, checked_at,
    reactivated_at) SELECT ?, ?, ?, ?, ${reactivated ? 'updated_at' : 'NULL'} FROM listings WHERE id = ? AND changes() > 0
  ON CONFLICT (listing_id) DO UPDATE SET url = excluded.url, state = excluded.state, checked_at = excluded.checked_at,
    reactivated_at = excluded.reactivated_at`).bind(id, url, state, ts, id);
// What a Hermes-reactivated listing becomes when its page says it is gone: a rental let, a sale sold; anything else, or a mismatch, withdrawn.
const closedAs = (operation, state) => (operation === 'rent' && state === 'let' ? 'let' : operation === 'sale' && state === 'sold' ? 'sold' : 'withdrawn');

async function check({ request, env, params: [id] }) {
  if (await paused(env)) fail(409, 'Paused');
  const b = await readJson(request);
  if (!b || typeof b !== 'object' || !STATES.includes(b.state)) fail(400, `Send url and a state: ${STATES.join(', ')}`);
  const l = await handedOut(env, id), url = await pageUrl(env, l, b.url), ts = now();
  const result = { state: b.state, reactivated: false, archived: false, housing_category: null };
  const record = () => env.DB.prepare(RECORD).bind(id, url, b.state, ts).run();
  const stale = () => fail(409, 'The listing changed meanwhile. Check it again.');

  // Reactivated only once, and only as it was queued: archived, for sale or to let. Whatever else it is now (a closed
  // availability, a person's archive after Hermes's reactivation) is a person's decision, and a page only records.
  if (b.state === 'listed' && l.archived_at && ['for_sale', 'to_let'].includes(l.availability) && !l.reactivated_at) {
    // The page still lists it: active again (never published). One UPDATE and one revision, so the listing's updated_at is
    // the moment recorded as Hermes's, and a later edit by a person shows as another. The fixed rule may fill the category,
    // unless Hermes's own proposal for it is open: then a person decides.
    const proposed = l.housing_category == null && await env.DB.prepare(`SELECT 1 FROM notifications WHERE task_key = ?
      AND resolved_at IS NULL`).bind(`bus28:category:${id}`).first();
    const hit = l.housing_category == null && !proposed ? housingCategoryFromText([l.title, l.summary, l.description].filter(Boolean).join('\n')) : null;
    const [res] = await listingBatch(env, id, { actor: BY, source: 'recalculate', action: 'restored' }, [
      env.DB.prepare(`UPDATE listings SET archived_at = NULL, matchable = 1, published = 0${hit ? ', housing_category = ?' : ''},
        updated_at = ${listingClock}, updated_by = ? WHERE id = ? AND updated_at = ? AND archived_at IS NOT NULL
        AND availability IN ${REACTIVABLE}`).bind(...(hit ? [hit.category] : []), ts, BY, id, l.updated_at),
      recordAfter(env, id, url, b.state, ts, true),
      ...(hit ? [env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) SELECT ?, ?, 'listing', ?,
        'listing.housing_category_rule', json_object('version', 1, 'fields', json('[]'), 'category', ?, 'phrase', ?, 'url', ?)
        WHERE changes() > 0`).bind(ts, BY, id, hit.category, hit.phrase, url)] : []),
    ]);
    if (!res.meta.changes) stale();
    Object.assign(result, { reactivated: true, housing_category: hit?.category ?? null });
    await afterSave(recomputeForListing, env, id, 'system');
  } else if (['listed', 'unreadable'].includes(b.state) || l.archived_at) {
    await record(); // still listed, or a page that could not be read, or a listing Hermes never reactivated: only the check
  } else if (l.reactivated_at && l.reactivated_at === l.updated_at && l.published === 0) {
    // Active, reactivated by Hermes and untouched since: back to the archive. updated_at alone does not show every touch (Still
    // available writes confirmed_at, the star its rank, and neither moves it), so the write also needs no confirmation after
    // the reactivation and no listing event of a person after it. The offer and sale guard is the panel's.
    const [res] = await listingBatch(env, id, { actor: BY, source: 'recalculate', action: 'archived' }, [
      env.DB.prepare(`UPDATE listings SET archived_at = ?, matchable = 0, published = 0, availability = ?, updated_at = ${listingClock},
        updated_by = ? WHERE id = ? AND updated_at = ? AND archived_at IS NULL AND published = 0 AND NOT ${BUSY}
        AND (confirmed_at IS NULL OR confirmed_at < ?) AND NOT EXISTS (SELECT 1 FROM events e WHERE e.entity_type = 'listing'
          AND e.entity_id = listings.id AND e.at > ? AND e.actor NOT IN ('system', 'hermes:hampton'))`)
        .bind(ts, closedAs(l.operation, b.state), ts, BY, id, l.updated_at, l.reactivated_at, l.reactivated_at),
      recordAfter(env, id, url, b.state, ts, false)]);
    if (res.meta.changes) { result.archived = true; await afterSave(recomputeForListing, env, id, 'system'); } else await record();
  } else await record(); // a person has touched it: only the check
  return json(result);
}

// ---- category -------------------------------------------------------------------------------------------------------------------
async function category({ request, env, params: [id] }) {
  if (await paused(env)) fail(409, 'Paused');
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
  if (await paused(env)) fail(409, 'Paused');
  if (Number(request.headers.get('content-length')) > FORM_MAX) fail(413, 'The photo is larger than 10 MB'); // before reading the form
  let form;
  try { form = await request.formData(); } catch { fail(400, 'Invalid form'); }
  const file = form.get('file'), thumb = form.get('thumb'), source = form.get('source_url');
  if (!(file instanceof File) || !(thumb instanceof File)) fail(400, 'Photo missing');
  const from = typeof source === 'string' && source.length <= 2048 ? normaliseUrl(source) : null;
  if (!from) fail(400, 'Send source_url, the http(s) address of the photo');
  await ownPage(env, await handedOut(env, id)); // handed out, and its page still on a reviewed channel
  if (file.size > MAX_BYTES || thumb.size > MAX_BYTES) fail(413, 'The photo is larger than 10 MB');
  const [buf, tbuf] = await Promise.all([file.arrayBuffer(), thumb.arrayBuffer()]);
  const image = inspectUploadImage(buf), thumbnail = inspectUploadImage(tbuf, { thumbnail: true });
  const sha = hex(await crypto.subtle.digest('SHA-256', buf)), key = `external/bus28/${id}/${sha}.${image.extension}`;
  const tkey = `thumbs/external/bus28/${id}/${sha}.${thumbnail.extension}`;
  const existing = () => env.DB.prepare('SELECT id, thumb_key, created_by FROM media WHERE listing_id = ? AND r2_key = ?').bind(id, key).first();
  // The same photo again is the same file: answered with the row it already has.
  const same = await existing();
  if (same) {
    // Repair only our own deterministic pair. A retry cannot replace another editor's file.
    const blank = !(same.thumb_key ?? '').trim();
    if (same.created_by !== BY || (!blank && same.thumb_key !== tkey)) fail(409, 'Review the existing media');
    for (const [k, body, type] of [[key, buf, image.contentType], [tkey, tbuf, thumbnail.contentType]]) {
      const head = await env.MEDIA.head(k);
      if (!head) await env.MEDIA.put(k, body, { httpMetadata: { contentType: type }, onlyIf: { etagDoesNotMatch: '*' } });
      const saved = head ?? await env.MEDIA.head(k);
      if (!saved?.size || (k === key && saved.size !== file.size)) fail(409, 'Check the stored image');
    }
    if (blank) {
      const repaired = await env.DB.prepare(`UPDATE media SET thumb_key = ? WHERE id = ? AND listing_id = ?
        AND r2_key = ? AND created_by = ? AND thumb_key IS ?`).bind(tkey, same.id, id, key, BY, same.thumb_key).run();
      if (!repaired.meta.changes && (await existing())?.thumb_key !== tkey) fail(409, 'Media changed');
    }
    return json({ media_id: same.id, duplicate: true });
  }
  const mid = 'U' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  await env.MEDIA.put(key, buf, { httpMetadata: { contentType: image.contentType } });
  await env.MEDIA.put(tkey, tbuf, { httpMetadata: { contentType: thumbnail.contentType } });
  // The duplicate test and the cap are part of the INSERT, so two uploads at once cannot make two rows or pass 30 together.
  let made;
  try {
    made = await env.DB.prepare(`INSERT INTO media (id, listing_id, r2_key, thumb_key, origin, kind, public, position, content_type, width, height,
        bytes, source_url, provider, rights_status, created_at, created_by) SELECT ?, ?, ?, ?, 'external', 'photo', 0,
        (SELECT COALESCE(MAX(position), -1) + 1 FROM media WHERE listing_id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM media WHERE listing_id = ? AND r2_key = ?)
        AND (SELECT COUNT(*) FROM media WHERE listing_id = ? AND created_by = ?) < ${PHOTOS_MAX}`)
      .bind(mid, id, key, tkey, id, image.contentType, image.width, image.height, file.size, source.trim(), from.host, RIGHTS, now(), BY,
        id, key, id, BY).run();
  } catch (e) {
    // D1 can have committed before a lost response. Never delete objects another retry may already reference.
    const committed = await existing();
    if (committed) return json({ media_id: committed.id, duplicate: true });
    throw e;
  }
  if (made.meta.changes) return json({ media_id: mid, duplicate: false }, 201);
  const twin = await existing(); // an upload of the same file got there first: its row stands, and so do the files
  if (twin) return json({ media_id: twin.id, duplicate: true });
  await env.MEDIA.delete([key, tkey]);
  fail(409, `At most ${PHOTOS_MAX} photos for a listing`);
}

// ---- pause ----------------------------------------------------------------------------------------------------------------------
// One open task while paused; a person's Done on it is the only way back. Its key repeats nothing (task_key is unique), so
// a later pause opens a new task. The event belongs to the collection 'hermes-hampton' (server/notification-query.js). Both
// inserts wait for there being no open pause task, so two pauses at once open one.
async function pause({ request, env }) {
  const reason = (await readJson(request))?.reason;
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 200) fail(400, 'Send reason, up to 200 characters');
  if (await paused(env)) return json({ paused: true });
  const ts = now(), open = "NOT EXISTS (SELECT 1 FROM notifications WHERE task_key GLOB 'bus28:pause:*' AND resolved_at IS NULL)";
  const [event] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO events (at, actor, entity_type, entity_id, type, data) SELECT ?, ?, 'collection', 'hermes-hampton',
      'hermes_hampton.paused', json_object('reason', ?) WHERE ${open}`).bind(ts, BY, reason.trim()),
    env.DB.prepare(`INSERT INTO notifications (event_id, category, title, task_reason, action_required, created_at, task_key)
      SELECT e.id, 'task', ?, ?, 1, e.at, 'bus28:pause:' || e.id FROM events e WHERE e.id = last_insert_rowid() AND changes() > 0`)
      .bind(`Hampton Hermes paused: ${reason.trim()}`, 'Hermes stopped asking for work and cannot start again by itself. Press Done on this task to let it work again.')]);
  return json({ paused: true }, event.meta.changes ? 201 : 200);
}

export const hamptonDoor = [
  ['GET', /^\/hampton\/next$/, next],
  ['POST', new RegExp(`^/hampton/listings/(${ID})/check$`), check],
  ['POST', new RegExp(`^/hampton/listings/(${ID})/category$`), category],
  ['POST', new RegExp(`^/hampton/listings/(${ID})/photos$`), photos],
  ['POST', /^\/hampton\/pause$/, pause],
];
