// Only the authenticated staff view can read correspondence. Work records references and
// fixed decisions. Nothing in an email can run a command, alter a listing or approve a photo.
import { assessAgencyReply } from "./agency-reply-parser.js";
import { AGENCY_ACTOR as actor } from "./agency-check-policy.js";
import { agencyDirectory } from "./agency-checks.js";
import { taskStatements } from "./notification-tasks.js";
import { activeSql } from "./applicants.js";
import { sha256 } from "./http.js";
import { pendingEvidence, unsignedNotice } from "./agency-proof.js";
import { FRESH_DAYS } from "./accept-agency-check.js";

export const replyReviewOn = e => e?.HERMES_AGENCY_REPLIES_READY==="1" && e.HERMES_MAIL_READY==="1"
  && e.AGE06_RESPONSES_READY==="1" && e.AGE10_PHOTOS_READY==="1" && e.AGE11_REVIEW_READY==="1"
  && e.AGE12_PRESENTATIONS_READY==="1" && e.AGE17_CLIENT_LINK_EMAIL_READY==="0"
  && e.EST16_AVAILABILITY_READY==="1" && e.EST15_UNAVAILABILITY_READY==="1" && e.SPR03_CAPTURE_READY==="1";
export const proposed="hermes.agency_proposal_ready";
const review="hermes.agency_reply_review";
export const reviewer=async (env,admin)=>!!admin && !!await env.DB.prepare(
  "SELECT 1 FROM admins WHERE email=?").bind(admin).first();

const ids=x=>JSON.stringify([...new Set(x)]);
const fresh=at=>Date.parse(at)<=Date.now() && Date.now()-Date.parse(at)<FRESH_DAYS*864e5;
// Only conversations started by the authorised template. If a second home was
// named, also recognise its original question. One message stays one inbound row.
const origin=`SELECT audit.id AS request_id,o.id AS sent,o.recipient AS original_to,o.text AS question,
    o.created_at AS asked, c.id AS main_id,c.listing_id AS main,h.url AS main_url,c.advertiser_id,
    c.operation,old.id AS other_id,old.listing_id AS other,prior.url AS other_url,old.email_ref AS old_ref
    FROM events audit JOIN outbound o ON o.ref=json_extract(audit.data,'$.email_ref')
    JOIN consultations c ON c.email_ref=o.ref AND c.id=json_extract(audit.data,'$.consultation_id')
    LEFT JOIN consultations old ON old.id=json_extract(audit.data,'$.related') AND old.advertiser_id=c.advertiser_id
    LEFT JOIN bus28_checks h ON h.listing_id=c.listing_id
    LEFT JOIN bus28_checks prior ON prior.listing_id=old.listing_id
    WHERE audit.type='consultation.agency_check_queued' AND audit.actor='${actor}' AND audit.entity_type='listing'
      AND audit.entity_id=c.listing_id AND c.kind='general' AND c.prepared_by='${actor}' AND c.sent_at IS NOT NULL
      AND o.template='agency_check' AND o.status='accepted' AND o.approved_by='${actor}'`;
const subjects=`WITH requests AS (${origin}),
    homes AS (SELECT main_id AS cid,sent AS oid,* FROM requests
      UNION ALL SELECT other_id,sent,* FROM requests WHERE other_id IS NOT NULL
      UNION ALL SELECT r.other_id,k.id,r.* FROM requests r JOIN outbound k ON k.ref=r.old_ref
        WHERE k.template='enquiry' AND k.status='accepted' AND k.recipient=r.original_to)`;
