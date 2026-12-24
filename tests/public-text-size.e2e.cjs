// The website's small text: 13px or more, on one screen without sideways scrolling, at 320, 390 and 1280px and at 200% zoom
// (a 1280px window zoomed to 200% lays out as 640px). Isolated fixture only (npm run test:e2e:isolated).
const {chromium} = require(process.env.PW || "playwright-core");
const assert = require("node:assert/strict");
const {mkdirSync, readFileSync} = require("node:fs");
const BASE = process.env.BASE, SHOTS = process.env.E2E_SHOTS, photo = readFileSync("tests/fixtures/photo.jpg");
const PATHS = {home: "", properties: "properties", listing: "p/HE-R001", landlords: "landlords", sell: "sell", business: "sell-a-business", rent: "properties/to-rent",
  about: "about", guide: "guides/jersey-landlord-rules", lost: "nothing-here"};
(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME}), found = [];
  if (SHOTS) mkdirSync(SHOTS, {recursive: true});
  try {
    for (const width of [320, 390, 640, 1280]) {
      const ctx = await browser.newContext({viewport: {width, height: 900}, reducedMotion: "reduce", ignoreHTTPSErrors: true}), page = await ctx.newPage();
      await page.route("**/media/*", r => r.fulfill({body: photo, contentType: "image/jpeg"}));
      for (const [name, path] of Object.entries(PATHS)) {
        await page.goto(BASE + path);
        if (["home", "properties", "listing"].includes(name)) await page.waitForSelector("#app[data-ready]", {state: "attached"});
        await page.evaluate(() => document.fonts.ready);
        const r = await page.evaluate(() => {
          const small = new Set(), cut = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          while (walk.nextNode()) {
            const el = walk.currentNode.parentElement;
            if (!walk.currentNode.data.trim() || !el.checkVisibility() || el.closest("script,style,noscript")) continue;
            const px = parseFloat(getComputedStyle(el).fontSize);
            if (px > 0 && px < 13) small.add(`${el.tagName}.${el.className} ${px}px ${walk.currentNode.data.trim().slice(0, 30)}`);
          }
          for (const el of document.querySelectorAll("button, .btn, .pill, .tag, .day, .times label, nav.main a, header nav a"))
            if (el.checkVisibility() && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline") cut.push(`${el.className || el.tagName} ${el.textContent.trim().slice(0, 30)}`);
          const nav = [...document.querySelectorAll("nav.main a")].filter(a => a.checkVisibility()), tops = new Set(nav.map(a => Math.round(a.getBoundingClientRect().top)));
          return {small: [...small], cut, wide: document.documentElement.scrollWidth - innerWidth, navRows: innerWidth > 1240 ? tops.size : 1};
        });
        if (r.small.length || r.cut.length || r.wide > 0 || r.navRows > 1) found.push({width, name, ...r});
        if (SHOTS) await page.screenshot({path: `${SHOTS}/${name}-${width}.png`, fullPage: true});
      }
      await ctx.close();
    }
    assert.deepEqual(found, []);
    console.log("Public text: 13px or more and nothing cut at 320, 390, 640 and 1280px.");
  } finally { await browser.close(); }
})().catch(e => { console.error(require("node:util").inspect(e, {depth: 6, maxStringLength: 6000})); process.exitCode = 1; });
