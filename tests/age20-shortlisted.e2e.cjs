// Isolated local fixtures only: E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/age20-shortlisted.e2e.cjs npm run test:e2e:isolated
// AGE-20: Clients › Shortlisted lists the accepted matches of every active search in the two groups of AGE-19's call, each
// row with who it is for, the agency's phone and email, and the next step; a call saved from its card moves it to the
// other group. Nothing is sent. At 1280 and 390.
const assert=require('node:assert/strict');
const {readFileSync,mkdirSync}=require('node:fs');
const {join,dirname}=require('node:path');
const {parseEnv}=require('node:util');
const {execFileSync}=require('node:child_process');
const {chromium,webkit}=require(process.env.PW||'playwright-core');
(async()=>{
 assert.equal(process.env.HAMPTON_E2E_ISOLATED,'1');assert.equal(process.env.E2E_PRODUCTION_READONLY,'0');
 const vars=parseEnv(readFileSync(process.env.E2E_VARS,'utf8')),{signSession,COOKIE}=await import('../server/auth.js');
 assert.equal(vars.AGE19_MATCH_STATUS_READY,'1');
 const base=process.env.BASE.replace('127.0.0.1','localhost'),ADMIN='admin@example.test',T='2026-11-14T10:00:00.000Z';
 const shots=process.env.E2E_SHOTS;if(shots)mkdirSync(shots,{recursive:true});
 const wrangler=join(dirname(require.resolve('wrangler')),'..','bin','wrangler.js');
 const d1=sql=>JSON.parse(execFileSync(process.execPath,[wrangler,'d1','execute','hampton','--local','--persist-to',process.env.E2E_PERSIST,
  '--json','--command',sql],{encoding:'utf8',stdio:['ignore','pipe','pipe']})).at(-1).results;
 const value=v=>v==null?'NULL':typeof v==='number'?String(v):`'${String(v).replaceAll("'","''")}'`;
 const insert=(table,row)=>`INSERT INTO ${table}(${Object.keys(row)}) VALUES(${Object.values(row).map(value)});`;
 const browser=await (process.env.HAMPTON_E2E_BROWSER==='webkit'?webkit:chromium).launch({executablePath:process.env.CHROME});
 try{
  const ctx=await browser.newContext();
  await ctx.addCookies([{name:COOKIE,value:await signSession(ADMIN,vars.SESSION_SECRET),domain:new URL(base).hostname,path:'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
  await ctx.route('https://fonts.googleapis.com/**',route=>route.fulfill({status:200,contentType:'text/css',body:''}));
  const errors=[];
  for(const width of [1280,390]){
   console.log('AGE20 width',width);
   // Two homes for sale, one with its agency in the directory; two buyers, each with one accepted match. The second
   // buyer's match was accepted first and is already waiting for a viewing.
   const homes=[`HE-S20${width}`,`HE-S21${width}`],names=[`AGE20 Buyer ${width}`,`AGE20 Second ${width}`];
   const home=(id,title,published=0)=>insert('listings',{id,title,use:'residential',currency:'GBP',country:'Jersey',parish:'St Saviour',bedrooms:2,bathrooms:1,
     published,matchable:1,specs:'[]',operation:'sale',availability:'for_sale',sale_price:790000,created_at:T,updated_at:T,updated_by:'fixture'});
   d1(homes.map((id,i)=>home(id,`AGE20 ${width} home ${i+1}`,i)).join('') // the second is on Hampton's website
    +names.map((name,i)=>insert('contacts',{name,email:`age20-${i}-${width}@example.test`,phone:`+44770091${width}${i}`,last_activity_at:T,created_at:T,updated_at:T})).join('')
    +insert('advertisers',{name:`AGE20 Agency ${width}`,kind:'agency',activity_on:'2026-11-14',created_at:T,updated_at:T,updated_by:ADMIN,
      details:JSON.stringify({contacts:[{name:'Sales',email:'sales@agency.example',phones:[{label:'Office',number:'01534 111 222'}]}],
        channels:[],source_ids:[],listing_ids:[homes[0]],commission:'',photo_permission:''})}));
   const contact=name=>d1(`SELECT id FROM contacts WHERE name=${value(name)}`)[0].id;
   d1(names.map(name=>insert('applicants',{contact_id:contact(name),stage:'searching',source:'phone',operation:'buy',budget_max:1000000,created_at:T,updated_at:T})).join(''));
   const [buyer,second]=names.map(name=>d1(`SELECT id FROM applicants WHERE contact_id=${contact(name)}`)[0].id);
   const match=(a,l,reviewed_at,call_status=null)=>insert('matches',{applicant_id:a,listing_id:l,score:80,checks:'[]',status:'shortlisted',
     reviewed_by:ADMIN,reviewed_at,call_status,created_at:T,updated_at:T});
   d1(match(buyer,homes[0],'2026-11-14T11:00:00.000Z')+match(second,homes[1],'2026-11-14T10:30:00.000Z','awaiting_viewing'));

   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   const refused=[];page.on('response',r=>{if(r.status()>=400)refused.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`);});
   page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/i.test(m.text()))errors.push(m.text());});
   page.setDefaultTimeout(15000);
   await page.setViewportSize({width,height:900});
   const idle=()=>page.waitForFunction(()=>!document.querySelector('.match-group[aria-busy="true"]'));
   const group=key=>page.locator(`section.match-group[aria-labelledby="group-${key}"]`);
   const rowOf=(key,title)=>group(key).locator('ul.match-list>li').filter({hasText:title});
   const wide=()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1);
   const queued=d1('SELECT COUNT(*) n FROM outbound')[0].n;

   // Reached from the Clients menu.
   await page.goto(base+'admin/#/');
   await page.getByRole('button',{name:/^Clients/}).click();
   await page.getByRole('link',{name:'Shortlisted'}).click();
   await page.getByRole('heading',{level:1,name:'Shortlisted'}).waitFor();
   await idle();
   // The buyer's home: who it is for, the agency's phone and email to use from the row, and what comes next.
   let row=rowOf('contact_agency',`AGE20 ${width} home 1`);
   await row.waitFor();
   assert.equal(await row.getByRole('link',{name:names[0]}).getAttribute('href'),`#/applicants/${buyer}/matches`);
   assert.equal(await row.getByRole('link',{name:'01534 111 222'}).getAttribute('href'),'tel:01534111222');
   assert.equal(await row.getByRole('link',{name:'sales@agency.example'}).getAttribute('href'),'mailto:sales@agency.example');
   await row.getByText('Next: ask the agency whether it is still available.').waitFor();
   // The other buyer's home, accepted earlier, waits for its viewing; a Hampton home with no owner on record, it says so
   // and offers to add them (AGE-18, AGE-21).
   const waiting=rowOf('awaiting_viewing',`AGE20 ${width} home 2`);
   await waiting.getByText('Next: book the viewing.').waitFor();
   await waiting.getByText('No owner on record for this Hampton home.').waitFor();
   assert.equal(await waiting.getByRole('link',{name:'Add the owner'}).getAttribute('href'),`#/advertisers/owner/${homes[1]}`);
   assert.match(await group('contact_agency').locator('h2').innerText(),/Need to contact the agency\s*1/);
   assert.match(await group('awaiting_viewing').locator('h2').innerText(),/Waiting for viewing arrangement\s*1/);
   assert.ok(await wide(),`no sideways scroll at ${width}`);
   if(shots)await page.screenshot({path:join(shots,`age20-shortlisted-${width}.png`),fullPage:true});

   // Details opens the card of the Matches tab; a call saved there moves the row to the other group.
   await row.getByRole('button',{name:/^Details of /}).click();
   const call=row.locator('section.match-call');
   await call.waitFor();
   await call.getByLabel('Where it stands').selectOption('awaiting_viewing');
   await call.getByRole('button',{name:/^Save/}).click();
   await page.getByRole('status').getByText(`AGE20 ${width} home 1: Waiting for viewing arrangement.`).waitFor();
   await idle();
   row=rowOf('awaiting_viewing',`AGE20 ${width} home 1`);
   await row.waitFor();
   assert.equal(await rowOf('contact_agency',`AGE20 ${width} home 1`).count(),0);
   assert.match(await group('awaiting_viewing').locator('h2').innerText(),/Waiting for viewing arrangement\s*2/);
   assert.ok(await wide(),`no sideways scroll at ${width} after the move`);
   if(shots)await page.screenshot({path:join(shots,`age20-moved-${width}.png`),fullPage:true});
   assert.equal(d1('SELECT COUNT(*) n FROM outbound')[0].n,queued,'nothing is queued to send');
   assert.deepEqual(refused,[]);
   // Leave the other runs' searches out of the next width: these two are done.
   d1(`UPDATE applicants SET archived_at=${value(T)} WHERE id IN (${buyer},${second})`);
   await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('AGE-20 shortlisted: ok');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
