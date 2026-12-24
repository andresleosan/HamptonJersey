// The pages of text: nothing past the edge on a phone at 200 % zoom (195px); the list of contents, one line on a phone; and the
// owner's home on /sell, which sends nothing. The guides and their calculator: guides.e2e.cjs. Isolated fixture only (npm run test:e2e:isolated).
const assert = require("./loose-assert.cjs");
const { chromium } = require(process.env.PW || "playwright-core");
const BASE = process.env.BASE;
const PATHS = ["sell", "landlords", "sell-a-business", "about", "contact", "guides", "guides/jersey-housing-qualifications", "guides/buying-property-in-jersey",
  "guides/jersey-landlord-rules", "privacy"];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    const page = await (await browser.newContext({ viewport: { width: 195, height: 422 }, reducedMotion: "reduce" })).newPage();
    for (const width of [195, 320]) for (const path of PATHS) {
      await page.setViewportSize({ width, height: 640 });
      await page.goto(BASE + path); await page.evaluate(() => document.fonts.ready);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main *")].filter(e => !e.closest(".sr, .island, .parts ul") && e.checkVisibility()
        && getComputedStyle(e.closest("thead") || e).clipPath === "none" && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
        .map(e => `${e.tagName} ${e.textContent.trim().slice(0, 30)}`)), [], `/${path} at ${width}`);
    }

    // /sell opens with the owner's home: no parish chosen; its name and its parish are written as large as they fit, on the page alone, and
    // go to the valuation form in this tab, never in an address.
    await page.setViewportSize({ width: 1280, height: 900 }); await page.goto(BASE + "sell"); await page.waitForLoadState("networkidle");
    const asked = []; page.on("request", r => asked.push(`${r.method()} ${new URL(r.url()).pathname}`));
    const field = page.locator("#home-name"), size = () => field.evaluate(e => parseFloat(getComputedStyle(e).fontSize)), place = page.locator("#home-parish"), lit = p => page.locator(`.map .p-${p}`).evaluate(e => getComputedStyle(e).fill);
    assert.deepEqual([await page.locator(".parish-pick :checked").count(), await place.textContent()], [0, "Jersey"]);
    const dark = await lit("trinity"), wide = await size();
    await page.locator(".parish-pick label", { hasText: "Trinity" }).click();
    assert.equal(await place.textContent(), "Trinity, Jersey"); assert.notEqual(await lit("trinity"), dark);
    await page.locator(".map .p-st-ouen").click({ position: { x: 60, y: 90 } }); // on the island itself
    assert.equal(await page.inputValue(".parish-pick :checked"), "St Ouen");
    const y = () => page.locator(".parts").evaluate(e => e.getBoundingClientRect().top), before = await y();
    await field.fill("La <b>Vieille</b> Maison des Landes"); assert.ok(await size() < wide / 2, "smaller letters for a longer name");
    assert.ok(await field.evaluate(e => e.scrollWidth <= e.clientWidth + 1), "and it fits"); assert.equal(await y(), before, "nothing moves");
    assert.equal(await page.locator(".and-yours").textContent(), "And La <b>Vieille</b> Maison des Landes?", "as text");
    assert.deepEqual([asked, await page.evaluate(() => sessionStorage.length)], [[], 0], "nothing is asked for, and nothing is kept until the owner goes on");
    await page.locator(".home-go .btn").click(); await page.waitForURL("**/valuations#request");
    // There it opens the form, whole and as text, and nothing of it stays in the browser.
    const name = page.locator(".named-home b"); await name.waitFor();
    assert.deepEqual([await name.textContent(), await page.evaluate(() => sessionStorage.getItem("hampton-home"))], ["La <b>Vieille</b> Maison des Landes", null]);
    await page.waitForFunction(() => document.querySelector(".owner-form [name=address]").value === "La <b>Vieille</b> Maison des Landes, St Ouen");
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await name.evaluate(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right <= innerWidth - 8; }), `the name fits at ${width}`);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    // The bar of parts stays in sight and says which one is being read.
    await page.goto(BASE + "sell"); await page.locator(".parts a", { hasText: "Costs" }).click();
    await page.waitForFunction(() => document.querySelector(".parts [aria-current]")?.textContent === "Costs");
    assert.deepEqual(await page.evaluate(() => [Math.round(document.querySelector(".parts").getBoundingClientRect().top), document.querySelector("#costs h2").getBoundingClientRect().top > 60]), [0, true]);
    console.log("content pages e2e OK");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
