// Public design regressions, isolated API fixtures; run with PW/CHROME/BASE as in e2e.cjs.
const { chromium, webkit } = require(process.env.PW || 'playwright-core');
const assert = require("./loose-assert.cjs");
const fs = require('node:fs');
const BASE = process.env.BASE || 'http://localhost:8788/';
const SHOTS = process.argv[2];
const cases = (process.env.DESIGN_CASES || 'home,navigation,catalog,detail,aux').split(',');
const photos = Array.from({length: 17}, (_, i) => ({src: `/media/DESIGN${i}`, thumb: `/media/DESIGN${i}?thumb`, alt: `Room ${i + 1}`, ...(i === 5 ? {width: 4000, height: 3000} : {})})); // the sixth has more to see when enlarged
const listing = (i = 0) => ({id: `HE-R${String(i + 1).padStart(3, '0')}`, title: i ? `Jersey home ${i + 1}` : '2 bedroom flat - Bottom of Wellington Road',
  region: 'jersey', place: 'St Saviour', parish: 'St Saviour', operation: 'sale', use: 'residential', status: 'For Sale', beds: 2, baths: 1,
  type: 'Two-bedroom flat', salePrice: 779000, currency: 'GBP', image: photos[0].src, thumb: photos[0].thumb,
  photos, summary: ['Parking and garden'], description: ['A quiet home in St Saviour.'], specs: [{group: 'Accommodation', label: 'Heating', value: 'Electric'}],
  floorplans: [], featured: i + 1});
