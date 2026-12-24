// The pages of text: nothing past the edge on a phone at 200 % zoom (195px); the list of contents, one line on a phone; and the two
// things that work something out, the cover of your home on /sell and the stamp duty calculator, which ask for the website's
// scripts only when someone types and send nothing. Isolated fixture only (npm run test:e2e:isolated).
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

    const guide = BASE + "guides/buying-property-in-jersey";
    await page.goto(guide); await page.waitForLoadState("networkidle"); asked.length = 0;
    // isVisible() takes any closed <details> for hidden in WebKit: what the visitor would touch there is asked of the page.
    const listShown = () => page.locator(".toc a").first().evaluate(a => { a.scrollIntoView({ block: "center", behavior: "instant" }); const r = a.getBoundingClientRect(); return r.height > 0 && a.contains(document.elementFromPoint(r.left + 9, r.top + r.height / 2)); });
    const examples = await page.locator("table:has(#t-examples) tbody tr").evaluateAll(rows => rows.map(r => [...r.children].map(c => c.textContent)));
    for (const [price, ...sums] of examples) for (const [i, label] of ["I will live in it", "first home", "not be my main home"].entries()) {
      await page.fill("#duty-price", price.replace(/\D/g, "")); await page.locator(".duty .pick label", { hasText: label }).click();
      const sum = sums[i] === "No relief" ? sums[0] : sums[i];
      await page.waitForFunction(s => document.querySelector(".duty-sum b")?.textContent === s, sum);
      assert.equal(await page.inputValue("#duty-price"), price.slice(1), "with its commas");
      assert.ok((await page.locator(".duty-sum").innerText()).includes(price));
    }
    await page.locator(".duty .pick label").first().click(); await page.fill("#duty-price", ""); await page.locator("#duty-price").pressSequentially("500000.00");
    await page.waitForFunction(() => /£500,000 /.test(document.querySelector(".duty-sum")?.textContent)); await page.keyboard.press("Tab");
    assert.equal(await page.inputValue("#duty-price"), "500,000", "pence are not more pounds");
    await page.fill("#duty-price", ""); await page.waitForFunction(() => /^Type the price/.test(document.querySelector(".duty-answer").textContent)); assert.equal(await page.locator(".duty-sum").count(), 0, "no price, no sum");
    await page.waitForFunction(() => /^Type the price/.test(document.querySelector(".duty [role=status]").textContent));
    assert.deepEqual(asked.sort(), ["GET /lib.js", "GET /pages.js"]);
    await page.setViewportSize({ width: 1920, height: 1080 }); await page.fill("#duty-price", "99999999"); await page.waitForFunction(() => document.querySelector(".duty-sum b")?.textContent.length > 10);
    assert.ok(await page.locator(".duty-sum b").evaluate(b => b.offsetHeight < 1.5 * parseFloat(getComputedStyle(b).fontSize) && b.scrollWidth <= b.clientWidth), "the sum, on one line");
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto(BASE + "privacy");
    assert.equal(await listShown(), false);
    await page.locator(".toc summary").click(); assert.equal(await listShown(), true);
    await page.setViewportSize({ width: 1280, height: 900 }); await page.reload(); assert.equal(await listShown(), true, "beside the text, always open");
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto(guide); await page.locator(".parts a", { hasText: "Stamp duty" }).click();
    assert.equal(new URL(page.url()).hash, "#stamp-duty");
    await page.goto(BASE + "guides"); await page.fill(".try-duty input", "675,000"); await page.click(".try-duty button"); await page.waitForURL(/\?price=675%2C000#calculator$/);
    assert.match(await page.locator(".duty-sum").innerText(), /^£13,250\s+on a £675,000 home/, "the price typed in the list of guides");
    const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage(); await plain.goto(guide);
    assert.deepEqual([await plain.locator(".duty-ask").isVisible(), await plain.locator("#t-examples").isVisible()], [false, true], "without JavaScript, the example and the tables");
    console.log("content pages e2e OK");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
