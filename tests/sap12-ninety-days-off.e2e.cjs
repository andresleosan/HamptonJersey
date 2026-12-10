// Isolated local fixtures only: E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/sap12-ninety-days-off.e2e.cjs npm run test:e2e:isolated
// SAP-12 switched off (on in production since 10-dic-2026; Luis can turn it off): a search 100 days old shows nothing of the 90-day check on its page, its action
// does not exist, and the clock's pass (run here, on the same local D1, through Wrangler's platform proxy) writes nothing.
const assert=require('node:assert/strict');
const {readFileSync,mkdirSync}=require('node:fs');
const {join,dirname}=require('node:path');
const {parseEnv}=require('node:util');
const {execFileSync}=require('node:child_process');
const {chromium,webkit}=require(process.env.PW||'playwright-core');
(async()=>{
 assert.equal(process.env.HAMPTON_E2E_ISOLATED,'1');assert.equal(process.env.E2E_PRODUCTION_READONLY,'0');
 const vars=parseEnv(readFileSync(process.env.E2E_VARS,'utf8')),{signSession,COOKIE}=await import('../server/auth.js');
 assert.equal(vars.SAP12_NINETY_DAYS_READY,'0','this run switches it off for itself');
 const {ninetyDaysPass}=await import('../server/ninety-days.js');
 const {getPlatformProxy}=await import('wrangler');
 const proxy=await getPlatformProxy({configPath:'wrangler.toml',persist:{path:join(process.env.E2E_PERSIST,'v3')}});
 const env={...proxy.env,SAP12_NINETY_DAYS_READY:'0'};
 // The local D1 file is shared with the website's dev server: a tick that meets its lock is tried again, as the next tick would.
 // So is one whose connection to the proxy was closed while idle ("fetch failed"): every write of the pass is conditional.
 const pass=async()=>{for(let i=0;;i++)try{return await ninetyDaysPass(env);}
  catch(e){if(i>=5||!/SQLITE_BUSY|commit token|fetch failed/.test(String(e?.stack)))throw e;await new Promise(r=>setTimeout(r,500));}};
 const base=process.env.BASE.replace('127.0.0.1','localhost'),origin=new URL(base).origin,ADMIN='admin@example.test';
 const shots=process.env.E2E_SHOTS;if(shots)mkdirSync(shots,{recursive:true});
 const wrangler=join(dirname(require.resolve('wrangler')),'..','bin','wrangler.js');
 const d1=sql=>JSON.parse(execFileSync(process.execPath,[wrangler,'d1','execute','hampton','--local','--persist-to',process.env.E2E_PERSIST,
  '--json','--command',sql],{encoding:'utf8',stdio:['ignore','pipe','pipe']})).at(-1).results;
 const browser=await (process.env.HAMPTON_E2E_BROWSER==='webkit'?webkit:chromium).launch({executablePath:process.env.CHROME});
 try{
  const ctx=await browser.newContext();
  await ctx.addCookies([{name:COOKIE,value:await signSession(ADMIN,vars.SESSION_SECRET),domain:new URL(base).hostname,path:'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
  await ctx.route('https://fonts.googleapis.com/**',route=>route.fulfill({status:200,contentType:'text/css',body:''}));
  const errors=[];
  for(const width of [1280,390]){
   console.log('SAP12 off width',width);
   const name=`SAP12 Off Client ${width}`;
   const made=await ctx.request.post(base+'api/admin/applicants',{headers:{origin},
    data:{name,email:`sap12-off-${width}@example.test`,operation:'rent',source:'phone',budget_max:2000,bedrooms_min:2}});
   assert.equal(made.status(),201,await made.text());
   const id=(await made.json()).id;
   // A fixture's shortcut: registered 100 days ago. Two ticks of the clock leave it as it is.
   d1(`UPDATE applicants SET created_at='${new Date(Date.now()-100*864e5).toISOString()}' WHERE id=${id}`);
   const search=()=>d1(`SELECT stage,search_state,updated_at,ninety_notice_at,ninety_confirmed_at,ninety_task_at FROM applicants WHERE id=${id}`)[0];
   const before=search();
   for(let tick=0;tick<2;tick++)await pass();
   assert.deepEqual(search(),before);
   assert.deepEqual([before.ninety_notice_at,before.ninety_confirmed_at,before.ninety_task_at],[null,null,null]);

   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   // The container has no network (web fonts); any other console error fails.
   page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*ERR_INTERNET_DISCONNECTED/.test(m.text()))errors.push(m.text());});
   page.setDefaultTimeout(15000);
   await page.setViewportSize({width,height:900});
   await page.goto(base+`admin/#/applicants/${id}`);
   await page.getByRole('heading',{name,exact:true}).waitFor();
   await page.getByRole('button',{name:'Resolve search',exact:true}).waitFor(); // the search's band has loaded
   assert.equal(await page.getByRole('region',{name:'90-day check'}).count(),0);
   assert.equal(await page.getByText(/90-day|still searching/i).count(),0,'no word of it on the page');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),`no sideways scroll at ${width}`);
   if(shots)await page.screenshot({path:join(shots,`sap12-off-${width}.png`),fullPage:true});
   await page.goto(base+`admin/#/applicants/${id}/timeline`);
   await page.locator('ol.timeline').waitFor();
   assert.equal(await page.getByText(/90-day|still searching/i).count(),0,'no word of it in the history');
   // The action does not exist while off.
   const refused=await ctx.request.post(base+`api/admin/applicants/${id}/still-searching`,{headers:{origin},data:{updated_at:before.updated_at}});
   assert.equal(refused.status(),404);
   assert.deepEqual(search(),before);
   await page.close();
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(d1("SELECT COUNT(*) AS n FROM outbound WHERE template='search_ninety_days'"),[{n:0}]);
  assert.deepEqual(d1("SELECT COUNT(*) AS n FROM notifications WHERE task_key LIKE 'ninety-days:%'"),[{n:0}]);
  assert.deepEqual(d1("SELECT COUNT(*) AS n FROM events WHERE type LIKE 'applicant.ninety_days%' OR type='applicant.search_confirmed'"),[{n:0}]);
  console.log('SAP-12 off E2E passed: 1280/390, a search 100 days old shows nothing of the 90-day check, its action answers 404, and two ticks of the clock write no email, no task and no history.');
 }finally{await browser.close();await proxy.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
