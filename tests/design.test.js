// Run: node --test tests/design.test.js
// The website and the staff panel are two looks since the redesign: each palette is watched on its own (DESIGN.md).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
// The website's CSS: the sheets index.html links, in that order.
const index = read("site/index.html"), lost = read("site/404.html");
const SHEETS = [...index.matchAll(/<link rel="stylesheet" href="(\/[\w-]+\.css)"/g)].map(m => "site" + m[1]);
const base = read("site/base.css"), panel = read("admin/src/styles.css");

const SITE = {
  "--blue": "#2b6ca3", "--blue-deep": "#1f5485", "--blue-chart": "#17436a", "--blue-ink": "#17436a", "--granite": "#f0c7b8", "--shore": "#f8efeb",
  "--ink": "#323644", "--ink-soft": "#566274", "--line": "#d5cbc7", "--chart-lit": "#8db2cf", "--chart-light": "#c5d3df", "--alert": "#a12b1f",
};
const PANEL = {
  "--ink": "#151515", "--paper": "#ffffff", "--mist": "#f4f3f0", "--line": "#e3e0da", "--stone": "#6b665e",
  "--bronze": "#a56b3d", "--bronze-dk": "#86542d", "--ok": "#2f6b4f", "--err": "#a32020", "--warn-bg": "#fff6e5",
  "--field-line": "#8f8a82",
};

