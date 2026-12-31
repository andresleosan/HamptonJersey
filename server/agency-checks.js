// Build a fixed agency-only message from the public identifier and its reviewed
// URL. Never use a title, an applicant field, a free-text instruction or Accept.
import { AGENCY_ACTOR as actor, AGENCY_CHECK as template, agencyChecksOn, ofProperty } from "./agency-check-policy.js";
import { emailAddress } from "./email.js";
import { contactKey, emailStop, sendReady } from "./consultations.js";
import { allowedChannels, urlAllowed } from "./archive-refresh.js";
import { sha256 } from "./http.js";
import { taskStatements } from "./notification-tasks.js";

const open = "status NOT IN ('cancelled','answered')";
const scope = h => `general:${h.listing_id}:${h.operation}`;
const message = (h, earlier) => [
  "Hello,",
  `Could you please confirm whether this property is still available ${h.operation==="rent"?"to rent":"to buy"} and, if so, from what date?`,
  `${h.url}\nOur reference ${h.listing_id}`,
  "Do you give Hampton Estates permission to share the listing photographs privately with a prospective "
    + (h.operation==="rent"?"tenant":"buyer") + "? We would not publish them. Please let us know of any restrictions.",
  ...(earlier ? [
    `We also have an earlier enquiry from ${new Date(earlier.sent_at).toLocaleDateString("en-GB",{day:"numeric",month:"long",timeZone:"Europe/Jersey"})} about the following property. Could you include any update and let us know whether we may also share its photographs privately?`,
    `${earlier.url}\nOur reference ${earlier.listing_id}`,
  ] : []),
  "Thank you,\nHampton Estates",
].join("\n\n");

// The same snapshot Luis authorised at launch, or a new registration from
// that time onwards. An old unreviewed backlog is never a broadcast list.
async function candidates(env, cases, rows, since) {
  const input=cases.flatMap((c,i)=>c.picks.map(id=>({id,notice:c.notice,applicant:c.id,snapshot:rows[i].fingerprint})));
  if (!input.length) return [];
  const {results}=await env.DB.prepare(`SELECT m.id match_id,m.listing_id,m.applicant_id,l.operation,l.updated_at listing_at,
    COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=l.id),0) stock,
    b.url,b.checked_at,b.state,json_extract(j.value,'$.notice') notice,
    prior.id prior_id,prior.status,prior.sent_at,prior.advertiser_id prior_agency,
    sent.recipient previous_to,sent.status delivery,prior.kind prior_kind,
    (instr(lower(sent.text),'photo')>0 OR EXISTS(SELECT 1 FROM email_inbound WHERE outbound_id=sent.id)
      OR EXISTS(SELECT 1 FROM events x WHERE x.entity_type='listing' AND x.type='consultation.agency_check_queued'
        AND json_extract(x.data,'$.related')=prior.id)) AS covered
    FROM json_each(?1) j JOIN applicants a ON a.id=json_extract(j.value,'$.applicant')
    JOIN matches m ON m.applicant_id=a.id AND m.listing_id=json_extract(j.value,'$.id')
    JOIN listings l ON l.id=m.listing_id LEFT JOIN bus28_checks b ON b.listing_id=l.id
    LEFT JOIN consultations prior ON prior.id=(SELECT p.id FROM consultations p WHERE p.listing_id=l.id AND p.operation=l.operation
      ORDER BY (p.${open}) DESC, p.id DESC LIMIT 1)
    LEFT JOIN outbound sent ON sent.ref=prior.email_ref
    WHERE m.status='found' AND l.use='residential' AND l.operation IN ('sale','rent')
      AND (a.created_at>=?2 OR EXISTS(SELECT 1 FROM events review
        WHERE review.entity_type='applicant' AND review.entity_id=CAST(a.id AS TEXT)
          AND review.actor='hermes:work' AND review.type='hermes.matches_screened'
          AND review.at>=?3 AND review.at<?2
          AND json_extract(review.data,'$.notice')=json_extract(j.value,'$.notice')
          AND json_extract(review.data,'$.fingerprint')=json_extract(j.value,'$.snapshot')
          AND json_extract(review.data,'$.version')=a.matches_revision
          AND json_extract(review.data,'$.inputs')=a.match_inputs_revision))`)
    .bind(JSON.stringify(input),since,new Date(Date.parse(since)-864e5).toISOString()).all();
  return results.filter(h=>{
    const c=cases.find(c=>c.notice===h.notice),home=c?.homes.find(x=>x.id===h.listing_id);
    return home?.source==="listed" && home.availability!=="confirmed" && home.stock_version===h.stock
      && home.checked_at===h.checked_at && Date.parse(h.checked_at)>Date.now()-23.5*36e5;
  });
}

