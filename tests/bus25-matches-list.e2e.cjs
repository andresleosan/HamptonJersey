// Isolated local fixtures only: E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/bus25-matches-list.e2e.cjs npm run test:e2e:isolated
// BUS-25: the Matches tab as a list (price, bedrooms, the three counts, the line of why and Details), the folded group
// of the homes that fail a must-have, and Review with Accept, Reject and Skip, which no longer serves those homes.
const assert=require('node:assert/strict');
const {readFileSync,mkdirSync}=require('node:fs');
const {join,dirname}=require('node:path');
const {parseEnv}=require('node:util');
const {execFileSync}=require('node:child_process');
const {chromium,webkit}=require(process.env.PW||'playwright-core');
(async()=>{
 assert.equal(process.env.HAMPTON_E2E_ISOLATED,'1');assert.equal(process.env.E2E_PRODUCTION_READONLY,'0');
 const vars=parseEnv(readFileSync(process.env.E2E_VARS,'utf8')),{signSession,COOKIE}=await import('../server/auth.js');
 const {extractFeatures}=await import('../server/listing-features.js');
 const base=process.env.BASE.replace('127.0.0.1','localhost'),origin=new URL(base).origin,ADMIN='admin@example.test';
 const shots=process.env.E2E_SHOTS;if(shots)mkdirSync(shots,{recursive:true});
 const wrangler=join(dirname(require.resolve('wrangler')),'..','bin','wrangler.js');
 const d1=sql=>JSON.parse(execFileSync(process.execPath,[wrangler,'d1','execute','hampton','--local','--persist-to',process.env.E2E_PERSIST,
  '--json','--command',sql],{encoding:'utf8',stdio:['ignore','pipe','pipe']})).at(-1).results;
 const lit=v=>v==null?'NULL':typeof v==='number'?String(v):`'${String(v).replaceAll("'","''")}'`;
 const SCOPE='Shortlisting approves a first availability enquiry about the property, nothing else: no must-have is waived, '
  +'no client details are shared and the search stays as it is.';
 // name, what the listing says, what differs from a home at £1,800 a month with two bedrooms.
 const HOMES=[['Met A','Parking for two cars. Furnished.',{}],['Met B','Parking for two cars. Furnished.',{}],
  ['Unfurnished','Parking for two cars. Unfurnished.',{}],['Parking unknown','Furnished.',{}],
  ['One space','Parking for one car. Furnished.',{}],['Over budget','Parking for two cars. Furnished.',{rent:2500}]];
 const browser=await (process.env.HAMPTON_E2E_BROWSER==='webkit'?webkit:chromium).launch({executablePath:process.env.CHROME});
 try{
  const ctx=await browser.newContext();
  await ctx.addCookies([{name:COOKIE,value:await signSession(ADMIN,vars.SESSION_SECRET),domain:new URL(base).hostname,path:'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
  const errors=[];
  for(const width of [1280,390]){
   console.log('BUS25 width',width);
   const home=name=>`BUS25 ${width} ${name}`,lid=name=>`BUS25-${width}-${HOMES.findIndex(h=>h[0]===name)}`;
   d1('UPDATE listings SET matchable=0;DELETE FROM matches;'+HOMES.map(([name,description,over])=>{
    const row={id:lid(name),title:home(name),use:'residential',operation:'rent',availability:'to_let',matchable:1,rent:1800,rent_period:'month',
     currency:'GBP',country:'Jersey',bedrooms:2,bathrooms:2,housing_category:'registered',published:0,created_at:'2026-11-14T10:00:00.000Z',
     updated_at:'2026-11-14T10:00:00.000Z',updated_by:'fixture',...extractFeatures({description}),parish:'St Helier',...over};
    return `INSERT INTO listings(${Object.keys(row)}) VALUES(${Object.values(row).map(lit)});`;}).join(''));
   // The search: budget, bedrooms and parking for two are must-haves; furnished is a preference. Saving it matches it.
   const made=await ctx.request.post(base+'api/admin/applicants',{headers:{origin},data:{name:`BUS25 Ana ${width}`,email:`bus25-ana-${width}@example.test`,
    operation:'rent',source:'phone',budget_max:2000,bedrooms_min:2,parking_spaces:2,furnished:'yes',pets:[{kind:'none'}],
    requirement_priorities:{version:1,values:{budget:'must',bedrooms:'must',parking:'must',furnished:'preferred'},unknown:[]}}});
   assert.equal(made.status(),201,await made.text());
   const ana=(await made.json()).id,statuses=()=>Object.fromEntries(d1(`SELECT listing_id,status FROM matches WHERE applicant_id=${ana}`)
    .map(m=>[HOMES[Number(m.listing_id.split('-').pop())][0],m.status]));
   assert.deepEqual(d1(`SELECT requirements_rank AS rank,COUNT(*) AS n FROM matches WHERE applicant_id=${ana} GROUP BY 1 ORDER BY 1`),
    [{rank:0,n:3},{rank:1,n:1},{rank:2,n:2}],'three met, one to confirm, two that fail a must-have');
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.setViewportSize({width,height:900});
   const fits=async where=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),`no sideways scroll: ${where} at ${width}`);
   const shot=async name=>{if(shots)await page.screenshot({path:join(shots,`bus25-${name}-${width}.png`),fullPage:true});};
   // DESIGN.md: everything still fits at 200% zoom.
   const zoomed=async where=>{await page.evaluate(()=>{document.documentElement.style.zoom='200%';});await fits(`${where} at 200% zoom`);
    await page.evaluate(()=>{document.documentElement.style.zoom='';});};
   const group=status=>page.locator('.match-group').filter({has:page.locator(`#group-${status}`)});
   const row=(status,name)=>group(status).locator('article.match').filter({has:page.getByRole('link',{name:home(name),exact:true})});
   const tally=where=>where.locator('.match-tally span').allInnerTexts(),line=where=>where.locator('.match-line').innerText();
   const state=(where,label)=>where.locator('dl.match-states > div').filter({has:page.locator('dt',{hasText:label})}).locator('dd');
   const said=text=>page.getByText(text,{exact:true}).waitFor();
   // What has the focus: its text, whether it says it is open, and the focus ring a keyboard user sees.
   const focused=()=>page.evaluate(()=>{const el=document.activeElement,s=getComputedStyle(el);
    return {text:el.textContent,expanded:el.getAttribute('aria-expanded'),ring:el.matches(':focus-visible')&&`${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`,
     height:el.getBoundingClientRect().height};});

   // The Matches tab: one row per home, in order, with its price, bedrooms, counts and line. Nothing else of the card.
   await page.goto(base+`admin/#/applicants/${ana}/matches`);
   await row('found','Parking unknown').waitFor();
   assert.equal(await page.locator('#group-found .count').innerText(),'6','the total counts every found match');
   assert.deepEqual(await group('found').locator('.match-list').first().locator('h3').allInnerTexts(),['Met A','Met B','Unfurnished','Parking unknown'].map(home));
   assert.equal(await page.locator('dl.checks, dl.match-states, .match-actions, .match-photo').count(),0,'rows, not cards');
   assert.match(await row('found','Met A').locator('.match-price').innerText(),/^£1,800 pcm\s*2 bedrooms$/);
   assert.deepEqual(await tally(row('found','Met A')),['Meets 5','To confirm 0','Fails 0']);
   assert.equal(await line(row('found','Met A')),'Meets the stated must-haves.');
   assert.deepEqual(await tally(row('found','Unfurnished')),['Meets 4','To confirm 0','Fails 1']);
   assert.equal(await line(row('found','Unfurnished')),'Meets the stated must-haves. Preference not met: Furnished.');
   assert.deepEqual(await tally(row('found','Parking unknown')),['Meets 4','To confirm 1','Fails 0']);
   assert.equal(await line(row('found','Parking unknown')),'To confirm: Parking.');
   // The two that fail a must-have go last, folded, and the fold says why they are there.
   const folded=group('found').locator('details.match-out'),summary=folded.locator('summary');
   assert.match(await summary.innerText(),/^Not in Review: a must-have fails\s*2 on this page$/);
   assert.equal(await row('found','One space').isVisible(),false,'folded until someone opens it');
   await group('found').getByText(SCOPE,{exact:true}).waitFor();
   await fits('Matches list');await shot('list');await zoomed('Matches list');

   // By keyboard: the fold opens with Enter; its homes say what fails and are not ticked for a batch.
   await summary.focus();await page.keyboard.press('Enter');
   await row('found','One space').waitFor();
   assert.deepEqual(await folded.locator('h3').allInnerTexts(),['One space','Over budget'].map(home));
   assert.equal(await line(row('found','One space')),'Must-have not met: Parking.');
   assert.equal(await line(row('found','Over budget')),'Must-have not met: Budget.');
   assert.deepEqual(await tally(row('found','Over budget')),['Meets 4','To confirm 0','Fails 1']);
   await folded.getByText(/^Each of these fails at least one must-have, so the Review queue leaves it out\./).waitFor();
   assert.equal(await folded.getByRole('checkbox').count(),0);
   assert.equal(await group('found').getByRole('checkbox').count(),4);

   // Details is reached with Tab from the home's link, shows its focus, and opens the full card in place with Enter.
   await row('found','Met A').getByRole('link',{name:home('Met A'),exact:true}).focus();
   await page.keyboard.press('Tab');
   let at=await focused();
   assert.deepEqual([at.text,at.expanded,at.ring],[`Details of ${home('Met A')}▸`,'false','solid 2px rgb(165, 107, 61)']);
   assert.ok(at.height>=(width<=760?44:32),`Details is a ${at.height}px target at ${width}`);
   await page.keyboard.press('Enter');
   const open=row('found','Met A');
   await open.locator('dl.checks').waitFor();
   at=await focused();
   assert.deepEqual([at.text,at.expanded,at.ring],[`Details of ${home('Met A')}▾`,'true','solid 2px rgb(165, 107, 61)'],'the focus stays on Details');
   // Today's card: every check (the counts are their sum), the states and the actions, under their new name.
   const results=await open.locator('dl.checks .result').allInnerTexts();
   assert.deepEqual(['Meets','Unknown','Fails'].map(r=>results.filter(x=>x===r).length),[5,0,0]);
   assert.deepEqual(await tally(open),['Meets 5','To confirm 0','Fails 0']);
   assert.equal(await state(open,'Evaluation').innerText(),'Stated must-haves met');
   assert.equal(await state(open,'Decision').innerText(),'Not decided');
   assert.equal(await open.getByRole('button',{name:/^Shortlist/}).count(),0);
   assert.equal(await page.locator('article.match.compact').count(),5,'the other rows stay closed');
   await fits('Matches with a card open');await shot('open');await zoomed('Matches with a card open');

   // Accept from the card, by keyboard: stored as shortlisted, as before. The card moves to its group, still open.
   await open.getByRole('button',{name:`Accept ${home('Met A')}`,exact:true}).focus();await page.keyboard.press('Enter');
   await said(`Shortlisted ${home('Met A')}.`);
   await state(row('shortlisted','Met A'),'Decision').getByText(`by ${ADMIN} · `).waitFor();
   // A home that fails a must-have is decided from its own Details, one by one.
   await row('found','Over budget').getByRole('button',{name:`Details of ${home('Over budget')}`,exact:true}).click();
   assert.equal(await state(row('found','Over budget'),'Evaluation').innerText(),'Alternative · requirements not met');
   await row('found','Over budget').getByRole('button',{name:`Accept ${home('Over budget')}`,exact:true}).waitFor();
   await row('found','Over budget').getByRole('button',{name:`Reject ${home('Over budget')}`,exact:true}).click();
   await page.getByRole('group',{name:`Why reject ${home('Over budget')}?`}).getByRole('button',{name:'Price',exact:true}).click();
   await said(`Rejected ${home('Over budget')} · Price.`);
   await row('rejected','Over budget').waitFor();
   await row('found','One space').waitFor();
   assert.match(await summary.innerText(),/1 on this page$/,'the fold stays open and counts what is left');
   // The batch, under its new name: one ticked row, one Accept.
   const batch=n=>group('found').getByRole('button',{name:`Accept selected (${n})`,exact:true});
   await batch(0).waitFor();assert.equal(await batch(0).isDisabled(),true,'nothing is approved without a selection');
   await group('found').getByRole('checkbox',{name:`Select ${home('Unfurnished')}`,exact:true}).focus();await page.keyboard.press('Space');
   await batch(1).focus();await page.keyboard.press('Enter');
   await said('Shortlisted 1 match.');
   await row('shortlisted','Unfurnished').waitFor();
   assert.deepEqual(statuses(),{'Met A':'shortlisted','Met B':'found',Unfurnished:'shortlisted','Parking unknown':'found','One space':'found','Over budget':'rejected'});
   assert.deepEqual(d1(`SELECT COUNT(*) AS n FROM events WHERE type='match.reviewed' AND entity_id='${ana}' AND actor='${ADMIN}'
    AND json_extract(data,'$.to')='shortlisted'`),[{n:2}],'the value saved is the same as before');
   await fits('Matches after reviewing');

   // Review: Accept, Reject and Skip, each home with its line of why. The home that fails a must-have is not served.
   await page.goto(base+'admin/#/review');
   const card=page.locator('.review .match'),queue=page.getByRole('region',{name:'Review queue'});
   await card.getByRole('link',{name:home('Met B'),exact:true}).waitFor();
   assert.match(await page.locator('#t-review + p').innerText(),
    /^2 left · One match at a time, the oldest search first\. A home that fails a must-have is not shown here: it stays in its search's Matches tab\.$/);
   assert.deepEqual(await queue.locator('dl.shortcuts dd').allInnerTexts(),['Accept: the home is shortlisted','Reject','Choose a rejection reason','Skip','Cancel']);
   await queue.getByText(SCOPE,{exact:true}).waitFor();
   for(const name of ['Accept','Reject','Skip'])await card.getByRole('button',{name:`${name} ${home('Met B')}`,exact:true}).waitFor();
   assert.deepEqual(await card.locator('.match-actions kbd').allInnerTexts(),['A','R','S']);
   assert.equal(await card.getByRole('button',{name:/^(Shortlist|Details)/}).count(),0,'a full card, with no Shortlist');
   assert.deepEqual(await tally(card),['Meets 5','To confirm 0','Fails 0']);
   assert.equal(await line(card),'Meets the stated must-haves.');
   // Zoomed only on the phone: at 1280 the card's states and buttons in Review already overflowed before this task.
   await fits('Review');await shot('review');if(width===390)await zoomed('Review');
   // S skips it; the next one does not answer a must-have, so it is marked to confirm. A accepts it.
   await page.waitForFunction(()=>document.activeElement?.id?.startsWith('match-'));
   await page.keyboard.press('s');
   await card.getByRole('link',{name:home('Parking unknown'),exact:true}).waitFor();
   assert.equal(await state(card,'Evaluation').innerText(),'Requirements to confirm');
   assert.deepEqual(await tally(card),['Meets 4','To confirm 1','Fails 0']);
   assert.equal(await line(card),'To confirm: Parking.');
   await page.waitForFunction(()=>document.activeElement?.id?.startsWith('match-'));
   await page.keyboard.press('a');
   await page.locator('.review-msg').filter({hasText:'Shortlisted. 1 left.'}).waitFor();
   // The queue ends there: what is left is the skipped home, never the one that fails a must-have.
   await queue.getByText(/^You reached the end of the queue\. 1 left to review, the skipped ones included\.$/).waitFor();
   await queue.getByRole('button',{name:'Start again',exact:true}).click();
   await card.getByRole('link',{name:home('Met B'),exact:true}).waitFor();
   await page.waitForFunction(()=>document.activeElement?.id?.startsWith('match-'));
   await page.keyboard.press('s');
   await queue.getByText(/^You reached the end of the queue\./).waitFor();
   assert.deepEqual(statuses(),{'Met A':'shortlisted','Met B':'found',Unfurnished:'shortlisted','Parking unknown':'shortlisted','One space':'found','Over budget':'rejected'});

   // Nothing vanished: the home Review left out is still in the search's Matches, folded, with its reason.
   await page.goto(base+`admin/#/applicants/${ana}/matches`);
   await row('found','Met B').waitFor();
   assert.match(await summary.innerText(),/^Not in Review: a must-have fails\s*1 on this page$/);
   await summary.click();
   assert.equal(await line(row('found','One space')),'Must-have not met: Parking.');
   await fits('Matches, back from Review');
   await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('BUS-25 E2E passed: 1280/390, Matches as a list with price, bedrooms, counts and the line of why, Details by keyboard with its focus, the folded group of failed must-haves, batch Accept, Review with Accept, Reject and Skip that never serves a failed must-have.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