const newest=`i.received_at DESC,i.id DESC`;
export async function responses(env, listings) {
  if(!listings.length)return new Map();
  const {results}=await env.DB.prepare(`${subjects}, ranked AS (
    SELECT q.*, c.listing_id AS listing,c.id AS consultation,c.revision AS version,c.status AS current,
      c.response_outcome,c.sent_at,i.id AS reply,i.outbound_id AS source,i.reply_kind,i.truncated,i.html_only,
      i.received_at,i.sender,i.message_id,i.in_reply_to,i.references_header,ad.name AS agency,
      o.recipient, o.gmail_thread_id AS thread, o.claimed_at AS delivered,
      row_number() OVER(PARTITION BY c.listing_id ORDER BY ${newest}) AS pos
    FROM homes q JOIN consultations c ON c.id=q.cid AND c.operation=q.operation
    JOIN advertisers ad ON ad.id=c.advertiser_id
    JOIN outbound o ON o.id=q.oid AND o.status='accepted'
    JOIN email_inbound i ON i.outbound_id=q.oid
    WHERE c.listing_id IN (SELECT value FROM json_each(?)) AND c.kind='general'
      AND i.received_at >= o.claimed_at AND i.received_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')
    ) SELECT r.*,substr(i.text,1,12001) AS body FROM ranked r JOIN email_inbound i ON i.id=r.reply
      WHERE pos<=6 ORDER BY r.listing,r.pos`).bind(ids(listings)).all();
  const out=new Map();
  if(!results.length)return out;
  const people=await agencyDirectory(env,[...new Set(results.map(x=>x.listing))]);
  for (const r of results) {
    const a=people.get(r.listing), home=r.listing;
    const msg={id:r.reply,received_at:r.received_at,text:r.body};
    if(!out.has(home))out.set(home,{...r,reason:"unclear",messages:[],ready:false});
    const entry=out.get(home);
    if(entry.stop||entry.ready||entry.consultation!==r.consultation)continue;
    const stop=reason=>{entry.reason=reason;entry.stop=true;};
    const multi=r.source===r.sent&&!!r.other;
    const scope=multi?[{id:r.main,url:r.main_url},{id:r.other,url:r.other_url}]
      :[{id:home,url:home===r.main?r.main_url:r.other_url}];
    if(!r.thread||!a||a.id!==r.advertiser_id||a.email!==r.recipient||r.original_to!==r.recipient||r.sender!==r.recipient)
      {stop("sender");continue;}
    if(!["sent","answered","awaiting_response"].includes(r.current)||(r.response_outcome&&r.response_outcome!=="available")
      ||!fresh(r.received_at)||r.received_at<r.delivered||!r.message_id){stop("history");continue;}
    if(r.reply_kind!=="human"||r.truncated||r.html_only||!r.body||r.body.length>12000||/<[a-z!/][^<>@]*>/i.test(r.body))
      {stop("format");continue;}
    if(scope.some(h=>!h.url||!r.question.includes("\n"+h.url+"\n"))){stop("source");continue;}
    const answers=assessAgencyReply(r.body,scope);
    const answer=answers.find(x=>x.id===home);
    if(answer.reason==="unmatched"&&multi&&answers.some(x=>x.id!==home&&["explicit","partial","negative"].includes(x.reason))){
      if(!entry.messages.length)entry.reason="unmatched";
      continue;
    }
    entry.messages.push(msg);
    if(!["explicit","partial"].includes(answer.reason)||r.source!==entry.source){stop(answer.reason);continue;}
    const wrongParty=r.operation==="rent"?/\b(?:buyer|purchaser|for sale|to buy)\b/i:/\b(?:tenant|renter|to let|to rent)\b/i;
    if(wrongParty.test(r.body.split(/\n(?:>|On .+wrote:)/i)[0])){stop("operation");continue;}
    if(answer.availability==="yes"&&!entry.available)entry.available=r.received_at;
    if(answer.photos==="yes"&&!entry.permission)entry.permission=r.received_at;
    entry.ready=!!(entry.available&&entry.permission);
    entry.reason=entry.ready?"explicit":"partial";
  }
  return out;
}

export const eligible=(h,c,r)=>!!r?.ready && !!c && !c.hold && !!h && c.picks.includes(h.id)
  && h.fit==="match" && h.source==="listed" && !h.previously_shared && !h.agency_contacted
  && h.operation===r.operation && !["withdrawn","conflict"].includes(h.availability);
export const messageFor=(h,operation)=>`Hello,

We have prepared a private selection for your ${operation==="rent"?"rental":"property"} search in Jersey. Please take a look at ${h.id}${h.parish?" in "+h.parish:""} using your private link. Let us know if you would like to arrange a viewing.

Kind regards,
Hampton Estates`;