export async function agencyDirectory(env, ids) {
  // One agency and one unambiguous address. A contact, viewer or staff
  // address is never eligible, even if also attached to a directory entry.
  const {results}=await env.DB.prepare(`SELECT x.value listing_id,ad.id,ad.version,ad.kind,
      json_extract(p.value,'$.name') name,lower(trim(json_extract(p.value,'$.email'))) email,
      EXISTS(SELECT 1 FROM contacts WHERE lower(trim(email))=lower(trim(json_extract(p.value,'$.email'))))
      OR EXISTS(SELECT 1 FROM viewing_requests WHERE lower(trim(email))=lower(trim(json_extract(p.value,'$.email'))))
      OR EXISTS(SELECT 1 FROM admins WHERE lower(trim(email))=lower(trim(json_extract(p.value,'$.email')))) AS other_role
    FROM json_each(?) x JOIN advertisers ad ON ad.suppressed_at IS NULL AND ${ofProperty("ad","x.value")}
    LEFT JOIN json_each(ad.details,'$.contacts') p ON length(trim(json_extract(p.value,'$.email')))>0`)
    .bind(JSON.stringify([...new Set(ids)])).all();
  const byId=new Map();
  for (const id of ids) {
    const contacts=results.filter(x=>x.listing_id===id);
    if (contacts.length===1 && contacts[0].kind==="agency" && !contacts[0].other_role && emailAddress(contacts[0].email))
      byId.set(id,contacts[0]);
  }
  return byId;
}

