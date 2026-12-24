// The stamp duty shown on each home for sale (site/pages.js HOME_DUTY) against the law and against the guide's own table.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import pages from "../../site/pages.js";
import { PAGES } from "../../server/content/index.js";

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
  const pounds = s => { const [, n, million] = s.match(/£([\d.,]+)( million)?/); return +n.replace(/,/g, "") * (million ? 1e6 : 1); };
  assert.deepEqual(rows("t-bands").map(([part, rate], i) => [i ? pounds(part) : 0, parseFloat(rate)]), HOME_DUTY);
  for (const [price, home] of rows("t-examples")) assert.equal(homeDuty(pounds(price)), pounds(home), price);
  assert.ok(d.getElementById("stamp-duty"), "where the listing's link goes");
});
