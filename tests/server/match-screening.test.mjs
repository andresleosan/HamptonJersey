import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, seedListing, adminCookie } from './helpers.mjs';
import { recomputeForApplicant } from '../../server/match-store.js';

const workKey = 'local-work-1234567890'.repeat(2);
const poll = env => call(env,'POST','/hermes/work/next',{bearer:workKey,origin:null,body:{}});
const path = '/admin/triage/matches';
const read = async(env,id='') => {
  const r=await call(env,'GET',path+id,{cookie:await adminCookie()});
  assert.equal(r.status,200,r.text);
  assert.equal(r.headers.get('cache-control'),'no-store');
  return r.data;
};
const query=(env,sql,...args)=>env.DB.raw.prepare(sql).all(...args);
const run=(env,sql,...args)=>env.DB.raw.prepare(sql).run(...args);
const events=env=>query(env,"SELECT data FROM events WHERE type='hermes.matches_screened'");
const when=d=>new Date(Date.now()-d*86400000).toISOString();
const enable=env=>Object.assign(env,{HERMES_WORK_KEY:workKey,HERMES_TRIAGE_READY:'1',HERMES_MATCH_SCREENING_READY:'1',
  BUS28_ARCHIVE_REFRESH_READY:'1',EST15_UNAVAILABILITY_READY:'1',EST16_AVAILABILITY_READY:'1',
  SPR03_CAPTURE_READY:'1',AGE10_PHOTOS_READY:'1',AGE12_PRESENTATIONS_READY:'1',AGE11_REVIEW_READY:'1',
  NOT0809_INBOX_READY:'1',AGE16_ACCEPT_EMAIL_READY:'1',AGE17_AGENCY_ENQUIRY_READY:'1',AGE17_CLIENT_LINK_EMAIL_READY:'1'});
const home=(env,id,over={})=>seedListing(env,{id:'HE-R00'+id,title:'Fixture home '+id,operation:'rent',sale_price:null,
  availability:'to_let',rent:1500,rent_period:'month',currency:'GBP',bedrooms:2,parish:'St Helier',housing_category:'registered',
  matchable:1,published:1,...over});
