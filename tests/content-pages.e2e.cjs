// The pages of text: nothing past the edge on a phone at 200 % zoom (195px); the list of contents, one line on a phone; and the two
// things that work something out, the owner's home on /sell and the stamp duty calculator, which send nothing. Isolated fixture only (npm run test:e2e:isolated).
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
    assert.deepEqual(await page.evaluate(() => sessionStorage.getItem("hampton-home")).then(JSON.parse), { parish: "St Ouen", name: "La <b>Vieille</b> Maison des Landes" });
    // The bar of parts stays in sight and says which one is being read.
    await page.goto(BASE + "sell"); await page.locator(".parts a", { hasText: "Costs" }).click();
    await page.waitForFunction(() => document.querySelector(".parts [aria-current]")?.textContent === "Costs");
    assert.deepEqual(await page.evaluate(() => [Math.round(document.querySelector(".parts").getBoundingClientRect().top), document.querySelector("#costs h2").getBoundingClientRect().top > 60]), [0, true]);

    const guide = BASE + "guides/buying-property-in-jersey";
    await page.goto(guide); await page.waitForLoadState("networkidle"); asked.length = 0;
    // isVisible() takes any closed <details> for hidden in WebKit: what the visitor would touch there is asked of the page.
    const listShown = () => page.locator(".toc a").first().evaluate(a => { a.scrollIntoView({ block: "center", behavior: "instant" }); const r = a.getBoundingClientRect(); return r.height > 0 && a.contains(document.elementFromPoint(r.left + 9, r.top + r.height / 2)); });
    assert.equal(await listShown(), true, "beside the text, always open");
    const examples = await page.locator("table:has(#t-examples) tbody tr").evaluateAll(rows => rows.map(r => [...r.children].map(c => c.textContent)));
    for (const [price, ...sums] of examples) for (const [i, label] of ["I will live in it", "first home", "not be my main home"].entries()) {
      await page.fill("#duty-price", price.replace(/\D/g, "")); await page.locator(".duty .pick label", { hasText: label }).click();
      const sum = sums[i] === "No relief" ? sums[0] : sums[i];
      await page.waitForFunction(s => document.querySelector(".duty-sum b").textContent === s, sum);
      assert.equal(await page.inputValue("#duty-price"), price.slice(1), "with its commas");
      assert.ok((await page.locator(".duty-sum").innerText()).includes(price));
    }
    await page.locator(".duty .pick label").first().click(); await page.fill("#duty-price", ""); await page.locator("#duty-price").pressSequentially("500000.00");
    await page.waitForFunction(() => /£500,000 /.test(document.querySelector(".duty-sum").textContent)); await page.keyboard.press("Tab");
    assert.equal(await page.inputValue("#duty-price"), "500,000", "pence are not more pounds");
    await page.fill("#duty-price", ""); await page.waitForFunction(() => document.querySelector(".duty-sum b").textContent === "£0");
    assert.deepEqual(asked.sort(), ["GET /lib.js", "GET /pages.js"]);
    await page.setViewportSize({ width: 1920, height: 1080 }); await page.fill("#duty-price", "99999999"); await page.waitForFunction(() => document.querySelector(".duty-sum b").textContent.length > 10);
    assert.ok(await page.locator(".duty-sum b").evaluate(b => b.offsetHeight < 1.5 * parseFloat(getComputedStyle(b).fontSize) && b.scrollWidth <= b.clientWidth), "the sum, on one line");
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto(guide);
    assert.equal(await listShown(), false);
    await page.locator(".toc summary").click(); await page.locator(".toc a", { hasText: "Stamp duty" }).click();
    assert.equal(new URL(page.url()).hash, "#stamp-duty");
    const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage(); await plain.goto(guide);
    assert.deepEqual([await plain.locator(".duty").isVisible(), await plain.locator("#t-examples").isVisible()], [false, true], "without JavaScript, the tables");
    console.log("content pages e2e OK");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