// The pending selection is a staff-only draft. Its references and digest can be
// rechecked even if two Work requests overlap. Never store correspondence in an event.
export async function caseDigest(c,h,r){
  return sha256(JSON.stringify([c.id,c.inputs,h.match_id,h.id,h.stock_version,h.operation,h.rent,h.rent_period,
    h.sale_price,h.premium,h.currency,r.source,r.reply,r.messages,r.consultation,r.advertiser_id,r.available,r.permission]));
}
export async function reviewAgencyReplies(env,cases,ts){
  if(!replyReviewOn(env))return;
  const listingIds=cases.flatMap(c=>c.homes.filter(h=>h.enquiry||c.picks.includes(h.id)).map(h=>h.id));
  if(!listingIds.length)return;
  const latest=await responses(env,listingIds);
  if(!latest.size)return;
  const existing=(await env.DB.prepare(`SELECT n.task_key,n.resolved_at,e.data FROM notifications n JOIN events e ON e.id=n.event_id
      WHERE e.actor=? AND e.type IN ('${proposed}','${review}') AND e.entity_id IN
       (SELECT CAST(value AS TEXT) FROM json_each(?))`).bind(actor,ids(cases.map(c=>c.id))).all()).results;
  const seen=new Map(existing.map(n=>[n.task_key,n]));
  let left=6;
  for (const c of cases) for (const h of c.homes){
    const r=latest.get(h.id);
    if (!r||!h.match_id||r.reason==="unmatched")continue;
    const ready=eligible(h,c,r);
    if(!ready && (!h.enquiry||(!c.picks.includes(h.id)&&!r.ready)))continue;
    const type=ready?proposed:review;
    const taskKey=ready?"hermes:proposal:"+h.match_id:"hermes:agency-review:"+h.match_id;
    const prev=seen.get(taskKey);
    if(prev?.resolved_at)continue;
    const digest=await caseDigest(c,h,r);
    if(prev && JSON.parse(prev.data).digest===digest)continue;
    if(!left--)return;
    const facts=JSON.stringify({version:1,notice:c.notice,listing:h.id,match:h.match_id,source:r.source,reply:r.reply,
      consultation:r.consultation,reason:ready?"explicit":r.ready?"selection":r.reason,
      inputs:c.inputs,stock:h.stock_version,digest});
    const descriptor={category:"task",eventId:null,taskKey,actor,target:{kind:"applicant",id:c.id},
      title:ready?"Private proposal for review":"Agency reply needs checking",
      reason:ready?"Verify the evidence and the individual photos before approving the private proposal."
        :"Check the reply in Email. The evidence or the current selection needs a decision."};
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
        SELECT ?1,?2,'applicant',CAST(a.id AS TEXT),?3,?4 FROM applicants a JOIN matches m ON m.applicant_id=a.id
        JOIN notifications n ON n.id=?5 JOIN listings l ON l.id=m.listing_id
        JOIN email_inbound i ON i.id=?6 AND i.outbound_id=?7
        WHERE a.id=?8 AND m.id=?9 AND m.status='found' AND m.listing_id=?10 AND ${activeSql('a')}
          AND a.match_inputs_revision=?11 AND a.matches_revision=?12 AND n.resolved_at IS NULL AND n.target_deleted=0
          AND n.revision=?13 AND COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=l.id),0)=?14
          AND NOT EXISTS(SELECT 1 FROM email_inbound later WHERE later.outbound_id=i.outbound_id
            AND (later.received_at>i.received_at OR (later.received_at=i.received_at AND later.id>i.id)))
          AND NOT EXISTS(SELECT 1 FROM notifications prev JOIN events e ON e.id=prev.event_id
            WHERE prev.task_key=?15 AND (prev.resolved_at IS NOT NULL OR json_extract(e.data,'$.digest')=json_extract(?4,'$.digest')))`)
        .bind(ts,actor,type,facts,c.notice,r.reply,r.source,c.id,h.match_id,h.id,c.inputs,c.version,c.revision,h.stock_version,taskKey),
      ...taskStatements(env,descriptor,{ifInserted:true}),
    ]);
    seen.set(taskKey,{data:facts});
  }
}
export async function openAgencyDrafts(env){
  if(!replyReviewOn(env))return [];
  return (await env.DB.prepare(`SELECT a.id,n.id AS notice,json_extract(e.data,'$.listing') AS listing
      FROM notifications n JOIN events e ON e.id=n.event_id JOIN applicants a ON CAST(a.id AS TEXT)=e.entity_id
      WHERE n.target_kind='applicant' AND n.target_id=e.entity_id AND e.entity_type='applicant'
        AND e.type='${proposed}' AND e.actor='${actor}' AND n.task_key LIKE 'hermes:proposal:%'
        AND n.action_required=1 AND n.resolved_at IS NULL AND n.target_deleted=0 AND ${activeSql('a')} AND ${pendingEvidence} AND ${unsignedNotice}
      ORDER BY n.id DESC`).all()).results;
}
