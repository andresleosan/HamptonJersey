// Isolated local fixtures only: E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/age16-accept-email.e2e.cjs npm run test:e2e:isolated
// AGE-16, switched on for this journey only (tests/run-e2e.cjs): the sentence beside Accept says a home on the website
// is emailed to the client, an Accept queues one email that a second Accept joins and an Undo takes back, from the
// Matches tab and from Review, a home that is not on the website adds nothing, and the client's history says each
// step. Nothing is sent: the fixture has no carrier.
const assert=require('node:assert/strict');
const {readFileSync,mkdirSync}=require('node:fs');
const {join,dirname}=require('node:path');
const {parseEnv}=require('node:util');
const {execFileSync}=require('node:child_process');
const {chromium,webkit}=require(process.env.PW||'playwright-core');
(async()=>{
 assert.equal(process.env.HAMPTON_E2E_ISOLATED,'1');assert.equal(process.env.E2E_PRODUCTION_READONLY,'0');
 const vars=parseEnv(readFileSync(process.env.E2E_VARS,'utf8')),{signSession,COOKIE}=await import('../server/auth.js');
 assert.equal(vars.AGE16_ACCEPT_EMAIL_READY,'1','switched on for this journey');
 const base=process.env.BASE.replace('127.0.0.1','localhost'),origin=new URL(base).origin,ADMIN='admin@example.test';
 const shots=process.env.E2E_SHOTS;if(shots)mkdirSync(shots,{recursive:true});
 const wrangler=join(dirname(require.resolve('wrangler')),'..','bin','wrangler.js');
 const d1=sql=>JSON.parse(execFileSync(process.execPath,[wrangler,'d1','execute','hampton','--local','--persist-to',process.env.E2E_PERSIST,
  '--json','--command',sql],{encoding:'utf8',stdio:['ignore','pipe','pipe']})).at(-1).results;
 const lit=v=>v==null?'NULL':typeof v==='number'?String(v):`'${String(v).replaceAll("'","''")}'`;
 const insert=(table,row)=>`INSERT INTO ${table}(${Object.keys(row)}) VALUES(${Object.values(row).map(lit)});`;
 const SCOPE='Accepting approves a first availability enquiry about the property: no must-have is waived, no client details are shared and '
  +'the search stays as it is. A home on the website is also emailed to the client 10 minutes later, unless the Accept is undone before then.'
  // AGE-17's agency enquiry, on since 9-dic-2026, adds its own sentence.
  +' A home that is not on the website is also asked about by email to its agency straight away, in your name.';
 const QUEUED='Accepted home queued to email to the client',UNDONE='Email of an accepted home cancelled: Accept undone';
 const browser=await (process.env.HAMPTON_E2E_BROWSER==='webkit'?webkit:chromium).launch({executablePath:process.env.CHROME});
 try{
  const ctx=await browser.newContext();
  await ctx.addCookies([{name:COOKIE,value:await signSession(ADMIN,vars.SESSION_SECRET),domain:new URL(base).hostname,path:'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
  const errors=[];
  for(const width of [1280,390]){
   console.log('AGE16 width',width);
   const home=name=>`AGE16 ${width} ${name}`,lid=name=>`AGE16-${width}-${name}`,to=`age16-client-${width}@example.test`,at=new Date().toISOString();
   // Three homes to let. A and B are on the website: published, with a photo the website shows. C is not published.
   d1('UPDATE listings SET matchable=0;DELETE FROM matches;'+['A','B','C'].map((name,i)=>insert('listings',{id:lid(name),title:home(name),use:'residential',
    operation:'rent',availability:'to_let',matchable:1,rent:1800+i,rent_period:'month',currency:'GBP',country:'Jersey',bedrooms:2,bathrooms:2,
    housing_category:'registered',published:name==='C'?0:1,parish:'St Helier',specs:'[]',created_at:at,updated_at:at,updated_by:'fixture'})
    +(name==='C'?'':insert('media',{id:`AGE16${width}${name}`,listing_id:lid(name),r2_key:`media/fixture/${lid(name)}.jpg`,thumb_key:`thumbs/fixture/${lid(name)}.jpg`,
     origin:'hampton',kind:'photo',label:'Fixture.jpg',public:1,position:0,content_type:'image/jpeg',created_at:at}))).join(''));
   const made=await ctx.request.post(base+'api/admin/applicants',{headers:{origin},data:{name:`AGE16 Test Client ${width}`,email:to,
    operation:'rent',source:'phone',budget_max:2000,bedrooms_min:2,pets:[{kind:'none'}],
    requirement_priorities:{version:1,values:{budget:'must',bedrooms:'must'},unknown:[]}}});
   assert.equal(made.status(),201,await made.text());
   const ana=(await made.json()).id;
   // The client's emails of accepted homes, oldest first: what the queue holds of each.
   const emails=()=>d1(`SELECT status,version,recipient,text,approved_at,next_attempt_at FROM outbound WHERE template='match_accepted'
    AND entity_id='${ana}' ORDER BY id`).map(o=>({status:o.status,homes:o.version,to:o.recipient,names:['A','B','C'].filter(n=>o.text.includes(`\n${home(n)}\n`)),
     links:['A','B','C'].filter(n=>o.text.includes(`/p/${lid(n)}`)),minutes:(Date.parse(o.next_attempt_at)-Date.parse(o.approved_at))/60e3}));
   const queued=names=>({status:'queued',homes:names.length,to,names,links:names,minutes:10});
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.setViewportSize({width,height:900});
   const fits=async where=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),`no sideways scroll: ${where} at ${width}`);
   const shot=async name=>{if(shots)await page.screenshot({path:join(shots,`age16-${name}-${width}.png`),fullPage:true});};
   // DESIGN.md: everything still fits at 200% zoom.
   const zoomed=async where=>{await page.evaluate(()=>{document.documentElement.style.zoom='200%';});await fits(`${where} at 200% zoom`);
    await page.evaluate(()=>{document.documentElement.style.zoom='';});};
   const group=status=>page.locator('.match-group').filter({has:page.locator(`#group-${status}`)});
   const row=(status,name)=>group(status).locator('article.match').filter({has:page.getByRole('link',{name:home(name),exact:true})});
   const said=text=>page.getByText(text,{exact:true}).waitFor();
   const details=(status,name)=>row(status,name).getByRole('button',{name:`Details of ${home(name)}`,exact:true});

   // The Matches tab: beside Accept selected, what an Accept does now.
   await page.goto(base+`admin/#/applicants/${ana}/matches`);
   await row('found','A').waitFor();await row('found','B').waitFor();await row('found','C').waitFor();
   await group('found').getByText(SCOPE,{exact:true}).waitFor();
   assert.equal(await page.getByText(/^Shortlisting approves/).count(),0,'the sentence of the switched-off state is not shown');
   await fits('Matches');await shot('matches');await zoomed('Matches');

   // One Accept, from the home's Details, by keyboard: one email to the client, with that home, ten minutes later.
   await details('found','A').click();
   const accept=name=>row('found',name).getByRole('button',{name:`Accept ${home(name)}`,exact:true});
   await accept('A').waitFor();
   assert.equal(await row('found','A').getByText('Not on website',{exact:true}).count(),0,'the home is on the website');
   await accept('A').focus();await page.keyboard.press('Enter');
   await said(`Shortlisted ${home('A')}.`);
   assert.deepEqual(emails(),[queued(['A'])]);
   // A home that is not on the website says so on its card, and its Accept adds nothing to the email.
   await details('found','C').click();
   await row('found','C').getByText('Not on website',{exact:true}).waitFor();
   await accept('C').click();
   await said(`Shortlisted ${home('C')}.`);
   assert.deepEqual(emails(),[queued(['A'])]);
   // Accept selected: the second home joins the same email, and the minutes count from this Accept.
   const first=d1(`SELECT approved_at FROM outbound WHERE template='match_accepted' AND entity_id='${ana}'`)[0].approved_at;
   await group('found').getByRole('checkbox',{name:`Select ${home('B')}`,exact:true}).check();
   await group('found').getByRole('button',{name:'Accept selected (1)',exact:true}).click();
   await said('Shortlisted 1 match.');
   assert.deepEqual(emails(),[queued(['A','B'])]);
   assert.ok(d1(`SELECT approved_at FROM outbound WHERE template='match_accepted' AND entity_id='${ana}'`)[0].approved_at>first,'counted from the latest Accept');
   await fits('Matches, two accepted');await shot('accepted');

   // Undo takes a home out of the email; undoing the last one takes the email out of the queue.
   // The button's name is its word and its hidden text, which a browser reads with a space between them.
   const undo=name=>row('shortlisted',name).getByRole('button',{name:new RegExp(`^Undo ?, move ${home(name)} back to Found$`)});
   await undo('A').click();
   await said(`${home('A')} is back in Found.`);
   assert.deepEqual(emails(),[queued(['B'])]);
   await details('shortlisted','B').click();
   await undo('B').click();
   await said(`${home('B')} is back in Found.`);
   assert.deepEqual(emails().map(o=>o.status),['cancelled']);

   // The client's history says each step in plain words.
   await page.goto(base+`admin/#/applicants/${ana}/timeline`);
   const history=page.locator('#panel-timeline');
   await history.getByText(UNDONE,{exact:true}).first().waitFor();
   assert.deepEqual([await history.getByText(QUEUED,{exact:true}).count(),await history.getByText(UNDONE,{exact:true}).count()],[2,2]);
   assert.equal(await history.getByText(/match\.client_email/).count(),0,'no event is shown by its internal name');
   await fits('Timeline');await shot('timeline');await zoomed('Timeline');

   // Review: the same sentence under its keys; A accepts and queues a new email, its Undo takes it back.
   await page.goto(base+'admin/#/review');
   const card=page.locator('.review .match'),queue=page.getByRole('region',{name:'Review queue'});
   await card.getByRole('link',{name:home('A'),exact:true}).waitFor();
   await queue.getByText(SCOPE,{exact:true}).waitFor();
   await fits('Review');await shot('review');if(width===390)await zoomed('Review');
   await page.waitForFunction(()=>document.activeElement?.id?.startsWith('match-'));
   await page.keyboard.press('a');
   await page.locator('.review-msg').filter({hasText:'Shortlisted. 1 left.'}).waitFor();
   assert.deepEqual(emails().slice(1),[queued(['A'])]);
   await page.locator('.review-msg').getByRole('button',{name:'Undo',exact:true}).click();
   await page.locator('.review-msg').filter({hasText:'Back in Found.'}).waitFor();
   assert.deepEqual(emails().map(o=>o.status),['cancelled','cancelled']);
   await queue.getByText(SCOPE,{exact:true}).waitFor();
   await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('AGE-16 E2E passed: 1280/390, the sentence beside Accept in Matches and Review, one email per client that a second Accept joins and each Undo takes back, and the history in plain words.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
