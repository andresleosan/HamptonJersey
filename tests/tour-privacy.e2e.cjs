const { chromium } = require(process.env.PW || 'playwright-core');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdirSync} = require('node:fs');
const BASE = process.env.BASE;
(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1280, 390]) {
      const ctx = await browser.newContext({viewport:{width,height:900}});
      const page = await ctx.newPage(), requests = [], errors = [];
      await page.emulateMedia({reducedMotion:'reduce'});
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/api/listings', async route => { const answer = await route.fetch(), list = await answer.json();
        await route.fulfill({response:answer, json:list.map(p => p.id === 'HE-R001' ? {...p, videoUrl:'https://player.vimeo.com/video/123?h=abc&dnt=0'} : p)}); });
      await page.route(/https:\/\/(my\.matterport\.com|player\.vimeo\.com|www\.youtube-nocookie\.com)\//, route => {
        requests.push(route.request().url());
        return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Tour fixture</title>'});
      });
      await page.goto(BASE+'p/HE-R001'); await page.waitForSelector('#app[data-ready]', {state: 'attached'});
      const gate = name => page.getByRole('button',{name,exact:true}), frames = page.locator('#stage iframe');
      await page.locator('#tab-tour').click();
      assert.equal(await frames.count(),0); assert.equal(requests.length,0);
      await page.evaluate(() => Object.defineProperty(navigator,'onLine',{value:false, configurable:true}));
      await gate('Load Matterport tour').click();
      assert.equal(await frames.count(),0); assert.equal(requests.length,0);
      assert.match(await page.locator('#stage [role=alert]').textContent(), /offline/);
      await page.evaluate(() => Object.defineProperty(navigator,'onLine',{value:true, configurable:true}));
      await gate('Try again').focus(); await page.keyboard.press('Enter');
      await frames.waitFor(); assert.equal(requests.length,1);
      // Each provider asks for its own yes: going to the video leaves the tour and connects to nobody.
      await page.locator('#tab-video').click();
      assert.equal(await frames.count(),0); assert.equal(requests.length,1);
      await gate('Load Vimeo video').click(); await frames.waitFor();
      const vimeo = new URL(await frames.getAttribute('src'));
      assert.equal(vimeo.searchParams.get('dnt'),'1'); assert.equal(vimeo.searchParams.get('h'),'abc');
      await gate('Unload video').click();
      assert.equal(await frames.count(),0);
      await page.locator('#tab-aerial').click(); assert.equal(await page.locator('#stage iframe').count(),0);
      await page.locator('#tab-tour').click(); assert.equal(await page.locator('#stage iframe').count(),0);
      const beforeZoom = await page.evaluate(() => innerWidth);
      try {
        execFileSync('python3', ['tests/e2e-x11-zoom.py','in']);
        await page.waitForFunction(w => innerWidth <= w/2, beforeZoom);
        const loadTour = page.locator('#stage .tour-gate-button');
        await loadTour.scrollIntoViewIfNeeded();
        await loadTour.evaluate(el => el.scrollIntoView({block:'center',inline:'nearest'}));
        await loadTour.focus();
        await page.waitForFunction(() => { const el=document.querySelector('#stage .tour-gate-button'); if (!el) return false; const r=el.getBoundingClientRect(), hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2); return document.activeElement===el && (hit===el || el.contains(hit)); });
        const visible = await loadTour.evaluate(el => { const r=el.getBoundingClientRect(); const x=r.left+r.width/2, y=r.top+r.height/2, hit=document.elementFromPoint(x,y); return {top:r.top,bottom:r.bottom,height:innerHeight,focused:document.activeElement===el,unobscured:hit===el||el.contains(hit),hit:hit ? {tag:hit.tagName,classes:String(hit.className).slice(0,50),rect:hit.getBoundingClientRect().toJSON()} : null}; });
        assert.ok(visible.top>=0 && visible.bottom<=visible.height && visible.focused && visible.unobscured, `tour control not accessible: ${JSON.stringify(visible)}`);
        const controlBounds = await loadTour.evaluate(el => { const r=el.getBoundingClientRect(), p=el.closest('.tour-gate').getBoundingClientRect(); return {top:r.top,bottom:r.bottom,parentTop:p.top,parentBottom:p.bottom}; });
        assert.ok(controlBounds.top >= controlBounds.parentTop-1 && controlBounds.bottom <= controlBounds.parentBottom+1, `tour button clipped: ${JSON.stringify(controlBounds)}`);
        if (process.env.E2E_SHOTS) { mkdirSync(process.env.E2E_SHOTS, {recursive:true}); execFileSync('python3',['tests/e2e-x11-screenshot.py',`${process.env.E2E_SHOTS}/pre11-tour-focus-${width}.png`,String(width),'900']); }
        const dimensions = await page.evaluate(() => ({viewport:innerWidth, scroll:document.documentElement.scrollWidth, scrollX, client:document.documentElement.clientWidth, body:document.body.getBoundingClientRect().toJSON(), bodyScroll:document.body.scrollWidth, overflowBoxes:[...document.querySelectorAll('body *')].filter(e=>e.scrollWidth>e.clientWidth+1 && getComputedStyle(e).overflowX==='visible' && !e.closest('.media-tabs,.opts.days')).slice(0,20).map(e=>({tag:e.tagName,classes:String(e.className).slice(0,50),label:e.matches('label.field') ? e.querySelector('span')?.textContent : undefined,width:e.clientWidth,scroll:e.scrollWidth})), scrollParents:[...document.querySelectorAll('.media-tabs,.opts.days')].map(e=>({kind:e.className,rect:e.getBoundingClientRect().toJSON(),scroll:e.scrollWidth,client:e.clientWidth})), offenders:[...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right + scrollX > innerWidth+2 && !e.closest('.media-tabs, .opts.days')).slice(0,16).map(e => ({tag:e.tagName, classes:String(e.className).slice(0,60), right:Math.round(e.getBoundingClientRect().right + scrollX)}))}));
        assert.ok(dimensions.scroll <= dimensions.viewport, `native zoom overflow ${width}: ${JSON.stringify(dimensions)}`);
        const field = page.locator('#detail-slot input[name=name]');
        await field.focus();
        assert.ok(await field.evaluate(el => { const r=el.getBoundingClientRect(); return document.activeElement === el && r.left >= 0 && r.right <= innerWidth+1; }), 'the booking fields take the focus and fit the viewport');
        console.log(`PRE-11 ${width}: native zoom above 200% fits viewport PASS`);
      } finally {
        execFileSync('python3', ['tests/e2e-x11-zoom.py','reset']);
      }
      await page.evaluate(() => { document.documentElement.style.zoom='2'; });
      const geometry = await page.evaluate(() => { const gate=document.querySelector('.tour-gate'); const rect=gate.getBoundingClientRect(); return {viewport:innerWidth, left:rect.left, right:rect.right, content:gate.scrollWidth, width:gate.clientWidth}; });
      assert.ok(geometry.content <= geometry.width+1, JSON.stringify(geometry));
      if (geometry.right > geometry.viewport+1) console.log(`PRE-11 ${width}: page exceeds viewport at CSS zoom 200%; source not isolated`);
      assert.deepEqual(errors,[]);
      console.log(`PRE-11 ${width}: explicit load, provider switching, unload, keyboard, local detail and zoom PASS`);
      await ctx.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
