// A message can produce a proposed selection. Any current administrator can confirm
// the evidence and approve the exact client view. Neither step sends any email.
import { fail, json, now, readJson, sha256 } from "./http.js";
import { proposed, responses, replyReviewOn, eligible, caseDigest, reviewer, messageFor } from "./agency-replies.js";
import { AGENCY_ACTOR } from "./agency-check-policy.js";
import { screenMatches } from "./match-screening.js";
import { ENQUIRY_GATES } from "./routes/matches.js";
import { enquiries } from "./consultations.js";
import { suitablePhotos } from "./private-presentations.js";
import { settleCaptures } from "./property-captures.js";
import { photoSql } from "./stored-photo.js";
import { taskStatements } from "./notification-tasks.js";

const changed="The agency reply or this selection has changed. Review the current record before continuing.";
const ref=n=>Number.isSafeInteger(n)&&n>0;
const unavailable=(reason="changed")=>({view:{ready:false,can_approve:false,reason}});
const task=async(env,id)=>env.DB.prepare(`SELECT n.id,n.task_key,n.resolved_at,n.target_id,n.revision,
  e.type,e.data FROM notifications n JOIN events e ON e.id=n.event_id
  JOIN applicants a ON e.entity_id=CAST(a.id AS TEXT)
  WHERE n.id=? AND n.target_kind='applicant' AND e.entity_type='applicant' AND n.target_id=e.entity_id
    AND n.category='task' AND n.target_deleted=0
    AND ((e.type='hermes.agency_proposal_approved' AND n.resolved_at IS NOT NULL AND n.task_key LIKE 'hermes:proposal:%')
      OR (e.actor='${AGENCY_ACTOR}' AND e.type='${proposed}' AND n.task_key LIKE 'hermes:proposal:%')
      OR (e.actor='${AGENCY_ACTOR}' AND e.type='hermes.agency_reply_review' AND n.task_key LIKE 'hermes:agency-review:%'))`).bind(id).first();

async function inspect(ctx,hold,n){
  const {env,admin}=ctx, entry=JSON.parse(n.data);
  if(n.resolved_at)return unavailable("closed");
  const {listing,notice,match}=entry;
  const [can_review,[c],inbox]=await Promise.all([reviewer(env,admin),screenMatches(env,hold,Date.now(),[notice]),responses(env,[listing])]);
  const h=c?.homes.find(x=>x.id===listing&&x.match_id===match),r=inbox.get(listing);
  const context={listing,notice,can_review,reason:r?.reason??"missing",can_approve:false,ready:false};
  if(!c||!h||String(c.id)!==n.target_id||!r||n.type!==proposed||!eligible(h,c,r)||
      entry.source!==r.source||entry.reply!==r.reply||entry.digest!==await caseDigest(c,h,r)){
    return {view:{...context,reason:r?.ready?"changed":context.reason}};
  }
  const [who,home,conf]=await Promise.all([
    env.DB.prepare("SELECT c.id,c.name,c.email FROM applicants a JOIN contacts c ON c.id=a.contact_id WHERE a.id=?").bind(c.id).first(),
    env.DB.prepare(`SELECT title,location,bedrooms,bathrooms,operation,sale_price,rent,rent_period,currency,summary
      FROM listings WHERE id=?`).bind(listing).first(),
    env.DB.prepare(`SELECT x.id,x.confirmed_at,x.status,x.evidence_ref FROM availability_confirmations x
      WHERE x.listing_id=? AND (x.operation IS NULL OR x.operation=?) ORDER BY x.confirmed_at DESC,x.id DESC LIMIT 1`).bind(listing,h.operation).first(),
  ]);
  if(!who||!home||conf?.status==="unavailable"||conf&&conf.confirmed_at>r.available)return unavailable();
  const evidence=`Agency email · ${listing} · Hampton inbox ${r.messages.map(m=>m.id).join(", ")}`;
  const confirmed=h.availability==="confirmed"&&conf?.status==="available"&&conf.confirmed_at===r.available&&conf.evidence_ref===evidence;
  const photos=confirmed?await suitablePhotos(env,listing):[];
  const decision={applicant:c.id,match,listing,inputs:c.inputs,stock:h.stock_version,revision:c.version,
    notice:n.id,source:r.source,reply:r.reply,confirmed_at:r.available,photos,home};
  const draft=messageFor(h,h.operation);
  const hash=await sha256(JSON.stringify([decision,n.revision,entry.digest,who,draft,conf,r.version,r.current,r.agency]));
  return {r,decision,view:{...context,ready:true,name:who.name,agency:r.agency,home,confirmed,photos:photos.map(p=>({id:p.media_id,label:p.label})),
    evidence,can_approve:can_review&&!!confirmed&&!!photos.length,hash,draft,applicant:c.id,
    messages:r.messages.map(m=>({id:m.id,at:m.received_at,text:m.text}))}};
}

