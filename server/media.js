import { hasMediaFile, usableMediaKey } from '../shared/stored-media.js';
import { isPublicMedia, publicMediaTypeAllowed, webKey } from "./visibility.js";
import { currentAdmin } from "./auth.js";
import { accessReady } from "./access.js";
import { rentalClosureEnabled, rentalClosureVisibleSql, noUnresolvedRentalClosureSql, closureOrOff } from './rental-closure.js';
import { PRIVATE_DOCS } from './listing-documents.js';

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "private, no-store" } });
const PREFIX_BYTES = 1024, PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
const OFFICE_CONTAINERS = [[0x50, 0x4b, 0x03, 0x04], [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]];

// Inspect a bounded prefix without losing bytes from the response. These signatures do not
// validate the whole file or cover every document, malformed file, polyglot or metadata form.
async function inspectPublicBody(body) {
  const source = body instanceof ReadableStream ? body : new Response(body).body;
  if (!source) return null;
  const reader = source.getReader(), chunks = [];
  let size = 0, done = false, emptyChunks = 0;
  try {
    while (size < PREFIX_BYTES && !done) {
      const part = await reader.read(); done = part.done;
      if (!done && part.value?.byteLength) { chunks.push(part.value); size += part.value.byteLength; emptyChunks = 0; }
      else if (!done && ++emptyChunks > 16) { await reader.cancel().catch(() => {}); return null; }
    }
  } catch { await reader.cancel().catch(() => {}); return null; }
  const prefix = new Uint8Array(Math.min(size, PREFIX_BYTES));
  for (let offset = 0, i = 0; i < chunks.length && offset < prefix.length; i++) {
    const part = chunks[i].subarray(0, prefix.length - offset);
    prefix.set(part, offset); offset += part.length;
  }
  let document = OFFICE_CONTAINERS.some(signature => signature.every((value, i) => prefix[i] === value));
  // Only a leading PDF header (optionally after BOM/whitespace) is a signal. Searching anywhere
  // in an image prefix would mistake ordinary image comments for a document.
  let start = prefix[0] === 0xef && prefix[1] === 0xbb && prefix[2] === 0xbf ? 3 : 0;
  while ([0x09, 0x0a, 0x0c, 0x0d, 0x20].includes(prefix[start])) start++;
  if (!document && PDF.every((value, j) => prefix[start + j] === value)) document = true;
  let index = 0;
  const replay = new ReadableStream({
    async pull(controller) {
      try {
        if (index < chunks.length) {
          const chunk = chunks[index]; chunks[index++] = null; // release the prefix as soon as it is delivered
          controller.enqueue(chunk); return;
        }
        if (done) { controller.close(); reader.releaseLock(); return; }
        const part = await reader.read(); done = part.done;
        if (done) { controller.close(); reader.releaseLock(); } else controller.enqueue(part.value);
      } catch (error) { chunks.length = 0; controller.error(error); }
    },
    cancel(reason) { chunks.length = 0; return reader.cancel(reason); },
  });
  return { body: replay, document };
}

const loadRow = (env, id) => env.DB.prepare(
  `SELECT m.*, l.published, l.archived_at${rentalClosureEnabled(env) ? `, (${rentalClosureVisibleSql('l')}) AS closure_visible,
     (${noUnresolvedRentalClosureSql('l')}) AS closure_free` : ''}
   FROM media m JOIN listings l ON l.id = m.listing_id WHERE m.id = ?`).bind(id).first();
const selectedKey = (row, thumb) => thumb && row.thumb_key ? row.thumb_key : row.r2_key;
const cancelBody = async body => { if (body instanceof ReadableStream && !body.locked) await body.cancel().catch(() => {}); };

