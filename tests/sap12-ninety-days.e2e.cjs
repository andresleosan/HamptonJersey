// Isolated local fixtures only: E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/sap12-ninety-days.e2e.cjs npm run test:e2e:isolated
// SAP-12: the 90-day check on a search's page. One line says where its cycle is; the clock writes the email and, 14 days
// on with no confirmation recorded, opens the Inbox task to call the client; «Client confirmed still searching», or saving
// criteria the client agreed to, restarts the 90 days and closes that task; the history names each step. The fixture has
// no clock Worker and no mail carrier, so the clock's pass (ninetyDaysPass) runs here, on the same local D1, through
// Wrangler's platform proxy, and nothing is sent.
const assert=require('node:assert/strict');
const {readFileSync,mkdirSync}=require('node:fs');
const {join,dirname}=require('node:path');
const {parseEnv}=require('node:util');
const {execFileSync}=require('node:child_process');
const {chromium,webkit}=require(process.env.PW||'playwright-core');
(async()=>{
 assert.equal(process.env.HAMPTON_E2E_ISOLATED,'1');assert.equal(process.env.E2E_PRODUCTION_READONLY,'0');
 const vars=parseEnv(readFileSync(process.env.E2E_VARS,'utf8')),{signSession,COOKIE}=await import('../server/auth.js');
 assert.equal(vars.SAP12_NINETY_DAYS_READY,'1');
 const {ninetyDaysPass,ninetyEmail}=await import('../server/ninety-days.js');
 const {jerseyToday}=await import('../server/viewings.js');
 const {getPlatformProxy}=await import('wrangler');
 const proxy=await getPlatformProxy({configPath:'wrangler.toml',persist:{path:join(process.env.E2E_PERSIST,'v3')}});
 const clock={...proxy.env,SAP12_NINETY_DAYS_READY:'1'};
 // The local D1 file is shared with the website's dev server: a tick that meets its lock is tried again, as the next tick would.
 // So is one whose connection to the proxy was closed while idle ("fetch failed"): every write of the pass is conditional.
 const pass=async()=>{for(let i=0;;i++)try{return await ninetyDaysPass(clock);}
  catch(e){if(i>=5||!/SQLITE_BUSY|commit token|fetch failed/.test(String(e?.stack)))throw e;await new Promise(r=>setTimeout(r,500));}};
 const base=process.env.BASE.replace('127.0.0.1','localhost'),origin=new URL(base).origin,ADMIN='admin@example.test';
 const shots=process.env.E2E_SHOTS;if(shots)mkdirSync(shots,{recursive:true});
 const wrangler=join(dirname(require.resolve('wrangler')),'..','bin','wrangler.js');
 const d1=sql=>JSON.parse(execFileSync(process.execPath,[wrangler,'d1','execute','hampton','--local','--persist-to',process.env.E2E_PERSIST,
  '--json','--command',sql],{encoding:'utf8',stdio:['ignore','pipe','pipe']})).at(-1).results;
 // A moment as the page writes it: its day in Jersey, "8 Dec 2026". plus: that many days later.
 const day=(iso,plus=0)=>new Date(`${jerseyToday(new Date(Date.parse(iso)+plus*864e5))}T12:00:00Z`)
  .toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 const ago=days=>new Date(Date.now()-days*864e5).toISOString();
 const CALL='Call the client about their search';
 // The fixture's own searches have fixed dates: counted as confirmed now, the clock leaves them alone whatever their age.
 d1(`UPDATE applicants SET ninety_confirmed_at='${ago(0)}'`);
 const browser=await (process.env.HAMPTON_E2E_BROWSER==='webkit'?webkit:chromium).launch({executablePath:process.env.CHROME});
 try{
  const ctx=await browser.newContext();
  await ctx.addCookies([{name:COOKIE,value:await signSession(ADMIN,vars.SESSION_SECRET),domain:new URL(base).hostname,path:'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
  await ctx.route('https://fonts.googleapis.com/**',route=>route.fulfill({status:200,contentType:'text/css',body:''}));
  const errors=[];
  for(const width of [1280,390]){
   console.log('SAP12 width',width);
   const name=`SAP12 Test Client ${width}`,email=`sap12-${width}@example.test`;
   const send=async(method,path,data,expected=200)=>{const r=await ctx.request[method](base+'api'+path,{headers:{origin},data});
    assert.equal(r.status(),expected,await r.text());return r.json();};
   const register=async person=>(await send('post','/admin/applicants',{...person,operation:'rent',source:'phone',budget_max:2000,bedrooms_min:2},201)).id;
   const id=await register({name,email});
   const search=(of=id)=>d1(`SELECT stage,search_state,archived_at,created_at,updated_at,ninety_notice_at AS notice,ninety_confirmed_at AS confirmed,
    ninety_task_at AS task FROM applicants WHERE id=${of}`)[0];
   const emails=(of=id)=>d1(`SELECT status,subject,recipient FROM outbound WHERE template='search_ninety_days' AND entity_id='${of}' ORDER BY id`);
   const tasks=(of=id)=>d1(`SELECT title,resolved_at IS NOT NULL AS done,closed_by_source AS by_source FROM notifications
    WHERE target_kind='applicant' AND target_id='${of}' AND task_key LIKE 'ninety-days:%' ORDER BY id`);
   const history=(of=id)=>d1(`SELECT type,actor FROM events WHERE entity_type='applicant' AND entity_id='${of}'
    AND (type LIKE 'applicant.ninety_days%' OR type='applicant.search_confirmed') ORDER BY id`);
   const untouched=(s,was)=>assert.deepEqual([s.stage,s.search_state,s.archived_at],[was.stage,'active',null],'the search stays as it was');

   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   // The refused action answers 409 on purpose, and the container has no network (web fonts); any other console error fails.
   page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(409|ERR_INTERNET_DISCONNECTED)/.test(m.text()))errors.push(m.text());});
   page.setDefaultTimeout(15000);
   await page.setViewportSize({width,height:900});
   const fits=async where=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),`no sideways scroll: ${where} at ${width}`);
   const shot=async what=>{if(shots)await page.screenshot({path:join(shots,`sap12-${what}-${width}.png`),fullPage:true});};
   const open=async(of=id,who=name)=>{await page.goto(base+`admin/#/applicants/${of}`);await page.getByRole('heading',{name:who,exact:true}).waitFor();};
   const reload=async(who=name)=>{await page.reload();await page.getByRole('heading',{name:who,exact:true}).waitFor();};
   const panel=page.getByRole('region',{name:'90-day check',exact:true});
   const action=panel.getByRole('button',{name:'Client confirmed still searching',exact:true});
   const line=text=>panel.getByText(text,{exact:true}).waitFor();
   const recorded=()=>panel.getByRole('status').filter({hasText:'Recorded. The 90 days start again from today.'}).waitFor();

   // Registered today: the line says when the client will be asked, and the clock has nothing to do.
   const was=search();
   await open();
   await panel.getByRole('heading',{name:'90-day check',exact:true}).waitFor();
   await line(`Next check due on ${day(was.created_at,90)}. The client is then asked by email to confirm they are still searching.`);
   assert.ok(await action.isEnabled());
   await pass();
   assert.deepEqual([search().notice,emails(),tasks()],[null,[],[]]);
   await fits('waiting');await shot('waiting');

   // A fixture's shortcut: the search was registered 91 days ago. Two ticks write one email to the queue, the fixed text.
   d1(`UPDATE applicants SET created_at='${ago(91)}' WHERE id=${id}`);
   for(let tick=0;tick<2;tick++)await pass();
   const asked=search().notice;assert.ok(asked);
   assert.deepEqual(emails(),[{status:'queued',subject:ninetyEmail().subject,recipient:email}]);
   assert.deepEqual(tasks(),[]);
   await reload();
   await line(`90-day email queued on ${day(asked)}. No confirmation recorded yet.`);
   await fits('asked');await shot('asked');

   // The email was written 15 days ago and nobody recorded a confirmation: one task to call the client. The email, never
   // collected here, is taken back, as one still queued after a day is.
   d1(`UPDATE applicants SET ninety_notice_at='${ago(15)}' WHERE id=${id}`);
   for(let tick=0;tick<2;tick++)await pass();
   const waiting=search();assert.ok(waiting.task);untouched(waiting,was);
   assert.deepEqual(tasks(),[{title:CALL,done:0,by_source:0}]);
   assert.deepEqual(emails().map(e=>e.status),['cancelled'],'no second email');

   // The Inbox has it: the client by name, the reason without an address, and the way to the search.
   await page.goto(base+'admin/#/');
   const item=page.locator('.inbox-list li').filter({hasText:CALL});
   await item.first().waitFor();
   assert.equal(await item.count(),1);
   await item.getByRole('button').click();
   const notice=page.locator('article.inbox-detail');
   await notice.getByRole('heading',{name:CALL,exact:true}).waitFor();
   await notice.getByText(name,{exact:true}).waitFor();
   const reason=await notice.locator('.task-reason').innerText();
   assert.ok(reason.startsWith("No confirmation has been recorded in the 14 days since this search's 90-day email was queued. Email › Outgoing shows whether it was sent."),reason);
   assert.ok(!reason.includes('@')&&!reason.includes(name),'the reason names nobody');
   await fits('Inbox');await shot('inbox');
   await notice.getByRole('link',{name:'Open applicant',exact:true}).click();
   await page.waitForURL(url=>url.hash===`#/applicants/${id}`);
   await line(`90-day email queued on ${day(waiting.notice)}. No confirmation recorded: the task to call the client opened on ${day(waiting.task)}.`);
   await fits('task');await shot('task');

   // Someone else saved since this page loaded: the action is refused, says why, and Reload search brings the page up to date.
   await send('put',`/admin/applicants/${id}`,{updated_at:waiting.updated_at,assigned_to:ADMIN});
   await action.click();
   const alert=panel.getByRole('alert');
   await alert.getByText('Someone else saved changes to this applicant.',{exact:false}).waitFor();
   assert.equal(search().confirmed,null,'nothing recorded');
   await fits('conflict');await shot('conflict');
   await alert.getByRole('button',{name:'Reload search',exact:true}).click();
   await page.waitForFunction(()=>!document.querySelector('section.ninety-days [role=alert]'));

   // By keyboard: Enter on the action records the confirmation, and the focus stays on it. The 90 days start again, the
   // task closes by itself, and the search is as it was.
   await action.focus();await page.keyboard.press('Enter');
   await recorded();
   assert.ok(await action.evaluate(el=>el===document.activeElement),'the focus stays on the action');
   const confirmed=search();assert.ok(confirmed.confirmed);untouched(confirmed,was);
   assert.deepEqual([confirmed.notice,confirmed.task],[null,null]);
   await line(`Client confirmed still searching on ${day(confirmed.confirmed)}. Next check due on ${day(confirmed.confirmed,90)}.`);
   assert.deepEqual(tasks(),[{title:CALL,done:1,by_source:1}]);
   await fits('confirmed');await shot('confirmed');

   // A paused search is not checked: its section goes, and comes back with the search.
   const stage=async(to,label)=>{await page.getByLabel('Stage').selectOption(to);
    await page.getByRole('button',{name:'Apply stage',exact:true}).click();
    await page.getByRole('status').filter({hasText:`Stage changed to ${label}.`}).waitFor();};
   await stage('paused','Paused');
   assert.equal(await panel.count(),0);
   await fits('paused');await shot('paused');
   await stage('searching','Searching');
   await line(`Client confirmed still searching on ${day(confirmed.confirmed)}. Next check due on ${day(confirmed.confirmed,90)}.`);

   // The history: each step in words, the clock's as System and the confirmation with who recorded it.
   assert.deepEqual(history(),[{type:'applicant.ninety_days_notice',actor:'system'},{type:'applicant.ninety_days_no_answer',actor:'system'},
    {type:'applicant.search_confirmed',actor:ADMIN}]);
   await page.goto(base+`admin/#/applicants/${id}/timeline`);
   const entry=text=>page.locator('ol.timeline li').filter({has:page.getByText(text,{exact:true})});
   assert.match(await entry('90-day email queued').innerText(),/System/);
   assert.match(await entry('90-day check: no confirmation recorded, call task opened').innerText(),/System/);
   assert.ok((await entry('Client confirmed still searching').innerText()).includes(ADMIN));
   await fits('timeline');await shot('timeline');

   // A client with a phone and no email address: no email, and the task to call them opens at once.
   const caller=`SAP12 Phone Client ${width}`,bare=await register({name:caller,phone:`+44 0000 00${String(width).padStart(4,'0')}`});
   d1(`UPDATE applicants SET created_at='${ago(91)}' WHERE id=${bare}`);
   for(let tick=0;tick<2;tick++)await pass();
   assert.deepEqual([emails(bare),tasks(bare)],[[],[{title:CALL,done:0,by_source:0}]]);
   await open(bare,caller);
   await line(`No usable email address for the 90-day email: the task to call the client opened on ${day(search(bare).task)}.`);
   await fits('no email');await shot('no-email');
   // Saving criteria the client agreed to is a confirmation too: the task closes and the 90 days start again. While the
   // change is unsaved, the action waits.
   await page.locator('#a-budget_max').fill('2100');
   await panel.getByText('Save or discard your changes first.',{exact:true}).waitFor();
   assert.ok(await action.isDisabled());
   await fits('unsaved');
   await page.getByRole('checkbox',{name:'I confirm the applicant agreed to these changes.'}).check();
   await page.getByRole('button',{name:'Save',exact:true}).click();
   await page.getByText('Changes saved.',{exact:true}).waitFor();
   const agreed=search(bare);assert.ok(agreed.confirmed);
   await line(`Client confirmed still searching on ${day(agreed.confirmed)}. Next check due on ${day(agreed.confirmed,90)}.`);
   assert.ok(await action.isEnabled());
   await fits('agreed');await shot('agreed');
   assert.deepEqual(tasks(bare),[{title:CALL,done:1,by_source:1}]);
   assert.deepEqual(history(bare),[{type:'applicant.ninety_days_no_email',actor:'system'},{type:'applicant.search_confirmed',actor:ADMIN}]);
   await page.goto(base+`admin/#/applicants/${bare}/timeline`);
   assert.match(await entry('90-day check: no usable email address, call task opened').innerText(),/System/);
   await page.close();
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(d1("SELECT status,COUNT(*) AS n FROM outbound WHERE template='search_ninety_days' GROUP BY status"),[{status:'cancelled',n:2}],'nothing was sent');
  console.log('SAP-12 E2E passed: 1280/390, the line before day 90, one queued email at day 91, the call task 14 days on in the Inbox by name only, a refused stale action, the confirmation by keyboard that restarts the 90 days and closes the task, no section while paused, the history in words, and a client with no email address whose task closes when criteria they agreed to are saved.');
 }finally{await browser.close();await proxy.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
