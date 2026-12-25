// The stamp duty shown on each home for sale (site/pages.js HOME_DUTY) against the law and against the guide's own table.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import pages from "../../site/pages.js";
import { PAGES } from "../../server/content/index.js";
import { contentPage } from "../../server/content-page.js";

const { HOME_DUTY, homeDuty } = pages;

// Stamp Duties and Fees (Jersey) Law 1998, item 13: the running totals for a main home at the top of each band.
test("the bands add up to the law's own totals", () => {
  const law = { 50e3: 250, 300e3: 4000, 500e3: 8000, 700e3: 14000, 1e6: 24500, 1.5e6: 47000, 2e6: 74500, 3e6: 149500, 6e6: 449500 };
  assert.deepEqual(HOME_DUTY.slice(1).map(([from]) => from), Object.keys(law).map(Number).sort((a, b) => a - b));
  for (const [price, total] of Object.entries(law)) assert.equal(Math.round(homeDuty(+price)), total, `£${price}`);
  assert.equal(Math.round(homeDuty(7e6)), 449500 + 110000);
});

test("the guide's table and examples give the same bands and sums", () => {
  const d = new JSDOM(PAGES.find(p => p.path === "/guides/buying-property-in-jersey").html).window.document;
  const rows = id => [...d.getElementById(id).closest("table").querySelectorAll("tbody tr")].map(r => [...r.children].map(c => c.textContent));
  const pounds = s => { const [, n, million] = s.match(/£([\d.,]+)(\smillion)?/); return +n.replace(/,/g, "") * (million ? 1e6 : 1); };
  assert.deepEqual(rows("t-bands").map(([part, rate], i) => [i ? pounds(part) : 0, parseFloat(rate)]), HOME_DUTY);
  // The calculator's three cases: for a first home, "No relief" is the main home's sum.
  for (const [price, home, first, other] of rows("t-examples")) assert.deepEqual(["main", "first", "other"].map(kind => homeDuty(pounds(price), kind)),
    [pounds(home), pounds(first === "No relief" ? home : first), pounds(other)], price);
  assert.ok(d.getElementById("stamp-duty"), "where the listing's link goes");
});

test("a first-time buyer's sum: the Government's own examples, and no step where the relief starts to shrink or ends", () => {
  assert.equal(homeDuty(425000, "first"), 750); // its £840 and £4,890 with the fixed £90
  assert.equal(homeDuty(620000, "first"), 4800);
  assert.equal(homeDuty(600000, "first"), 2500);
  assert.ok(homeDuty(600100, "first") - homeDuty(600000, "first") < 12);
  for (const price of [700e3, 1e6]) assert.equal(homeDuty(price, "first"), homeDuty(price));
});

test("a second home: the law's paragraph 2B, and every part of £100 counts as a whole one", () => {
  const law = { 50e3: 1250, 300e3: 10000, 500e3: 18000, 700e3: 28000, 1e6: 44500, 1.5e6: 77000, 2e6: 114500, 3e6: 209500, 6e6: 569500 };
  for (const [price, total] of Object.entries(law)) assert.equal(Math.round(homeDuty(+price, "other")), total, `£${price}`);
  assert.equal(homeDuty(499950), homeDuty(500000));
});

test("the calculator opens on an example of the table, drawn by the server, and its bands add up to its sum", () => {
  const d = new JSDOM(PAGES.find(p => p.path === "/guides/buying-property-in-jersey").html).window.document, box = d.querySelector(".page-head #calculator");
  const pounds = s => +s.replace(/[^\d.]/g, "");
  assert.equal(box.querySelector("input").value, "500,000");
  assert.equal(pounds(box.querySelector(".duty-sum b").textContent), 8000);
  assert.equal([...box.querySelectorAll(".duty-bands b")].reduce((sum, b) => sum + pounds(b.textContent), 0), 8000);
  assert.ok(box.querySelector('script[data-shell][src="/duty.js"]'));
  assert.ok(!box.querySelector(".duty-answer [role=status]") && box.querySelector("[role=status]"), "what is said aloud is never replaced");
});

test("the calculator opens on the price in the address, and on its example with anything that is not one", async t => {
  t.mock.method(console, "error", () => {});
  const buying = PAGES.find(p => p.path === "/guides/buying-property-in-jersey"), SITE = "https://www.hamptonestatesjersey.com";
  // The page is drawn with today's homes: without a database it says the same, without them.
  const box = async query => new JSDOM(await (await contentPage(new Request(SITE + buying.path + query), { SITE_URL: SITE }, buying)).main()).window.document.querySelector("#calculator");
  for (const query of ["?price=675000", "?price=675%2C000", "?price=675000.00"]) {
    const d = await box(query);
    assert.deepEqual([d.querySelector("input").value, d.querySelector(".duty-sum b").textContent], ["675,000", "£13,250"], query);
  }
  for (const query of ["", "?price=", "?price=0", "?price=%3Cb%3E", "?price=99999999999"]) assert.equal((await box(query)).querySelector("input").value, "500,000", query);
});
