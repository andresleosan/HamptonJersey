import {activeSql,normalizePhone} from './applicants.js';
import {fail} from './http.js';
import {MILESTONES} from './sales.js';
import {realDate,weekday} from './viewings.js';
import {COMPLIANCE,CALENDAR} from './rentals.js';
export {TASK_CATEGORIES} from '../shared/notification-categories.js';

const positive=value=>/^[1-9]\d*$/.test(String(value))&&Number.isSafeInteger(Number(value));
const CONTEXT={sale:['milestone'],rental:['tenancy_id','repair_id','compliance_kind','deadline']};
export function taskTarget(value,manual=false) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['kind','id',...(!manual||value.kind==='rental'?['context']:[])].includes(k)))fail(400,'Choose a task target');
  const kind=value.kind,id=String(value.id??'');
  if(!(manual?['applicant','viewing','rental']:['applicant','viewing','contact','listing','offer','sale','rental','payment','collection']).includes(kind))fail(400,'Invalid task target');
  if(kind==='listing'?!/^HE-[A-Z]\d{3,}$/.test(id):kind==='collection'?id!=='unmatched-payments'&&!/^landlord-statements:\d{4}-\d{2}$/.test(id):!positive(id))fail(400,'Invalid task target');
  const input=value.context;let context;
  if(input!=null){
    if(typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!CONTEXT[kind]?.includes(k)))fail(400,'Invalid task context');
    context={};
    for(const key of CONTEXT[kind]??[])if(Object.hasOwn(input,key)){
      const item=input[key];
      if(key.endsWith('_id')){if(!positive(item))fail(400,'Invalid context ID');context[key]=Number(item);}
      else if(key==='milestone'){if(!MILESTONES.some(([k])=>k===item))fail(400,'Invalid milestone');context[key]=item;}
      else if(key==='compliance_kind'){if(![...COMPLIANCE,...CALENDAR].some(([k])=>k===item))fail(400,'Invalid compliance kind');context[key]=item;}
      else {if(!['deposit','inventory_in','inventory_out'].includes(item))fail(400,'Invalid deadline');context[key]=item;}
    }
    if(context.deadline&&!context.tenancy_id)fail(400,'A deadline needs its tenancy');
  }
  // Keep the pre0033 manual request hash byte-for-byte compatible.
  return {kind,id,...(context&&Object.keys(context).length?{context}:{})};
}

// PRE-14: backups:<run> exists through its system backup.failed event; with backups=true (BACKUP_READY, which needs
// migration 0094) also only while its backup_runs row does. Off, backup_runs is never named.
// ADM-12: case-codes:<day> exists through its system case_codes.cap_reached event (server/case-auth-email.js).
// PUB-10: owner-request:<id> exists while its row does; owner=false (migration 0118 not applied) never names the table.
export function targetExists(kind,id,context='NULL',owner=false,backups=false) {
  const tenancy=`json_extract(${context},'$.tenancy_id')`,repair=`json_extract(${context},'$.repair_id')`;
  return `(CASE ${kind}
    WHEN 'applicant' THEN EXISTS(SELECT 1 FROM applicants WHERE id=${id})
    WHEN 'viewing' THEN EXISTS(SELECT 1 FROM viewing_requests WHERE id=${id})
    WHEN 'contact' THEN EXISTS(SELECT 1 FROM contacts WHERE id=${id})
    WHEN 'listing' THEN EXISTS(SELECT 1 FROM listings WHERE id=${id})
    WHEN 'offer' THEN EXISTS(SELECT 1 FROM offers WHERE id=${id})
    WHEN 'sale' THEN EXISTS(SELECT 1 FROM sales WHERE id=${id}) AND (json_extract(${context},'$.milestone') IS NULL
      OR EXISTS(SELECT 1 FROM sale_milestones WHERE sale_id=${id} AND key=json_extract(${context},'$.milestone')))
    WHEN 'rental' THEN EXISTS(SELECT 1 FROM rentals WHERE id=${id})
      AND (${tenancy} IS NULL OR EXISTS(SELECT 1 FROM tenancies WHERE id=${tenancy} AND rental_id=${id}))
      AND (${repair} IS NULL OR EXISTS(SELECT 1 FROM repairs WHERE id=${repair} AND rental_id=${id}
        AND (${tenancy} IS NULL OR tenancy_id=${tenancy})))
      AND (json_extract(${context},'$.compliance_kind') IS NULL OR EXISTS(SELECT 1 FROM compliance_items
        WHERE rental_id=${id} AND kind=json_extract(${context},'$.compliance_kind')))
    WHEN 'payment' THEN EXISTS(SELECT 1 FROM payments WHERE id=${id})
    WHEN 'collection' THEN (${id}='unmatched-payments' OR ${id}='hermes-hampton' OR ${id} GLOB 'landlord-statements:[0-9][0-9][0-9][0-9]-[01][0-9]' OR EXISTS(SELECT 1 FROM weekly_insights wi WHERE ${id}='weekly-insights:'||wi.week_start)
      OR EXISTS(SELECT 1 FROM market_runs mr WHERE ${id}='market-sweep:'||mr.id AND mr.kind='daily')
      OR (${id} GLOB 'backups:*' AND EXISTS(SELECT 1 FROM events be WHERE be.entity_type='collection' AND be.entity_id=${id}
        AND be.type='backup.failed' AND be.actor='system')${backups ? ` AND EXISTS(SELECT 1 FROM backup_runs br WHERE br.id=substr(${id},9))` : ''})
      OR (${id} GLOB 'case-codes:*' AND EXISTS(SELECT 1 FROM events ce WHERE ce.entity_type='collection' AND ce.entity_id=${id}
        AND ce.type='case_codes.cap_reached' AND ce.actor='system'))
      ${owner ? `OR (${id} GLOB 'owner-request:*' AND EXISTS(SELECT 1 FROM owner_requests WHERE id=substr(${id},15)))` : ''}) ELSE 0 END)`;
}

