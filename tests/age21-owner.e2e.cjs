// Isolated local fixtures only: E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/age21-owner.e2e.cjs npm run test:e2e:isolated
// AGE-21: the row of an accepted Hampton home with no owner on record offers «Add the owner», which opens a new individual
// of Advertisers already linked to the home; once saved, the row shows the owner's phone and email to use. Nothing is sent.
// At 1280 and 390.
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
   console.log('AGE21 width',width);
   // A home for sale on Hampton's website, accepted for one buyer; nobody has recorded its owner yet.
   const home=`HE-S31${width}`,title=`AGE21 ${width} home`,name=`AGE21 Buyer ${width}`,owner=`AGE21 Owner ${width}`;
   const phone=`07700 900 ${String(width).padStart(4,'0')}`,email=`owner-${width}@example.test`;
   d1(insert('listings',{id:home,title,use:'residential',currency:'GBP',country:'Jersey',parish:'St Saviour',bedrooms:2,bathrooms:1,
     published:1,matchable:1,specs:'[]',operation:'sale',availability:'for_sale',sale_price:790000,created_at:T,updated_at:T,updated_by:'fixture'})
    +insert('contacts',{name,email:`age21-${width}@example.test`,phone:`+44770092${width}`,last_activity_at:T,created_at:T,updated_at:T}));
   const contact=d1(`SELECT id FROM contacts WHERE name=${value(name)}`)[0].id;
   d1(insert('applicants',{contact_id:contact,stage:'searching',source:'phone',operation:'buy',budget_max:1000000,created_at:T,updated_at:T}));
   const buyer=d1(`SELECT id FROM applicants WHERE contact_id=${contact}`)[0].id;
   d1(insert('matches',{applicant_id:buyer,listing_id:home,score:80,checks:'[]',status:'shortlisted',reviewed_by:ADMIN,
     reviewed_at:'2026-11-14T11:00:00.000Z',created_at:T,updated_at:T}));

   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   const refused=[];page.on('response',r=>{if(r.status()>=400)refused.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`);});
   page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/i.test(m.text()))errors.push(m.text());});
   page.setDefaultTimeout(15000);
   await page.setViewportSize({width,height:900});
   const idle=()=>page.waitForFunction(()=>!document.querySelector('.match-group[aria-busy="true"]'));
   const row=()=>page.locator('section.match-group[aria-labelledby="group-contact_agency"] ul.match-list>li').filter({hasText:title});
   const wide=()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1);
   const queued=d1('SELECT COUNT(*) n FROM outbound')[0].n;

   // The row says there is no owner on record, what comes next, and how to add them.
   await page.goto(base+'admin/#/shortlisted');
   await page.getByRole('heading',{level:1,name:'Shortlisted'}).waitFor();
   await idle();
   await row().getByText('No owner on record for this Hampton home.').waitFor();
   await row().getByText('Next: ask the owner whether it is still available.').waitFor();
   assert.ok(await wide(),`no sideways scroll at ${width}`);
   await row().getByRole('link',{name:'Add the owner'}).click();

   // A new individual of Advertisers, already linked to the home, with one contact and one phone to fill in.
   await page.getByRole('heading',{level:2,name:'New advertiser'}).waitFor();
   await page.getByRole('status').getByText(`The owner of ${home}: type their name, phone and email, then save.`).waitFor();
   const form=page.locator('.advertiser-directory form');
   assert.equal(await form.getByLabel('Type').inputValue(),'individual');
   assert.equal(await form.getByLabel('Listing IDs, one per line').inputValue(),home);
   const person=form.getByRole('group',{name:'Contact 1'});
   assert.equal(await person.getByLabel('Phone 1 label').inputValue(),'Mobile');
   await form.getByLabel('Name',{exact:true}).first().fill(owner);
   await person.getByLabel('Name',{exact:true}).fill(owner);
   await person.getByLabel('Email').fill(email);
   await person.getByLabel('Number').fill(phone);
   assert.ok(await wide(),`no sideways scroll on the form at ${width}`);
   if(shots)await page.screenshot({path:join(shots,`age21-owner-form-${width}.png`),fullPage:true});
   await form.getByRole('button',{name:'Save advertiser'}).click();
   await page.getByRole('status').getByText('Advertiser saved.').waitFor();
   const [saved]=d1(`SELECT kind,details FROM advertisers WHERE name=${value(owner)}`);
   assert.equal(saved.kind,'individual');
   assert.deepEqual(JSON.parse(saved.details).listing_ids,[home]);

   // Back on Shortlisted: the owner, marked as such, with the phone and the email to use from the row.
   await page.goto(base+'admin/#/shortlisted');
   await idle();
   await row().getByText(owner).waitFor();
   await row().getByText('(owner)').waitFor();
   assert.equal(await row().getByRole('link',{name:phone}).getAttribute('href'),`tel:${phone.replace(/[^\d+]/g,'')}`);
   assert.equal(await row().getByRole('link',{name:email}).getAttribute('href'),`mailto:${email}`);
   assert.equal(await row().getByText('No owner on record for this Hampton home.').count(),0);
   assert.ok(await wide(),`no sideways scroll at ${width} with the owner`);
   if(shots)await page.screenshot({path:join(shots,`age21-owner-row-${width}.png`),fullPage:true});
   assert.equal(d1('SELECT COUNT(*) n FROM outbound')[0].n,queued,'nothing is queued to send');
   assert.deepEqual(refused,[]);
   // Leave this search out of the next width.
   d1(`UPDATE applicants SET archived_at=${value(T)} WHERE id=${buyer}`);
   await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('AGE-21 owner: ok');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
