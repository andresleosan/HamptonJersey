// Isolated local fixtures only: E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/age17-accept-agency.e2e.cjs npm run test:e2e:isolated
// AGE-17, switched on for this journey only (tests/run-e2e.cjs): the sentence beside Accept says a home that is not on the
// website is also asked about by email to its agency and the client is emailed its private link once it is confirmed, in the
// Matches tab and in Review; accepting a home that is not on the website, with no advertiser in the directory, leaves a task
// and the client's history says so in plain words; a home on the website adds nothing. Nothing is sent: the fixture has no carrier.
const assert=require('node:assert/strict');
const {readFileSync,mkdirSync}=require('node:fs');
const {join,dirname}=require('node:path');
const {parseEnv}=require('node:util');
const {execFileSync}=require('node:child_process');
const {chromium,webkit}=require(process.env.PW||'playwright-core');
(async()=>{
 assert.equal(process.env.HAMPTON_E2E_ISOLATED,'1');assert.equal(process.env.E2E_PRODUCTION_READONLY,'0');
 const vars=parseEnv(readFileSync(process.env.E2E_VARS,'utf8')),{signSession,COOKIE}=await import('../server/auth.js');
 assert.equal(vars.AGE17_AGENCY_ENQUIRY_READY,'1','switched on for this journey');assert.equal(vars.AGE17_CLIENT_LINK_EMAIL_READY,'1');assert.notEqual(vars.AGE17_ACCEPT_EMAIL_READY,'1');
 const base=process.env.BASE.replace('127.0.0.1','localhost'),origin=new URL(base).origin,ADMIN='admin@example.test';
 const shots=process.env.E2E_SHOTS;if(shots)mkdirSync(shots,{recursive:true});
 const wrangler=join(dirname(require.resolve('wrangler')),'..','bin','wrangler.js');
 const d1=sql=>JSON.parse(execFileSync(process.execPath,[wrangler,'d1','execute','hampton','--local','--persist-to',process.env.E2E_PERSIST,
  '--json','--command',sql],{encoding:'utf8',stdio:['ignore','pipe','pipe']})).at(-1).results;
 const lit=v=>v==null?'NULL':typeof v==='number'?String(v):`'${String(v).replaceAll("'","''")}'`;
 const insert=(table,row)=>`INSERT INTO ${table}(${Object.keys(row)}) VALUES(${Object.values(row).map(lit)});`;
 const SCOPE='Accepting approves a first availability enquiry about the property: no must-have is waived, no client details are shared and '
  +'the search stays as it is. A home that is not on the website is also asked about by email to its agency straight away, in your name. '
  +'When such a home is recorded as still available, the client is emailed its private link 10 minutes later, unless the Accept is undone before then.';
 const HELD='Accepted home: enquiry not sent by itself, task for the team';
 const browser=await (process.env.HAMPTON_E2E_BROWSER==='webkit'?webkit:chromium).launch({executablePath:process.env.CHROME});
 try{
  const ctx=await browser.newContext();
  await ctx.addCookies([{name:COOKIE,value:await signSession(ADMIN,vars.SESSION_SECRET),domain:new URL(base).hostname,path:'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
  const errors=[];
  for(const width of [1280,390]){
   console.log('AGE17 width',width);
   const home=name=>`AGE17 ${width} ${name}`,lid=name=>`AGE17-${width}-${name}`,to=`age17-client-${width}@example.test`,at=new Date().toISOString();
   // Three homes to let. A and B are on the website: published, with a photo the website shows. C is not published.
   d1('UPDATE listings SET matchable=0;DELETE FROM matches;'+['A','B','C'].map((name,i)=>insert('listings',{id:lid(name),title:home(name),use:'residential',
    operation:'rent',availability:'to_let',matchable:1,rent:1800+i,rent_period:'month',currency:'GBP',country:'Jersey',bedrooms:2,bathrooms:2,
    housing_category:'registered',published:name==='C'?0:1,parish:'St Helier',specs:'[]',created_at:at,updated_at:at,updated_by:'fixture'})
    +(name==='C'?'':insert('media',{id:`AGE17${width}${name}`,listing_id:lid(name),r2_key:`media/fixture/${lid(name)}.jpg`,thumb_key:`thumbs/fixture/${lid(name)}.jpg`,
     origin:'hampton',kind:'photo',label:'Fixture.jpg',public:1,position:0,content_type:'image/jpeg',created_at:at}))).join(''));
   const made=await ctx.request.post(base+'api/admin/applicants',{headers:{origin},data:{name:`AGE17 Test Client ${width}`,email:to,
    operation:'rent',source:'phone',budget_max:2000,bedrooms_min:2,pets:[{kind:'none'}],
    requirement_priorities:{version:1,values:{budget:'must',bedrooms:'must'},unknown:[]}}});
   assert.equal(made.status(),201,await made.text());
   const ana=(await made.json()).id;
   const held=()=>d1(`SELECT task_key FROM notifications WHERE task_key LIKE 'age17:enquiry:%' AND target_id='${ana}'`).length;
   const events=()=>d1(`SELECT type FROM events WHERE entity_type='applicant' AND entity_id='${ana}' AND type LIKE 'match.agency_%' ORDER BY id`).map(e=>e.type);
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.setViewportSize({width,height:900});
   const fits=async where=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),`no sideways scroll: ${where} at ${width}`);
   const shot=async name=>{if(shots)await page.screenshot({path:join(shots,`age17-${name}-${width}.png`),fullPage:true});};
   // DESIGN.md: everything still fits at 200% zoom.
   const zoomed=async where=>{await page.evaluate(()=>{document.documentElement.style.zoom='200%';});await fits(`${where} at 200% zoom`);
    await page.evaluate(()=>{document.documentElement.style.zoom='';});};
   const group=status=>page.locator('.match-group').filter({has:page.locator(`#group-${status}`)});
   const row=(status,name)=>group(status).locator('article.match').filter({has:page.getByRole('link',{name:home(name),exact:true})});
   const said=text=>page.getByText(text,{exact:true}).waitFor();
   const details=(status,name)=>row(status,name).getByRole('button',{name:`Details of ${home(name)}`,exact:true});

   // The Matches tab: beside Accept selected, what an Accept does now.
   await page.goto(base+`admin/#/applicants/${ana}/matches`);
   await row('found','A').waitFor();await row('found','C').waitFor();
   await group('found').getByText(SCOPE,{exact:true}).waitFor();
   assert.equal(await page.getByText(/^Shortlisting approves/).count(),0,'the sentence of the switched-off state is not shown');
   await fits('Matches');await shot('matches');await zoomed('Matches');

   // A home on the website adds nothing here; one that is not on it, with no advertiser in the directory, leaves a task.
   await details('found','A').click();
   const accept=name=>row('found',name).getByRole('button',{name:`Accept ${home(name)}`,exact:true});
   await accept('A').waitFor();
   await accept('A').focus();await page.keyboard.press('Enter');
   await said(`Shortlisted ${home('A')}.`);
   assert.deepEqual([held(),events()],[0,[]]);
   await details('found','C').click();
   await row('found','C').getByText('Not on website',{exact:true}).waitFor();
   await accept('C').click();
   await said(`Shortlisted ${home('C')}.`);
   assert.deepEqual([held(),events()],[1,['match.agency_enquiry_held']]);
   await fits('Matches, accepted');await shot('accepted');

   // The client's history says it in plain words.
   await page.goto(base+`admin/#/applicants/${ana}/timeline`);
   const history=page.locator('#panel-timeline');
   await history.getByText(HELD,{exact:true}).first().waitFor();
   assert.equal(await history.getByText(/match\.agency_/).count(),0,'no event is shown by its internal name');
   await fits('Timeline');await shot('timeline');await zoomed('Timeline');

   // Review: the same sentence under its keys.
   await page.goto(base+'admin/#/review');
   const card=page.locator('.review .match'),queue=page.getByRole('region',{name:'Review queue'});
   await card.first().waitFor();
   await queue.getByText(SCOPE,{exact:true}).waitFor();
   await fits('Review');await shot('review');if(width===390)await zoomed('Review');
   await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('AGE-17 E2E passed: 1280/390, the sentence beside Accept in Matches and Review, a home on the website adds nothing, one that is not on it with no advertiser leaves a task, and the history in plain words.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