export const sourceAllowsTarget=(kind,id,event='e')=>`((${event}.entity_type=${kind} AND ${event}.entity_id=${id})
  OR (${kind}='offer' AND ${event}.entity_type='applicant' AND CAST(json_extract(${event}.data,'$.offer_id') AS TEXT)=${id}
    AND EXISTS(SELECT 1 FROM offers WHERE id=${id} AND applicant_id=${event}.entity_id))
  OR (${kind}='sale' AND ${event}.entity_type='applicant' AND CAST(json_extract(${event}.data,'$.sale_id') AS TEXT)=${id}
    AND EXISTS(SELECT 1 FROM sales WHERE id=${id} AND applicant_id=${event}.entity_id)))`;
export const noticeTargetExists=(notice='n',event='e',owner=false,backups=false)=>`${notice}.target_deleted=0 AND ${targetExists(
  `COALESCE(${notice}.target_kind,${event}.entity_type)`,`COALESCE(${notice}.target_id,${event}.entity_id)`,`${notice}.target_context`,owner,backups)}`;

// NOT-08/NOT-09 (NOT0809_INBOX_READY, migration 0088). Off, the Inbox is as before: no SQL below runs; on before 0088, as if Snooze were off.
// On: the agency's call and reply tasks (AGE-08, AGE-06) read as Agency replies and a client's answer to a presentation
// (AGE-12) as Messages, without rewriting what is stored; a task can be snoozed (Snooze, NOT-09).
export const inboxActionsReady=env=>env?.NOT0809_INBOX_READY==='1';
export const categorySql=(on,n='n')=>on?`CASE WHEN ${n}.category='task' AND (${n}.task_key GLOB 'consultation:*:call' OR ${n}.task_key GLOB 'consultation:*:reply')
  THEN 'agency_reply' WHEN ${n}.category='task' AND ${n}.task_key GLOB 'presentation:*' THEN 'message' ELSE ${n}.category END`:`${n}.category`;
