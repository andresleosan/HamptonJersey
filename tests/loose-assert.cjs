// assert, for what the public pages say: the words nb() (site/lib.js) keeps together at the end of a line are the same words, so both
// sides are read with ordinary spaces and hyphens.
const strict = require("node:assert/strict");
const loose = v => typeof v === "string" ? v.replace(/\u00a0|&nbsp;/g, " ").replace(/\u2011/g, "-")
  : Array.isArray(v) ? v.map(loose) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, loose(x)])) : v;
const both = check => (a, b, message) => check(loose(a), loose(b), message);
module.exports = Object.assign((...a) => strict(...a), strict, {equal: both(strict.equal), deepEqual: both(strict.deepEqual), match: (a, re, message) => strict.match(loose(a), re, message)});
