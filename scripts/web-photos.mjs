#!/usr/bin/env node
// The website's light copy (web/<original's key>, at most 1600 px and about 400 KB, served at /media/<id>?web) for the
// photos uploaded before the panel made it. Originals, thumbnails and the database are only read.
//   node scripts/web-photos.mjs --local|--remote [--persist-to DIR]            counts what is missing, writes nothing
//   node scripts/web-photos.mjs --local|--remote [--persist-to DIR] --write    makes the missing copies
//   node scripts/web-photos.mjs --local|--remote [--persist-to DIR] --undo     deletes every light copy, the panel's too
// Only the photos of published listings; --all adds the archive's (thousands, hours: none of them is on the website). --undo
// always covers all.
// Safe to stop and repeat: a photo that has its copy is skipped. It prints counts only, never a name, listing or address.
import { execFile } from "node:child_process";
import { rmSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import sharp from "sharp"; // comes with wrangler (miniflare)
import { WEB_BYTES, WEB_SIDE } from "../admin/src/image.js";
import { PRIVATE_DOCS } from "../server/listing-documents.js";
import { inspectUploadImage } from "../server/upload-image.js";
import { publicMediaTypeAllowed, webKey } from "../server/visibility.js";

const root = fileURLToPath(new URL("..", import.meta.url));
// A file two rows share is one photo. External reference photos are never public, so they get no copy.
const sql = all => `SELECT r2_key, MAX(content_type) AS type, MAX(bytes) AS bytes, MAX(width) AS width, MAX(height) AS height
  FROM media WHERE kind = 'photo' AND origin <> 'external' AND COALESCE(r2_key, '') <> ''
    ${all ? "" : "AND listing_id IN (SELECT id FROM listings WHERE published = 1 AND archived_at IS NULL)"} GROUP BY r2_key ORDER BY r2_key`;

export async function lightCopy(original) {
  for (const quality of [78, 70, 60, 50]) {
    // Turned as its EXIF says, on white, in sRGB and without metadata, like the panel's copy.
    const out = await sharp(original).rotate().resize(WEB_SIDE, WEB_SIDE, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#fff" }).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (out.length > WEB_BYTES && quality > 50) continue;
    inspectUploadImage(out); // the upload route's own check
    return out.length < original.length ? out : null;
  }
}

async function main(argv) {
  const has = f => argv.includes(f), at = argv.indexOf("--persist-to"), known = ["--local", "--remote", "--all", "--write", "--undo", "--persist-to"];
  if (has("--local") === has("--remote") || (has("--write") && has("--undo")) || (at >= 0 && !argv[at + 1])
      || argv.some((a, i) => !known.includes(a) && (at < 0 || i !== at + 1)))
    throw new Error("usage: web-photos.mjs --local|--remote [--persist-to DIR] [--all] [--write|--undo]");
  const where = [has("--local") ? "--local" : "--remote", ...(at < 0 ? [] : ["--persist-to", argv[at + 1]])];
  const wrangler = (...args) => promisify(execFile)(process.execPath, [join(root, "node_modules/wrangler/bin/wrangler.js"), ...args, ...where],
    { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  const tmp = await mkdtemp(join(tmpdir(), "hampton-web-photos-"));
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { rmSync(tmp, { recursive: true, force: true }); process.exit(130); });
  // The object as bytes, or null when there is none. Any other failure is an error, never "missing".
  const get = async (key, file) => {
    try { await wrangler("r2", "object", "get", `hampton-media/${key}`, "--file", file); }
    catch (e) { if (/specified key does not exist/i.test(`${e.stdout}${e.stderr}`)) return null; throw e; }
    try { return await readFile(file); } finally { await rm(file, { force: true }); }
  };
  const n = { photos: 0, already_light: 0, has_copy: 0, missing: 0, made: 0, deleted: 0, no_original: 0, failed: 0 };
  let before = 0, after = 0, biggest = 0;
  try {
    const { stdout } = await wrangler("d1", "execute", "hampton", "--json", "--command", sql(has("--all") || has("--undo")));
    const queue = JSON.parse(stdout)[0].results.filter(r => !r.r2_key.startsWith(PRIVATE_DOCS) && publicMediaTypeAllowed(r.type));
    n.photos = queue.length;
    const one = async (row, file) => {
      const target = webKey(row.r2_key);
      if (has("--undo")) { await wrangler("r2", "object", "delete", `hampton-media/${target}`); n.deleted++; return; }
      if (row.bytes && row.bytes <= WEB_BYTES && row.width && Math.max(row.width, row.height) <= WEB_SIDE) { n.already_light++; return; }
      if (await get(target, file)) { n.has_copy++; return; }
      if (!has("--write")) { n.missing++; return; }
      const original = await get(row.r2_key, file);
      if (!original) { n.no_original++; return; }
      const copy = await lightCopy(original);
      if (!copy) { n.already_light++; return; }
      await writeFile(file, copy);
      await wrangler("r2", "object", "put", `hampton-media/${target}`, "--file", file, "--content-type", "image/jpeg");
      n.made++; before += original.length; after += copy.length; biggest = Math.max(biggest, copy.length);
      await rm(file, { force: true });
    };
    // Local R2 is one SQLite file and fails on concurrent writes.
    await Promise.all(Array.from({ length: has("--local") ? 1 : 4 }, async (_, w) => {
      for (let row; (row = queue.shift());) try { await one(row, join(tmp, `${w}`)); } catch { n.failed++; }
    }));
  } finally { await rm(tmp, { recursive: true, force: true }); }
  console.log(Object.entries(n).map(([k, v]) => `${k}: ${v}`).join("\n"));
  if (n.made) console.log(`KB per photo: ${Math.round(before / n.made / 1024)} before, ${Math.round(after / n.made / 1024)} after, ${Math.round(biggest / 1024)} the largest`);
  if (n.failed || n.no_original) process.exitCode = 1; // run it again: only what is missing is done
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2)).catch(e => {
  console.error(/^usage/.test(e.message) ? e.message : "Stopped: check that wrangler is signed in."); process.exitCode = 1; }); // wrangler's own text could name files
