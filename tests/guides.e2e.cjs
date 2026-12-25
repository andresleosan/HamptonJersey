// The guides: the stamp duty calculator, with a price typed, emptied, or brought from another page; it asks for the website's scripts
// only when someone types and sends nothing. The list of contents of a page of text. On a phone, the table of statuses keeps the names
// of its two columns in sight. Isolated fixture only (npm run test:e2e:isolated).
const assert = require("./loose-assert.cjs");
const { chromium } = require(process.env.PW || "playwright-core");
const BASE = process.env.BASE;

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" })).newPage();
    const asked = []; page.on("request", r => asked.push(`${r.method()} ${new URL(r.url()).pathname}`));
    const guide = BASE + "guides/buying-property-in-jersey";
    await page.goto(guide); await page.waitForLoadState("networkidle"); asked.length = 0;
    // isVisible() takes any closed <details> for hidden in WebKit: what the visitor would touch there is asked of the page.
    const listShown = () => page.locator(".toc a").first().evaluate(a => { a.scrollIntoView({ block: "center", behavior: "instant" }); const r = a.getBoundingClientRect(); return r.height > 0 && a.contains(document.elementFromPoint(r.left + 9, r.top + r.height / 2)); });
    const examples = await page.locator("table:has(#t-examples) tbody tr").evaluateAll(rows => rows.map(r => [...r.children].map(c => c.textContent)));
    for (const [price, ...sums] of examples) for (const [i, label] of ["I will live in it", "never owned a home", "not be my main home"].entries()) {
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
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto(guide); await page.locator(".parts summary").click(); await page.locator(".parts li a", { hasText: "Stamp duty" }).click();
    assert.equal(new URL(page.url()).hash, "#stamp-duty");
    // The bar of a phone: the whole name of the part being read, the list closed behind it, and one line for both.
    const says = text => page.waitForFunction(t => document.querySelector(".parts .reading").textContent === t, text), open = () => page.evaluate(() => document.querySelector(".parts details").open);
    await says("Stamp duty"); assert.equal(await open(), false);
    await page.locator(".parts summary").click(); await page.keyboard.press("Escape"); assert.equal(await open(), false);
    await page.evaluate(() => document.querySelector("#sources").scrollIntoView({ behavior: "instant" })); await says("Sources");
    // One solid button in sight: that of the bar goes when the last of the page comes.
    await page.evaluate(() => document.querySelector(".closing .btn").scrollIntoView({ block: "end", behavior: "instant" })); await page.waitForFunction(() => document.querySelector(".parts").classList.contains("quiet"));
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" })); await says("On this page");
    // On a computer every name is on one line, and the house of the logo comes when the bar holds on to the top.
    const home = page.locator(".parts .home");
    for (const path of ["guides/jersey-housing-qualifications", "guides/buying-property-in-jersey", "sell", "valuations", "sell-a-business"]) {
      await page.setViewportSize({ width: 1241, height: 768 }); await page.goto(BASE + path); await page.evaluate(() => document.fonts.ready); assert.equal(await home.isVisible(), false);
      await page.evaluate(() => document.querySelector("#sources").scrollIntoView({ behavior: "instant" })); await home.waitFor();
      assert.ok(await page.evaluate(() => { const right = s => document.querySelector(s).getBoundingClientRect().right, btn = document.querySelector(".parts .btn").getBoundingClientRect(); return right(".parts li:last-child") <= (btn.width ? btn.left : innerWidth); }), `${path}: the names fit`);
    }
    // The end of a guide is seen whole: the sentence, the face, never larger than its file, and the button.
    for (const [width, height] of [[1366, 768], [390, 844]]) for (const path of ["jersey-housing-qualifications", "buying-property-in-jersey", "jersey-landlord-rules"]) {
      await page.setViewportSize({ width, height }); await page.goto(BASE + "guides/" + path); await page.evaluate(() => document.fonts.ready);
      const end = await page.locator(".closing").evaluate(e => { const box = s => e.querySelector(s).getBoundingClientRect(), img = e.querySelector(".portrait"); return [Math.max(box(".btn").bottom, box(".portrait").bottom) - box(".voice").top, img.offsetWidth]; });
      assert.ok(end[0] <= height && end[1] <= 360, `${path} at ${width}: ${end}`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE + "guides"); await page.fill(".try-duty input", "675,000"); await page.click(".try-duty button"); await page.waitForURL(/\?price=675%2C000#calculator$/);
    assert.match(await page.locator(".duty-sum").innerText(), /^£13,250\s+on a £675,000 home/, "the price typed in the list of guides");
    const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage(); await plain.goto(guide);
    assert.deepEqual([await plain.locator(".duty-ask").isVisible(), await plain.locator("#t-examples").isVisible()], [false, true], "without JavaScript, the example and the tables");
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto(BASE + "guides/jersey-housing-qualifications");
    const [bar, names, row] = await page.evaluate(() => { const t = document.querySelector("#t-status").closest("table"), row = t.querySelector("tbody tr:nth-child(3)");
      scrollTo({ top: row.getBoundingClientRect().top + scrollY - 200, behavior: "instant" });
      return [document.querySelector(".parts"), t.tHead, row].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }); });
    assert.ok(bar[0] === 0 && Math.abs(names[0] - bar[1]) <= 1, "Rent and Buy stay under the bar"); assert.ok(names[1] < row[0]);
    console.log("guides e2e OK");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
