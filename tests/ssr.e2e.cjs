// The pages as the server sends them, in a real browser: readable without JavaScript, then taken over without a redraw,
// a jump or a flash of the wrong page. Isolated fixture only (npm run test:e2e:isolated with E2E_SCRIPT=tests/ssr.e2e.cjs).
const {chromium} = require(process.env.PW || "playwright-core");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const BASE = process.env.BASE;
const photo = readFileSync("tests/fixtures/photo.jpg");

// Holds one request until release() is called.
async function hold(page, path) {
  let release; const gate = new Promise(r => { release = r; });
  await page.route("**" + path, async r => { await gate; await r.continue(); });
  return release;
}
async function open(browser, width = 1280, o = {}) {
  const ctx = await browser.newContext({viewport: {width, height: 800}, ...o}), page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  await page.route("**/media/*", r => r.fulfill({body: photo, contentType: "image/jpeg"}));
  await page.addInitScript(() => {
    window.cls = 0;
    if (PerformanceObserver.supportedEntryTypes.includes("layout-shift")) new PerformanceObserver(l => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.cls += e.value; }).observe({type: "layout-shift", buffered: true});
  });
  return page;
}
// The page asks nobody else for anything until the visitor chooses to (a form, a tour).
const offSite = page => { const urls = []; page.on("request", r => { if (new URL(r.url()).origin !== new URL(BASE).origin) urls.push(r.url()); }); return urls; };
// The style sheets travel inside the page (server/seo.js withPageHead): a link left in it is one more wait before anything shows.
// Each kind of page carries its own sheets and not the others' (site/index.html, data-app and data-content).
const sheetLinks = page => page.locator('link[rel="stylesheet"]').count();
const ready = page => page.waitForSelector("#app[data-ready]", {state: "attached"});

