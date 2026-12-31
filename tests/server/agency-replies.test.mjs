import test from 'node:test';
import assert from 'node:assert/strict';
import {sha256} from '../../server/http.js';
import {call,adminCookie,seedMedia} from './helpers.mjs';
import {settleForHermes} from '../../server/email.js';
import {enquiryEmailPass} from '../../server/consultation-email.js';
import {desk,sql,rows,queue,q,poll,claim,iso,run,id,other,world,listing,agency,applicant,ready,untouched} from './agency-fixtures.mjs';
const owner='reviewer.fixture@example.test',yes='Still available. You may share the listing photographs privately with a prospective tenant.';
const admin=async(e,path,body,who=owner)=>call(e,body?'POST':'GET','/admin/'+path,{cookie:await adminCookie(who),body});
const path=n=>'triage/agency/'+n;
const alerts=e=>rows(e,"SELECT id,task_key,assigned_to,resolved_at FROM notifications WHERE task_key LIKE 'hermes:proposal:%'");
const staff=e=>rows(e,"SELECT id FROM notifications WHERE task_key LIKE 'hermes:agency-review:%'");
const open=async(e,n=alerts(e)[0]?.id)=>{
 const view=await admin(e,path(n));assert.equal(view.status,200,view.text);return view.data;
};
async function setup(t,reuse=false){
 const e=await ready(t,reuse);
 Object.assign(e,{HERMES_AGENCY_REPLIES_READY:'1',AGE11_REVIEW_READY:'1',AGE12_PRESENTATIONS_READY:'1',
   HERMES_MAIL_KEY:'mail-fixture-'.repeat(4),HERMES_KEY:'other-key-'.repeat(5)});
 sql(e,"INSERT INTO admins(email,added_by,added_at) VALUES(?,'setup',?)",owner,iso(-120));
 seedMedia(e,{listing_id:id,origin:'external',public:0,source_url:'https://agency.example.test/front.jpg',
    r2_key:'archive/front.jpg',thumb_key:'archive/small.jpg',id:'A7511'});
 e.MEDIA.store.set('archive/front.jpg',{body:new Uint8Array([1,2,3]),type:'image/jpeg'});
 await poll(e);
 const m=await claim(e);assert.ok(m);
 await settleForHermes(e,m.ref,m.token,'sent','provider1','thread1');await enquiryEmailPass(e);
 return e;
}
async function reply(t,e,text=yes,extra={}){
 t.mock.timers.tick(60000);
 const body={thread_id:'thread1',messages:[{id:'reply'+Date.now(),at:iso(),from:'Agency <'+desk+'>',subject:'Re: Enquiry',
   message_id:'<msg'+Date.now()+'@agency.example.test>',text,...extra}]};
 const post=()=>call(e,'POST','/hermes/mail/replies',{body,bearer:e.HERMES_MAIL_KEY,origin:null});
 assert.equal((await post()).data.stored,1);
 assert.equal((await post()).data.stored,0);
}
test('a clear answer prepares a private, authenticated, inert draft once, even when Work polls concurrently',async t=>{
 const e=await setup(t);await reply(t,e);t.mock.timers.tick(6*60e3);
 for(const r of await Promise.all([poll(e),poll(e)])) assert.deepEqual(r.data,{task:null});
 await run(t,e);
 assert.equal(alerts(e).length,1);
 const [n]=alerts(e);assert.equal(n.assigned_to,null);
 assert.equal((await call(e,'GET','/admin/'+path(n.id))).status,401);
 const v=await open(e);assert.equal(v.ready,true);assert.equal(v.confirmed,false);
 assert.equal(v.listing,id);assert.equal(v.can_approve,false);assert.match(v.draft,/private/i);
 assert.ok(!v.link);assert.equal(v.messages.length,1);
 assert.equal((await admin(e,'triage')).data.proposals[0].agency[0].notice,n.id);
 assert.equal((await admin(e,path(n.id),undefined,'colleague@example.test')).data.can_review,true);
 assert.equal((await admin(e,path(n.id)+'/confirm',{hash:v.hash},'former@example.test')).status,401);
 assert.equal((await admin(e,path(n.id)+'/approve',{hash:v.hash})).status,409);
 assert.doesNotMatch(JSON.stringify(rows(e,"SELECT data FROM events WHERE type LIKE 'hermes.agency_%'")),/Customer|prospective|@|https:/);
 untouched(e);assert.equal(queue(e).length,1);
});
test('partial evidence, bounces, auto-responses, spoofed senders, quoted and conditional replies need a person',async t=>{
 const e=await setup(t);
 for(const [text,extra] of [['Still available.'],[yes,{from:'another@example.test'}],[yes,{auto_submitted:'auto-replied'}],
  [yes,{truncated:true}],[yes,{html_only:true}],[yes,{from:'mailer-daemon@agency.example.test'}],['We cannot confirm.\n> '+yes],
  ['Still available. You may share photos only if the owner agrees.']]){
  await reply(t,e,text,extra);await run(t,e);assert.equal(alerts(e).length,0,text);
 }
 assert.ok(staff(e).length>=1);untouched(e);
});
test('approve only the exact text, current contact and live home, and suspend a superseded confirmation',async t=>{
 const e=await setup(t);await reply(t,e);await run(t,e);
 const n=alerts(e)[0].id,v=await open(e);
 for(const statement of ["UPDATE advertisers SET suppressed_at=datetime('now')","UPDATE bus28_checks SET state='gone'",
   "UPDATE applicants SET search_state='needs_review'","UPDATE listings SET rent=rent+10",
   "UPDATE email_inbound SET sender='other@example.test'","UPDATE contacts SET name='Different Person'",
   "UPDATE applicants SET match_inputs_revision=match_inputs_revision+1"]){
   const site=await setup(t,true);await reply(t,site);await run(t,site);
   const draft=await open(site),key=alerts(site)[0].id;
   sql(site,statement);assert.equal((await admin(site,path(key)+'/confirm',{hash:draft.hash})).status,409,statement);
   untouched(site);
 }
 await reply(t,e,'Unfortunately this property is no longer available.');await run(t,e);
 assert.equal((await admin(e,path(n)+'/confirm',{hash:v.hash})).status,409);
 assert.equal((await admin(e,'triage')).data.proposals.length,0);
 assert.equal((await open(e,n)).ready,false);assert.equal(alerts(e).length,1);untouched(e);
});
test('explicit evidence review checks private storage and human approval issues one dormant private link without a send',async t=>{
 const e=await setup(t);await reply(t,e);await run(t,e);
 const n=alerts(e)[0].id,v=await open(e);
 const confirm=await admin(e,path(n)+'/confirm',{hash:v.hash});assert.equal(confirm.status,200,confirm.text);
 assert.equal(q(e)[0].status,'answered');
 assert.equal(rows(e,'SELECT * FROM availability_confirmations').length,1);
 assert.equal(rows(e,'SELECT * FROM image_permissions').length,0);
 const checked=await open(e);assert.equal(checked.confirmed,true);assert.equal(checked.can_approve,false);
 const [asset]=rows(e,'SELECT * FROM property_capture_assets');assert.equal(asset.state,'stored');
 const saved=await admin(e,'photo-permissions',{status:'private_approved',basis:'authorized_unbranded',version:0,asset_id:asset.id,evidence_ref:checked.evidence});
 assert.equal(saved.status,200,saved.text);
 const ready=await open(e);assert.equal(ready.can_approve,true);assert.equal(ready.photos.length,1);
 assert.equal((await admin(e,path(n)+'/approve',{hash:checked.hash})).status,409);
 const sign=()=>admin(e,path(n)+'/approve',{hash:ready.hash},'colleague@example.test');
 const r=await sign();assert.equal(r.status,200,r.text);assert.match(r.data.link,/\/presentation#/);
 assert.equal((await sign()).status,409);
 assert.equal(rows(e,'SELECT * FROM presentation_grants WHERE sent_at IS NULL').length,1);
 assert.equal(rows(e,'SELECT * FROM presentation_reviews').length,1);
 assert.equal(rows(e,'SELECT * FROM presentation_sends').length,0);
 assert.ok(alerts(e)[0].resolved_at);assert.equal(queue(e).length,1);
 assert.equal(rows(e,'SELECT client_email_ref FROM matches')[0].client_email_ref,null);
 await run(t,e);assert.equal(alerts(e).length,1);
 assert.equal(rows(e,"SELECT approved_by FROM presentation_reviews")[0].approved_by,'colleague@example.test');
 const grant='presentations/'+r.data.grant_id;
 const snap=(await admin(e,grant+'/review')).data.snapshot_hash;
 assert.equal((await admin(e,grant+'/approve',{snapshot_hash:snap,version:1})).status,409);
 await reply(t,e,'This property has been let. You may not share the photographs.');
 const blocked=await admin(e,grant+'/sent',{});
 assert.equal(blocked.status,409,blocked.text);
 assert.equal(rows(e,'SELECT * FROM presentation_sends').length,0);
 assert.equal(queue(e).length,1);
});

test('two complementary statements with quoted mail form one proposal and one approval',async t=>{
 const e=await setup(t);
 await reply(t,e,'The flat is available.');await run(t,e);
 assert.equal(alerts(e).length,0);
 await reply(t,e,'You may share the photos privately with prospective tenants.\n\nOn Thu, 31 Dec, Hampton <desk@example.test> wrote:\n> The property is unavailable.');
 await run(t,e);
 assert.equal(alerts(e).length,1);
 const v=await open(e);
 assert.equal(v.ready,true);assert.equal(v.messages.length,2);
 assert.equal((await admin(e,path(alerts(e)[0].id)+'/confirm',{hash:v.hash})).status,200);
 const checked=await open(e);
 const [asset]=rows(e,'SELECT * FROM property_capture_assets');
 assert.equal((await admin(e,'photo-permissions',{status:'private_approved',basis:'authorized_unbranded',version:0,asset_id:asset.id,evidence_ref:checked.evidence})).status,200);
 const sign=await admin(e,path(alerts(e)[0].id)+'/approve',{hash:(await open(e)).hash});
 assert.equal(sign.status,200,sign.text);
 assert.equal(rows(e,"SELECT COUNT(*) n FROM notifications WHERE task_key LIKE 'hermes:agency-review:%' AND resolved_at IS NOT NULL")[0].n,1);
 const sent=await admin(e,'presentations/'+sign.data.grant_id+'/sent',{});
 assert.equal(sent.status,200,sent.text);
 assert.equal(rows(e,'SELECT * FROM presentation_sends').length,1);
 assert.equal(queue(e).length,1);
});

test('one agency, two homes, only an unambiguous property-specific answer prepares a draft',async t=>{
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
  assert.equal(await settleForHermes(e,msg.ref,msg.token,'sent','provider3','thread1'),'ok');
  await enquiryEmailPass(e);t.mock.timers.tick(60000);
  e.HERMES_MAIL_KEY='mail-fixture-'.repeat(4);e.HERMES_KEY='other-key-'.repeat(5);
  Object.assign(e,{HERMES_AGENCY_REPLIES_READY:'1',AGE11_REVIEW_READY:'1',AGE12_PRESENTATIONS_READY:'1'});
  await reply(t,e,yes);await run(t,e);
  assert.equal(alerts(e).length,0);
  await reply(t,e,other+': '+yes+'\n'+id+': The property is no longer available.');await run(t,e);
  assert.equal(alerts(e).length,1);
  const v=await admin(e,path(alerts(e)[0].id),undefined,'colleague@example.test');
  assert.equal(v.data.listing,other);assert.equal(v.data.ready,true);
  assert.equal(queue(e).length,2);
  assert.equal(rows(e,'SELECT COUNT(*) n FROM email_inbound')[0].n,2);
  assert.equal(await claim(e),null);
});
