import { api } from "./api.js";
import { analysePhoto, PHOTO_QUALITY_VERSION } from "./photo-quality.js";

// Downscale in the browser before upload: the server stores what it gets (max 10 MB) and never re-encodes.
// 6-nov-2026 (Luis): the photo shown in a listing's details keeps its full resolution. Only the browser's canvas limit
// (Safari: 16.7 million pixels) and the server's 10 MB per file can make it smaller, and then by as little as possible.
export const MAX_PIXELS = 16_000_000, MAX_FILE = 9.5 * 1024 * 1024;
export const fullScale = (w, h) => Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));

// Only for a freshly encoded sRGB canvas, never the original file. Chromium can
// add an ICC APP2 profile even after drawing onto a new canvas. Remove application
// metadata/comments before the scan without changing the compressed image data.
async function prepareCanvasJpeg(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const invalid = () => { throw new Error("couldn't prepare the image (use JPG, PNG or WebP)"); };
  if (bytes[0] !== 255 || bytes[1] !== 216) invalid();
  const parts = [bytes.subarray(0, 2)];
  let offset = 2, removed = false;
  while (offset + 4 <= bytes.length) {
    const start = offset;
    if (bytes[offset++] !== 255) invalid();
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length) invalid();
    const length = bytes[offset] * 256 + bytes[offset + 1], end = offset + length;
    if (length < 2 || end > bytes.length) invalid();
    if (marker === 218) {
      parts.push(bytes.subarray(start));
      return removed ? new Blob(parts, { type: 'image/jpeg' }) : blob;
    }
    if (marker === 254 || (marker >= 225 && marker <= 239 && marker !== 238)) removed = true;
    else parts.push(bytes.subarray(start, end));
    offset = end;
  }
  invalid();
}

async function encode(bmp, s, quality) {
  let w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
  // Rounding both sides up can cross the agreed canvas limit even when the scale is exact.
  if (w * h > MAX_PIXELS) { w = Math.max(1, Math.floor(bmp.width * s)); h = Math.max(1, Math.floor(bmp.height * s)); }
  if (w * h > MAX_PIXELS) {
    if (w >= h) w = Math.floor(MAX_PIXELS / h); else h = Math.floor(MAX_PIXELS / w);
  }
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
  // JPEG has no transparency: without a white ground a transparent PNG (often a floor plan) comes out black.
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await prepareCanvasJpeg(await canvas.convertToBlob({ type: "image/jpeg", quality }));
  return { blob, width: canvas.width, height: canvas.height };
}

// max = longest side in px, or null for the full-resolution copy.
export async function resizeImage(file, max, quality = 0.85, inspect = null) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch { throw new Error("couldn't read the image (use JPG, PNG or WebP)"); }
  try {
    inspect?.(bmp);
    let s = max ? Math.min(1, max / Math.max(bmp.width, bmp.height)) : fullScale(bmp.width, bmp.height);
    let out = await encode(bmp, s, quality);
    while (!max && out.blob.size > MAX_FILE && s > 0.2) out = await encode(bmp, (s *= 0.85), quality);
    return out;
  } finally { bmp.close(); }
}

// The website's light copy (served at /media/<id>?web): at most 1600 px a side and about 400 KB. null when the photo is
// already that light: the website then serves the photo itself.
export const WEB_SIDE = 1600, WEB_BYTES = 400 * 1024;
export async function webVersion(file, full) {
  if (full.blob.size <= WEB_BYTES && Math.max(full.width, full.height) <= WEB_SIDE) return null;
  let out;
  for (const quality of [0.8, 0.7, 0.6, 0.5]) if ((out = await resizeImage(file, WEB_SIDE, quality)).blob.size <= WEB_BYTES) break;
  return out.blob.size < full.blob.size ? out.blob : null;
}

// Panel uploads send canvas-encoded copies. The upload route also checks container
// structure, dimensions and its metadata allowlist; it does not re-encode pixels.
export async function uploadPhoto(listingId, file, { kind = "photo", label = null, onQuality = () => {}, isCurrent = () => true } = {}) {
  if (!isCurrent()) throw new DOMException("Photo upload no longer current", "AbortError");
  if (file.size > 40 * 1024 * 1024) throw new Error("is larger than 40 MB");
  let quality;
  const inspect = bitmap => {
    try { quality = analysePhoto(bitmap, { kind }); }
    catch { quality = { width: bitmap.width, height: bitmap.height, version: PHOTO_QUALITY_VERSION, unavailable: true,
      warnings: Math.max(bitmap.width, bitmap.height) < 1200 ? ["resolution"] : [] }; }
  };
  const [big, small] = await Promise.all([resizeImage(file, null, 0.9, inspect), resizeImage(file, 640, 0.8)]);
  const web = await webVersion(file, big); // after the other two, so a phone never holds three decoded copies at once
  const form = new FormData();
  form.append("file", big.blob, "photo.jpg"); form.append("thumb", small.blob, "thumb.jpg");
  if (web) form.append("web", web, "web.jpg");
  if (label) form.append("label", label);
  form.append("kind", kind); form.append("width", big.width); form.append("height", big.height);
  if (!isCurrent()) throw new DOMException("Photo upload no longer current", "AbortError");
  const media = (await api(`/admin/listings/${listingId}/media`, { method: "POST", form })).media;
  // A presentation callback must never turn a successful upload into a reported failure.
  try { onQuality(quality); } catch { /* the upload has already succeeded */ }
  return media;
}