// Snoozed: until its time and while nothing changed it since (its revision); a snoozed task is open but not in Needs action.
export const snoozedSql=(n='n')=>`(${n}.snoozed_until IS NOT NULL AND ${n}.snoozed_revision IS ${n}.revision
  AND ${n}.snoozed_until>strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
// Switched on before migration 0088: read as if Snooze were off rather than fail.
export const missingSnooze=e=>/no such column: (\w+\.)?snoozed_/.test(String(e?.message));
const QUICK=[[/^consultation:[^:]+:call$/,'call'],[/^consultation:[^:]+:reply$/,'reply'],[/^work:dictation:applicant:\d+:criteria-proposal$/,'approve']];
// NOT-12: the Inbox's default person, a team setting in app_settings {email, revision} (server/applicant-approve.js).
// Read with each notice (fallback) and only while that person is a panel user: no stored notice is ever given to them.
// approvable: a website registration whose search is still New and active (Approve, from its notice).
export const DEFAULT_PERSON='inbox_default_person';

// A repeated registration is a comparison, never permission to replace data.
// If the active search is different, open the contact's latest record and explain why.
const sameSearch=`(${activeSql('s')}
      AND COALESCE(s.search_operation,s.operation) IS COALESCE(json_extract(e.data,'$.search_operation'),json_extract(e.data,'$.operation'))
      AND s.search_category=COALESCE(json_extract(e.data,'$.search_category'),'residential'))`;
export const registrationReview=`CASE WHEN e.type='applicant.duplicate_submitted' AND e.entity_type='contact' THEN
  CASE WHEN json_extract(e.data,'$.other_contact_id') IS NOT NULL THEN 'check_identity'
    WHEN EXISTS(SELECT 1 FROM applicants s WHERE s.contact_id=e.entity_id AND ${sameSearch}) THEN 'compare'
    ELSE 'second_search' END END`;
export const notificationSelect=(owner=false,on=false,snooze=on,backups=false)=>`SELECT ${backups?'1 AS backups_ready,':''}e.type AS source_type,e.entity_type AS source_entity_type,e.entity_id AS source_entity_id,n.id,n.event_id,${categorySql(on)} AS category,n.title,${
  on?`n.task_key,${snooze?`CASE WHEN ${snoozedSql()} THEN n.snoozed_until END`:'NULL'} AS snoozed_until,${snooze?1:0} AS snooze_ready,`:''}n.created_at,n.action_required,n.resolved_at,n.resolved_by,
  n.source_version,n.revision,n.assigned_to,n.due_at,n.task_reason,n.urgency,n.closed_by_source,
  owner.name AS assigned_name,owner.email IS NOT NULL AS assigned_available,
  COALESCE(fallback.name,fallback.email) AS default_person,e.type='applicant.created' AND a.stage='new' AND ${activeSql('a')} AS approvable,
  CASE WHEN COALESCE(seen.read_revision,0)>=n.revision THEN 1 ELSE 0 END AS is_read,
  COALESCE(n.target_kind,e.entity_type) AS entity_type,COALESCE(n.target_id,e.entity_id) AS entity_id,
  n.target_context,n.target_deleted,COALESCE(c.phone,ac.phone,v.phone) AS raw_phone,
  ${noticeTargetExists('n','e',owner,backups)} AS target_exists, ${registrationReview} AS registration_review,
  CASE WHEN n.target_kind IS NOT NULL THEN COALESCE(ol.title,sl.title,r.address,payment_rental.address,v.name,ac.name,c.name,l.title) END AS context_label,
  CASE WHEN e.entity_type='contact' THEN (SELECT s.id FROM applicants s WHERE s.contact_id=c.id
    ORDER BY ${sameSearch} DESC,s.created_at DESC,s.id DESC LIMIT 1) END AS search_id
  FROM notifications n JOIN events e ON e.id=n.event_id
  LEFT JOIN admins owner ON owner.email=n.assigned_to
  LEFT JOIN admins fallback ON fallback.email=(SELECT json_extract(value,'$.email') FROM app_settings WHERE key='${DEFAULT_PERSON}')
  LEFT JOIN notification_reads seen ON seen.notification_id=n.id AND seen.admin=?
  LEFT JOIN applicants a ON e.entity_type='applicant' AND a.id=e.entity_id
  LEFT JOIN contacts ac ON ac.id=a.contact_id
  LEFT JOIN contacts c ON e.entity_type='contact' AND c.id=e.entity_id
  LEFT JOIN viewing_requests v ON e.entity_type='viewing' AND v.id=e.entity_id
  LEFT JOIN listings l ON e.entity_type='listing' AND l.id=e.entity_id
  LEFT JOIN offers o ON n.target_kind='offer' AND o.id=n.target_id
  LEFT JOIN listings ol ON ol.id=o.listing_id
  LEFT JOIN sales s ON n.target_kind='sale' AND s.id=n.target_id
  LEFT JOIN listings sl ON sl.id=s.listing_id
  LEFT JOIN rentals r ON n.target_kind='rental' AND r.id=n.target_id
  LEFT JOIN payments p ON n.target_kind='payment' AND p.id=n.target_id
  LEFT JOIN tenancies pt ON pt.id=p.tenancy_id
  LEFT JOIN rentals payment_rental ON payment_rental.id=pt.rental_id`;

export function noticeDto({registration_review,source_type,source_entity_type,source_entity_id,raw_phone,search_id,target_context,target_deleted,context_label,task_key,snooze_ready,backups_ready,default_person,approvable,...n}) {
  const numeric=/^[1-9]\d*$/.test(n.entity_id)&&Number.isSafeInteger(Number(n.entity_id));
  const week=n.entity_type==='collection'&&/^weekly-insights:\d{4}-\d{2}-\d{2}$/.test(n.entity_id)?n.entity_id.slice(16):null;
  const weekly=week&&realDate(week)&&weekday(week)==='mon'&&source_type==='analytics.weekly_created'
    &&source_entity_type==='admin'&&source_entity_id===n.entity_id;
  let link=null;
  if(numeric&&n.entity_type==='viewing')link=`#/viewings?viewing=${n.entity_id}`;
  else if(numeric&&n.entity_type==='applicant'&&['hermes.agency_proposal_ready','hermes.agency_reply_review'].includes(source_type))
    link=`#/triage/agency/${n.id}`;
  else if(numeric&&n.entity_type==='applicant'&&source_type==='applicant.market_matched')link='#/automations'; // BUS-04: the market inventory
  else if(numeric&&n.entity_type==='applicant'&&['applicant.search_review','applicant.rejected_price_drop'].includes(source_type))
    link=`#/applicants/${n.entity_id}/matches`; // BUS-17: the review's alternatives, or the rejected home, are in Matches
  else if(numeric&&n.entity_type==='applicant')link=`#/applicants/${n.entity_id}${n.category==='matched'?'/matches':''}`;
  else if(numeric&&n.entity_type==='contact')link=search_id!=null?`#/applicants/${search_id}`:`#/applicants/new?contact=${n.entity_id}`;
  else if(n.entity_type==='listing'&&/^HE-[A-Z]\d{3,}$/.test(n.entity_id))link=`#/p/${encodeURIComponent(n.entity_id)}`;
  else if(numeric&&n.entity_type==='offer')link=`#/sales?offer=${n.entity_id}`;
  else if(numeric&&n.entity_type==='sale')link=`#/sales/${n.entity_id}`;
  else if(numeric&&n.entity_type==='rental')link=`#/rentals/${n.entity_id}`;
  else if(numeric&&n.entity_type==='payment')link=`#/rentals?payment=${n.entity_id}`;
  else if(n.entity_type==='collection'&&/^owner-request:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(n.entity_id))link=`#/owners/${n.entity_id.slice(14)}`; // PUB-10, migration 0118
  else if(weekly)link=`#/insights/weekly/${week}`;
  else if(n.entity_type==='collection'&&n.entity_id==='unmatched-payments')link='#/rentals?payments=unmatched';
  else if(n.entity_type==='collection'&&n.entity_id==='hermes-hampton')link='#/automations'; // BUS-28: its pause
  else if(n.entity_type==='collection'&&/^market-sweep:[0-9a-f-]{36}$/.test(n.entity_id))link='#/automations'; // BUS-08
  else if(n.entity_type==='collection'&&/^landlord-statements:\d{4}-\d{2}$/.test(n.entity_id))link=`#/rentals/statements?month=${n.entity_id.slice(20)}`;
  else if(backups_ready&&n.entity_type==='collection'&&/^backups:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(n.entity_id))
    link=`#/backups/${n.entity_id.slice(8)}`; // PRE-14: the run's summary, only while BACKUP_READY mounts its route
  const context=target_context?JSON.parse(target_context):null;
  if(link&&context){const params=new URLSearchParams();
    for(const [key,param] of [['tenancy_id','tenancy'],['repair_id','repair'],['compliance_kind','check'],['deadline','deadline'],['milestone','milestone']])
      if(context[key]!=null)params.set(param,String(context[key]));
    if(params.size)link+=(link.includes('?')?'&':'?')+params;
  }
  const exists=Boolean(n.target_exists&&!target_deleted),open=Boolean(n.action_required&&!n.resolved_at);
  // NOT-12: an open new-applicant notice from the website offers Approve while its search is still New.
  const approve=open&&exists&&n.category==='new_applicant'&&Boolean(approvable);
  return {...n,...(registration_review&&exists&&open?{registration_review}:{}),...(weekly?{weekly_insights:week}:{}),...(context?{context}:{}),...(context_label&&exists?{context_label}:{}),phone:exists?normalizePhone(raw_phone):null,link:exists?link:null,target_exists:exists,
    can_reopen:Boolean(n.action_required&&n.resolved_at&&!n.closed_by_source&&n.target_exists),
    // NOT-12: an open notice with nobody shows as the default person's (assigned_to stays as stored, so anyone can still
    // claim or assign it), and Approve says whom the search goes to. Neither field is there when it does not apply.
    ...(approve?{can_approve:true}:{}),...(open&&default_person&&(!n.assigned_to||approve)?{default_person}:{}),
    // NOT-09: the one-click action this task's source offers, and whether it can be snoozed (only when switched on).
    ...(task_key!==undefined?{quick:QUICK.find(([re])=>re.test(task_key??''))?.[1]??null,
      can_snooze:Boolean(snooze_ready&&n.action_required&&!n.resolved_at&&!n.snoozed_until&&exists)}:{})};
}
