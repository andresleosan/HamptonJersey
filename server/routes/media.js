import { json, fail, readJson, now } from "../http.js";
import { loadListing } from "./listings.js";
import { listingBatch, listingClock } from "../listing-events.js";
import { inspectUploadImage } from "../upload-image.js";
import { webKey } from "../visibility.js";

const KINDS = ["photo", "floorplan", "aerial", "document"];
const MAX_BYTES = 10 * 1024 * 1024, WEB_SIDE = 1600;
const ordered = env => id => env.DB.prepare("SELECT * FROM media WHERE listing_id = ? ORDER BY position, id").bind(id).all();
const MEDIA_SNAPSHOT = ['listing_id', 'origin', 'kind', 'position', 'public', 'label', 'r2_key', 'thumb_key',
  'rights_status', 'created_at', 'content_type'];
const snapshotWhere = `id = ? AND ${MEDIA_SNAPSHOT.map(field => `${field} IS ?`).join(' AND ')}`;
const snapshotArgs = row => [row.id, ...MEDIA_SNAPSHOT.map(field => row[field])];
// Like updateListingEvent: a failed assertion aborts this entire D1 batch.
const assertChanged = env => env.DB.prepare(
  'INSERT INTO listing_event_context(listing_id) SELECT NULL WHERE changes()=0');

async function save({ request, env, admin, params: [id] }) {
  await loadListing(env, id);
  const { items, cover_media_id = null, updated_at } = (await readJson(request)) ?? {};
  if (!Array.isArray(items)) fail(400, "Invalid format");
  if (typeof updated_at !== "string") fail(400, "Missing updated_at: reload the listing");
  const { results } = await env.DB.prepare(`SELECT id, ${MEDIA_SNAPSHOT.join(', ')} FROM media WHERE listing_id = ?`).bind(id).all();
  const mine = new Map(results.map(m => [m.id, m]));
  const seen = new Set();
  const stmts = items.flatMap(it => {
    const m = mine.get(it?.id);
    if (!m) fail(400, "One of the photos doesn't belong to this listing");
    if (seen.has(m.id)) fail(400, "A photo appears more than once");
    seen.add(m.id);
    if (!KINDS.includes(it.kind)) fail(400, "Invalid file type");
    if (!Number.isInteger(it.position) || it.position < 0) fail(400, "Invalid order");
    if (typeof it.public !== "boolean") fail(400, "Invalid visibility");
    if (m.origin === "external" && it.public) fail(400, "External photos are reference only and can't be made public");
    const label = typeof it.label === "string" && it.label.trim() ? it.label.trim().slice(0, 200) : null;
    return [env.DB.prepare(`UPDATE media SET position = ?, public = ?, kind = ?, label = ? WHERE ${snapshotWhere}`)
      .bind(it.position, it.public ? 1 : 0, it.kind, label, ...snapshotArgs(m)), assertChanged(env)];
  });
  const coverChecks = [];
  if (cover_media_id !== null) {
    const c = mine.get(cover_media_id);
    if (!c || c.origin === "external") fail(400, "The cover must be one of this listing's own photos");
    // The cover need not be included in items. Revalidate it inside the same
    // transaction before writing media, including its ownership and identity.
    coverChecks.push(env.DB.prepare(`INSERT INTO listing_event_context(listing_id)
      SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM media WHERE ${snapshotWhere})`).bind(...snapshotArgs(c)));
  }
  // Cover, editor revision, event and media metadata commit or roll back together.
  try {
    await listingBatch(env, id, { actor: admin, source: 'media', action: 'cover_changed' }, [env.DB.prepare(
      `UPDATE listings SET cover_media_id = ?, updated_at = ${listingClock}, updated_by = ? WHERE id = ? AND updated_at = ?`)
      .bind(cover_media_id, now(), admin, id, updated_at), assertChanged(env), ...coverChecks, ...stmts]);
  } catch (error) {
    if (!/NOT NULL constraint failed: listing_event_context/.test(String(error?.message))) throw error;
    await loadListing(env, id); // Preserve 404 when the listing was deleted in the race.
    fail(409, "Someone else changed this listing or its photos. Reload to see them (your changes were not saved).");
  }
  return json({ media: (await ordered(env)(id)).results, listing: await loadListing(env, id) });
}

