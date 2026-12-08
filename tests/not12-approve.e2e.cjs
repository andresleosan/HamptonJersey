// Isolated local fixtures only: E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/not12-approve.e2e.cjs npm run test:e2e:isolated
// NOT-12: the team chooses the Inbox's default person among the panel users; an open notice with nobody shows as theirs.
// Approve on a website applicant's notice moves the search to Searching, gives it to that person and closes the notice in
// one click; with no default person it only moves the search. Approved while AUT-25's welcome is still on its way, the
// search waits New: the welcome is queued, claimed and accepted, and only then the approval lands.
// The fixture has no clock Worker, so AUT-25's passes and Hermes's carrier run here on the same local D1 (platform proxy).
const assert=require('node:assert/strict');
const {readFileSync,mkdirSync}=require('node:fs');
const {join,dirname}=require('node:path');
const {parseEnv}=require('node:util');
const {execFileSync}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {chromium,webkit}=require(process.env.PW||'playwright-core');
(async()=>{
 assert.equal(process.env.HAMPTON_E2E_ISOLATED,'1');assert.equal(process.env.E2E_PRODUCTION_READONLY,'0');
 const vars=parseEnv(readFileSync(process.env.E2E_VARS,'utf8')),{signSession,COOKIE}=await import('../server/auth.js');
 const {welcomePass,welcomeSettlePass}=await import('../server/applicant-welcome.js'),{claimForHermes,settleForHermes}=await import('../server/email.js');
 const {getPlatformProxy}=await import('wrangler');
 const proxy=await getPlatformProxy({configPath:'wrangler.toml',persist:{path:join(process.env.E2E_PERSIST,'v3')}});
 const base=process.env.BASE.replace('127.0.0.1','localhost'),origin=new URL(base).origin,ADMIN='admin@example.test',OTHER='colleague@example.test',NAME='Fixture Colleague';
 const shots=process.env.E2E_SHOTS;if(shots)mkdirSync(shots,{recursive:true});
 const wrangler=join(dirname(require.resolve('wrangler')),'..','bin','wrangler.js');
 const d1=sql=>JSON.parse(execFileSync(process.execPath,[wrangler,'d1','execute','hampton','--local','--persist-to',process.env.E2E_PERSIST,
  '--json','--command',sql],{encoding:'utf8',stdio:['ignore','pipe','pipe']})).at(-1).results;
 const PAST='2026-12-01T09:00:00.000Z';
 // A website registration as the website leaves it: a New search and its New applicant notice. → { id, notice, title }
 const registered=(who,at)=>{const email=`${who.toLowerCase().replaceAll(' ','-')}@example.test`,title=`New applicant: ${who} · To Let`;
  return {title,...d1(`INSERT INTO contacts(name,email,last_activity_at,created_at,updated_at) VALUES('${who}','${email}','${at}','${at}','${at}');
   INSERT INTO applicants(contact_id,operation,stage,source,budget_max,bedrooms_min,bedrooms_max,parishes_wanted,move_in_date,housing_status,
     household_adults,household_children,household_total,created_at,updated_at)
    VALUES((SELECT id FROM contacts WHERE email='${email}'),'rent','new','web',2000,2,3,'["St Helier"]','2027-03-01','entitled',2,1,3,'${at}','${at}');
   INSERT INTO events(at,actor,entity_type,entity_id,type,data) VALUES('${at}','public','applicant',
    CAST((SELECT a.id FROM applicants a JOIN contacts c ON c.id=a.contact_id WHERE c.email='${email}') AS TEXT),'applicant.created','{"operation":"rent","source":"web"}');
   INSERT INTO notifications(event_id,category,title,action_required,created_at) VALUES((SELECT MAX(id) FROM events),'new_applicant','${title}',1,'${at}');
   SELECT a.id,(SELECT MAX(id) FROM notifications) AS notice FROM applicants a JOIN contacts c ON c.id=a.contact_id WHERE c.email='${email}'`)[0]};};
 const state=x=>d1(`SELECT a.stage,a.assigned_to,a.updated_by,n.resolved_at IS NOT NULL AS done,n.resolved_by,n.assigned_to AS notice_owner,
   (SELECT COUNT(*) FROM events e WHERE e.entity_type='applicant' AND e.entity_id='${x.id}' AND e.type='applicant.stage_changed') AS moves,
   (SELECT actor||' '||data FROM events e WHERE e.entity_type='applicant' AND e.entity_id='${x.id}' AND e.type='applicant.stage_changed' ORDER BY id DESC LIMIT 1) AS move,
   (SELECT status FROM outbound WHERE template='applicant_welcome' AND entity_id='${x.id}') AS welcome
   FROM applicants a JOIN notifications n ON n.id=${x.notice} WHERE a.id=${x.id}`)[0];
 const browser=await (process.env.HAMPTON_E2E_BROWSER==='webkit'?webkit:chromium).launch({executablePath:process.env.CHROME});
 try{
  const ctx=await browser.newContext();
  await ctx.addCookies([{name:COOKIE,value:await signSession(ADMIN,vars.SESSION_SECRET),domain:new URL(base).hostname,path:'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
  await ctx.route('https://fonts.googleapis.com/**',route=>route.fulfill({status:200,contentType:'text/css',body:''}));
  const errors=[];
  // Seeded notices are not part of this check. Sending is set up as in production, so Hermes's carrier can claim a welcome.
  d1(`UPDATE notifications SET resolved_at='2026-11-15T08:00:00.000Z',resolved_by='fixture' WHERE resolved_at IS NULL;
   UPDATE admins SET name='${NAME}' WHERE email='${OTHER}';
   INSERT INTO app_settings(key,value,updated_at,updated_by) VALUES('email',
    '{"enabled":true,"summary":false,"recipients":[],"revision":1,"approved_by":"${ADMIN}","approved_at":"${PAST}"}','${PAST}','${ADMIN}')`);
  await welcomePass(proxy.env); // AUT-25's switch first seen on now: only later registrations are welcomed
  for(const width of [1280,390]){
   console.log('NOT12 width',width);
   const a=registered(`NOT12 Fixture A ${width}`,PAST),b=registered(`NOT12 Fixture B ${width}`,PAST);
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
   page.setDefaultTimeout(15000);
   await page.setViewportSize({width,height:900});
   const fits=async where=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),`no sideways scroll: ${where} at ${width}`);
   const shot=async name=>{if(shots)await page.screenshot({path:join(shots,`not12-${name}-${width}.png`),fullPage:true});};
   const categories=page.getByRole('group',{name:'Category',exact:true}),boxes=page.getByRole('group',{name:'Notices',exact:true});
   const notice=page.locator('article.inbox-detail'),status=text=>page.getByRole('status').filter({hasText:text}).first().waitFor();
   const item=title=>page.locator('.inbox-list li').filter({hasText:title});
   const pick=async title=>{await item(title).first().getByRole('button').click();await notice.getByRole('heading',{name:title,exact:true}).waitFor();};
   // Whose the notice shows as; it follows the setting once the list has been read again.
   const owner=async expected=>{const dd=notice.locator('dl.kv div').filter({has:page.locator('dt',{hasText:/^Assigned to$/})}).locator('dd');
    for(let i=0;i<100&&(await dd.innerText())!==expected;i++)await page.waitForTimeout(100);assert.equal(await dd.innerText(),expected);};
   const says=async expected=>assert.equal(await page.locator(`#${await approveButton.getAttribute('aria-describedby')}`).innerText(),expected);
   const refresh=async()=>{await categories.getByRole('button',{name:/^All/}).click();await categories.getByRole('button',{name:/^New applicants/}).click();};
   const approveButton=notice.getByRole('button',{name:'Approve',exact:true});

   // The setting: nobody by default; one of the panel's users is chosen and saved.
   await page.goto(base+'admin/#/');
   const setting=page.locator('details.inbox-preferences').filter({has:page.locator('summary',{hasText:/^Default person$/})});
   await setting.locator('summary').click();
   const person=setting.getByRole('combobox',{name:'Default person',exact:true}),save=setting.getByRole('button',{name:'Save default person',exact:true});
   await setting.locator('option',{hasText:NAME}).waitFor({state:'attached'});
   assert.equal(await person.inputValue(),'');
   assert.deepEqual(await person.locator('option').allTextContents(),['No default person',ADMIN,NAME]);
   assert.equal(await save.isDisabled(),true,'nothing to save yet');
   await person.selectOption(OTHER);
   await fits('default person');await shot('setting');
   await save.click();
   await status('Default person saved.');
   assert.deepEqual(d1("SELECT json_extract(value,'$.email') AS email,updated_by FROM app_settings WHERE key='inbox_default_person'"),[{email:OTHER,updated_by:ADMIN}]);
   await setting.locator('summary').click();

   // An open notice with nobody shows as the default person's (the one already open, at once), and Approve says what it
   // will do. Nothing stored changed.
   await notice.getByRole('heading',{name:a.title,exact:true}).waitFor();
   await owner(`${NAME} (default person)`);
   await categories.getByRole('button',{name:/^New applicants/}).click();
   await pick(a.title);
   await owner(`${NAME} (default person)`);
   await says(`Approve moves this search to Searching and assigns it to ${NAME}.`);
   assert.equal(state(a).notice_owner,null,'the stored notice is not given to anyone');
   await fits('notice');await shot('notice');

   // One click (by keyboard at the desktop width): Searching, the default person, the notice done.
   for(let i=0;i<100&&!(await approveButton.isEnabled());i++)await page.waitForTimeout(100);
   if(width===1280){await approveButton.focus();await page.keyboard.press('Enter');}else await approveButton.click();
   await status(`Approved. The search is in Searching, assigned to ${NAME}.`);
   await item(a.title).first().waitFor({state:'detached'});
   assert.deepEqual(state(a),{stage:'searching',assigned_to:OTHER,updated_by:ADMIN,done:1,resolved_by:ADMIN,notice_owner:null,moves:1,
    move:`${ADMIN} {"before":{"stage":"new","assigned_to":null},"after":{"stage":"searching","assigned_to":"${OTHER}"}}`,welcome:null});
   await fits('approved');await shot('approved');
   // The same click again from a tab that still shows the notice open, and a visitor with no session: nothing changes.
   const put=(context,revision)=>context.request.put(`${base}api/admin/notification-tasks/${a.notice}`,{headers:{origin},
    data:{operation_id:randomUUID(),revision,action:'approve'}});
   const again=await put(ctx,1);
   assert.equal(again.status(),200);assert.equal((await again.json()).replayed,true);
   const anonymous=await browser.newContext();
   assert.equal((await put(anonymous,1)).status(),401);await anonymous.close();
   assert.equal(state(a).moves,1);

   // AUT-25: a registration the welcome covers, approved before the clock has queued its email. It waits New.
   const c=registered(`NOT12 Fixture C ${width}`,new Date(Date.now()+1000).toISOString());
   await refresh();
   await pick(c.title);
   await approveButton.click();
   await status(`Approved. The welcome email goes out first; then the search moves to Searching, assigned to ${NAME}.`);
   await fits('waiting');await shot('waiting');
   let s=state(c);
   assert.deepEqual([s.stage,s.assigned_to,s.done,s.moves,s.welcome],['new',null,1,0,null]);
   // The clock queues the welcome and does not take it back; Hermes's carrier claims it and Gmail accepts it.
   await welcomePass(proxy.env);await welcomeSettlePass(proxy.env);
   s=state(c);assert.deepEqual([s.stage,s.welcome],['new','queued']);
   const claim=await claimForHermes(proxy.env,'0');
   assert.ok(claim,'the welcome is still claimed');
   assert.equal(await settleForHermes(proxy.env,claim.ref,claim.token,'sent',`msg-${claim.ref}`,`thread-${claim.ref}`),'ok');
   // The next tick: the approval lands, once, in the approver's name.
   await welcomeSettlePass(proxy.env);await welcomeSettlePass(proxy.env);
   assert.deepEqual(state(c),{stage:'searching',assigned_to:OTHER,updated_by:ADMIN,done:1,resolved_by:ADMIN,notice_owner:null,moves:1,
    move:`${ADMIN} {"before":{"stage":"new","assigned_to":null},"after":{"stage":"searching","assigned_to":"${OTHER}"}}`,welcome:'accepted'});

   // No default person is valid: the notice has nobody, and Approve only moves the search.
   await setting.locator('summary').click();
   await person.selectOption('');
   await save.click();
   await status('Default person removed.');
   await setting.locator('summary').click();
   // The notice already open follows the setting: no need to pick it again.
   await notice.getByRole('heading',{name:b.title,exact:true}).waitFor();
   await owner('Unassigned');
   await says('Approve moves this search to Searching. No default person is set, so it stays unassigned.');
   await fits('nobody');await shot('nobody');
   await approveButton.click();
   await status('Approved. The search is in Searching.');
   await page.getByText("You're all caught up. New applicants from the website appear here.",{exact:true}).waitFor();
   s=state(b);
   assert.deepEqual([s.stage,s.assigned_to,s.done,s.move],['searching',null,1,`${ADMIN} {"before":{"stage":"new"},"after":{"stage":"searching"}}`]);

   // In the Feed the notice is done, says who approved it and offers nothing more to approve or reopen.
   await boxes.getByRole('button',{name:'Feed',exact:true}).click();
   await pick(a.title);
   await notice.getByText('Resolved by source',{exact:true}).waitFor();
   await notice.locator('details.task-history summary').click();
   await notice.locator('details.task-history li').filter({hasText:'Approved'}).first().waitFor();
   assert.equal(await approveButton.count(),0);
   assert.equal(await notice.getByRole('button',{name:'Reopen task',exact:true}).count(),0);
   await fits('feed');await shot('feed');
   // The search's own history names the click in plain words, not by its event's code.
   await page.goto(base+`admin/#/applicants/${a.id}/timeline`);
   const timeline=page.locator('ol.timeline');
   await timeline.getByText('Stage changed',{exact:true}).first().waitFor();
   assert.equal(await timeline.getByText('Approved from the Inbox',{exact:true}).count(),1);
   assert.equal(await timeline.getByText('task.approve').count(),0);
   await fits('timeline');await shot('timeline');
   await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('NOT-12 E2E passed: 1280/390, the default person chosen among the panel users and removed again, an unassigned notice shown as theirs, Approve by keyboard and click moves the search to Searching with and without a default person, a second click and a visitor change nothing, and an approval made before AUT-25\'s welcome waits until the email is queued, claimed and accepted; the search\'s history names the click.');
 }finally{await browser.close();await proxy.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