// 404 (not 403) for anything the caller may not see, so private files can't be confirmed to exist.
export const serveMedia = (request, env, id) => closureOrOff(env, env => serveMediaOnce(request, env, id));
async function serveMediaOnce(request, env, id) {
  // PRE-06: with Access on, /media is public only; the panel reads files from /api/admin/media/:id/content.
  const currentStaff = () => accessReady(env) ? null : currentAdmin(request, env);
  const row = await loadRow(env, id);
  // PUB-11: private listing documents are never served here, not even to staff.
  if (!row?.r2_key || [row.r2_key, row.thumb_key].some(key => key?.startsWith(PRIVATE_DOCS))) return notFound();
  let pub = isPublicMedia(row, row) && (!rentalClosureEnabled(env) || row.closure_visible === 1);
  if (!pub && !(await currentStaff())) return notFound();
  const asked = new URL(request.url).searchParams, thumb = asked.has("thumb"), key = selectedKey(row, thumb);
  // ?web: the light copy when there is one, else the original. The same checks, before and after, for either.
  const obj = (!thumb && asked.has("web") ? await env.MEDIA.get(webKey(row.r2_key)) : null) ?? await env.MEDIA.get(key);
  if (!obj) return notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  const objectType = headers.get("content-type");
  if (!objectType && row.content_type) headers.set("content-type", row.content_type);
  if (pub && !publicMediaTypeAllowed(headers.get('content-type'))) {
    if (!(await currentStaff())) {
      await cancelBody(obj.body);
      return notFound();
    }
    pub = false;
  }
  let body = obj.body;
  if (pub) {
    const inspected = await inspectPublicBody(body);
    if (!inspected) return notFound();
    body = inspected.body;
    if (inspected.document) {
      if (!(await currentStaff())) { await body.cancel().catch(() => {}); return notFound(); }
      pub = false;
    }
  }
  // The row and authorization may have changed while the object or its prefix was read.
  // Never return bytes for a different resource or a removed row; downgrade a no-longer-public
  // resource to private only after rechecking the staff session.
  let latest;
  try { latest = await loadRow(env, id); }
  catch (error) { await cancelBody(body); throw error; }
  if (!latest?.r2_key || latest.listing_id !== row.listing_id || latest.created_at !== row.created_at ||
      latest.r2_key !== row.r2_key || latest.thumb_key !== row.thumb_key || selectedKey(latest, thumb) !== key) {
    await cancelBody(body); return notFound();
  }
  pub = pub && isPublicMedia(latest, latest) && (!rentalClosureEnabled(env) || latest.closure_visible === 1);
  if (!pub && !(await currentStaff())) { await cancelBody(body); return notFound(); }
  if (!objectType) {
    if (latest.content_type) headers.set("content-type", latest.content_type);
    else headers.delete("content-type");
  }
  headers.set("etag", obj.httpEtag);
  headers.set("x-content-type-options", "nosniff");
  // PUB-16: only a listing with a closure window is not cached. A copy from before the window expires before its deadline.
  headers.set("cache-control", pub ? (rentalClosureEnabled(env) && latest.closure_free !== 1 ? "no-store" : "public, max-age=86400")
    : "private, no-store");
  return new Response(body, { headers });
}

// PRE-06: the panel's way to a file (photos, plans, PDFs), behind Staff and, when on, Access. A plain image stays in
// that browser's own cache for an hour, so the panel's thumbnails are not downloaded on every list; anything else
// downloads instead of opening and is never cached. Private listing documents keep their own route (PUB-11).
const INLINE = /^image\/(?:jpeg|png|webp|gif|avif)$/;
export const STAFF_IMAGE_CACHE = "private, max-age=3600";
export async function serveStaffMedia(request, env, id) {
  const row = await env.DB.prepare("SELECT r2_key, thumb_key, content_type, kind, origin FROM media WHERE id = ?").bind(id).first();
  if (!hasMediaFile(row)) return notFound();
  const query = new URL(request.url).searchParams;
  const thumb = query.has("thumb") && usableMediaKey(row.thumb_key);
  const preview = !query.has("thumb") && query.has("web") && row.kind === "photo";
  // An archived external thumbnail can outlive its source. Never show it as a restored photo.
  if ((thumb || preview) && row.kind === "photo" && row.origin === "external" &&
      !(await env.MEDIA.head(row.r2_key))?.size) return notFound();
  const preferred = thumb ? row.thumb_key : preview ? webKey(row.r2_key) : null;
  let obj = preferred ? await env.MEDIA.get(preferred) : null;
  if (!obj || obj.size === 0) {
    if (obj) await cancelBody(obj.body);
    obj = await env.MEDIA.get(row.r2_key);
  }
  if (!obj || obj.size === 0) return notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  if (!headers.get("content-type") && row.content_type) headers.set("content-type", row.content_type);
  const image = INLINE.test((headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase());
  if (!image) headers.set("content-disposition", "attachment");
  headers.set("etag", obj.httpEtag);
  headers.set("x-content-type-options", "nosniff");
  headers.set("cache-control", image ? STAFF_IMAGE_CACHE : "private, no-store");
  if (request.method === "HEAD") { await cancelBody(obj.body); return new Response(null, { headers }); }
  return new Response(obj.body, { headers });
}

// Registered by server/api.js, not routes/media.js: hampton-jobs reaches routes/media.js and must not bundle auth.js.
const STAFF_MEDIA = /^\/admin\/media\/([A-Za-z0-9]+)\/content$/;
const staffMedia = ({ request, env, params: [id] }) => serveStaffMedia(request, env, id);
export const staffMediaRoutes = [["GET", STAFF_MEDIA, staffMedia, true], ["HEAD", STAFF_MEDIA, staffMedia, true]];