const shifts = [];
(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME});
  try {
    // Without JavaScript: one H1, the listings as links, and the listing's own text. Chromium only: the test container's
    // WebKit crashes with JavaScript off on any sideways-scrolling box, like the carousel's.
    const plain = await open(browser, 1280, {javaScriptEnabled: false});
    // A phone without JavaScript: no button that does nothing, and the menu's links in its place, on every kind of page.
    if (browser.browserType().name() === "chromium") {
      const phone = await open(browser, 390, {javaScriptEnabled: false});
      for (const path of ["", "sell", "nothing-here"]) {
        await phone.goto(BASE + path);
        assert.deepEqual([await phone.locator(".menu-btn").isVisible(), await phone.locator("#main-nav a:visible").count()], [false, 9], `/${path}`);
        assert.ok(await phone.locator("h1").first().isVisible(), `/${path}`);
      }
      await phone.context().close();
    }
    if (browser.browserType().name() === "chromium") for (const [path, h1, cards] of [["", "Family-run estate agents in Jersey since 1982", 5], ["properties", "Property for sale and to rent in Jersey", 5], ["p/HE-R001", "Le Bernage", 1]]) {
      await plain.goto(BASE + path);
      assert.deepEqual(await plain.locator("h1").allTextContents(), [h1], path);
      assert.equal(await plain.locator("#app a.card").count(), cards, path);
    }

    for (const width of [1280, 390]) {
      // The visitor reads and scrolls before the data arrives: the same page stays, with its focus and scroll.
      const page = await open(browser, width), release = await hold(page, "/api/listings"), asked = offSite(page);
      await page.goto(BASE);
      await page.waitForSelector("#team h3");
      await page.evaluate(() => { window.kept = [...document.querySelectorAll(".slide, #grid .card, #team")]; });
      await page.evaluate(() => scrollTo({top: 900, behavior: "instant"}));
      await page.$eval("#portfolio .btn", a => a.focus({preventScroll: true}));
      const at = await page.evaluate(() => scrollY);
      assert.ok(at > 0);
      release(); await ready(page);
      assert.deepEqual(await page.evaluate(() => ({same: kept.every(el => el.isConnected), focus: document.activeElement.matches("#portfolio .btn"), y: scrollY})),
        {same: true, focus: true, y: at}, `${width}px: nothing redrawn or moved`);
      assert.equal(await sheetLinks(page), 0, "no style sheet is asked for apart");
      if (width === 390) assert.deepEqual(asked, [], "no request leaves the website; the anti-spam check waits for the form");
      assert.deepEqual(await page.evaluate(async () => (await Promise.all([document.fonts.load("16px Land"), document.fonts.load("italic 16px Sea")])).map(f => f.length)), [1, 1], "its own fonts");
      await page.waitForSelector("#book-slot [name=time]");
      assert.equal(await page.locator("#book-slot form").count(), 1, "the booking form is on the server's page");
      await page.evaluate(() => scrollTo({top: 0, behavior: "instant"}));
      await page.click('.hero-arrow[data-dir="1"]');
      await page.waitForFunction(() => document.querySelector("#hero-count").textContent === "2 of 5");
      assert.ok(await page.evaluate(() => window.cls) < 0.1, `${width}px: CLS ${await page.evaluate(() => window.cls)}`);
      shifts.push(`${width} / ${(await page.evaluate(() => window.cls)).toFixed(4)}`);
      assert.deepEqual(page.errors, []);

      // The menu open: the page behind takes neither focus nor a press, and a link closes it.
      if (width === 390) {
        await page.click(".menu-btn");
        assert.deepEqual(await page.evaluate(() => [".skip", "main", "footer"].map(s => document.querySelector(s).inert)), [true, true, true]);
        assert.deepEqual(await page.evaluate(() => { const r = document.querySelector("#main-nav").getBoundingClientRect(); return [r.top, r.bottom === innerHeight]; }), [0, true], "it takes the whole screen");
        assert.equal(await page.getByRole("button", {name: "Close", exact: true}).count(), 1);
        await page.keyboard.press("Escape");
        assert.equal(await page.evaluate(() => document.querySelector("main").inert), false);
      }

      for (const path of ["properties?op=sale", "p/HE-R001", "p/HE-R999"]) {
        const free = await hold(page, "/api/tours");
        await page.goto(BASE + path);
        await page.evaluate(() => { window.kept = document.querySelector("#app").firstElementChild; });
        const stage = () => page.$eval("#stage", el => el.getBoundingClientRect().height).catch(() => null), opens = await stage();
        free(); await ready(page);
        assert.ok(await page.evaluate(() => kept.isConnected), `${path} is kept`);
        if (path === "p/HE-R001") { // its photo's size is known: the light copy is asked for, and the stage has its shape from the start
          await page.waitForFunction(() => document.querySelector("#stage [fetchpriority]").complete && document.querySelector("#stage").style.height);
          assert.match(await page.getAttribute("#stage [fetchpriority]", "src"), /\?web$/);
          await page.waitForTimeout(450); // longer than the stage's own transition
          assert.ok(Math.abs(await stage() - opens) < 1, `${width}px: the stage goes from ${opens} to ${await stage()}`);
        }
        assert.ok(await page.evaluate(() => window.cls) < 0.1, `${width}px ${path}: CLS ${await page.evaluate(() => window.cls)}`);
        shifts.push(`${width} /${path} ${(await page.evaluate(() => window.cls)).toFixed(4)}`);
        assert.deepEqual(page.errors, [], path);
      }

      // A form's link never shows the home page first, and a section's link opens on it.
      const side = await open(browser, width), show = await hold(side, "/owner.js");
      await side.goto(BASE + "#/owners"); await ready(side);
      assert.equal(await side.locator(".slide").first().isVisible(), false, "the home page stays hidden");
      show(); await side.waitForSelector("#app h1 >> text=Sell or let your property");
      await side.goto("about:blank"); await side.goto(BASE + "#team"); await ready(side);
      await side.waitForFunction(() => Math.abs(document.querySelector("#team").getBoundingClientRect().top) < 120, null, {timeout: 5000})
        .catch(async () => assert.fail(`#team is not on screen: ${JSON.stringify(await side.evaluate(() => ({y: scrollY, team: document.querySelector("#team").getBoundingClientRect().top, kept: !document.querySelector(".rv")})))}`));
      assert.deepEqual(side.errors, []);
      // The menu's links work from a listing without reloading, and the phone menu closes.
      await side.goto(BASE + "p/HE-R001"); await ready(side);
      await side.evaluate(() => { window.sameDocument = 1; });
      if (width === 390) await side.click(".menu-btn");
      await side.click('#main-nav a[href="/properties"]');
      await side.waitForSelector("#catalog");
      assert.equal(await side.evaluate(() => window.sameDocument), 1);
      assert.equal(await side.evaluate(() => document.activeElement.id), "app", "the keyboard goes on from the new view");
      if (width === 390) assert.equal(await side.getAttribute(".menu-btn", "aria-expanded"), "false");
      await page.context().close(); await side.context().close();
    }
    const kinds = await open(browser), has = (path, rules) => kinds.goto(BASE + path).then(() => kinds.evaluate(rules => { const css = [...document.querySelectorAll("style")].map(s => s.textContent).join("");
      return rules.map(r => new RegExp(`\\${r}\\b`).test(css)); }, rules));
    const marks = [".hero", ".catalog", ".lightbox", ".steps", ".form-status"]; // a class of each sheet, in their order, that no other names
    for (const [path, want] of [["", [1, 1, 1, 0, 1]], ["sell", [0, 0, 0, 1, 1]], ["properties/for-sale", [0, 1, 0, 1, 1]]]) {
      assert.deepEqual(await has(path, marks), want.map(Boolean), `/${path}`);
      assert.equal(await sheetLinks(kinds), 0, `/${path}`);
    }
    console.log("server-drawn pages e2e OK; layout shift:", shifts.join(", "));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
