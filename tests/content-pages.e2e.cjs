// The pages of text: nothing past the edge on a phone at 200 % zoom (195px); the list of contents, one line on a phone; and
// the cover of your home on /sell, which asks for the website's scripts only when someone types and sends nothing. Isolated fixture only (npm run test:e2e:isolated).
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PW || "playwright-core");
const BASE = process.env.BASE;
const PATHS = ["sell", "landlords", "sell-a-business", "about", "guides", "guides/jersey-housing-qualifications", "guides/buying-property-in-jersey",
  "guides/jersey-landlord-rules", "privacy"];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    const page = await (await browser.newContext({ viewport: { width: 195, height: 422 }, reducedMotion: "reduce" })).newPage();
    for (const width of [195, 320]) for (const path of PATHS) {
      await page.setViewportSize({ width, height: 640 });
      await page.goto(BASE + path); await page.evaluate(() => document.fonts.ready);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main *")].filter(e => !e.closest(".sr, .island") && e.checkVisibility()
        && getComputedStyle(e.closest("thead") || e).clipPath === "none" && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
        .map(e => `${e.tagName} ${e.textContent.trim().slice(0, 30)}`)), [], `/${path} at ${width}`);
    }

    await page.setViewportSize({ width: 1280, height: 900 }); await page.goto(BASE + "sell"); await page.waitForLoadState("networkidle");
    const asked = []; page.on("request", r => asked.push(`${r.method()} ${new URL(r.url()).pathname}`));
    const name = page.locator("#cover-name"), small = await name.evaluate(e => getComputedStyle(e).getPropertyValue("--w"));
    await page.locator(".parish-pick label", { hasText: "Trinity" }).click();
    assert.match(await page.locator(".cover").innerText(), /^For sale in Trinity, Jersey/);
    assert.deepEqual(asked, []);
    await page.fill("#cover-input", "La <b>Vieille</b> Maison");
    await page.waitForFunction(w => getComputedStyle(document.querySelector("#cover-name")).getPropertyValue("--w") !== w, small);
    assert.equal(await name.textContent(), "La <b>Vieille</b> Maison", "as text");
    await page.fill("#cover-input", ""); assert.equal(await name.textContent(), "Your home");
    assert.deepEqual(asked.sort(), ["GET /lib.js", "GET /pages.js"]);
    console.log("content pages e2e OK");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
