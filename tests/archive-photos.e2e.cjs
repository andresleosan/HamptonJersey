// Run via test:e2e:isolated with the seeded, offline test site and synthetic media only.
const assert = require('node:assert/strict');
const { readFileSync, mkdirSync } = require('node:fs');
const { parseEnv } = require('node:util');
const { chromium } = require(process.env.PW);
const { BASE, E2E_VARS, E2E_SHOTS } = process.env;
(async () => {
  assert.equal(process.env.E2E_PRODUCTION_READONLY, '0');
  const { signSession, COOKIE } = await import('../server/auth.js');
  const browser = await chromium.launch();
  try {
    for (const width of [1280, 390]) {
      const ctx = await browser.newContext({ viewport:{ width, height:900 }, reducedMotion:'reduce' });
      const vars = parseEnv(readFileSync(E2E_VARS, 'utf8'));
      await ctx.addCookies([{ name:COOKIE, value:await signSession('admin@example.test', vars.SESSION_SECRET),
        domain:new URL(BASE).hostname, path:'/', secure:true, httpOnly:true, sameSite:'Strict' }]);
      const page = await ctx.newPage(), errors = [], reads = [], external = [];
      page.setDefaultTimeout(10000);
      page.on('pageerror', e => errors.push(e.message));
      const image = readFileSync('tests/fixtures/media-upload/lossy.webp');
      const listing = { id:'HE-R003', title:'Offline gallery', published:0, archived_at:new Date().toISOString(),
        operation:'sale', availability:'for_sale', use:'residential', country:'Jersey', cover_id:'Broken' };
      const base = { kind:'photo', origin:'external', public:0, listing_id:listing.id, content_type:'image/webp' };
      const media = [
        { ...base, id:'Link', r2_key:'   ', source_url:'https://agency.example.test/reference' },
        { ...base, id:'Broken', r2_key:'gone.webp' },
        { ...base, id:'One', r2_key:'one.webp', thumb_key:'one-thumb.webp' },
        { ...base, id:'Two', r2_key:'two.webp', thumb_key:'two-thumb.webp' },
      ];
      await ctx.route('https://agency.example.test/**', route => { external.push(route.request().url()); return route.abort(); });
      await ctx.route('**/api/admin/listings', route => route.fulfill({ json: { listings: [listing,
        { ...listing, id:'HE-R004', title:'Links only', cover_id:null }] }}));
      await ctx.route('**/api/admin/listings/HE-R003/photo-ids', route =>
        route.fulfill({ json: { ids:['Broken','One','Two'] }}));
      await ctx.route('**/api/admin/listings/HE-R003', async route => {
        const response = await route.fetch(), data = await response.json();
        data.listing = { ...data.listing, ...listing, cover_media_id:'Link' };
        await route.fulfill({ json:{ ...data, media }});
      });
      await ctx.route('**/api/admin/media/*/content*', route => {
        const { pathname, search } = new URL(route.request().url()), id = pathname.split('/').at(-2);
        reads.push(id + search);
        if (id === 'Broken') return route.fulfill({ status:404, body:'' });
        return route.fulfill({ contentType:'image/webp', body:id === 'One' && search === '?thumb' ? Buffer.from('invalid') : image });
      });
      const decoded = async loc => {
        await loc.scrollIntoViewIfNeeded();
        await loc.evaluate(async el => { await el.decode(); if (!el.naturalWidth || !el.naturalHeight) throw Error('empty image'); });
      };
      await page.goto(BASE + 'admin/#/listings');
      await page.getByRole('button',{ name:/^Archived/ }).click();
      const row = page.locator('tbody tr').filter({hasText:'Offline gallery'});
      await decoded(row.locator('img[src$="/One/content"]'));
      assert.equal(await page.locator('tbody tr').filter({ hasText:'Links only' }).locator('img').count(), 0);
      await row.getByRole('link').first().click();
      await decoded(page.locator('.editor .side img[src$="/One/content"]'));
      // The desktop action bar is fixed. Scroll to the middle as a user would before clicking.
      const nav = page.getByRole('button', {name:'Photos', exact:true});
      await nav.evaluate(el => el.scrollIntoView({ block:'center', inline:'center' }));
      await nav.click();
      const gallery = page.locator('#s-photos .media-grid');
      await gallery.locator('li').first().waitFor();
      assert.equal(await gallery.locator('li').count(), 3);
      await decoded(gallery.locator('img[src$="/One/content"]'));
      await decoded(gallery.locator('img[src$="/Two/content?thumb"]'));
      await gallery.getByRole('img', {name:'Photo unavailable'}).waitFor();
      const link = gallery.getByRole('link', { name:'Open photo 2 in a new tab' });
      await link.evaluate(el => el.scrollIntoView({ block:'center' }));
      const [popup] = await Promise.all([ctx.waitForEvent('page'), link.click()]);
      await decoded(popup.locator('img'));
      assert.equal(new URL(popup.url()).search, '?web');
      await popup.close();
      assert.ok(reads.includes('One?web') && !reads.some(s => s.startsWith('Link')));
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      if (E2E_SHOTS) {
        mkdirSync(E2E_SHOTS, { recursive:true });
        await page.screenshot({ path: E2E_SHOTS + '/archive-' + width + '.png' });
      }
      console.log('Archived cover, missing object, corrupt thumbnail, gallery, private preview, links only OK', width);
      await ctx.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
