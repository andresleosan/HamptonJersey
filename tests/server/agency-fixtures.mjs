import assert from 'node:assert/strict';
import {makeEnv,call,seedListing} from './helpers.mjs';
import {configure} from './email-helpers.mjs';
import {recomputeForApplicant} from '../../server/match-store.js';
import {claimForHermes} from '../../server/email.js';
import {enquiryEmailCheck} from '../../server/consultation-email.js';
const key='work-fixture-'.repeat(4),desk='enquiries@agency.example.test';
const sql=(e,s,...a)=>e.DB.raw.prepare(s).run(...a);
const rows=(e,s,...a)=>e.DB.raw.prepare(s).all(...a).map(x=>({...x}));
const queue=e=>rows(e,"SELECT * FROM outbound ORDER BY id");
const q=e=>rows(e,'SELECT * FROM consultations ORDER BY id');
const poll=e=>call(e,'POST','/hermes/work/next',{bearer:key,origin:null,body:{}});
const claim=async e=>claimForHermes(e,await enquiryEmailCheck(e));
const iso=(minutes=0)=>new Date(Date.now()+minutes*60e3).toISOString();
const setting=(e,k,s)=>sql(e,'INSERT OR REPLACE INTO app_settings VALUES(?,?,?,?)',k,JSON.stringify(s),iso(),'fixture');
const run=async(t,e)=>{t.mock.timers.tick(6*60e3);await poll(e);};
const id='HE-R7511',other='HE-R7512';

function world(t,reuse=false){
  if(!reuse)t.mock.timers.enable({apis:['Date'],now:Date.now()});
  if(!reuse)t.mock.method(globalThis,'fetch',async()=>{throw Error('Network forbidden');});
  const e=Object.assign(makeEnv(),{HERMES_WORK_KEY:key,HERMES_MAIL_READY:'1',HERMES_TRIAGE_READY:'1',
    HERMES_MATCH_SCREENING_READY:'1',HERMES_AGENCY_CHECKS_READY:'1',HERMES_AGENCY_CHECKS_FROM:iso(-10),
    BUS28_ARCHIVE_REFRESH_READY:'1',AGE03_ENQUIRIES_READY:'1',AGE05_SEND_READY:'1',AGE06_RESPONSES_READY:'1',
    EST15_UNAVAILABILITY_READY:'1',EST16_AVAILABILITY_READY:'1',AGE16_ACCEPT_EMAIL_READY:'1',AGE17_AGENCY_ENQUIRY_READY:'1',
    AGE17_CLIENT_LINK_EMAIL_READY:'0',PRE10_PURPOSE_READY:'1',AGE10_PHOTOS_READY:'1',SPR03_CAPTURE_READY:'1',NOT0809_INBOX_READY:'1'});
  configure(e,{summary:false,recipients:[]});
  setting(e,'email_worker',{hermes:true,at:iso(),agency_checks:true});
  setting(e,'hermes_mail_seen',{at:iso()});setting(e,'outbound',{paused:false});
  sql(e,"INSERT INTO market_directory_manifests VALUES ('rev-1', ?, ?, 'fixture', 'accepted')",'a'.repeat(64),iso());
  sql(e,`INSERT INTO market_sources(source_ref,channel_id,directory_revision,source_kind,source_class,access_status,method,
    policy_version,evidence_ref,retention_ref,reviewed_at,review_due_at,allowed_hosts,allowed_paths)
    VALUES ('website','site','rev-1','external','general','allowed','http',1,'e','r',?,?,'["agency.example.test"]','["/homes"]')`,iso(-60),iso(1440));
  return e;
}
function listing(e,id) {
  seedListing(e,{id,title:'Private free text, do not echo',operation:'rent',availability:'to_let',matchable:1,
    sale_price:null,rent:1250.80,rent_period:'month',currency:'GBP',bedrooms:2,parish:'St Helier',housing_category:'registered',
    published:0,created_at:iso(-60),updated_at:iso(-60)});
  sql(e,"INSERT INTO bus28_checks(listing_id,url,state,checked_at,reactivated_at) VALUES(?,?,'listed',?,?)",id,'https://agency.example.test/homes/'+id,iso(-5),iso(-60));
}
function agency(e,ids,mail=desk,kind='agency'){
  sql(e,"INSERT INTO advertisers(name,kind,details,activity_on,created_at,updated_at,updated_by) VALUES ('Fixture Agency',?,?,?,?,?,'fixture')",
    kind,JSON.stringify({contacts:[{name:'Agency desk',email:mail}],listing_ids:ids,source_ids:[]}),iso(-30),iso(-30),iso(-30));
}
async function applicant(e,i=1,at=iso(-1)) {
  sql(e,"INSERT INTO contacts(id,name,email,last_activity_at,created_at,updated_at) VALUES (?,'Customer Name',?,?,?,?)",i,'private'+i+'@example.test',at,at,at);
  sql(e,`INSERT INTO applicants(id,contact_id,operation,stage,source,budget_max,bedrooms_min,pets,household_adults,household_children,household_total,created_at,updated_at,requirement_priorities)
    VALUES (?,?,'rent','searching','web',2000,2,'[{"kind":"none"}]',1,0,1,?,?,?)`,i,i,at,at,JSON.stringify({version:1,values:{budget:'must',bedrooms:'must'},unknown:[]}));
  await recomputeForApplicant(e,i,'system');
}
function untouched(e) {
  assert.equal(rows(e,"SELECT id FROM matches WHERE status<>'found' OR client_email_ref IS NOT NULL OR agency_email_ref IS NOT NULL").length,0);
  assert.equal(rows(e,"SELECT id FROM notifications WHERE category='matched' AND resolved_at IS NOT NULL").length,0);
  for(const t of ['presentation_grants','presentation_reviews','image_permissions','availability_confirmations','mail_tasks'])
    assert.equal(rows(e,'SELECT COUNT(*) n FROM '+t)[0].n,0,t);
  for (const r of queue(e)){
    assert.equal(r.template,'agency_check');
    assert.equal(r.approved_by,'hermes:agency');
    assert.doesNotMatch(r.subject+' '+r.text,/Customer|@|Private free text|household|applicant|admin|presentation#|client id/i);
  }
}
async function ready(t,reuse=false){
  const e=world(t,reuse);listing(e,id);agency(e,[id]);await applicant(e);return e;
}
export {key,desk,sql,rows,queue,q,poll,claim,iso,setting,run,id,other,world,listing,agency,applicant,untouched,ready};
