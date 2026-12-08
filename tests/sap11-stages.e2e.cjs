// SAP-11: Viewing is no longer offered as a stage. The Stage filter of the applicants list and the Stage selector of a
// search leave it out; a search that already has it still shows it, in the list and as its own option, until it is
// moved on; the server refuses a move into it; the stage progression in Insights has no Viewing step. 1280 and 390 px.
// Run only through test:e2e:isolated with the synthetic local fixture.
const { chromium } = require(process.env.PW || 'playwright-core');
const assert = require('node:assert/strict');
const { readFileSync, mkdirSync } = require('node:fs');
const { parseEnv } = require('node:util');
const { execFileSync } = require('node:child_process');
const { join, dirname } = require('node:path');

const OFFERED = ['New', 'Searching', 'Offer / Application', 'Agreed', 'Completed', 'Paused', 'Lost'];
const WITH_VIEWING = ['New', 'Searching', 'Viewing', 'Offer / Application', 'Agreed', 'Completed', 'Paused', 'Lost'];

(async () => {
  assert.ok(process.env.BASE && process.env.E2E_PERSIST && process.env.E2E_VARS, 'isolated fixture required');
  const BASE = process.env.BASE;
  const vars = parseEnv(readFileSync(process.env.E2E_VARS, 'utf8'));
  const { signSession, COOKIE } = await import('../server/auth.js');
  const wrangler = join(dirname(require.resolve('wrangler')), '..', 'bin', 'wrangler.js');
  const d1 = command => JSON.parse(execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'hampton', '--local',
    '--persist-to', process.env.E2E_PERSIST, '--json', '--command', command], { stdio: 'pipe' })).at(-1).results;
  const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
  // A made-up search, written as it is stored: Viewing cannot be chosen any more, older searches simply have it.
  const add = (name, email, stage) => {
    d1(`INSERT INTO contacts (name, email, last_activity_at, created_at, updated_at) VALUES ('${name}', '${email}', ${NOW}, ${NOW}, ${NOW})`);
    d1(`INSERT INTO applicants (contact_id, operation, stage, source, budget_max, created_at, updated_at)
      SELECT id, 'rent', '${stage}', 'phone', 2000, ${NOW}, ${NOW} FROM contacts WHERE email = '${email}'`);
    return d1(`SELECT a.id FROM applicants a JOIN contacts c ON c.id = a.contact_id WHERE c.email = '${email}'`)[0].id;
  };
  const stageOf = id => d1(`SELECT stage FROM applicants WHERE id = ${id}`)[0].stage;

  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  const shots = process.env.E2E_SHOTS || '/tmp/hampton-shots'; mkdirSync(shots, { recursive: true });
  try {
    for (const width of [1280, 390]) {
      // Each width has its own pair: the search in Viewing is moved on during the journey.
      const viewingName = `SAP11 Viewing ${width}`, searchingName = `SAP11 Searching ${width}`;
      const inViewing = add(viewingName, `sap11-viewing-${width}@example.test`, 'viewing');
      const inSearching = add(searchingName, `sap11-searching-${width}@example.test`, 'searching');

      const ctx = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/Jersey', reducedMotion: 'reduce' });
      await ctx.addCookies([{ name: COOKIE, value: await signSession('admin@example.test', vars.SESSION_SECRET),
        domain: new URL(BASE).hostname, path: '/', httpOnly: true, secure: true, sameSite: 'Strict' }]);
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
      page.setDefaultTimeout(20000);
      const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
      const shot = name => page.screenshot({ path: join(shots, `sap11-${name}-${width}.png`), fullPage: true }).catch(() => {});
      const options = select => select.locator('option').allTextContents();
      const open = async (id, name, tab = '') => {
        await page.goto(new URL(`admin/#/applicants/${id}${tab}`, BASE).href);
        await page.getByRole('heading', { name, exact: true }).waitFor();
      };

      // The list: the Stage filter does not offer Viewing; the search that has it still shows it by name.
      await page.goto(new URL('admin/#/applicants', BASE).href);
      const row = name => page.locator('table.applicants tbody tr', { hasText: name });
      await row(viewingName).waitFor();
      const filter = page.locator('.filters').getByLabel('Stage');
      assert.deepEqual(await options(filter), ['All', ...OFFERED]);
      assert.equal(await row(viewingName).locator('td.stage .badge').innerText(), 'Viewing');
      assert.ok(await fits(), 'the list fits');
      await shot('list');
      // The filter still narrows the list by the stages it offers.
      await filter.selectOption('searching');
      await row(viewingName).waitFor({ state: 'detached' });
      await row(searchingName).waitFor();

      // The search already in Viewing: its selector shows Viewing, its own value, among the offered stages.
      await open(inViewing, viewingName);
      const stage = page.getByLabel('Stage'), apply = page.getByRole('button', { name: 'Apply stage', exact: true });
      assert.equal(await stage.inputValue(), 'viewing');
      assert.deepEqual(await options(stage), WITH_VIEWING);
      assert.ok(await apply.isDisabled(), 'nothing to apply while it stays in Viewing');
      assert.ok(await fits(), 'the record fits');
      await shot('in-viewing');

      // Any other search is not offered it, and the server refuses the move too (a tab left open from before the change).
      await open(inSearching, searchingName);
      assert.equal(await stage.inputValue(), 'searching');
      assert.deepEqual(await options(stage), OFFERED);
      const refused = await page.evaluate(async id => {
        const path = `/api/admin/applicants/${id}`, { applicant } = await (await fetch(path)).json();
        const r = await fetch(path, { method: 'PUT', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ updated_at: applicant.updated_at, stage: 'viewing' }) });
        return [r.status, (await r.json()).fields];
      }, inSearching);
      assert.deepEqual(refused, [400, { stage: 'Viewing is no longer a stage: viewings happen while Searching. Choose another stage.' }]);
      assert.equal(stageOf(inSearching), 'searching');
      await shot('not-offered');

      // Moved on, the search loses the Viewing option; its history still names the stage it left.
      await open(inViewing, viewingName);
      await stage.selectOption('offer');
      assert.deepEqual(await options(stage), WITH_VIEWING, 'offered until the move is applied');
      await apply.click();
      await page.getByRole('status').filter({ hasText: 'Stage changed to Offer / Application.' }).waitFor();
      assert.equal(await stage.inputValue(), 'offer');
      assert.deepEqual(await options(stage), OFFERED);
      assert.equal(stageOf(inViewing), 'offer');
      await open(inViewing, viewingName, '/timeline');
      const change = page.locator('ol.timeline li', { hasText: 'Stage changed' }).locator('dl.changes');
      await change.waitFor();
      assert.match(await change.textContent(), /Stage\s*from\s*Viewing\s*→\s*to\s*Offer \/ Application/);
      assert.ok(await fits(), 'the timeline fits');

      // Insights: the stage progression has no Viewing step, and no step counts more than the one before it.
      await page.goto(new URL('admin/#/insights', BASE).href);
      const funnel = page.locator('section[aria-labelledby="h-funnel"]');
      await funnel.locator('ol > li').first().waitFor();
      assert.deepEqual(await funnel.locator('ol > li > span:first-child').allInnerTexts(), ['Registered', 'Offer', 'Agreed', 'Completed']);
      assert.deepEqual(await funnel.locator('ul > li > span:first-child').allInnerTexts(), ['Lost']);
      const counts = (await funnel.locator('ol > li > .num').allInnerTexts()).map(Number);
      const served = (await page.evaluate(() => fetch('/api/admin/insights?days=30').then(r => r.json()))).funnel;
      assert.deepEqual(Object.keys(served), ['registered', 'offer', 'agreed', 'completed', 'lost']);
      assert.deepEqual(counts, [served.registered, served.offer, served.agreed, served.completed]);
      assert.ok(counts[0] >= 2 && counts[1] >= 1, `this width's two searches are registered and the one moved on reached Offer: ${counts}`);
      assert.ok(counts.every((n, i) => !i || n <= counts[i - 1]), `no step counts more than the one before: ${counts}`);
      await funnel.getByText('Viewing is no longer a stage: viewings are counted above', { exact: false }).waitFor();
      assert.ok(await fits(), 'Insights fits');
      await funnel.scrollIntoViewIfNeeded();
      await shot('insights');

      assert.deepEqual(errors, []);
      await ctx.close();
    }
    console.log('SAP-11 stages without Viewing e2e passed at 1280 and 390 px.');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
