// Isolated local fixtures only: E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/age19-match-call.e2e.cjs npm run test:e2e:isolated
// AGE-19: an accepted match shows its agency's contact to call and where it stands after the call; Not interested closes
// it into Rejected; Deal agreed records the sale (Sales) or the tenancy (Rentals). Nothing is sent. At 1280 and 390.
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
   console.log('AGE19 width',width);
   // A home for sale with its agency in the directory, a buyer; two homes to let and a renter, every match accepted.
   const sale=`HE-S19${width}`,lets=[`HE-L19${width}`,`HE-L29${width}`],names=[`AGE19 Buyer ${width}`,`AGE19 Renter ${width}`];
   const home=(id,title,o)=>insert('listings',{id,title,use:'residential',currency:'GBP',country:'Jersey',parish:'St Saviour',bedrooms:2,bathrooms:1,
     published:0,matchable:1,specs:'[]',created_at:T,updated_at:T,updated_by:'fixture',...o});
   d1(home(sale,`AGE19 ${width} sale home`,{operation:'sale',availability:'for_sale',sale_price:790000})
    +lets.map((id,i)=>home(id,`AGE19 ${width} let home ${i+1}`,{operation:'rent',availability:'to_let',rent:1800,rent_period:'month'})).join('')
    +names.map((name,i)=>insert('contacts',{name,email:`age19-${i}-${width}@example.test`,phone:`+44770090${width}${i}`,last_activity_at:T,created_at:T,updated_at:T})).join('')
    +insert('advertisers',{name:`AGE19 Agency ${width}`,kind:'agency',activity_on:'2026-11-14',created_at:T,updated_at:T,updated_by:ADMIN,
      details:JSON.stringify({contacts:[{name:'Lettings',email:'lettings@agency.example',phones:[{label:'Office',number:'01534 000 000'}]}],
        channels:[],source_ids:[],listing_ids:[sale],commission:'',photo_permission:''})}));
   const contact=name=>d1(`SELECT id FROM contacts WHERE name=${value(name)}`)[0].id;
   d1(insert('applicants',{contact_id:contact(names[0]),stage:'searching',source:'phone',operation:'buy',budget_max:1000000,created_at:T,updated_at:T})
    +insert('applicants',{contact_id:contact(names[1]),stage:'searching',source:'phone',operation:'rent',budget_max:2500,move_in_date:'2026-12-01',
      created_at:T,updated_at:T}));
   const [buyer,renter]=names.map(name=>d1(`SELECT id FROM applicants WHERE contact_id=${contact(name)}`)[0].id);
   const match=(a,l)=>insert('matches',{applicant_id:a,listing_id:l,score:80,checks:'[]',status:'shortlisted',reviewed_by:ADMIN,reviewed_at:T,created_at:T,updated_at:T});
   d1(match(buyer,sale)+lets.map(l=>match(renter,l)).join(''));

   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   // The only failed requests are the two this test sends on purpose: a share above the fee, a landlord with no name.
   const refused=[];page.on('response',r=>{if(r.status()>=400)refused.push(`${r.request().method()} ${new URL(r.url()).pathname.replace(/\d+/g,'N')} ${r.status()}`);});
   page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/i.test(m.text()))errors.push(m.text());});
   page.setDefaultTimeout(15000);
   await page.setViewportSize({width,height:900});
   const cardOf=title=>page.locator('article.match').filter({hasText:title});
   // After a save the groups reload: wait until none is busy, then open the card's Details unless it is open.
   const unfold=async title=>{await page.waitForFunction(()=>!document.querySelector('.match-group[aria-busy="true"]'));
    const card=cardOf(title);await card.waitFor();const details=card.getByRole('button',{name:/^Details of /});
    if(await details.getAttribute('aria-expanded')!=='true')await details.click();return card;};
   const open=async title=>{const card=await unfold(title);await card.locator('section.match-call').waitFor();return card;};
   const wide=()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1);
   const queued=d1('SELECT COUNT(*) n FROM outbound')[0].n;

   // The buyer: the agency's phone to call, Waiting for viewing arrangement, then the sale.
   await page.goto(base+`admin/#/applicants/${buyer}/matches`);
   let card=await open(`AGE19 ${width} sale home`);
   const call=card.locator('section.match-call');
   assert.equal(await call.getByRole('link',{name:'01534 000 000'}).getAttribute('href'),'tel:01534000000');
   assert.equal(await call.getByRole('link',{name:'lettings@agency.example'}).getAttribute('href'),'mailto:lettings@agency.example');
   await call.getByText('Accepted, not called yet.').waitFor();
   await call.getByLabel('Where it stands').selectOption('awaiting_viewing');
   await call.getByRole('button',{name:/^Save/}).click();
   await page.getByRole('status').getByText(`AGE19 ${width} sale home: Waiting for viewing arrangement.`).waitFor();
   card=await open(`AGE19 ${width} sale home`);
   await card.locator('section.match-call').getByText(/^Last changed · admin@example\.test/).waitFor();
   if(shots)await card.screenshot({path:join(shots,`age19-call-${width}.png`)});
   await card.getByLabel('Where it stands').selectOption('deal_agreed');
   await card.getByRole('button',{name:/^Record the deal/}).click();
   let dialog=page.getByRole('dialog',{name:`Deal agreed · AGE19 ${width} sale home`});
   await dialog.waitFor();
   assert.equal(await dialog.getByLabel('Agreed price (£)').inputValue(),'790000');
   await dialog.getByLabel('Other agency (optional)').fill(`AGE19 Agency ${width}`);
   await dialog.getByLabel("Hampton's fee (£, optional)").fill('12000');
   await dialog.getByLabel("Other agency's share of the fee (£, optional)").fill('20000');
   await dialog.getByRole('button',{name:'Save the deal'}).click();
   await dialog.getByText("The other agency's share cannot be more than the fee").waitFor();
   await dialog.getByLabel("Other agency's share of the fee (£, optional)").fill('4000');
   if(shots)await dialog.screenshot({path:join(shots,`age19-sale-${width}.png`)});
   await dialog.getByRole('button',{name:'Save the deal'}).click();
   await page.getByRole('status').getByText(`Deal agreed: the sale of AGE19 ${width} sale home is in Sales, the buyer at Agreed.`).waitFor();
   card=await open(`AGE19 ${width} sale home`);
   await card.locator('section.match-call').getByText('Deal agreed',{exact:true}).waitFor();
   assert.deepEqual(d1(`SELECT price,fee,shared_agency,shared_fee,status FROM sales WHERE listing_id='${sale}'`),
    [{price:790000,fee:12000,shared_agency:`AGE19 Agency ${width}`,shared_fee:4000,status:'in_progress'}]);
   assert.equal(d1(`SELECT stage FROM applicants WHERE id=${buyer}`)[0].stage,'agreed');
   assert.ok(await wide(),`no sideways scroll at ${width}`);

   // The renter: the first home is not wanted (it moves to Rejected); the second is let with a new landlord.
   await page.goto(base+`admin/#/applicants/${renter}/matches`);
   card=await open(`AGE19 ${width} let home 1`);
   await card.locator('section.match-call').getByText('No contact found for whoever advertises this home. Add them in Advertisers to call from here.').waitFor();
   await card.getByLabel('Where it stands').selectOption('not_interested');
   await card.getByRole('radio',{name:'Price'}).check();
   await card.getByRole('button',{name:/^Save/}).click();
   await page.getByRole('status').getByText(`AGE19 ${width} let home 1: Not interested · Price. The match is closed and now under Rejected.`).waitFor();
   assert.deepEqual(d1(`SELECT status,reject_reason,call_status FROM matches WHERE listing_id='${lets[0]}'`),
    [{status:'rejected',reject_reason:'price',call_status:'not_interested'}]);
   card=await open(`AGE19 ${width} let home 2`);
   await card.getByLabel('Where it stands').selectOption('deal_agreed');
   await card.getByRole('button',{name:/^Record the deal/}).click();
   dialog=page.getByRole('dialog',{name:`Deal agreed · AGE19 ${width} let home 2`});
   await dialog.waitFor();
   // First the managed property, added as Rentals adds one: a new landlord's name is required.
   await dialog.getByRole('combobox',{name:/^Landlord/}).selectOption('new');
   await dialog.getByRole('button',{name:'Next: the tenancy'}).click();
   await dialog.getByText('Enter a name').waitFor();
   await dialog.getByLabel("Landlord's name").fill(`AGE19 Landlord ${width}`);
   await dialog.getByRole('combobox',{name:/^Parish/}).selectOption('St Saviour');
   await dialog.getByRole('radio',{name:'Let only'}).check();
   await dialog.getByRole('button',{name:'Next: the tenancy'}).click();
   // Then New tenancy itself, prefilled from the match.
   await dialog.getByText(new RegExp(`^Property: AGE19 ${width} let home 2, St Saviour · Landlord: AGE19 Landlord ${width}`)).waitFor();
   assert.equal(await dialog.getByLabel("Tenant's name").inputValue(),names[1]);
   assert.equal(await dialog.getByLabel('Email (optional)').inputValue(),`age19-1-${width}@example.test`);
   assert.equal(await dialog.getByLabel('Phone (optional)').inputValue(),`+44770090${width}1`);
   assert.equal(await dialog.getByLabel('Start date').inputValue(),'2026-12-01','the move-in date the client gave');
   assert.equal(await dialog.getByLabel('Rent (£ pcm)').inputValue(),'1,800');
   await dialog.getByRole('radio',{name:'Periodic'}).check();
   const label=dialog.getByRole('radio',{name:'2025 law'});if(await label.count())await label.check();
   await dialog.getByLabel('Start date').fill('2026-12-01');
   const confirm=dialog.getByLabel('I have checked this against the agreement and confirm it');if(await confirm.count())await confirm.check();
   if(shots)await dialog.screenshot({path:join(shots,`age19-let-${width}.png`)});
   await dialog.getByRole('button',{name:'Save the deal'}).click();
   await page.getByRole('status').getByText(`Deal agreed: the tenancy of AGE19 ${width} let home 2 is in Rentals, the property Let agreed and the search at Agreed.`).waitFor();
   const [o]=d1(`SELECT o.applicant_id,t.tenant_name,t.rent,r.service,l.name FROM tenancy_origins o JOIN tenancies t ON t.id=o.tenancy_id
     JOIN rentals r ON r.id=o.rental_id JOIN landlords l ON l.id=r.landlord_id WHERE o.listing_id='${lets[1]}'`);
   assert.deepEqual(o,{applicant_id:renter,tenant_name:names[1],rent:1800,service:'let_only',name:`AGE19 Landlord ${width}`});
   assert.equal(d1(`SELECT availability FROM listings WHERE id='${lets[1]}'`)[0].availability,'let_agreed');
   card=await open(`AGE19 ${width} let home 2`);
   await card.locator('section.match-call').getByText('Deal agreed',{exact:true}).waitFor();
   // The closed match, under Rejected, says why after the call.
   await (await unfold(`AGE19 ${width} let home 1`)).getByText(/After the call: Not interested · Price/).waitFor();
   assert.ok(await wide(),`no sideways scroll at ${width}`);
   if(shots)await page.screenshot({path:join(shots,`age19-matches-${width}.png`),fullPage:true});
   // The renter's Timeline names each step of the call in words.
   await page.goto(base+`admin/#/applicants/${renter}/timeline`);
   const timeline=page.locator('ol.timeline');
   await timeline.getByText('Agency call: Not interested',{exact:true}).waitFor();
   await timeline.getByText('Agency call: Deal agreed',{exact:true}).waitFor();
   await timeline.getByText('Listing marked Let agreed',{exact:true}).waitFor();
   assert.equal(await timeline.getByText(/^(match|listing)\.[a-z_]+$/).count(),0,'no event shown by its code');
   if(shots)await timeline.screenshot({path:join(shots,`age19-timeline-${width}.png`)});
   assert.equal(d1('SELECT COUNT(*) n FROM outbound')[0].n,queued,'nothing is queued to send');
   assert.deepEqual(refused,['POST /api/admin/matches/N/deal 400','POST /api/admin/landlords 400']);
   await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('AGE-19 match call: ok');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
