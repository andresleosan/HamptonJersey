const assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PW||'playwright-core');
(async()=>{
 assert.equal(process.env.HAMPTON_E2E_ISOLATED,'1');assert.equal(process.env.E2E_PRODUCTION_READONLY,'0');
 const browser=await(process.env.HAMPTON_E2E_BROWSER==='webkit'?webkit:chromium).launch({executablePath:process.env.CHROME});
 try{for(const width of [1280,390]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'}),page=await context.newPage();let enabled=false,sent=[];
  let releaseFirst,firstSeen;const firstResponse=new Promise(resolve=>{releaseFirst=resolve}),firstRequest=new Promise(resolve=>{firstSeen=resolve});
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js*',route=>route.fulfill({contentType:'text/javascript',body:`window.turnstile={render(){window.__ownerFixtureWidgetReady=true;return 'fixture'},getResponse(){return 'fixture'},reset(){}};const ready=setInterval(()=>{if(window.onTurnstile){clearInterval(ready);window.onTurnstile()}},20);`}));
  await page.route('**/api/config',route=>route.fulfill({json:{turnstileSiteKey:'fixture',chat:false}}));
  await page.route('**/api/owner-requests/availability',route=>route.fulfill({json:enabled?{available:true,privacy_version:'notice-v1'}:{available:false}}));
  await page.route('**/api/owner-requests',async route=>{sent.push(route.request().postDataJSON());const attempt=sent.length;if(attempt===1){firstSeen();await firstResponse;}await route.fulfill(attempt<=2?{status:400,json:{error:'Please check the highlighted fields.',fields:{phone:'Enter a valid phone number'}}}:attempt===3?{status:503,json:{error:'Temporarily unavailable'}}:{status:201,json:{ok:true}});});
  await page.goto(new URL('/#/owners',process.env.BASE).href);await page.getByText(/^Please call us on 01534 727582 and we will take the details/).waitFor();assert.equal(await page.locator('form.owner-form').count(),0);
  enabled=true;await page.reload();const form=page.locator('form.owner-form');await form.waitFor();await page.waitForFunction(()=>window.__ownerFixtureWidgetReady===true);
  await form.locator('[name=name]').fill('Synthetic Owner');await form.locator('[name=phone]').fill('07700123456');await form.locator('[name=email]').fill('owner@example.test');await form.locator('[name=address]').fill('12 Example Street');await form.locator('[name=operation][value=sale] + span').click();
  const notice=form.getByRole('link',{name:'privacy notice'});await notice.focus();assert.equal(await notice.evaluate(e=>document.activeElement===e),true);
  assert.equal(await notice.getAttribute('rel'),'noopener noreferrer');
  if(width===390)await page.evaluate(()=>{document.body.style.zoom='200%'});
  const phone=form.locator('[name=phone]');await form.getByRole('button',{name:'Send these details'}).click();await firstRequest;
  await phone.fill('07700123457');releaseFirst();await form.getByRole('alert').filter({hasText:'Please check your answers and send them again.'}).waitFor();
  assert.equal(await phone.inputValue(),'07700123457');assert.equal(await phone.getAttribute('aria-invalid'),null);assert.equal(await form.locator('#e-phone').count(),0);
  await form.getByRole('button',{name:'Send these details'}).click();
  await form.locator('#e-phone').filter({hasText:'Enter a valid phone number'}).waitFor();
  assert.equal(await phone.getAttribute('aria-invalid'),'true');assert.equal(await phone.getAttribute('aria-describedby'),'e-phone h-phone');
  assert.equal(await phone.evaluate(e=>document.activeElement===e),true);assert.equal(await phone.inputValue(),'07700123457');
  assert.equal(await form.locator('[name=name]').inputValue(),'Synthetic Owner');await phone.fill('07700123458');
  assert.equal(await phone.getAttribute('aria-invalid'),null);assert.equal(await form.locator('#e-phone').count(),0);
  await form.getByRole('button',{name:'Send these details'}).click();await form.getByRole('alert').filter({hasText:'We could not send it. Your answers are still here'}).waitFor();
  await form.getByRole('button',{name:'Send these details'}).click();await page.getByRole('heading',{name:'Thank you. We have your request.'}).waitFor();assert.equal(await page.locator('.confirm .facts').innerText().then(t=>t.includes('12 Example Street')),true);
  assert.equal(sent.length,4);assert.equal(sent[0].request_id,sent[1].request_id);assert.equal(sent[1].request_id,sent[2].request_id);assert.equal(sent[2].request_id,sent[3].request_id);assert.equal(sent[0].valuation_requested,false);
  const stored=await page.evaluate(()=>JSON.stringify(localStorage));assert.equal(stored.includes('Synthetic Owner'),false);assert.equal(stored.includes('owner@example.test'),false);
  await context.close();
 }}finally{await browser.close()}
 console.log('PUB-10 synthetic owner form: gate, retry, no persisted PII, 390/1280 PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
