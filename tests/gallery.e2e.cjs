// Run on a fresh local seed before tests/e2e.cjs, which changes the listing and its photos.
// Use the fixture server described there; no authentication or external image service needed.
const { chromium } = require(process.env.PW || 'playwright-core');
const assert = require("./loose-assert.cjs");
const { readFileSync } = require('node:fs');
const BASE = process.env.BASE || 'http://localhost:8788/';
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(8000);
      // First photo fails, the chosen cover loads. This must not trap the visitor on the unavailable photo.
      await page.route('**/media/A00001*', r => r.fulfill({ status: 404, body: '' }));
      await page.route('**/media/A00002*', r => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/photo.jpg') }));
      await page.route(/matterport\.com/, r => r.abort());
      await page.goto(BASE + 'p/HE-R001');
      const note = text => page.waitForFunction(t => document.querySelector('#stage-note').textContent === t, text);
      await page.locator('#stage [aria-current=true] img').waitFor(); await note('Photo 2 of 2');
      await page.click('#stage [aria-current=true] img');
      assert.equal(await page.textContent('#lb-count'), '2 of 2');
      await page.keyboard.press('ArrowLeft');
      await page.locator('.lb-stage [aria-current=true].noimg').waitFor();
      await page.evaluate(() => { window.galleryClosed = new Promise(done => document.querySelector('#lightbox').addEventListener('close', () => done(true), {once: true})); });
      await page.keyboard.press('Escape'); await page.evaluate(() => window.galleryClosed);
      await page.locator('#stage [aria-current=true].noimg').waitFor(); await note('Photo 1 of 2');
      const next = page.locator('.stage-nav.next');
      assert.ok(await next.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }), `${width}px: unavailable-photo notice does not cover Next`);
      await next.click();
      await page.waitForFunction(() => document.querySelector('#stage [aria-current=true] img')?.naturalWidth > 0 && !document.querySelector('#stage [aria-current=true]').classList.contains('noimg'));
      await note('Photo 2 of 2');
      // At the last photo the button says so and keeps the focus: the keyboard goes on from there.
      assert.deepEqual(await page.evaluate(() => [document.activeElement?.getAttribute('aria-label'), document.activeElement?.getAttribute('aria-disabled')]), ['Next photo', 'true']);
      await page.focus('.stage-nav.prev'); await page.keyboard.press('Enter');
      await page.locator('#stage [aria-current=true].noimg').waitFor(); await note('Photo 1 of 2');
      // Among all the photos, the one that fails can still be pressed.
      await page.click('[data-all]'); await page.click('.lb-all .noimg [data-photo="0"]');
      assert.equal(await page.textContent('#lb-count'), '1 of 2');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px: no horizontal overflow`);
      await page.close();
    }
    console.log('Gallery OK: unavailable image, lightbox return, both arrows, keyboard/focus and recovery at 1280/390.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