const fixture = Array.from({length: 5}, (_, i) => listing(i));
const image = fs.readFileSync('tests/fixtures/photo.jpg');
async function open(browser, width, data = fixture, path = '') {
  const ctx = await browser.newContext({viewport: {width, height: 844}, reducedMotion: 'reduce', ...(width === 390 ? {isMobile: true, hasTouch: true} : {})});
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|turnstile|challenges/i.test(m.text())) page.errors.push(m.text()); });
  await page.route('**/api/listings', r => r.fulfill({json: data}));
  await page.route('**/media/DESIGN*', r => /DESIGN1(?:\?|$)/.test(r.request().url())
    ? r.fulfill({body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#876"/></svg>', contentType: 'image/svg+xml'})
    : r.fulfill({body: image, contentType: 'image/jpeg'}));
  await page.route(/matterport\.com|challenges\.cloudflare\.com/, r => r.abort());
  await page.goto(BASE + path);
  if (!['register', 'privacy'].includes(path)) // pages of their own, without the website's app
    await page.waitForSelector('#app[data-ready]', {state: 'attached'}); // the server's page gives way to these fixtures
  await page.waitForSelector('#app > *');
  return {ctx, page};
}
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
async function shot(page, name, width) {
  if (SHOTS) { fs.mkdirSync(SHOTS, {recursive: true}); await page.screenshot({path: `${SHOTS}/${name}-${width}.png`, fullPage: true}); }
}
(async () => {
  const engine = process.env.DESIGN_BROWSER === 'webkit' ? webkit : chromium;
  const browser = await engine.launch(process.env.DESIGN_BROWSER === 'webkit' ? {} : {executablePath: process.env.CHROME});
  try {
    for (const width of (process.env.DESIGN_WIDTHS || '1280,390').split(',').map(Number)) {
      if (cases.includes('home')) {
        const box = (page, selector) => page.$eval(selector, el => { const r = el.getBoundingClientRect(); return {top: r.top, bottom: r.bottom, left: r.left, width: r.width, height: r.height}; });
        const {ctx, page} = await open(browser, width, [...fixture, {...listing(5), region: 'international', parish: null, place: 'La Haye, Manche, Normandy'}]);
        await page.waitForFunction(() => document.querySelectorAll('.parishes li li').length === 6);
        const photo = await box(page, '.hero .ph'), name = await box(page, '.hero-home');
        assert.ok(photo.width >= width * (width === 390 ? 1 : .66) - 16 && photo.bottom < 844 && name.top < 844, `the first screen shows the home and its name: ${JSON.stringify([photo, name])}`);
        assert.equal(await page.$eval('.hero', el => [...el.querySelectorAll('.btn')].length), 1, 'one solid button');
        assert.deepEqual(await page.locator('.parishes h3').allTextContents(), ['St Saviour', 'Normandy', 'And yours?Free valuation']);
        // The parish of the line being read stays lit on the island; pressing the photo opens the home.
        assert.equal(await page.locator('.index .lit a').count(), 1);
        const lit = () => page.$eval('.index .p-st-saviour', el => getComputedStyle(el).fill);
        const here = await lit(); await page.focus('.parishes a[data-p="st-saviour"]'); assert.equal(await lit(), here);
        if (width === 1280) { // words, a small photo and a large one: the feet of the two photos are level
          for (const row of [1, 2]) { const [x, y] = await page.$$eval('.latest-row', (rows, row) => ['.small', '.large'].map(s => rows[row - 1].querySelector(`${s} .ph`).getBoundingClientRect())
            .map(r => ({bottom: r.bottom, width: r.width})), row); assert.ok(Math.abs(x.bottom - y.bottom) < 1 && Math.abs(x.width / y.width - .5) < .02, `row ${row}: ${JSON.stringify([x, y])}`); }
        } else assert.deepEqual(await page.$$eval('.latest .ph', all => all.map(el => Math.round(el.getBoundingClientRect().width / innerWidth * 10))), [10, 4, 10, 4], 'one from side to side, the next with its words beside it');
        assert.ok(await noOverflow(page)); await shot(page, 'home', width);
        await page.click('.hero .ph'); await page.waitForURL('**/p/HE-R001');
        assert.deepEqual(page.errors, []); await ctx.close();
        const tall = {...photos[1], width: 600, height: 900};
        for (const [name, data] of [['one', [listing()]], ['broken', [{...listing(), image: '/media/BROKEN'}, {...listing(1), image: '/media/BROKEN'}, listing(2), listing(3)]], ['upright', [{...listing(), image: tall.src, photos: [tall]}]],
          ['long', [{...listing(), title: 'Exceptional Four Bedroom Detached Family Home with Sea Views, La Route de la Haule', parish: 'St Lawrence', salePrice: null, beds: null}]],
          ['abroad', [{...listing(), region: 'international', parish: null, place: 'Nantes, Loire-Atlantique'}]], ['empty', []], ['no-photo', [{...listing(), image: null}]]]) {
          const {ctx, page} = await open(browser, width, data);
          if (data.length && data[0].image) {
            await page.waitForFunction(n => document.querySelectorAll('.parishes li li').length === n, data.length);
            const photo = await box(page, '.hero .ph'); assert.ok(photo.height >= 240 && photo.height <= 600, `${name}: ${photo.height}`);
            if (name === 'broken') { await page.waitForSelector('.hero .ph.noimg');
              if (width === 1280) assert.ok(await page.$eval('.latest-row', row => { const [x, y] = [...row.querySelectorAll('.ph')].map(el => el.getBoundingClientRect().bottom); return Math.abs(x - y) < 1; }), 'a photo that fails keeps its place'); }
            assert.ok(await page.$eval('.hero .parish', el => el.scrollWidth <= innerWidth && el.getBoundingClientRect().right <= innerWidth), `${name}: the name fits`);
          } else { await page.waitForSelector('#app [role=alert]'); assert.equal(await page.locator('.hero').count(), 0); }
          assert.ok(await noOverflow(page), name); assert.deepEqual(page.errors, []); await shot(page, `home-${name}`, width); await ctx.close();
        }
      }
      if (cases.includes('navigation')) {
        const {ctx, page} = await open(browser, width);
        await page.waitForSelector('.hero');
        let release, requested;
        const gate = new Promise(done => { release = done; }), hit = new Promise(done => { requested = done; });
        await page.route('**/owner.js', async route => { requested(); await gate; await route.continue(); });
        const loaded = page.waitForResponse('**/owner.js');
        try {
          await page.evaluate(() => { location.hash = '#/owners'; }); await hit;
          await page.click('header .logo');
          await page.waitForFunction(() => !location.hash);
        } finally { release(); await loaded; }
        await page.waitForTimeout(200);
        assert.ok(await page.locator('.hero').isVisible(), 'the home page survives a cancelled side page');
        assert.deepEqual(page.errors, []); await ctx.close();
      }
      if (cases.includes('catalog')) {
        const {ctx, page} = await open(browser, width, [listing(), {...listing(1), operation:'business', use:'commercial'}, {...listing(2), region:'international'}, {...listing(3), region:'international', operation:'rent'}], 'properties');
        await page.waitForSelector('.op-buttons a');
        assert.deepEqual(await page.locator('.op-buttons a').allTextContents(), ['Homes for sale1','Homes to rent0','Businesses for sale1','Outside Jersey2']);
        // The first home shows on the first screen, under its parish; on a wide one the sea with the filters and the island stays.
        assert.equal(await page.locator('.group h2').first().textContent(), 'St Saviour');
        assert.ok((await page.locator('#grid .card .ph').first().boundingBox()).y < 844 - 200, 'the first home is on the first screen');
        assert.deepEqual([await page.locator('.guide').isVisible(), await page.locator('.strip').isVisible()], [width === 1280, width === 390]);
        if (width === 390) { // the bar stays on top as the list goes by, says where it is and leads elsewhere, clear of the title
          await page.click('.strip summary'); await page.click('.strip a[href="#outside-jersey"]'); await page.waitForFunction(() => document.querySelector('.strip.elsewhere'));
          const [bar, title] = [await page.locator('.strip').boundingBox(), await page.locator('#outside-jersey h2').boundingBox()]; assert.ok(Math.abs(bar.y) < 1 && title.y >= bar.y + bar.height && title.y < 200, JSON.stringify([bar, title]));
          await page.evaluate(() => scrollTo({top: 0, behavior: 'instant'})); await page.waitForFunction(() => document.querySelector('.strip .p-st-saviour.now') && /Saviour/.test(document.querySelector('.strip .reading').textContent));
        }
        const kinds = () => page.$$eval('.op-buttons a', all => all.map(a => { const b = a.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round); })), before = await kinds();
        await page.evaluate(() => { window.photos = new Set(document.querySelectorAll('#grid img')); });
        await page.click('.op-buttons [data-op=international]');
        await page.waitForFunction(() => document.querySelector('#count').textContent === '2 properties');
        assert.ok(await page.$$eval('#grid img', all => all.every(img => window.photos.has(img))), 'the homes that stay are not drawn again');
        assert.deepEqual(await kinds(), before, 'a choice moves none of the four, under the pointer or the finger');
        assert.ok(new URL(page.url()).searchParams.get('region') === 'international');
        await page.reload(); await page.waitForSelector('#app[data-ready]', {state: 'attached'}); await page.waitForSelector('.op-buttons [data-op=international][aria-current]');
        assert.equal(await page.textContent('#count'), '2 properties');
        await page.click('.op-buttons [data-op=business]');
        assert.equal(await page.textContent('#count'), '1 property');
        assert.equal(await page.locator('.op-buttons [aria-current]').count(), 1, 'one kind at a time');
        assert.equal(new URL(page.url()).searchParams.has('region'), false);
        await page.click('.op-buttons [data-op=international]');
        assert.equal(await page.textContent('#count'), '2 properties');
        await page.click('.op-buttons [data-op=international]');
        assert.equal(await page.textContent('#count'), '4 properties');
        for (const target of await page.locator('.op-buttons a').all()) assert.ok((await target.boundingBox()).height >= 44);
        // Back from a home, the list is where it was.
        const last = page.locator('#grid .card').last(); await last.scrollIntoViewIfNeeded();
        const y = await page.evaluate(() => scrollY); assert.ok(y > 0);
        await last.click(); await page.waitForSelector('.summary h1'); assert.equal(await page.evaluate(() => scrollY), 0);
        await page.goBack(); await page.waitForSelector('#catalog'); await page.waitForTimeout(300);
        assert.ok(Math.abs(await page.evaluate(() => scrollY) - y) < 3, 'back to the home they were looking at');
        assert.ok(await noOverflow(page), `${width}px: catalogue overflow: ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(e).position !== 'absolute').slice(0,8).map(e=>({tag:e.tagName,cls:e.className,right:e.getBoundingClientRect().right}))))}`); assert.deepEqual(page.errors, []); await shot(page, 'properties', width); await ctx.close();
        // Any number of homes closes its rows: alone, wide; the rest in threes after one or two pairs; from thirteen, smaller.
        if (width === 1280) for (const [total, rows] of [[1,[1]],[2,[2]],[3,[3]],[4,[2,2]],[5,[2,3]],[7,[2,2,3]],[8,[2,3,3]],[13,[2,2,3,3,3]]]) {
          const {ctx: c, page: p} = await open(browser, width, Array.from({length: total}, (_, i) => listing(i)), 'properties');
          assert.deepEqual(await p.$$eval('.homes > li', all => Object.values(Object.groupBy(all, li => Math.round(li.getBoundingClientRect().top))).map(row => row.length)), rows, `${total} homes`);
          assert.equal(await p.locator('#grid.many').count(), total > 12 ? 1 : 0); await c.close();
        }
        for (const total of [4,6]) {
          const {ctx: emptyCtx,page: emptyPage}=await open(browser,width,Array.from({length:total},(_,i)=>listing(i)),'properties?region=international');
          await emptyPage.waitForSelector('.op-buttons [data-op=international][aria-current]');
          assert.equal(await emptyPage.textContent('#count'),'0 properties');
          assert.ok(await emptyPage.locator('#grid .empty').isVisible());
          await emptyPage.click('#show-all'); assert.equal(await emptyPage.locator('#grid .card').count(),total);
          assert.ok(await noOverflow(emptyPage)); assert.deepEqual(emptyPage.errors,[]);await emptyCtx.close();
        }
      }
      if (cases.includes('detail')) {
        const {ctx, page} = await open(browser, width, fixture, 'p/HE-R001');
        await page.waitForSelector('.summary h1');
        const asked = new Set(); page.on('request', r => { const m = r.url().match(/DESIGN\d+/); if (m) asked.add(m[0]); });
        const note = text => page.waitForFunction(t => document.querySelector('#stage-note').textContent === t, text);
        const settled = (box, n) => page.waitForFunction(([box, n]) => { const t = document.querySelector(box + ' .stage-track'); return Math.abs(t.scrollLeft / t.clientWidth - n) < .02; }, [box, n]);
        assert.equal(await page.textContent('.summary .place'), 'Two-bedroom flat for sale in St Saviour, Jersey');
        assert.ok(!(await page.locator('.detail dt').allTextContents()).some(t => /Operation|Market/.test(t)), 'fields of the panel are not published as facts');
        if (width === 1280) for (const [w, h] of [[1366, 768], [1440, 900]]) { // the photo leaves room for the whole name on the first screen
          await page.setViewportSize({width: w, height: h});
          const foot = await page.$eval('.opening h1', el => el.getBoundingClientRect().bottom);
          assert.ok(foot <= h + 1, `${w} by ${h}: the name ends at ${foot}`);
        }
        await page.setViewportSize({width, height: 844});
        // A frame for each photo, and in the opening only the photos that have been on screen or are next to it.
        assert.equal(await page.locator('#stage .stage-frame').count(), 17);
        const box = () => page.$eval('#stage', el => { const r = el.getBoundingClientRect(); return [r.width, r.height].map(Math.round); }), first = await box();
        await page.click('.stage-nav.next'); await note('Photo 2 of 17'); await settled('#stage', 1);
        assert.ok(await page.locator('#stage img').count() <= 3, 'the seventeen are not drawn at once');
        await page.waitForFunction(() => document.querySelectorAll('#stage .stage-frame')[1].querySelector('img').naturalWidth > 0);
        assert.equal(await page.$eval('#stage img', el => getComputedStyle(el).objectFit), 'contain', 'photos are not cropped');
        assert.deepEqual(await box(), first, 'an upright photo does not move the page');
        await page.click('.stage-nav.prev'); await note('Photo 1 of 17');
        assert.equal(await page.getAttribute('.stage-nav.prev', 'aria-disabled'), 'true');
        assert.equal(await page.$eval('#stage .stage-track', el => getComputedStyle(el).scrollBehavior), 'auto', 'reduced motion: the photos change without sliding');
        await page.emulateMedia({reducedMotion: 'no-preference'});
        assert.equal(await page.$eval('#stage .stage-track', el => getComputedStyle(el).scrollBehavior), 'smooth');
        await page.emulateMedia({reducedMotion: 'reduce'});
        await page.$eval('#stage .stage-track', t => { t.scrollLeft = t.clientWidth * 2; }); await note('Photo 3 of 17');
        if (width === 390 && browser.browserType().name() === 'chromium') { // the very first gesture on a page just opened is already a swipe
          await page.reload(); await page.waitForSelector('#app[data-ready]', {state: 'attached'});
          const touch = await ctx.newCDPSession(page), send = (type, x) => touch.send('Input.dispatchTouchEvent', {type, touchPoints: x == null ? [] : [{x, y: 250}]});
          await send('touchStart', 340); for (let x = 300; x >= 40; x -= 40) await send('touchMove', x); await send('touchEnd');
          await note('Photo 2 of 17');
        }
        // Among the text: the shape of each photo, twelve at most, and the rest in the viewer.
        assert.equal(await page.locator('.listing figure').count(), 12);
        assert.ok(await page.locator('.listing figure').evaluateAll(els => els.every(el => { const r = el.getBoundingClientRect(); return Math.abs(r.width / r.height - getComputedStyle(el).getPropertyValue('--r')) < .02; })), 'whole photos');
        // The viewer: all of them, or one; keys, a far jump, and back to the photo it was opened from.
        await page.click('.after [data-all]');
        assert.equal(await page.textContent('#lb-count'), '17 photos'); assert.equal(await page.locator('.lb-all img').count(), 17);
        await shot(page, 'viewer-all', width);
        await page.click('.lb-all [data-photo="8"]'); assert.equal(await page.textContent('#lb-count'), '9 of 17'); await settled('.lb-stage', 8);
        assert.ok(await page.locator('.lb-stage img').count() <= 3, 'nor in the viewer');
        assert.equal(await page.$eval('.lb-stage [aria-current=true] img', el => getComputedStyle(el).objectFit), 'contain');
        assert.ok(await page.evaluate(() => document.querySelector('#lightbox').scrollWidth <= innerWidth));
        await shot(page, 'viewer-one', width);
        const close = async () => { await page.evaluate(() => { window.closed = new Promise(done => document.querySelector('#lightbox').addEventListener('close', () => done(true), {once: true})); });
          await page.keyboard.press('Escape'); await page.evaluate(() => window.closed); };
        await close();
        assert.ok(await page.evaluate(() => document.activeElement.matches('.after [data-all]')), 'the focus goes back to what opened it');
        await note('Photo 9 of 17'); await settled('#stage', 8);
        await page.focus('.body [data-photo="5"]'); await page.keyboard.press('Enter');
        assert.equal(await page.textContent('#lb-count'), '6 of 17');
        // Enlarged from the keyboard, the arrows go over the photo; Escape gives the whole photo back before it closes anything.
        await page.locator('[data-lb=zoom]').waitFor(); await page.keyboard.press('Enter'); await page.locator('.lb-stage .zoom').waitFor();
        await page.keyboard.press('ArrowRight'); assert.equal(await page.textContent('#lb-count'), '6 of 17'); assert.equal(await page.textContent('[data-lb=zoom]'), 'Reduce');
        await page.keyboard.press('Escape'); await page.locator('.lb-stage .zoom').waitFor({state: 'detached'}); assert.ok(await page.$eval('#lightbox', el => el.open));
        await page.keyboard.press('ArrowRight'); assert.equal(await page.textContent('#lb-count'), '7 of 17');
        await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); assert.equal(await page.textContent('#lb-count'), '5 of 17');
        await close();
        assert.equal(await page.evaluate(() => document.activeElement.dataset.photo), '5');
        assert.ok(asked.size <= 17);
        // Without and with focus: the ring changes the pixels just inside the edge of the photo.
        const edge = async () => page.evaluate(async src => {
          const photo = new Image(); photo.src = src; await photo.decode();
          const canvas = document.createElement('canvas'); canvas.width = photo.width; canvas.height = photo.height;
          const ctx = canvas.getContext('2d'); ctx.drawImage(photo, 0, 0);
          return [...ctx.getImageData(40, 2, 1, 8).data];
        }, `data:image/png;base64,${(await page.locator('#stage').screenshot()).toString('base64')}`);
        await page.evaluate(() => document.activeElement.blur()); const bare = await edge();
        await page.focus('#stage .stage-track'); const ringed = await edge();
        assert.ok(ringed.some((v, i) => Math.abs(v - bare[i]) > 60), 'keyboard focus is painted above the photo');
        await page.keyboard.press('ArrowLeft'); await note('Photo 4 of 17');
        // The photo of the opening ends where its frame does: in Safari it went on over the name.
        assert.ok(await page.evaluate(() => { const end = s => document.querySelector(s).getBoundingClientRect().bottom; return end('.stage-track') <= end('.stage') + 1; }), 'the photo stays off the name');
        // The calculator: folded, opened by its address too; the price keeps its commas and the repayment is said once.
        assert.equal(await page.$eval('#mortgage', d => d.open), false);
        await page.evaluate(() => { location.hash = 'mortgage'; }); await page.waitForFunction(() => document.querySelector('#mortgage').open);
        await page.fill('#c-price', '500000'); await page.keyboard.press('Tab');
        assert.deepEqual([await page.inputValue('#c-price'), await page.textContent('#r-month'), await page.textContent('#r-say')], ['£500,000', '£2,106', '£2,106 a month']);
        // On a phone the price and the button stay at hand until the booking comes up, and come back after it.
        if (width === 390) {
          // On a short screen the price under the name is whole over the bar, which says it only once that one has gone by.
          await page.evaluate(() => scrollTo(0, 0)); // at some of these widths what the home is takes two lines
          for (const w of [320, 345, 360, 375, 412, width]) { await page.setViewportSize({width: w, height: 664});
            assert.ok(await page.evaluate(() => document.querySelector('.summary-data .price').getBoundingClientRect().bottom <= document.querySelector('.mbar').getBoundingClientRect().top), `the bar does not cut the price at ${w}`); }
          const said = want => page.waitForFunction(want => getComputedStyle(document.querySelector('.mbar .price')).visibility === want, want, {timeout: 3000});
          await said('hidden'); await page.evaluate(() => scrollTo(0, 1200)); await said('visible'); await page.setViewportSize({width, height: 844});
          const bar = () => page.$eval('.mbar a.btn', el => getComputedStyle(el).visibility);
          for (const [to, want] of [['0', 'visible'], ["document.querySelector('#detail-book').getBoundingClientRect().top + scrollY", 'hidden'], ['document.documentElement.scrollHeight', 'hidden'], ['0', 'visible']]) {
            await page.evaluate(to => scrollTo(0, eval(to)), to);
            await page.waitForFunction(want => getComputedStyle(document.querySelector('.mbar a.btn')).visibility === want, want, {timeout: 3000}).catch(async () => assert.fail(`at ${to} the bar is ${await bar()}`));
          }
        }
        assert.ok(await noOverflow(page)); assert.deepEqual(page.errors, []); await shot(page, 'listing', width); await ctx.close();
        const broken = {...listing(), photos: [{src: '/media/BROKEN', thumb: '/media/BROKEN?thumb', alt: 'Front'}, photos[1]], image: '/media/BROKEN'};
        const {ctx: brokenCtx, page: brokenPage} = await open(browser, width, [broken], 'p/HE-R001');
        await brokenPage.waitForSelector('.stage-frame.noimg');
        assert.ok(await brokenPage.$eval('.stage', el => el.getBoundingClientRect().height >= 240));
        await brokenPage.click('.stage-nav.next');
        await brokenPage.waitForFunction(() => document.querySelector('#stage-note').textContent === 'Photo 2 of 2');
        assert.deepEqual(brokenPage.errors, []); await brokenCtx.close();
      }
      if (cases.includes('aux')) {
        const {ctx: regCtx, page: reg} = await open(browser, width, fixture, 'register');
        await reg.waitForSelector('.apply form');
        for (let step = 0; step < 7; step++) {
          await reg.waitForFunction(n => document.querySelector('.apply-progress p').textContent.includes(`${n + 1} of 7`), step);
          assert.equal(await reg.locator('fieldset.step:visible').count(), 1);
          assert.ok(await noOverflow(reg)); await shot(reg, `register-${step + 1}`, width);
          if (step === 0) { await reg.locator('label:has(input[name=search_category][value=residential])').click(); await reg.locator('label:has(input[name=operation][value=rent])').click(); }
          if (step === 1) await reg.locator('label:has(input[name=area_answer][value=any])').click();
          if (step === 3) for (const name of ['parking_spaces', 'pets']) await reg.locator(`label:has(input[name=${name}][value=unknown])`).click();
          if (step === 2) await reg.locator('label:has(input[name=bedrooms_min][value="2"])').click();
          if (step === 4) await reg.fill('[name=budget_max]', '2000');
          if (step < 6) await reg.click('.apply-actions button[type=submit]');
        }
        assert.deepEqual(reg.errors, []); await regCtx.close();

        for (const [name, path, sel] of [['privacy', 'privacy', 'main:has(.legal-page) h1'], ['not-found', 'p/HE-R999', '#app .lost']]) {
          const {ctx, page} = await open(browser, width, fixture, path); await page.waitForSelector(sel);
          assert.ok(await noOverflow(page)); assert.deepEqual(page.errors, []); await shot(page, name, width); await ctx.close();
        }
      }
    }
    console.log(`design e2e OK (${cases.join(', ')}, widths ${process.env.DESIGN_WIDTHS || '1280,390'}, ${process.env.DESIGN_BROWSER || 'chromium'})`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
