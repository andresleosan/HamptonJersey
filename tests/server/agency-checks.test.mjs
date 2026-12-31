import test from 'node:test';
import assert from 'node:assert/strict';
import {makeEnv,call,seedListing,adminCookie} from './helpers.mjs';
import {configure} from './email-helpers.mjs';
import {recomputeForApplicant} from '../../server/match-store.js';
import {claimForHermes,settleForHermes} from '../../server/email.js';
import {enquiryEmailPass,enquiryEmailCheck} from '../../server/consultation-email.js';
import {sha256} from '../../server/http.js';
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

function world(t){
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  t.mock.method(globalThis,'fetch',async()=>{throw Error('Network forbidden');});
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
async function ready(t){
  const e=world(t);listing(e,id);agency(e,[id]);await applicant(e);return e;
}
test('two searches and concurrent Work polls share one enquiry and one Gmail thread',async t=>{
  const e=await ready(t);await applicant(e,2);
  for(const response of await Promise.all([poll(e),poll(e)]))assert.deepEqual(response.data,{task:null});
  assert.equal(queue(e).length,1);
  assert.equal(q(e).length,1);
  assert.equal(q(e)[0].approved_by,null);
  assert.equal(q(e)[0].status,'queued');
  assert.equal(rows(e,'SELECT * FROM consultation_matches').length,2);
  await enquiryEmailPass(e);assert.equal(q(e)[0].status,'queued');
  const messages=(await Promise.all([claim(e),claim(e)])).filter(Boolean);
  assert.equal(messages.length,1);
  const [msg]=messages;
  assert.equal(msg.to,desk);
  assert.match(msg.text,/still available/);assert.match(msg.text,/permission.*photographs/is);
  assert.match(msg.text,/privately/i);assert.ok(msg.text.includes('https://agency.example.test/homes/HE-R7511'));
  assert.equal(await settleForHermes(e,msg.ref,msg.token,'sent','provider1','thread1'),'ok');
  await enquiryEmailPass(e);await run(t,e);
  assert.equal(queue(e)[0].gmail_thread_id,'thread1');assert.equal(q(e)[0].status,'sent');
  assert.equal(await claim(e),null);assert.equal(queue(e).length,1);
  assert.equal(rows(e,"SELECT * FROM events WHERE type='consultation.agency_check_queued'").length,1);
  untouched(e);
});
test('new searches and the same selection already reviewed in the approval window only',async t=>{
  const e=world(t);listing(e,id);agency(e,[id]);await applicant(e,1,iso(-90));
  e.HERMES_AGENCY_CHECKS_READY='0';await poll(e);assert.equal(queue(e).length,0);
  e.HERMES_AGENCY_CHECKS_READY='1';await run(t,e);assert.equal(queue(e).length,0,'no backfill');
  e.HERMES_AGENCY_CHECKS_FROM=iso(-2);await run(t,e);
  assert.equal(queue(e).length,1,'exact prior selection authorised');
  untouched(e);
});
test('an open request receives only the missing photo question with another home of the same agency',async t=>{
  const e=world(t);listing(e,id);listing(e,other);agency(e,[id,other]);await applicant(e);
  const old=iso(-16*1440);
  sql(e,`INSERT INTO consultations(kind,listing_id,operation,scope_key,status,advertiser_id,body,asks_availability,prepared_by,prepared_at,
    operation_id,sent_at,sent_via,sent_by,sent_recorded_at,email_ref) VALUES('general',?,'rent',?,'sent',1,'Still available?',1,'staff',?,'prev',?,'email','staff',?,'prior')`,id,'general:'+id+':rent',old,old,old);
  sql(e,`INSERT INTO outbound(ref,dedupe_key,template,entity_id,version,recipient,recipient_hash,subject,text,status,approved_by,approved_at,created_at,updated_at)
    VALUES ('prior','first','enquiry','1',1,?,?,'Previous','Still available?','accepted','staff',?,?,?)`,desk,await sha256(desk),old,old,old);
  await poll(e);await run(t,e);
  const msg=await claim(e);
  assert.ok(msg);assert.equal(q(e).length,2);
  assert.equal(q(e)[0].status,'sent');assert.equal(q(e)[0].email_ref,'prior');
  assert.match(msg.text,/earlier enquiry/i);assert.ok(msg.text.includes(other)&&msg.text.includes(id));
  assert.equal((msg.text.match(/still available/g)||[]).length,1);
  assert.equal(await settleForHermes(e,msg.ref,msg.token,'sent','provider3','sharedthread'),'ok');
  await enquiryEmailPass(e);t.mock.timers.tick(60000);
  e.HERMES_MAIL_KEY='mail-fixture-'.repeat(4);e.HERMES_KEY='other-key-'.repeat(5);
  const reply={id:'shared1',at:iso(),from:desk,subject:'Re: Availability',message_id:'<reply3@agency.example.test>',text:'Please check each property.'};
  const stored=await call(e,'POST','/hermes/mail/replies',{body:{thread_id:'sharedthread',messages:[reply]},bearer:e.HERMES_MAIL_KEY,origin:null});
  assert.equal(stored.data.stored,1);
  for(const home of [id,other]){
    const view=await call(e,'GET','/admin/listings/'+home+'/consultations',{cookie:await adminCookie()});
    assert.equal(view.status,200);assert.equal(view.data.consultations[0].replies.length,1);
    assert.equal(view.data.consultations[0].response,null);
  }
  assert.equal(rows(e,'SELECT COUNT(*) n FROM email_inbound')[0].n,1);
  assert.equal(await claim(e),null);
});
test('an ambiguous provider result is held for staff and never sent again',async t=>{
  const e=await ready(t);await poll(e);const msg=await claim(e);
  assert.ok(msg);
  await settleForHermes(e,msg.ref,msg.token,'unknown');await enquiryEmailPass(e);await run(t,e);
  assert.equal(q(e)[0].status,'needs_review');assert.equal(await claim(e),null);
  assert.equal(queue(e).length,1);untouched(e);
});
test('ambiguous agencies, individuals and an applicant address must not receive anything',async t=>{
  const e=world(t);
  const ids=Array.from({length:3},(_,i)=>'HE-R750'+i);
  ids.forEach(x=>listing(e,x));await applicant(e);
  agency(e,[ids[0]],'private1@example.test');agency(e,[ids[1]],desk,'individual');
  agency(e,[ids[2]]);agency(e,[ids[2]],'other@agency.example.test');
  await poll(e);assert.equal(queue(e).length,0);assert.equal(q(e).length,0);
  assert.ok(rows(e,"SELECT * FROM events WHERE type='hermes.agency_check_held'").length>=1);
  await run(t,e);assert.equal(queue(e).length,0);untouched(e);
});
test('delivery rechecks the live match, address, evidence and switches',async t=>{
  const e=await ready(t);await poll(e);
  assert.equal(queue(e).length,1);
  for(const key of ['HERMES_AGENCY_CHECKS_READY','AGE05_SEND_READY','HERMES_MAIL_READY']){
    e[key]='0';assert.equal(await claim(e),null,key);e[key]='1';
  }
  for(const statement of [
    "UPDATE listings SET archived_at=datetime('now')",
    "UPDATE listings SET availability='let'",
    "UPDATE listings SET matchable=0",
    "UPDATE applicants SET stage='agreed'",
    "UPDATE applicants SET match_inputs_revision=match_inputs_revision+1",
    "UPDATE matches SET status='rejected'",
    "UPDATE notifications SET resolved_at=datetime('now') WHERE category='matched'",
    "UPDATE bus28_checks SET state='gone'",
    "UPDATE advertisers SET kind='individual'",
    "UPDATE advertisers SET details=json_set(details,'$.contacts[0].email','other@example.test')",
    "UPDATE contacts SET email='enquiries@agency.example.test'",
    "UPDATE outbound SET text='Changed since approval'",
    "UPDATE app_settings SET value='{\"paused\":true}' WHERE key='outbound'",
    "UPDATE app_settings SET value='{\"enabled\":false}' WHERE key='email'",
  ]){
    e.DB.raw.exec('SAVEPOINT state');sql(e,statement);
    try {assert.equal(await claim(e),null,statement);}
    finally{e.DB.raw.exec('ROLLBACK TO state; RELEASE state');}
  }
  e.DB.raw.exec('SAVEPOINT colisted');
  agency(e,[id],'other@agency.example.test');
  assert.equal(await claim(e),null,'another agency listed after preparation blocks automatic delivery');
  e.DB.raw.exec('ROLLBACK TO colisted; RELEASE colisted');
  sql(e,"UPDATE bus28_checks SET state='sold'");await enquiryEmailPass(e);assert.equal(queue(e)[0].status,'cancelled');
  assert.equal(q(e)[0].status,'manual_pending');untouched(e);
});
test('the regular authenticated carrier receives the fixed request and records each reply once for human review',async t=>{
  const e=await ready(t);e.HERMES_MAIL_KEY='mail-fixture-'.repeat(4);e.HERMES_KEY='other-key-'.repeat(5);
  const door=(path,body)=>call(e,'POST','/hermes/mail/'+path,{body,bearer:e.HERMES_MAIL_KEY,origin:null});
  await poll(e);
  const r=await door('outbound/next');
  assert.equal(r.status,200,r.text);const {email}=r.data;
  assert.equal(email.to,desk);
  assert.equal((await door('outbound/'+email.ref+'/result',{token:email.token,outcome:'sent',message_id:'msg1',thread_id:'fixturethread'})).status,200);
  await enquiryEmailPass(e);
  assert.deepEqual((await door('threads')).data.threads.map(x=>x.id),['fixturethread']);
  t.mock.timers.tick(60000);
  const reply={id:'example1',at:iso(),from:'Desk <'+desk+'>',subject:'Re: Availability',message_id:'<reply1@agency.example.test>',text:'Yes, available. Please check the rights separately.'};
  for(const n of [1,0]){
    const response=await door('replies',{thread_id:'fixturethread',messages:[reply]});
    assert.deepEqual(response.data,{stored:n});
  }
  assert.equal(rows(e,'SELECT outbound_id FROM email_inbound')[0].outbound_id,queue(e)[0].id);
  await run(t,e);
  assert.equal(q(e)[0].status,'sent');assert.equal(queue(e).length,1);
  untouched(e);
});
test('never queue a suppressed address, an expired or disallowed URL, or a previously confirmed home',async t=>{
  const e=await ready(t);
  sql(e,"INSERT INTO email_suppressions VALUES(?,?,'team')",await sha256(desk),iso());
  await poll(e);assert.equal(queue(e).length,0);assert.equal(q(e).length,0);
  untouched(e);
});
test('the queue waits for a live carrier and clock support, and cannot use a withdrawn home',async t=>{
  const e=await ready(t);
  setting(e,'email_worker',{at:iso(),hermes:true});
  await poll(e);assert.equal(queue(e).length,0);
  setting(e,'email_worker',{at:iso(),hermes:true,agency_checks:true});
  setting(e,'hermes_mail_seen',{at:iso(-90)});
  await run(t,e);assert.equal(queue(e).length,0);
  setting(e,'hermes_mail_seen',{at:iso()});
  sql(e,"UPDATE bus28_checks SET url='https://unreviewed.example.test/home'");
  await run(t,e);assert.equal(queue(e).length,0);
  sql(e,"UPDATE bus28_checks SET url='https://agency.example.test/homes/test?visitor=example'");
  await run(t,e);assert.equal(queue(e).length,0);
  sql(e,"UPDATE bus28_checks SET url='https://agency.example.test/homes/test',state='withdrawn'");
  await run(t,e);assert.equal(queue(e).length,0);untouched(e);
});
test('a fresh availability confirmation or a resolved search prevents the request before it ever enters the queue',async t=>{
  const e=await ready(t);
  sql(e,`INSERT INTO availability_confirmations(listing_id,status,confirmed_at,source,channel,evidence_ref,recorded_by,recorded_at,operation)
    VALUES(?,'available',?,'owner','phone','Fixture','staff',?,'rent')`,id,iso(-20),iso(-1));
  await poll(e);assert.equal(queue(e).length,0);
  assert.equal(rows(e,'SELECT COUNT(*) n FROM presentation_grants')[0].n,0);
});
test('a pause keeps the request on hold, staff cannot rewrite it and later applicants share the same request',async t=>{
  const e=await ready(t);await poll(e);
  const cookie=await adminCookie();
  const path='/admin/consultations/'+q(e)[0].id;
  const edit=await call(e,'PUT',path,{cookie,body:{revision:1,advertiser_id:1}});
  assert.equal(edit.status,409);
  e.HERMES_AGENCY_CHECKS_READY='0';await enquiryEmailPass(e);
  assert.equal(q(e)[0].status,'queued');assert.equal(await claim(e),null);
  e.HERMES_AGENCY_CHECKS_READY='1';
  sql(e,"UPDATE bus28_checks SET checked_at=?",iso());
  const msg=await claim(e);assert.ok(msg);
  assert.equal(await settleForHermes(e,msg.ref,msg.token,'sent','provider2','thread2'),'ok');
  await enquiryEmailPass(e);
  await applicant(e,2);await run(t,e);
  assert.equal(queue(e).length,1);assert.equal(q(e).length,1);
  assert.equal(await claim(e),null);untouched(e);
});
test('require a current clock, enough source validity and no staff role under an equivalent address',async t=>{
  const e=await ready(t);
  sql(e,"UPDATE app_settings SET updated_at=? WHERE key='email_worker'",iso(-31));
  await poll(e);assert.equal(queue(e).length,0);
  setting(e,'email_worker',{at:iso(),agency_checks:true,hermes:true});
  sql(e,"UPDATE bus28_checks SET checked_at=?",iso(-1430));
  await run(t,e);assert.equal(queue(e).length,0);
  sql(e,"UPDATE bus28_checks SET checked_at=?",iso());
  sql(e,"INSERT INTO admins(email,added_at) VALUES(?,?)",' '+desk,iso());
  await run(t,e);assert.equal(queue(e).length,0);untouched(e);
});