// Colour tokens (--name:#hex) of the first rule of a selector.
function tokens(src, selector = ":root") {
  const rule = src.match(new RegExp(`(?:^|\\n)${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`));
  assert.ok(rule, `no ${selector} block`);
  return Object.fromEntries([...rule[1].matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{3,6})\b/gi)].map(m => [m[1], m[2].toLowerCase().replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3")]));
}

// WCAG 2.x contrast ratio between two #rrggbb colours.
function contrast(a, b) {
  const lum = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function assertPairs(t, pairs, where) {
  for (const [fg, bg, min] of pairs) {
    assert.ok(t[fg] && t[bg], `${where} ${fg} on ${bg}: token missing`);
    assert.ok(contrast(t[fg], t[bg]) >= min, `${where} ${fg} on ${bg}: ${contrast(t[fg], t[bg]).toFixed(2)} < ${min}`);
  }
}

test("each palette is the agreed one: the website's, from the agency's letterhead, and the panel's", () => {
  const site = tokens(base), staff = tokens(panel);
  for (const [name, hex] of Object.entries(SITE)) assert.equal(site[name], hex, `site ${name}`);
  for (const [name, hex] of Object.entries(PANEL)) assert.equal(staff[name], hex, `panel ${name}`);
});

test("text pairs meet WCAG AA, on the pages of a business too", () => {
  const site = tokens(base);
  for (const [where, t] of [["site", site], ["trade", { ...site, ...tokens(base, ".trade") }]]) assertPairs(t, [
    ["--white", "--blue", 4.5], ["--white", "--blue-chart", 4.5], ["--white", "--blue-deep", 4.5], ["--ink", "--granite", 4.5], ["--ink", "--shore", 4.5], ["--ink-soft", "--shore", 4.5],
    ["--ink", "--white", 4.5], ["--ink-soft", "--white", 4.5], ["--ink", "--chart-light", 4.5], ["--blue", "--shore", 4.5], ["--alert", "--shore", 4.5], ["--alert", "--white", 4.5],
    ["--granite", "--blue", 3], ["--granite", "--blue-chart", 3], ["--blue", "--chart-light", 3],
  ], where);
  assertPairs({ ...tokens(panel), "field": "#fbfaf8" }, [["--stone", "--mist", 4.5], ["--stone", "--paper", 4.5], ["--bronze-dk", "--paper", 4.5], ["--field-line", "field", 3]], "panel");
});

test("the light accent of each palette is never a text colour", () => {
  for (const f of SHEETS) assert.doesNotMatch(read(f), /(^|[;{\s])color:\s*var\(--granite\)/m, f);
  assert.doesNotMatch(panel, /(^|[;{\s])color:\s*var\(--bronze\)/m);
});

// Guard the site's editorial copy; comments are not visible UI.
const code = src => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
test("visible copy has no en or em dash", () => {
  for (const f of ["site/index.html", ...SHEETS, "site/pages.js", "site/apply.js"]) assert.doesNotMatch(code(read(f)), /[–—]/, f);
});
test("the script closes the menu at the width where the CSS unfolds it", () => {
  const folded = +base.match(/@media \(max-width: (\d+)px\) \{\s*\.menu-btn, nav\.main a\.nav-more \{ display: inline-flex; \}/)[1];
  assert.ok(read("site/nav.js").includes(`(min-width:${folded + 1}px)`));
});
test("the not-found page is a copy of the website's sprite, header and footer, on the same sheet", () => {
  for (const [from, to] of [['<svg class="sprite"', "</svg>\n"], ['<header class="top sea">', "</header>"], ['<footer class="foot sea">', "</footer>"], ['<meta name="theme-color"', "crossorigin>"]]) {
    const piece = html => { const i = html.indexOf(from); assert.ok(i > 0, from); return html.slice(i, html.indexOf(to, i)); };
    assert.equal(piece(lost), piece(index), from);
  }
  assert.deepEqual([...lost.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]), ["/base.css"]);
});
test("the private pages and the alert pages, which stand alone, wear the website's logo and colours", () => {
  const logo = index.match(/<symbol id="logo"[^>]*>(.*?)<\/symbol>/s)[1], site = { ...tokens(base), "--white": "#ffffff" };
  for (const f of ["site/presentation.html", "site/rental-application.html", "site/repair-report.html", "server/saved-searches.js"]) {
    const page = read(f);
    assert.ok(page.includes(logo), `${f}: the logo of index.html`);
    assert.doesNotMatch(page, /border-radius:\s*[1-9]|text-transform|Tenor|Montserrat/, f);
    if (f.endsWith(".html")) for (const [name, hex] of Object.entries(tokens(page))) assert.equal(hex, site[name], `${f} ${name}`);
  }
});
test("the fonts are the website's own and their licences travel with them", () => {
  const files = [...base.matchAll(/url\(\/assets\/fonts\/([\w-]+)\.woff2\)/g)].map(m => m[1]), there = fs.readdirSync(path.join(__dirname, "../site/assets/fonts"));
  assert.deepEqual(there.sort(), files.flatMap(f => [`${f}-OFL.txt`, `${f}.woff2`]).sort(), "no file without a use, none missing");
  for (const f of files) assert.match(read(`site/assets/fonts/${f}-OFL.txt`), /SIL Open Font License, Version 1\.1/);
  assert.doesNotMatch(SHEETS.map(read).join(""), /https?:\/\/(?!www\.w3\.org)/, "nothing from a third party");
});
test("no decorative arrows in CSS content", () => {
  assert.doesNotMatch(SHEETS.map(read).join(""), /content:\s*"[^"]*[→↗]/);
});
test("the photos that wait do so only with JavaScript: without it, WebKit goes down", () => {
  const waits = SHEETS.flatMap(f => read(f).split("\n").filter(line => line.includes("animation: wait")));
  assert.equal(waits.length, 2);
  for (const line of waits) assert.match(line, /^@media [^{]*\(scripting: enabled\)/);
  assert.match(read("site/catalog.css"), /\(scripting: none\) \{[^\n]*\.strip \.icon \{ transition: none; \}/, "nor the arrow of the bar of parishes");
});
test("the spaces of every sheet come from the scale", () => {
  for (const f of SHEETS) {
    const loose = [...code(read(f)).matchAll(/(?<![\w-])(?:margin|padding|gap|row-gap|column-gap)[\w-]*:\s*[^;}]+/g)].map(m => m[0]).filter(d => /(?<![\w.])-?(?!0px)[\d.]+px/.test(d));
    assert.deepEqual(loose, [], `${f}: a variable of :root (--t0 to --t4, --s1 to --s3) or a sum of two`);
  }
});
test("no title has a small label over it", () => {
  for (const f of ["site/pages.js", "site/index.html", ...SHEETS]) assert.doesNotMatch(read(f), /eyebrow/, f);
});