async function world(t, count=1) {
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-31T07:00:00Z')});
  t.mock.method(globalThis,'fetch',async()=>{throw Error('Network forbidden');});
  const env=enable(makeEnv());
  for(let i=1;i<=count;++i)home(env,i);
  const now=when(0);
  run(env,'INSERT INTO contacts (name,email,last_activity_at,created_at,updated_at) VALUES (?,?,?,?,?)','Private Client','client@example.test',now,now,now);
  run(env,`INSERT INTO applicants(contact_id,operation,stage,source,budget_max,bedrooms_min,pets,household_adults,household_children,household_total,created_at,updated_at,requirement_priorities)
    VALUES (1,'rent','searching','web',2000,2,'[{"kind":"none"}]',1,0,1,?,?,?)`,now,now,
    JSON.stringify({version:1,values:{budget:'must',bedrooms:'must'},unknown:[]}));
  await recomputeForApplicant(env,1,'system');
  return env;
}
function confirm(env,id,status='available',days=0,scope=null){
  run(env,`INSERT INTO availability_confirmations(listing_id,status,confirmed_at,source,channel,evidence_ref,recorded_by,recorded_at,reason,operation)
     VALUES (?,?,?,'owner','phone','Fixture call','staff',?,?,?)`,'HE-R00'+id,status,when(days),when(0),status==='unavailable'?'let':null,scope);
}
function safe(env){
  for(const table of ['outbound','consultations','presentation_grants','presentation_reviews','applicant_team_ready'])
    assert.equal(query(env,'SELECT count(*) n FROM '+table)[0].n,0,table);
  assert.equal(query(env,"SELECT count(*) n FROM matches WHERE status<>'found'")[0].n,0);
  assert.equal(query(env,"SELECT count(*) n FROM notifications WHERE category='matched' AND resolved_at IS NOT NULL")[0].n,0);
}
test('Work screens one open notice automatically and keeps an internal selection without accepting, approving, resolving or contacting',async t=>{
  const env=await world(t,5);
  assert.equal((await call(env,'GET',path)).status,401);
  assert.equal((await call(env,'GET',path,{bearer:workKey,origin:null})).status,401);
  const r=await read(env);
  assert.equal(r.cases.length,1);
  const [item]=r.cases;
  assert.equal(item.homes.length,5);
  assert.equal(item.picks.length,3);
  assert.ok(item.homes.every(h=>h.availability==='unconfirmed' && !h.photos && h.fit==='match'));
  assert.ok(item.homes.every(h=>h.source==='hampton'));
  assert.equal(events(env).length,0);
  assert.deepEqual((await read(env,'/'+item.notice)).cases,[item]);
  assert.equal((await call(env,'GET',path+'/99999',{cookie:await adminCookie()})).status,404);
  for(const res of await Promise.all([poll(env),poll(env)]))assert.deepEqual(res.data,{task:null});
  t.mock.timers.tick(6*60000);await poll(env);
  assert.equal(events(env).length,1);
  assert.doesNotMatch(JSON.stringify(events(env)),/@|HE-R|Fixture|Private Client|£|phone|budget/);
  confirm(env,5); t.mock.timers.tick(6*60000);await poll(env);
  const [latest]=(await read(env)).cases;
  assert.equal(events(env).length,2);
  assert.equal(latest.picks[0],'HE-R005');
  assert.equal(latest.homes[0].availability,'confirmed');
  assert.equal(latest.homes[0].photos,false);
  safe(env);
});
test('human evidence, website visibility, conflicts and withdrawals stay separate, even before rematching',async t=>{
  const env=await world(t,7);
  confirm(env,1,'available',15); confirm(env,2,'available',0,'sale'); confirm(env,3,'unavailable');
  confirm(env,4); confirm(env,4,'unknown',0,'rent');
  run(env,"UPDATE listings SET matchable=0 WHERE id='HE-R005'");
  run(env,"UPDATE listings SET rent=5000 WHERE id='HE-R006'");
  run(env,"UPDATE listings SET published=0 WHERE id='HE-R007'");
  run(env,`INSERT INTO bus28_checks(listing_id,url,state,checked_at) VALUES ('HE-R007','https://agency.test/7','listed',?)`,when(0));
  let [one]=(await read(env)).cases;
  const h=n=>one.homes.find(h=>h.id==='HE-R00'+n);
  assert.equal(h(1).availability,'stale');assert.equal(h(2).availability,'unconfirmed');
  assert.equal(h(3).availability,'withdrawn');assert.equal(h(4).availability,'conflict');
  assert.equal(h(5).availability,'withdrawn');assert.equal(h(6).fit,'excluded');
  assert.equal(h(7).source,'listed');assert.equal(h(7).availability,'unconfirmed');
  for(const n of [3,4,5,6])assert.ok(!one.picks.includes(h(n).id));
  run(env,"UPDATE bus28_checks SET state='gone' WHERE listing_id='HE-R007'");
  [one]=(await read(env)).cases;
  assert.equal(h(7).availability,'withdrawn');assert.ok(!one.picks.includes('HE-R007'));
  safe(env);
});
test('paused, agreed, overdue move dates, holds and missing requirements cannot become automatic picks',async t=>{
  const env=await world(t);
  for(const stage of ['paused','agreed']) {
    run(env,'UPDATE applicants SET stage=? WHERE id=1',stage);
    const [c]=(await read(env)).cases;assert.equal(c.hold,'stage');assert.deepEqual(c.picks,[]);
  }
  run(env,"UPDATE applicants SET stage='searching',move_in_date='2026-10-01'");
  assert.equal((await read(env)).cases[0].hold,'move_date');
  run(env,"UPDATE applicants SET move_in_date=NULL");
  run(env,`INSERT OR REPLACE INTO app_settings(key,value,updated_at) VALUES('outbound','{"paused":true}',?)`,when(0));
  assert.equal((await read(env)).cases[0].hold,'contact');
  run(env,"UPDATE app_settings SET value='{}' WHERE key='outbound'");
  run(env,"UPDATE applicants SET requirement_priorities=NULL");
  const [case1]=(await read(env)).cases;
  assert.equal(case1.homes[0].fit,'clarify');assert.deepEqual(case1.picks,[]);
  run(env,"UPDATE notifications SET resolved_at=? WHERE category='matched'",when(0));
  assert.deepEqual((await read(env)).cases,[]);
  await poll(env);assert.equal(events(env).length,0);
});
test('switch and snooze protect the worker; the API never creates a client token',async t=>{
  const env=await world(t);
  env.HERMES_MATCH_SCREENING_READY='0';
  await poll(env);assert.equal(events(env).length,0);
  assert.equal((await call(env,'GET',path,{cookie:await adminCookie()})).status,404);
  env.HERMES_MATCH_SCREENING_READY='1';
  run(env,"UPDATE notifications SET snoozed_until='2027-02-01T00:00:00Z',snoozed_revision=revision+1 WHERE category='matched'");
  assert.deepEqual((await read(env)).cases,[]);
  t.mock.timers.tick(6*60000);await poll(env);assert.equal(events(env).length,0);
  safe(env);
});
test('new web registration, duplicate and new stock reach Work without any manual acceptance',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-31T07:00:00Z')});
  const requests=[];
  t.mock.method(globalThis,'fetch',async u=>{
    requests.push(String(u));
    return Response.json({success:true,hostname:'hampton.test'});
  });
  const env=enable(makeEnv());
  env.EST01_SEARCH_STATE_READY='1';
  home(env,1);
  const form={operation:'rent',name:'Fixture Person',phone:'+447700900111',budget_max:2000,
    bedrooms_min:2,parishes_wanted:['St Helier'],privacy:true,marketing:false,turnstile:'fixture'};
  for(const email of ['person@example.test','PERSON@example.test']){
    const result=await call(env,'POST','/applicants',{body:{...form,email}});
    assert.equal(result.status,201,result.text);
  }
  assert.equal(query(env,'SELECT id FROM applicants').length,1);
  assert.equal(query(env,'SELECT id FROM contacts').length,1);
  await poll(env);
  assert.equal(events(env).length,1);
  assert.equal(JSON.parse(events(env)[0].data).total,1);
  home(env,2);
  const {recomputeForListing}=await import('../../server/match-store.js');
  await recomputeForListing(env,'HE-R002','system');
  t.mock.timers.tick(6*60000);
  await poll(env);
  assert.equal(events(env).length,2);
  assert.equal(JSON.parse(events(env)[1].data).total,2);
  assert.ok(requests.every(url=>url.includes('turnstile')));
  safe(env);
});
test('a stale or missing source needs fresh evidence, and an open enquiry suppresses the staff draft',async t=>{
  const env=await world(t,3);
  env.AGE03_ENQUIRIES_READY='1';
  run(env,"UPDATE listings SET published=0 WHERE id IN ('HE-R001','HE-R002')");
  run(env,"INSERT INTO bus28_checks(listing_id,url,state,checked_at) VALUES ('HE-R001','https://example.test/old','listed',?)",when(2));
  let [c]=(await read(env)).cases;
  assert.deepEqual(c.picks,['HE-R003']);
  assert.match(c.homes[0].draft,/still available/);
  assert.doesNotMatch(c.homes[0].draft,/@|Private Client|household/);
  run(env,"INSERT INTO advertisers(name,kind,details,activity_on,created_at,updated_at,updated_by) VALUES ('Fixture','agency','{}',?,?,?,'fixture')",when(0),when(0),when(0));
  run(env,`INSERT INTO consultations(kind,listing_id,operation,scope_key,status,advertiser_id,body,asks_availability,
    prepared_by,prepared_at,operation_id,sent_at,sent_via,sent_by,sent_evidence_ref,sent_operation_id,sent_recorded_at)
    VALUES ('general','HE-R003','rent','general:HE-R003:rent','sent',1,'Request',1,'staff',?,'first',?,'email','staff','ref','send',?)`,when(1),when(1),when(1));
  confirm(env,1);
  [c]=(await read(env)).cases;
  assert.deepEqual(c.picks,['HE-R001','HE-R003']);
  assert.equal(c.homes.find(h=>h.id==='HE-R003').enquiry,'sent');
  assert.ok(c.homes.every(h=>!h.draft));
  await poll(env);
  assert.equal(query(env,'SELECT id FROM consultations').length,1);
  assert.equal(query(env,'SELECT ref FROM outbound').length,0);
});
test('an earlier agency email blocks a new selection and draft even without an open consultation',async t=>{
  const env=await world(t);
  env.AGE03_ENQUIRIES_READY='1';
  run(env,"UPDATE matches SET agency_email_ref='fixture-mail'");
  const [c]=(await read(env)).cases;
  assert.deepEqual(c.picks,[]);
  assert.ok(c.homes[0].agency_contacted);
  assert.ok(!c.homes[0].draft);
  run(env,"UPDATE applicants SET search_state='needs_review'");
  assert.deepEqual((await read(env)).cases,[]);
});
test('Work limits large queues and rotates through every open case without logging unchanged work again',async t=>{
  const env=await world(t);
  for(let id=2;id<=22;id++){
    run(env,"INSERT INTO contacts(id,name,email,last_activity_at,created_at,updated_at) VALUES (?,'Fixture',?,?,?,?)",id,'case'+id+'@example.test',when(0),when(0),when(0));
    run(env,`INSERT INTO applicants(id,contact_id,operation,stage,source,budget_max,bedrooms_min,pets,household_adults,household_children,household_total,created_at,updated_at,requirement_priorities)
      SELECT ?1,?1,operation,stage,source,budget_max,bedrooms_min,pets,household_adults,household_children,household_total,created_at,updated_at,requirement_priorities FROM applicants WHERE id=1`,id);
    await recomputeForApplicant(env,id,'system');
  }
  assert.equal((await read(env)).cases.length,22);
  await poll(env);
  assert.equal(events(env).length,20);
  for(let i=0;i<2;i++){
    t.mock.timers.tick(6*60000);await poll(env);assert.equal(events(env).length,22);
  }
  safe(env);
});
