// Local D1 and R2, no network, no carrier. Exercise a private notification from Work.
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join,dirname}=require("node:path");
const {parseEnv}=require("node:util");
const {execFileSync}=require("node:child_process");
(async()=>{
  assert.equal(process.env.HAMPTON_E2E_ISOLATED,"1");
  assert.equal(process.env.E2E_PRODUCTION_READONLY,"0");
  const base=process.env.BASE.replace("127.0.0.1","localhost"),origin=new URL(base).origin;
  assert.equal(new URL(base).hostname,"localhost");
  const {signSession,COOKIE}=await import("../server/auth.js");
  const wrangler=join(dirname(require.resolve("wrangler")),"..","bin","wrangler.js");
  const vars=parseEnv(readFileSync(process.env.E2E_VARS,"utf8")),admin="reviewer.fixture@example.test";
  const d1=sql=>JSON.parse(execFileSync(process.execPath,[wrangler,"d1","execute","hampton","--local","--persist-to",process.env.E2E_PERSIST,
    "--json","--command",sql],{encoding:"utf8",stdio:["ignore","pipe","pipe"]})).at(-1).results;
  const a=new Date(Date.now()-60000).toISOString(),r=new Date(Date.now()-30000).toISOString();
  const cases=[1280,390];
  const insert=w=>`
    INSERT INTO contacts(id,name,email,last_activity_at,created_at,updated_at)
      VALUES(${w},'Staff fixture ${w}','example${w}@example.test','${a}','${a}','${a}');
    INSERT INTO applicants(id,contact_id,operation,source,stage,created_at,updated_at,budget_max,bedrooms_min,pets,household_adults,household_children,household_total,requirement_priorities)
      VALUES(${w},${w},'rent','web','searching','${a}','${a}',2000,2,'[{"kind":"none"}]',1,0,1,'{"version":1,"values":{"budget":"must","bedrooms":"must"},"unknown":[]}');
    INSERT INTO listings(id,title,use,operation,availability,matchable,rent,rent_period,currency,country,housing_category,bedrooms,parish,published,specs,created_at,updated_at,updated_by)
      VALUES('HE-R${w}','Test flat ${w}','residential','rent','to_let',1,1600.80,'month','GBP','Jersey','registered',2,'St Helier',0,'[]','${a}','${a}','fixture');
    INSERT INTO matches(applicant_id,listing_id,score,checks,status,requirements_rank,created_at,updated_at)
      VALUES(${w},'HE-R${w}',80,'[]','found',0,'${a}','${a}');
    INSERT INTO events(at,actor,entity_type,entity_id,type,data)
      VALUES('${a}','system','applicant','${w}','applicant.matched','{}');
    INSERT INTO notifications(event_id,category,title,action_required,created_at)
      VALUES(last_insert_rowid(),'matched','Review match',1,'${a}');
    INSERT INTO bus28_checks(listing_id,url,state,checked_at) VALUES('HE-R${w}','https://agency.example.test/${w}','listed','${a}');
    INSERT INTO advertisers(id,name,kind,details,activity_on,created_at,updated_at,updated_by)
      VALUES(${w},'Example Agency','agency','{"contacts":[{"email":"agency@example.test","name":"Desk","phones":[]}],"listing_ids":["HE-R${w}"],"source_ids":[],"channels":[]}', '${a}','${a}','${a}','fixture');
    INSERT INTO consultations(id,kind,listing_id,operation,scope_key,status,advertiser_id,body,asks_availability,prepared_by,prepared_at,
      operation_id,sent_at,sent_recorded_at,sent_via,sent_by,email_ref)
      VALUES(${w},'general','HE-R${w}','rent','general:HE-R${w}:rent','sent',${w},'Availability? Photos?',1,'hermes:agency','${a}',
       'fixture${w}','${a}','${a}','email','hermes:agency','ref${w}');
    INSERT INTO outbound(ref,dedupe_key,template,entity_id,version,recipient,recipient_hash,subject,text,status,approved_by,approved_at,created_at,updated_at,claimed_at,message_id,gmail_thread_id)
      VALUES('ref${w}','key${w}','agency_check','${w}',1,'agency@example.test','${"a".repeat(64)}','Photo request','Question'||char(10)||'https://agency.example.test/${w}'||char(10)||'HE-R${w}','accepted',
      'hermes:agency','${a}','${a}','${a}','${a}','msg${w}','thread${w}');
    INSERT INTO email_inbound(dedupe_key,sender,text,html_only,truncated,message_id,outbound_id,received_at,reply_kind)
      VALUES('key${w}','agency@example.test','Still available. You may share the listing photographs privately with a prospective tenant.',0,0,'<reply${w}@example.test>',last_insert_rowid(),'${r}','human');
    INSERT INTO events(at,actor,entity_type,entity_id,type,data)
      VALUES('${a}','hermes:agency','listing','HE-R${w}','consultation.agency_check_queued','{"consultation_id":${w},"email_ref":"ref${w}","version":1}');`;
  d1(`INSERT INTO admins(email,added_by,added_at) VALUES ('${admin}','setup','${a}');`+cases.map(insert).join(""));
  if(process.env.E2E_SHOTS)require('node:fs').mkdirSync(process.env.E2E_SHOTS,{recursive:true});
  const browser=await require(process.env.PW).chromium.launch();
  const ctx=await browser.newContext(),errors=[];
  try{
    const user=await signSession(admin,vars.SESSION_SECRET);
    const photo=readFileSync(join(__dirname,"fixtures/media-upload/baseline.jpg")),thumb=readFileSync(join(__dirname,"fixtures/media-upload/thumb.jpg"));
    await ctx.addCookies([{name:COOKIE,value:user,domain:"localhost",path:"/",httpOnly:true,secure:true,sameSite:"Strict"}]);
    for(const w of cases){
      const up=await ctx.request.post(base+`api/admin/listings/HE-R${w}/media`,{headers:{origin},multipart:{kind:"photo",label:"Front",
        file:{name:"photo.jpg",mimeType:"image/jpeg",buffer:photo},thumb:{name:"thumb.jpg",mimeType:"image/jpeg",buffer:thumb}}});
      assert.equal(up.status(),201,await up.text());
    }
    const poll=await ctx.request.post(base+"api/hermes/work/next",{headers:{Authorization:"Bearer "+vars.HERMES_WORK_KEY},data:{}});
    assert.equal(poll.status(),200,await poll.text());
    const tasks=d1("SELECT id,target_id FROM notifications WHERE task_key LIKE 'hermes:proposal:%'");
    assert.equal(tasks.length,2);
    for(const width of cases){
      console.log('Private proposal at',width);
      const n=tasks.find(x=>Number(x.target_id)===width).id;
      const page=await ctx.newPage();page.setDefaultTimeout(12000);
      page.on("pageerror",err=>errors.push(err.message));
      await page.setViewportSize({width,height:900});
      const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"page fits "+width);
      await page.goto(base+`admin/#/triage/agency/${n}`);
      const verify=page.getByRole("button",{name:"Record reply and check files"});
      await verify.waitFor();assert.ok(await verify.isDisabled());await fits();
      await page.getByLabel(/I verified the sender/).check();await verify.click();
      const form=page.getByRole("form",{name:"Decision for Front"});
      await form.waitFor();await fits();
      assert.match(await form.getByLabel("Evidence reference").inputValue(),/Agency email/);
      await form.getByRole("combobox").selectOption("authorized_unbranded");
      await form.getByRole("button",{name:"Save decision"}).click();
      const approve=page.getByRole("button",{name:"Approve proposal and create link"});
      await approve.waitFor();assert.ok(await approve.isDisabled());await fits();
      await page.getByLabel(/I approve HE-/).check();
      await approve.click();await page.getByRole("heading",{name:"Proposal approved"}).waitFor();
      assert.match(await page.getByLabel(/New private link/).inputValue(),/\/presentation#/);await fits();
      if(process.env.E2E_SHOTS)await page.screenshot({path:join(process.env.E2E_SHOTS,`agency-approved-${width}.png`),fullPage:true});
      await page.close();
    }
    assert.deepEqual(errors,[]);
    assert.equal(d1("SELECT count(*) n FROM presentation_grants WHERE sent_at IS NULL")[0].n,2);
    assert.equal(d1("SELECT count(*) n FROM outbound WHERE template<>'agency_check'")[0].n,0);
    console.log("Passed agency reply, staff photo review and approval at 1280/390, zero deliveries.");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