async function upload({ request, env, admin, params: [id] }) {
  await loadListing(env, id);
  let form;
  try { form = await request.formData(); } catch { fail(400, "Invalid form"); }
  // web: the website's light copy. Optional: a light photo has none, nor does an upload from a panel left open since before it.
  const file = form.get("file"), thumb = form.get("thumb"), web = form.get("web") instanceof File ? form.get("web") : null;
  if (!(file instanceof File) || !(thumb instanceof File)) fail(400, "Photo missing");
  if ([file, thumb, web].some(part => part?.size > MAX_BYTES)) fail(413, "The photo is larger than 10 MB");
  const [buf, tbuf, wbuf] = await Promise.all([file.arrayBuffer(), thumb.arrayBuffer(), web?.arrayBuffer()]);
  // Validate every complete container before storing any file. Client-provided
  // dimensions and MIME types cannot establish an image's format or dimensions.
  const image = inspectUploadImage(buf), thumbnail = inspectUploadImage(tbuf, { thumbnail: true });
  const light = web && inspectUploadImage(wbuf);
  if (light && Math.max(light.width, light.height) > WEB_SIDE) fail(400, `The web version must be at most ${WEB_SIDE} pixels per side.`);
  for (const [part, verified] of [[file, image], [thumb, thumbnail], ...(web ? [[web, light]] : [])]) {
    if (part.type && part.type !== 'application/octet-stream' && part.type !== verified.contentType)
      fail(400, "The photo's declared type does not match its contents");
  }
  const kind = ["photo", "floorplan", "aerial"].includes(form.get("kind")) ? form.get("kind") : "photo";
  const mid = "U" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  const key = `uploads/${mid}.${image.extension}`, tkey = `thumbs/uploads/${mid}.${thumbnail.extension}`;
  await env.MEDIA.put(key, buf, { httpMetadata: { contentType: image.contentType } });
  await env.MEDIA.put(tkey, tbuf, { httpMetadata: { contentType: thumbnail.contentType } });
  if (web) await env.MEDIA.put(webKey(key), wbuf, { httpMetadata: { contentType: light.contentType } });
  const pos = (await env.DB.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM media WHERE listing_id = ?").bind(id).first()).p;
  const label = String(form.get("label") || "").trim().slice(0, 200) || null;
  try {
    await env.DB.prepare(`INSERT INTO media (id, listing_id, r2_key, thumb_key, origin, kind, label, public, position,
        content_type, width, height, bytes, rights_status, created_at, created_by)
      VALUES (?, ?, ?, ?, 'upload', ?, ?, 1, ?, ?, ?, ?, ?, 'uploaded_by_team', ?, ?)`)
      .bind(mid, id, key, tkey, kind, label, pos, image.contentType, image.width, image.height, file.size, now(), admin).run();
  } catch (e) {
    await env.MEDIA.delete([key, tkey, webKey(key)]); // no orphan files when the row can't be written
    throw e;
  }
  return json({ media: await env.DB.prepare("SELECT * FROM media WHERE id = ?").bind(mid).first() }, 201);
}

// ADM-14: a listing drafted from another one has rows on the same files, so a file goes only once no row uses it, and
// its web version with it (for a thumbnail, or a photo without one, there is nothing to delete).
export async function unusedFiles(env, keys) {
  if (!keys.length) return [];
  const { results } = await env.DB.prepare(`SELECT value AS k FROM json_each(?) WHERE value NOT IN
    (SELECT r2_key FROM media WHERE r2_key IS NOT NULL UNION SELECT thumb_key FROM media WHERE thumb_key IS NOT NULL)`)
    .bind(JSON.stringify(keys)).all();
  return results.flatMap(r => [r.k, webKey(r.k)]);
}

async function remove({ env, admin, params: [mid] }) {
  const m = await env.DB.prepare("SELECT * FROM media WHERE id = ?").bind(mid).first();
  if (!m) fail(404, "Photo not found");
  if (m.origin !== "upload") fail(400, "Only photos uploaded from the panel can be deleted");
  await listingBatch(env, m.listing_id, { actor: admin, source: 'media', action: 'cover_changed' }, [
    env.DB.prepare("UPDATE listings SET cover_media_id = NULL WHERE cover_media_id = ?").bind(mid),
    env.DB.prepare("DELETE FROM media WHERE id = ?").bind(mid),
  ]);
  const files = await unusedFiles(env, [m.r2_key, m.thumb_key].filter(Boolean));
  if (files.length) await env.MEDIA.delete(files);
  return json({ ok: true });
}

export default [
  ["PUT", /^\/admin\/listings\/(HE-[A-Z]\d{3,})\/media$/, save, true],
  ["POST", /^\/admin\/listings\/(HE-[A-Z]\d{3,})\/media$/, upload, true],
  ["DELETE", /^\/admin\/media\/([A-Za-z0-9]+)$/, remove, true],
];
