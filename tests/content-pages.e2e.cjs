// The pages of text: no name, figure or date broken inside at any width; nothing past the edge on a phone at 200 % zoom (195px); the list of contents, one line on a phone; and the
// owner's home on /sell, which sends nothing. The guides and their calculator: guides.e2e.cjs. Isolated fixture only (npm run test:e2e:isolated).
const assert = require("./loose-assert.cjs");
const { chromium } = require(process.env.PW || "playwright-core");
const BASE = process.env.BASE;
const PATHS = ["sell", "landlords", "sell-a-business", "about", "contact", "guides", "guides/jersey-housing-qualifications", "guides/buying-property-in-jersey",
  "guides/jersey-landlord-rules", "privacy"];

// Words that a line cuts in two: what ends at an ordinary space is one, "Gilberto Franco" with its space that does not break included.
// A hyphen or a slash may part them, and an e-mail its <wbr>.
const broken = root => {
  const bad = [], walk = document.createTreeWalker(document.querySelector(root), NodeFilter.SHOW_TEXT), range = document.createRange();
  while (walk.nextNode()) {
    const node = walk.currentNode, el = node.parentElement;
    if (!node.data.trim() || !el.checkVisibility() || el.closest("script, style, noscript, select, textarea") || [el, el.closest("thead"), el.closest("h2")].some(e => e && getComputedStyle(e).clipPath !== "none")) continue; // hidden from the eye
    range.selectNodeContents(node);
    if (new Set([...range.getClientRects()].map(r => Math.round(r.top))).size < 2) continue;
    for (const m of node.data.matchAll(/[^ \n\t]+/g)) {
      range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
      const tops = [...range.getClientRects()].filter(r => r.width > 1).map(r => r.top);
      if (Math.max(...tops) - Math.min(...tops) > 4 && !/[-/]/.test(m[0])) bad.push(m[0]);
    }
  }
  return bad;
};

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    const page = await (await browser.newContext({ viewport: { width: 195, height: 422 }, reducedMotion: "reduce" })).newPage();
    // A photo is a little larger than its frame, which cuts it: the frame is what is measured.
    for (const width of [195, 320]) for (const path of PATHS) {
      await page.setViewportSize({ width, height: 640 });
      await page.goto(BASE + path); await page.evaluate(() => document.fonts.ready);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main *")].filter(e => !e.closest(".sr, .island, .parts ul") && !e.matches(".ph img") && e.checkVisibility()
        && getComputedStyle(e.closest("thead") || e).clipPath === "none" && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
        .map(e => `${e.tagName} ${e.textContent.trim().slice(0, 30)}`)), [], `/${path} at ${width}`);
    }

    // The two of us are named on all of these: at every width of a screen, from the narrowest phone, no line cuts a name, a figure or a date. Of the front page, only
    // the part that names us.
    const cut = {};
    for (const path of ["", "sell", "landlords", "sell-a-business", "about", "contact", "valuations"]) {
      await page.setViewportSize({ width: 320, height: 768 }); await page.goto(BASE + path); await page.evaluate(() => document.fonts.ready);
      for (let width = 320; width <= 1920; width += 40) {
        await page.setViewportSize({ width, height: 768 });
        for (const word of await page.evaluate(broken, path ? "body" : "#team")) (cut[`/${path} ${word}`] ??= []).push(width);
      }
    }
    assert.deepEqual(cut, {});
    // On a laptop, with the bars of the browser too, the one button of the first screen of /sell is whole.
    for (const [width, height] of [[1366, 768], [1366, 650], [1280, 720], [1024, 768]]) {
      await page.setViewportSize({ width, height }); await page.goto(BASE + "sell"); await page.evaluate(() => document.fonts.ready);
      const end = await page.locator(".home-go .btn").evaluate(e => e.getBoundingClientRect().bottom);
      assert.ok(end <= height, `the button of /sell ends at ${end} of ${height}`);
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
    await page.locator(".home-go .btn").click(); await page.waitForURL("**/valuations#sell");
    // There it opens the form, whole and as text, and nothing of it stays in the browser.
    const name = page.locator(".named-home b"); await name.waitFor();
    assert.deepEqual([await name.textContent(), await page.evaluate(() => sessionStorage.getItem("hampton-home"))], ["La <b>Vieille</b> Maison des Landes", null]);
    assert.equal(await page.locator(".your-place").getAttribute("data-home"), "La <b>Vieille</b> Maison des Landes, St Ouen");
    assert.equal(await page.locator(".owner-form [name=operation]:checked").inputValue(), "sale", "whoever comes from Sell is not asked whether to sell or let");
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await name.evaluate(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right <= innerWidth - 8; }), `the name fits at ${width}`);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    // The bar of parts stays in sight and says which one is being read.
    await page.goto(BASE + "sell"); // By its place on the screen: WebKit's isVisible() takes a closed <details> for hidden, and here its names are always in sight.
    const costs = await page.locator(".parts li a", { hasText: "Costs" }).evaluate(a => { a.scrollIntoView({ block: "center", behavior: "instant" }); const r = a.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await page.mouse.click(...costs);
    await page.waitForFunction(() => document.querySelector(".parts [aria-current]")?.textContent === "Costs");
    assert.deepEqual(await page.evaluate(() => [Math.round(document.querySelector(".parts").getBoundingClientRect().top), document.querySelector("#costs h2").getBoundingClientRect().top > 60]), [0, true]);
    console.log("content pages e2e OK");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