// SPR-03 normally keeps imported links internal. After a person checks the grant
// of rights, only examine originals already in Hampton's bucket. No source fetch,
// no thumbnail fallback, publication or automatic AGE-10 permission.
async function checkStored(env,id,evidence,admin){
  const cap=await env.DB.prepare(`SELECT p.id FROM property_captures p JOIN availability_confirmations a ON a.id=p.confirmation_id
    WHERE p.listing_id=?1 AND p.id=(SELECT MAX(id) FROM property_captures WHERE listing_id=?1)
      AND a.status='available' AND a.evidence_ref=?2`).bind(id,evidence).first();
  if(!cap)return;
  const {meta}=await env.DB.prepare(`UPDATE property_capture_assets AS f SET state='pending',blob_key=(SELECT m.r2_key FROM media m WHERE m.id=f.media_id)
    WHERE f.capture_id=?1 AND f.role='photo' AND f.blob_key IS NULL AND f.state='blocked' AND f.source_url IS NOT NULL
      AND EXISTS(SELECT 1 FROM media m WHERE m.id=f.media_id AND m.listing_id=?2 AND m.origin='external' AND m.public=0
        AND m.source_url IS f.source_url AND ${photoSql("m")})
      AND f.capture_id=(SELECT MAX(id) FROM property_captures WHERE listing_id=?2)`).bind(cap.id,id).run();
  if(meta.changes)await settleCaptures(env,{captureId:cap.id,admin});
}
async function confirm(ctx,x){
  const {env,admin}=ctx,{view:v,r}=x;
  if(r.current==="answered"&&!v.confirmed)fail(409,changed);
  if(!v.confirmed){
    const request=new Request(ctx.request.url,{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({revision:r.version,operation_id:crypto.randomUUID(),outcome:"available",scope:"operation",via:"email",
        answered_at:r.available,answered_by:r.agency.slice(0,120),evidence_ref:v.evidence})});
    const resp=await enquiries(ENQUIRY_GATES).recordAnswer({...ctx,params:[String(r.consultation)],request,
      proposal:{id:x.decision.notice,reply:r.reply,source:r.source}});
    if(!resp.ok)return resp;
  }
  await checkStored(env,v.listing,v.evidence,admin);
  return json({checked:true});
}

export async function agencyReview(ctx,hold){
  const {env,admin,params:[raw,action]}=ctx;
  if(!replyReviewOn(env)||!ref(Number(raw)))fail(404,"Not found");
  const n=await task(env,Number(raw));
  if(!n)fail(404,"Review not found");
  if(ctx.request.method==="GET")return json((await inspect(ctx,hold,n)).view);
  if(n.resolved_at)fail(409,changed);
  if(!await reviewer(env,admin))fail(403,"Administrator access required.");
  const body=await readJson(ctx.request,512),x=await inspect(ctx,hold,n);
  if(!x.view.ready||!x.view.can_review||typeof body?.hash!=="string"||body.hash!==x.view.hash)fail(409,changed);
  if(action==="confirm")return confirm(ctx,x);
  if(action!=="approve"||!x.view.can_approve)fail(409,"Check availability and the original photographs first.");
  const {approveAgencyDraft}=await import("./agency-proposal-approval.js");
  const result=await approveAgencyDraft(env,admin,x.decision,ctx.request);
  if(!result?.link||!ref(result.grant_id))fail(409,changed);
  // Do not lose a single-use link if recording completion is temporarily unavailable.
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
        SELECT ?,?,'applicant',CAST(g.applicant_id AS TEXT),'hermes.agency_proposal_approved',
          json_object('grant_id',g.id,'notice',?,'version',1) FROM presentation_grants g
        JOIN presentation_reviews r ON r.grant_id=g.id AND r.version=1 JOIN notifications n ON n.id=?
        WHERE g.id=? AND g.applicant_id=? AND r.approved_by=? AND g.sent_at IS NULL AND g.revoked_at IS NULL
          AND n.resolved_at IS NULL AND n.task_key=?`)
        .bind(now(),admin,n.id,n.id,result.grant_id,x.decision.applicant,admin,n.task_key),
      ...taskStatements(env,{eventId:null,taskKey:n.task_key,category:"task",actor:admin,
        title:"Private proposal approved",target:{kind:"applicant",id:n.target_id},resolved:true,
        reason:"Approved in the panel. Delivery is a separate manual step."},{ifInserted:true}),
      // A partial answer is complete only when this administrator reviewed it
      // with its complement and signed. Preserve independent or disputed cases.
      env.DB.prepare(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
        SELECT ?1,?2,'applicant',e.entity_id,'hermes.agency_reply_verified',
          json_object('grant_id',g.id,'notice',n.id,'version',1)
        FROM notifications n JOIN events e ON e.id=n.event_id
          JOIN presentation_grants g ON g.id=?3 AND CAST(g.applicant_id AS TEXT)=e.entity_id
          JOIN presentation_reviews v ON v.grant_id=g.id AND v.version=1 AND v.approved_by=?2
        WHERE n.task_key=?4 AND n.resolved_at IS NULL AND n.target_deleted=0 AND g.revoked_at IS NULL
          AND e.actor='${AGENCY_ACTOR}' AND e.type='hermes.agency_reply_review'
          AND json_extract(e.data,'$.reason')='partial' AND json_extract(e.data,'$.source')=?5
          AND json_extract(e.data,'$.reply') IN (SELECT value FROM json_each(?6))`)
        .bind(now(),admin,result.grant_id,"hermes:agency-review:"+x.decision.match,x.r.source,JSON.stringify(x.r.messages.map(m=>m.id))),
      ...taskStatements(env,{eventId:null,taskKey:"hermes:agency-review:"+x.decision.match,category:"task",actor:admin,
        title:"Agency reply checked",target:{kind:"applicant",id:n.target_id},resolved:true,
        reason:"An administrator verified the complementary answers and approved this selection."},{ifInserted:true}),
    ]);
  }catch{console.error("Agency approval task needs review");}
  return json({grant_id:result.grant_id,link:result.link,applicant:x.decision.applicant});
}