async function held(env,h,reason,ts) {
  const data=JSON.stringify({notice:h.notice,match_id:h.match_id,reason});
  await env.DB.prepare(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
    SELECT ?1,'${actor}','listing',?2,'hermes.agency_check_held',?3
    WHERE NOT EXISTS(SELECT 1 FROM events WHERE entity_type='listing' AND entity_id=?2
      AND type='hermes.agency_check_held' AND data=?3)`).bind(ts,h.listing_id,data).run();
}

const publicUrl = (h,channels) => {
  if(!/^HE-[A-Z][0-9]{3,}$/.test(h.listing_id)||!h.url?.startsWith("https://")||h.url.length>500||
    /[\s@?#\\]|%0[ad]|%40/i.test(h.url)||!urlAllowed(h.url,channels))return false;
  return new URL(h.url).href===h.url;
};

// All creation steps share one D1 transaction. The existing unique open
// scope also protects staff who ask about this property from the panel.
// The envelope is not claimable unless its own audit and live source exist.
async function enqueue(env,h,group,to,earlier,c,ts) {
  const ref=crypto.randomUUID().replaceAll("-",""),op=crypto.randomUUID();
  const hash=await sha256(to.email),key=await contactKey(to);
  const dedupe=await sha256(JSON.stringify([template,h.listing_id,h.operation,h.renewal??"initial"]));
  const body=message(h,earlier);
  const facts=JSON.stringify({version:1,email_ref:ref,notice:c.notice,notice_revision:c.revision,
    inputs:c.inputs,matches:c.version,match_id:h.match_id,listing_at:h.listing_at,stock:h.stock,
    checked:h.checked_at,agency_version:to.version,related:earlier?.prior_id??null});
  const now=[ts,op,ref,h.listing_id,h.operation];
  const results=await env.DB.batch([
    env.DB.prepare(`INSERT INTO consultations(kind,listing_id,operation,scope_key,status,advertiser_id,body,asks_availability,
        prepared_by,prepared_at,operation_id,contact_key,email_ref,sent_by)
      SELECT 'general',?4,?5,?6,'queued',?7,?8,1,'${actor}',?1,?2,?9,?3,'${actor}'
      FROM matches m JOIN listings l ON l.id=m.listing_id JOIN applicants a ON a.id=m.applicant_id
        JOIN bus28_checks b ON b.listing_id=l.id JOIN notifications n ON n.id=?10 JOIN advertisers ad ON ad.id=?7
      WHERE m.id=?11 AND m.status='found' AND m.requirements_rank=0 AND m.listing_id=?4 AND l.operation=?5
        AND l.updated_at=?12 AND a.match_inputs_revision=?13 AND a.matches_revision=?14
        AND n.revision=?15 AND n.resolved_at IS NULL AND n.action_required=1
        AND ad.version=?16 AND ad.suppressed_at IS NULL AND ad.kind='agency'
        AND b.url=?17 AND b.state='listed' AND b.checked_at=?18 AND l.matchable=1 AND l.archived_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM outbound o WHERE o.dedupe_key=?19)
        AND NOT EXISTS(SELECT 1 FROM email_suppressions WHERE address_hash=?20)
        AND NOT EXISTS(SELECT 1 FROM consultations old LEFT JOIN bus28_checks x ON x.listing_id=old.listing_id
          WHERE old.operation=?5 AND (old.listing_id=?4 OR x.url=b.url) AND old.${open})
        AND (?21 IS NULL OR NOT EXISTS(SELECT 1 FROM events prev WHERE prev.type='consultation.agency_check_queued'
          AND json_extract(prev.data,'$.related')=?21))
      ON CONFLICT DO NOTHING`).bind(...now,scope(h),to.id,body,key,c.notice,h.match_id,h.listing_at,c.inputs,
        c.version,c.revision,to.version,h.url,h.checked_at,dedupe,hash,earlier?.prior_id??null),
    env.DB.prepare(`INSERT INTO consultation_matches(consultation_id,match_id,linked_by,linked_at)
      SELECT c.id,m.id,'${actor}',?1 FROM consultations c JOIN matches m ON m.listing_id=c.listing_id
      WHERE c.operation_id=?2 AND c.email_ref=?3 AND m.status='found' AND m.id IN(SELECT value FROM json_each(?4))`)
      .bind(ts,op,ref,JSON.stringify(group.map(x=>x.match_id))),
    env.DB.prepare(`INSERT INTO outbound(ref,dedupe_key,template,entity_id,version,recipient,recipient_hash,subject,text,status,
        approved_by,approved_at,created_at,updated_at)
      SELECT ?3,?4,'${template}',CAST(id AS TEXT),1,?5,?6,?7,body,'queued','${actor}',?1,?1,?1
      FROM consultations WHERE operation_id=?2 AND email_ref=?3`)
      .bind(ts,op,ref,dedupe,to.email,hash,`Availability and permission to share photographs privately (${h.listing_id})`),
    env.DB.prepare(`INSERT INTO events(at,actor,entity_type,entity_id,type,data)
      SELECT ?1,'${actor}','listing',listing_id,'consultation.agency_check_queued',json_set(?4,'$.consultation_id',id)
      FROM consultations WHERE operation_id=?2 AND email_ref=?3`).bind(ts,op,ref,facts),
    ...taskStatements(env,{taskKey:`consultation:${op}`,eventId:null,category:"task",title:"Agency check queued",actor,
      target:{kind:"listing",id:h.listing_id},reason:"Hermes requested availability and private photo permission. Check the agency reply before using the photographs."},
      {ifInserted:true}),
  ]);
  return !!results[0].meta.changes;
}

export async function requestAgencyChecks(env,cases,rows,ts) {
  if(!agencyChecksOn(env)||!sendReady(env)||!cases.some(c=>c.picks.length))return;
  const since=env.HERMES_AGENCY_CHECKS_FROM;
  if(Date.parse(since)>Date.parse(ts)||await emailStop(env))return;
  // The scheduler must know this template before Pages can queue anything.
  if(!await env.DB.prepare("SELECT 1 FROM app_settings WHERE key='email_worker' AND json_extract(value,'$.agency_checks')=1 AND updated_at>?")
    .bind(new Date(Date.now()-30*60e3).toISOString()).first())return;
  const list=await candidates(env,cases,rows,since);
  if (!list.length)return;
  const [people,channels]=await Promise.all([agencyDirectory(env,list.map(h=>h.listing_id)),allowedChannels(env,ts)]);
  const handled=new Set(),related=new Set();
  let attempted=0;
  for(const h of list) {
    if(handled.has(scope(h))||attempted>=5)continue;
    handled.add(scope(h));
    const c=cases.find(c=>c.notice===h.notice),home=c.homes.find(x=>x.id===h.listing_id);
    if(h.prior_id){
      if(h.status!=="answered"||home.availability!=="stale")continue;
      h.renewal=home.confirmed_at;
    }
    const to=people.get(h.listing_id);
    if(!to||!publicUrl(h,channels)) {
      await held(env,h,to?"check_source":"check_recipient",ts);
      continue;
    }
    const earlier=list.find(o=>o.notice===h.notice&&o.status==="sent"&&o.prior_kind==="general"&&o.delivery==="accepted"
      &&o.prior_agency===to.id&&o.previous_to===to.email&&o.sent_at&&!o.covered&&!related.has(o.prior_id)
      &&people.get(o.listing_id)?.id===to.id&&o.operation===h.operation&&o.url!==h.url&&publicUrl(o,channels));
    const group=list.filter(x=>scope(x)===scope(h));
    ++attempted;
    if(await enqueue(env,h,group,to,earlier,c,ts)) {
      if(earlier)related.add(earlier.prior_id);
    }
  }
}
