// Isolated local fixtures only: E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/bus26-channels.e2e.cjs npm run test:e2e:isolated
// BUS-26: Channels in the menu where Advertisers was. Made-up agencies in every reading state, through the real routes
// and D1: read in full, covered by its main channel, read and then failing, without a reader, uploaded by hand, waiting
// for an upload or for review, and paused. The advertisers directory stays reachable from each agency and by its address.
const assert = require('node:assert/strict');
const { readFileSync, mkdirSync } = require('node:fs');
const { join, dirname } = require('node:path');
const { parseEnv } = require('node:util');
const { createHash, randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PW || 'playwright-core');
(async () => {
  assert.equal(process.env.HAMPTON_E2E_ISOLATED, '1'); assert.equal(process.env.E2E_PRODUCTION_READONLY, '0');
  const vars = parseEnv(readFileSync(process.env.E2E_VARS, 'utf8')), { signSession, COOKIE } = await import('../server/auth.js');
  const base = process.env.BASE.replace('127.0.0.1', 'localhost'), origin = new URL(base).origin;
  const shots = process.env.E2E_SHOTS; if (shots) mkdirSync(shots, { recursive: true });
  const wrangler = join(dirname(require.resolve('wrangler')), '..', 'bin', 'wrangler.js');
  const d1 = sql => JSON.parse(execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'hampton', '--local', '--persist-to', process.env.E2E_PERSIST,
    '--json', '--command', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })).at(-1).results;
  // The isolated launcher starts the browser named in HAMPTON_E2E_BROWSER (WebKit too) behind this one name.
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    const ctx = await browser.newContext();
    await ctx.addCookies([{ name: COOKIE, value: await signSession('admin@example.test', vars.SESSION_SECRET), domain: new URL(base).hostname,
      path: '/', httpOnly: true, secure: true, sameSite: 'Strict' }]);
    const post = async (path, data, expected) => { const r = await ctx.request.post(`${base}api/admin/${path}`, { headers: { origin }, data });
      assert.equal(r.status(), expected, `${path}: ${await r.text()}`); return r.json(); };

    // The directory as staff load and review it. LONG: a name and a channel id that must wrap on a phone.
    const LONG = 'src-the-long-named-agency-of-the-north-coast-and-its-many-offices', LONG_CHANNEL = 'review-0123456789abcdef0123456789abcdef';
    const CHANNELS = [['src-norvandry-estates', 'site'], ['src-norvandry-estates', 'to-let'], ['src-quorvale-homes', 'site'],
      ['src-halvorn-row-lettings', 'site'], ['src-halvorn-row-lettings', 'lettings'], ['src-stelvanny-agency', 'web'], ['src-oxterby-homes', 'web'], ['src-tivvenmoor-rooms', 'web'],
      ['src-mirrowby-estates', 'web'], [LONG, LONG_CHANNEL]];
    const manifest = JSON.stringify({ schema_version: 1, status: 'candidate_not_authorized', revision: 'bus26-e2e',
      channels: CHANNELS.map(([source_ref, channel_id]) => ({ source_ref, channel_id, source_kind: 'external', source_class: 'unclassified',
        access_status: 'pending', coverage_claim: 'unknown', channel_url_known: true, review_state: 'terms_and_method_review', handoff_row: 2 })) }) + '\n';
    await post('market/manifests', { manifest, sha256: createHash('sha256').update(manifest).digest('hex') }, 201);
    const host = source => `${source.replace(/^src-/, '')}.example.test`;
    const review = (source_ref, channel_id, status, method, path) => post('market/sources/review', { source_ref, channel_id, version: 1,
      operation_id: randomUUID(), source_class: 'general', status, method, allowed_hosts: path ? [host(source_ref)] : [],
      allowed_paths: path ? [path] : [], allowed_redirect_hosts: [], min_interval_s: 60, evidence_ref: 'fixture-evidence',
      retention_ref: 'fixture-retention', review_due_at: '2999-01-01T00:00:00.000Z' }, 200);
    await review('src-norvandry-estates', 'site', 'allowed', 'http', '/');
    await review('src-norvandry-estates', 'to-let', 'allowed', 'http', '/to-let');
    await review('src-quorvale-homes', 'site', 'allowed', 'http', '/');
    await review('src-halvorn-row-lettings', 'site', 'allowed', 'http', '/');
    await review('src-halvorn-row-lettings', 'lettings', 'allowed', 'http', '/lettings');
    await review('src-stelvanny-agency', 'web', 'manual_only', 'manual', '/homes');
    await review('src-oxterby-homes', 'web', 'manual_only', 'manual', null);
    await review('src-mirrowby-estates', 'web', 'paused', null, null);

    // One batch. Two listings typed in by hand through the panel's route; what the sweep would leave is written as it
    // leaves it: full reads with their adverts and each attempt's result. No reader, network or real source.
    const run = (await post('market/runs', { kind: 'initial', manifest_revision: 'bus26-e2e', operation_id: randomUUID() }, 201)).run;
    const ago = days => new Date(Date.now() - days * 86400000).toISOString(), seen = new Date(Date.now() - 5000).toISOString();
    const EARLIER = ago(5), READ = ago(2), FAILED = ago(1), sha = 'a'.repeat(64);
    await post('market/manual-pages', { schema_version: 1, run_id: run.id, source_ref: 'src-stelvanny-agency', channel_id: 'web', policy_version: 2,
      page_key: 'batch-1', observed_at: seen, records: ['ad-1', 'ad-2'].map(key => ({ external_key: key, source_at: seen,
        listing_url: `https://${host('src-stelvanny-agency')}/homes/${key}`, observation: { country_code: 'JE',
          territory_evidence: 'Address on the listing: Made-up Court, St Helier, Jersey', operation: 'rent', observed_at: seen,
          title: `Made-up flat ${key}`, parish: 'St Helier', bedrooms: 2, bathrooms: 1,
          financial_terms: [{ kind: 'rent', amount_minor: 150000, currency: 'GBP', period: 'month', raw_text: '£1,500 pcm' }] } })) }, 201);
    const fullRead = (source, channel, at, adverts) => `${adverts ? `INSERT INTO market_pages(id,run_id,source_ref,channel_id,page_key,
        content_sha256,exhausted,observed_at,committed_at,committed_by,lease_token,lease_generation,policy_version)
        VALUES ('page-${source}','${run.id}','${source}','${channel}','p1','${sha}',1,'${at}','${at}','system','fixture-lease',1,2);
      INSERT INTO market_observations(id,page_id,source_ref,channel_id,external_key,raw_json,normalized_json,normalized_sha256,source_at,origin_sha256)
        VALUES ${Array.from({ length: adverts }, (_, i) => `('obs-${source}-${i}','page-${source}','${source}','${channel}','ad-${i}','{}','{}','${sha}','${at}','${sha}')`).join(',')};` : ''}
      UPDATE market_source_runs SET status='complete',last_capture_at='${at}',last_full_pass_at='${at}'
        WHERE run_id='${run.id}' AND source_ref='${source}' AND channel_id='${channel}';`;
    const attempt = (source, channel, at, outcome) => `('${randomUUID()}','${run.id}','${source}','${channel}','${at}','${outcome}')`;
    d1(`${fullRead('src-norvandry-estates', 'site', READ, 3)} ${fullRead('src-norvandry-estates', 'to-let', READ, 0)}
      ${fullRead('src-quorvale-homes', 'site', EARLIER, 2)}
      INSERT INTO market_sweep_attempts(id,run_id,source_ref,channel_id,attempted_at,outcome) VALUES
        ${[attempt('src-norvandry-estates', 'site', READ, 'complete'), attempt('src-norvandry-estates', 'to-let', READ, 'complete'),
          attempt('src-quorvale-homes', 'site', EARLIER, 'complete'), attempt('src-quorvale-homes', 'site', FAILED, 'unavailable'),
          attempt('src-halvorn-row-lettings', 'site', FAILED, 'no_reader')].join(',')};`);
    // The agency's record in the advertisers directory, which enquiries and photo permissions use.
    const advertiser = (await post('advertisers', { name: 'Norvandry Estates', kind: 'agency', channels: [], source_ids: [], listing_ids: [],
      contacts: [{ name: 'Made-up front desk', email: 'office@norvandry-estates.example.test', phones: [{ label: 'Office', number: '00000 000000' }] }],
      commission: '', photo_permission: 'Made-up permission note' }, 201)).advertiser;

    const errors = [];
    for (const width of [1280, 390]) {
      console.log('BUS26 width', width);
      const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000);
      await page.setViewportSize({ width, height: 900 });
      const fits = async where => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
        `no sideways scroll: ${where} at ${width}`);
      const when = iso => page.evaluate(at => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }), iso);

      // The menu: Channels where Advertisers was.
      await page.goto(base + 'admin/#/');
      // 11-dic-2026: Channels sits in the Properties menu, after Listings (Luis's regrouping of the sections).
      const nav = page.getByRole('navigation', { name: 'Sections' }), entry = nav.getByRole('link', { name: 'Channels', exact: true });
      await nav.getByRole('button', { name: 'Properties' }).click();
      await entry.waitFor();
      assert.equal(await nav.locator('a[href="#/advertisers"]').count(), 0, 'Advertisers left the menu');
      assert.deepEqual(await nav.locator('#properties-menu a').evaluateAll(links => links.map(a => a.firstChild.textContent)),
        ['Listings', 'Channels'], 'Channels is in Properties, after Listings');
      await entry.click();
      await page.getByRole('heading', { name: 'Channels', exact: true, level: 1 }).waitFor();
      assert.equal(await nav.locator('a[href="#/channels"]').getAttribute('aria-current'), 'page'); // in the closed menu
      assert.equal(await nav.getByRole('button', { name: 'Properties' }).getAttribute('aria-current'), 'true', 'Properties is marked on Channels');

      // Every agency with its channels: the last full read, what it gave and, when not read, why.
      const table = page.locator('table.channels'), agency = name => table.locator('tbody').filter({ hasText: name });
      await table.waitFor();
      assert.equal(await page.locator('.channels-summary').innerText(), '8 agencies with 10 channels: 2 read in full.');
      const lines = async name => (await agency(name).innerText()).split(/[\n\t]+/).map(s => s.trim()).filter(Boolean).join(' | ');
      const readOn = await when(READ), earlier = await when(EARLIER), failedOn = await when(FAILED);
      assert.equal(await lines('Norvandry Estates'), `Norvandry Estates | Contacts and permissions | norvandry-estates.example.test | Fully read, 3 listings | ${readOn}`
        + ` | norvandry-estates.example.test/to-let | Covered by the agency's main channel | —`);
      assert.equal(await lines('Quorvale Homes'), `Quorvale Homes | Add contacts | quorvale-homes.example.test | Fully read, 2 listings`
        + ` | Last attempt on ${failedOn} failed: the site did not answer. | ${earlier}`);
      // A sub-page of a site not read yet is not read either.
      assert.equal(await lines('Halvorn Row Lettings'), `Halvorn Row Lettings | Add contacts | halvorn-row-lettings.example.test/lettings`
        + ` | Waiting for its reader, not read | Never | halvorn-row-lettings.example.test | Waiting for its reader, not read | Never`);
      assert.equal(await lines('Stelvanny Agency'), `Stelvanny Agency | Add contacts | stelvanny-agency.example.test/homes | 2 listings recorded, not a full pass | Never`);
      assert.equal(await lines('Oxterby Homes'), `Oxterby Homes | Add contacts | Channel web | Waiting for a manual upload, not read | Never`);
      assert.equal(await lines('Tivvenmoor Rooms'), `Tivvenmoor Rooms | Add contacts | Channel web | Waiting for access review, not read | Never`);
      assert.equal(await lines('Mirrowby Estates'), `Mirrowby Estates | Add contacts | Channel web | Paused, not read | Never`);
      assert.equal(await lines('The Long Named Agency'), `The Long Named Agency Of The North Coast And Its Many Offices | Add contacts | Channel ${LONG_CHANNEL}`
        + ` | Waiting for access review, not read | Never`);
      // The agencies read last come first, then by name. A channel never read is never shown as empty.
      assert.deepEqual(await table.locator('tbody th').evaluateAll(cells => cells.map(th => th.firstChild.textContent)), ['Norvandry Estates',
        'Quorvale Homes', 'Halvorn Row Lettings', 'Mirrowby Estates', 'Oxterby Homes', 'Stelvanny Agency',
        'The Long Named Agency Of The North Coast And Its Many Offices', 'Tivvenmoor Rooms']);
      assert.doesNotMatch(await table.innerText(), /\b0 listings?\b/);
      // On a phone the table is cards, each date with its label: nothing runs off the side, the long name and id included.
      // (WebKit gives the label and its colon as two strings.)
      assert.equal(await agency('Tivvenmoor Rooms').locator('td[data-label]').evaluate(td => getComputedStyle(td, '::before').content.replace('" "', '')),
        width === 390 ? '"Last full read: "' : 'none');
      await fits('channels');
      assert.ok(await table.evaluate(t => [t, ...t.querySelectorAll('th,td')].every(cell => cell.getBoundingClientRect().right <= innerWidth + 1
        && cell.scrollWidth <= cell.clientWidth + 1)), `the table fits the page at ${width}`);
      if (shots) await page.screenshot({ path: join(shots, `bus26-channels-${width}.png`), fullPage: true });

      // The filter: by reading state and by text, and back when nothing matches.
      const live = page.locator('.channels-page [aria-live=polite]'), search = page.getByLabel('Search'), state = page.getByLabel('Reading');
      assert.equal(await live.innerText(), '10 channels of 8 agencies');
      assert.deepEqual(await state.locator('option').allTextContents(), ['All channels', 'Fully read (2)', 'Last attempt failed (1)',
        'Covered by the main channel (1)', 'Listings recorded, not a full pass (1)', 'Waiting for its reader (2)',
        'Waiting for a manual upload (1)', 'Waiting for access review (2)', 'Not permitted or paused (1)']);
      await state.selectOption({ label: 'Last attempt failed (1)' });
      await assert.doesNotReject(page.waitForFunction(() => document.querySelectorAll('table.channels tbody').length === 1));
      assert.equal(await agency('Quorvale Homes').count(), 1);
      await state.selectOption({ label: 'Waiting for access review (2)' });
      await assert.doesNotReject(page.waitForFunction(() => document.querySelectorAll('table.channels tbody').length === 2));
      assert.equal(await live.innerText(), '2 channels of 2 agencies');
      await search.fill('TIVV');
      await assert.doesNotReject(page.waitForFunction(() => document.querySelectorAll('table.channels tbody').length === 1));
      assert.equal(await agency('Tivvenmoor Rooms').count(), 1);
      await state.selectOption({ label: 'Fully read (2)' });
      await page.getByText('No channels match these filters.').waitFor();
      await fits('no match');
      await page.getByRole('button', { name: 'Clear filters' }).click();
      await assert.doesNotReject(page.waitForFunction(() => document.querySelectorAll('table.channels tbody').length === 8));
      assert.equal(await search.inputValue(), '');
      await search.fill('norvandry-estates.example.test/to-let');
      await assert.doesNotReject(page.waitForFunction(() => document.querySelectorAll('table.channels tbody').length === 1));
      assert.equal(await agency('Norvandry Estates').locator('tr').count(), 2, "a match keeps the agency's channels together");

      // An agency's contacts and permissions open from its row, in the advertisers directory that enquiries use.
      assert.equal(await agency('Norvandry Estates').getByRole('link').getAttribute('aria-label'), 'Contacts and permissions of Norvandry Estates');
      await agency('Norvandry Estates').getByRole('link').click();
      await page.waitForURL(`**/#/advertisers/${advertiser.id}`);
      await page.getByRole('heading', { name: 'Advertiser details' }).waitFor();
      assert.equal(await page.getByLabel('Photo permission notes').inputValue(), 'Made-up permission note');
      assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), 'office@norvandry-estates.example.test');
      assert.equal(await page.getByLabel('Number', { exact: true }).inputValue(), '00000 000000');
      assert.equal(await nav.locator('a[href="#/channels"]').getAttribute('aria-current'), 'page', 'the directory is part of Channels in the menu');
      await fits('advertiser record');
      if (shots) await page.screenshot({ path: join(shots, `bus26-advertiser-${width}.png`), fullPage: true });
      // An agency not in the directory yet, and the whole directory, lead to it too; its old address still works.
      await nav.getByRole('button', { name: 'Properties' }).click();
      await entry.click();
      await table.waitFor();
      assert.equal(await agency('Tivvenmoor Rooms').getByRole('link', { name: 'Add contacts' }).getAttribute('href'), '#/advertisers');
      await page.getByRole('link', { name: 'Advertisers directory', exact: true }).click();
      await page.waitForURL('**/#/advertisers');
      await page.getByRole('heading', { name: 'Advertisers', exact: true, level: 1 }).waitFor();
      await page.getByRole('button', { name: 'Add advertiser' }).waitFor();
      // The rows arrive after the page's heading: wait for them before counting.
      await page.getByRole('row').filter({ hasText: 'Norvandry Estates' }).getByRole('button', { name: 'Open' }).waitFor();
      assert.equal(await page.getByRole('row').filter({ hasText: 'Norvandry Estates' }).getByRole('button', { name: 'Open' }).count(), 1);
      assert.equal(await page.getByRole('heading', { name: 'Advertiser details' }).count(), 0, 'no record opens by itself without one in the address');
      await page.close();
      const direct = await ctx.newPage(); direct.on('pageerror', e => errors.push(e.message));
      await direct.setViewportSize({ width, height: 900 });
      await direct.goto(base + 'admin/#/advertisers');
      await direct.getByRole('heading', { name: 'Advertisers', exact: true, level: 1 }).waitFor();
      await direct.getByRole('row').filter({ hasText: 'Norvandry Estates' }).getByRole('button', { name: 'Open' }).click();
      await direct.getByRole('heading', { name: 'Advertiser details' }).waitFor();
      await direct.close();
    }
    // Reading the page changed nothing.
    assert.deepEqual(d1('SELECT COUNT(*) AS n FROM market_sweep_attempts'), [{ n: 5 }]);
    assert.deepEqual(d1('SELECT COUNT(*) AS n FROM advertisers'), [{ n: 1 }]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
  console.log('BUS-26 channels: menu entry, every reading state in words, never empty for a channel not read, filter, advertiser record from its row and by its address, no sideways scroll, 1280/390 PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });
