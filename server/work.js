import { triagePass } from "./hampton-triage.js";
import { json, fail, readJson } from "./http.js";
import { toPublic, validateListing, checkPrice } from "./listing.js";
import { checkCategory } from "./listing-category.js";
import { listingMeta } from "./listing-meta.js";

const TASKS = new Set(["property","social","brochure","catalogue","ocr","reply","email","letter","notice","inventory","valuation","lease","requirements","invoice","voice"]);
const ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const AGE = 1800000, TIMEOUT = 240000;
const key = id => "staff-work/" + id + ".json";
const validText = (s, n) => typeof s === "string" && s.length <= n && s.trim();
const encoded = (s, n) => validText(s,n) && s.length%4===0 && /^[A-Za-z0-9+/]+={0,2}$/.test(s);

export function validateWork({kind, prompt, images = [], audio, format} = {}) {
  if (!TASKS.has(kind)) fail(400, "Choose a Work task.");
  if (kind === "voice") {
    if (!["webm","mp4","wav","ogg"].includes(format) || !encoded(audio, 6000000)) fail(400, "Record a shorter voice note.");
    return {kind,audio,format};
  }
  if (!validText(prompt, 26000)) fail(400,"Add notes or shorten the text to 26,000 characters.");
  if (!Array.isArray(images) || images.length > 12 || images.some(s => !encoded(s,2400000) || !s.startsWith("/9j/")))
    fail(400,"Use up to 12 smaller page previews.");
  return {kind,prompt,images};
}
async function status({env}) {
  if (!env.HERMES_WORK_KEY) return json({online:false});
  const row = await env.DB.prepare("SELECT seen FROM staff_work_health WHERE id=1").first();
  return json({online: !!row && Date.now()-row.seen < 90000});
}
async function submit({env,admin,request}) {
  if (!env.HERMES_WORK_KEY) fail(503,"Hermes Work is offline.");
  const task = validateWork(await readJson(request, 8000000) ?? {});
  const id = crypto.randomUUID(), now = Date.now();
  const live = await env.DB.prepare("SELECT seen FROM staff_work_health WHERE id=1").first();
  if (!live || now-live.seen >= 90000) fail(503,"Hermes is offline. Your files are still here. Try again shortly.");
  await env.MEDIA.put(key(id), JSON.stringify(task), {httpMetadata:{contentType:"application/json"}});
  let saved;
  try {
    saved = await env.DB.prepare("INSERT INTO staff_work(id,owner,kind,created,state) SELECT ?,?,?,?,'waiting' WHERE (SELECT count(*) FROM staff_work WHERE owner=? AND created>? AND state IN ('waiting','processing'))<3 AND (SELECT count(*) FROM staff_work WHERE owner=? AND created>?)<45 RETURNING id")
      .bind(id,admin,task.kind,now,admin,now-AGE,admin,now-AGE).first();
  } finally { if (!saved) await env.MEDIA.delete(key(id)); }
  if (!saved) fail(429,"Too many requests. Finish the jobs in progress or wait before trying again.");
  return json({id},202);
}
async function read({env,admin,params:[id]}) {
  const row = await env.DB.prepare("SELECT state,kind,result FROM staff_work WHERE id=? AND owner=? AND created>?")
    .bind(id,admin,Date.now()-AGE).first();
  if (!row) fail(404,"This work has expired or is unavailable.");
  return json({...row,result:row.result ? JSON.parse(row.result) : null});
}

export const workRoutes = [
  ["POST", /^\/admin\/work\/preview$/, async ({env,request}) => {
    const {value,errors}=validateListing(await readJson(request,60000));
    const fields=errors || {...checkCategory(value),...checkPrice(value)};
    if (Object.keys(fields).length) return json({error:"Check the property details.",fields},400);
    const meta=listingMeta(toPublic({...value,id:"DRAFT"},[]),env.SITE_URL);
    return json({title:meta.title,description:meta.description,structured:JSON.parse(meta.jsonLd)});
  },true],
  ["GET", /^\/admin\/work$/, status, true],
  ["POST", /^\/admin\/work$/, submit, true],
  ["GET", /^\/admin\/work\/([a-f0-9-]{36})$/, read, true],
];

// Only called after the service credential check. Never pass owner identities to the model.
export async function workDoor(request, env, path) {
  const db=env.DB, now=Date.now();
  if (request.method !== "POST") fail(405,"POST required");
  if (path === "/work/next") {
    const last = await db.prepare("SELECT seen FROM staff_work_health WHERE id=1").first();
    if (!last || now-last.seen>25000) {
      const expired = await db.prepare("SELECT id FROM staff_work WHERE created<=? OR (state='processing' AND started<?) LIMIT 100").bind(now-AGE,now-TIMEOUT).all();
      if (expired.results.length) {
        await env.MEDIA.delete(expired.results.map(r=>key(r.id)));
        await db.batch(expired.results.map(r=>db.prepare("DELETE FROM staff_work WHERE id=?").bind(r.id)));
      }
      await db.prepare("INSERT OR REPLACE INTO staff_work_health(id,seen) VALUES(1,?)").bind(now).run();
      // Run on the service heartbeat only. A failed pass must never block a staff job.
      try { await triagePass(env, now); }
      catch { console.error("Hampton triage pass failed"); }
    }
    const attempt=crypto.randomUUID();
    const row = await db.prepare("UPDATE staff_work SET state='processing',started=?,attempt=? WHERE id=(SELECT id FROM staff_work WHERE state='waiting' AND created>? ORDER BY created LIMIT 1) AND state='waiting' RETURNING id")
      .bind(now,attempt,now-AGE+TIMEOUT).first();
    if (!row) return json({task:null});
    const object = await env.MEDIA.get(key(row.id));
    if (!object) {
      await db.prepare("UPDATE staff_work SET state='failed' WHERE id=?").bind(row.id).run();
      return json({task:null});
    }
    const input = await new Response(object.body).json();
    return json({task:{...input,id:row.id,attempt}});
  }
  if (path !== "/work/finish") fail(404,"Not found");
  const {id,attempt,result} = (await readJson(request,100000)) ?? {};
  if (!ID.test(id) || !ID.test(attempt)) fail(400,"Invalid task");
  const fields = ["title","summary","description","social","brochure","text","review"];
  let out = null;
  if (result != null) {
    out = Object.fromEntries(fields.filter(k=>validText(result[k],22000)).map(k=>[k,result[k].trim()]));
    if (!Object.keys(out).some(k=>k!=="review")) fail(400,"Empty result");
  }
  const row = await db.prepare("UPDATE staff_work SET state=?,result=?,attempt=NULL WHERE id=? AND state='processing' AND attempt=? RETURNING id")
    .bind(out?"ready":"failed",out?JSON.stringify(out):null,id,attempt).first();
  if (!row) fail(409,"Job no longer active");
  await env.MEDIA.delete(key(id));
  return json({ok:true});
}
