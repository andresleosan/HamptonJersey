// Run: node --test tests/forms.test.js
// The valuation form (site/owner.js), the alerts and the chat, in jsdom with a made-up API: nothing written is ever lost, "Sending…"
// always ends, and nobody ends up with two requests. The viewing form has its own file (booking.test.js).
const {test, afterEach} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {JSDOM} = require("jsdom");

const read = f => readFileSync(join(__dirname, "../site", f), "utf8");
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
const windows = [];
afterEach(() => windows.splice(0).forEach(w => w.close()));

// file: a module of the site, run as a script. api(url, options): [status, body], or an error for a network that fails.
function page(file, api, {html = '<div id="box"></div>', before = () => {}, shared = true} = {}) {
  const asked = [];
  const {window: w} = new JSDOM(`<body>${html}${shared ? `<script>${read("fields.js")}</script>` : ""}<script>${read(file).replace(/^export \{.*$/m, "").replace(/^export /gm, "")}</script></body>`,
    {url: "https://example.test/", runScripts: "dangerously", pretendToBeVisual: true, beforeParse(w) {
      w.turnstile = {render(el) { el.innerHTML = '<input type="hidden" name="cf-turnstile-response" value="token">'; return "w"; }, reset() {}, remove() {}};
      w.matchMedia = () => ({matches: w.wide ?? false});
      w.HTMLDialogElement.prototype.show = function () { this.open = true; };
      w.HTMLDialogElement.prototype.showModal = function () { this.open = true; w.modal = true; };
      w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event("close")); };
      w.Element.prototype.scrollIntoView = () => {};
      w.confirm = () => true;
      w.fetch = async (url, o = {}) => {
        const sent = o.body && JSON.parse(o.body); asked.push({url, method: o.method ?? "GET", sent, signal: o.signal});
        const [status, body] = await api(url, {...o, sent});
        return {ok: status < 400, status, json: async () => body};
      };
      before(w);
    }});
  windows.push(w);
  const $ = s => w.document.querySelector(s);
  return {w, $, asked, posts: () => asked.filter(a => a.method === "POST"),
    write: (name, value) => { const c = $(`[name=${name}]`); c.value = value; c.dispatchEvent(new w.Event("input", {bubbles: true})); },
    pick: s => $(s).click(), send: async () => { $("form").dispatchEvent(new w.Event("submit", {bubbles: true, cancelable: true})); await tick(); }};
}
const O = {tsKey: "key", tsReady: Promise.resolve()};
const down = () => { throw new TypeError("Failed to fetch"); };

// ---------- the valuation ----------
const OPEN = [200, {available: true, privacy_version: "v1"}];
async function valuation(api, before) {
  const p = page("owner.js", api, {before});
  p.w.eval('document.querySelector("#box").innerHTML = "<h2>Ask</h2><p class=before>Send us these details</p>" + ownerForm(true)');
  p.mount = () => p.w.mountOwner(p.$("#box"), O);
  p.fill = () => { p.write("address", "12 Example Road, St Helier"); p.pick("[name=operation][value=sale]"); p.write("name", "Alex Example"); p.write("phone", "07797 123456"); p.write("email", "alex@example.test"); };
  p.kept = () => ["address", "name", "phone", "email"].map(n => p.$(`[name=${n}]`)?.value);
  return p;
}
const ALL = ["12 Example Road, St Helier", "Alex Example", "07797 123456", "alex@example.test"];

test("valuation: a check that fails never takes away what the owner has written, and sending asks again", async () => {
  let answer = down;
  const p = await valuation(url => url.endsWith("availability") ? answer() : [201, {ok: true}]);
  p.fill(); await p.mount(); await tick();
  assert.deepEqual(p.kept(), ALL, "the form stays with its answers");
  await p.send();
  assert.equal(p.posts().length, 0);
  assert.match(p.$(".form-status").textContent, /Your answers are still here.*01534 727582/);
  assert.deepEqual([p.kept(), p.$("button[type=submit]").disabled], [ALL, false], "and it can be tried again");
  answer = () => OPEN; await p.send();
  assert.deepEqual(p.posts().map(a => [a.sent.privacy_version, a.sent.address]), [["v1", ALL[0]]]);
  assert.match(p.$(".confirm").textContent, /Thank you, Alex Example\./);
});

test("valuation: closed, it says whom to call; with something written, beside the button and without touching it", async () => {
  const shut = () => [200, {available: false}];
  const empty = await valuation(shut); await empty.mount(); await tick();
  assert.deepEqual([empty.$("form"), empty.$(".before")], [null, null]);
  assert.match(empty.$(".notice").textContent, /call us on 01534 727582/);
  const written = await valuation(shut); written.fill(); await written.mount(); await tick();
  assert.deepEqual(written.kept(), ALL);
  assert.match(written.$(".form-status").textContent, /call us on 01534 727582.*still here/);
});

test("valuation: without an answer the same request goes again under the same number, so it counts once; new details are asked about", async () => {
  let n = 0;
  const p = await valuation(url => url.endsWith("availability") ? OPEN : ++n < 3 ? (n === 1 ? down() : [503, {error: "No"}]) : [200, {ok: true}]);
  await p.mount(); p.fill();
  await p.send(); assert.match(p.$(".form-status").textContent, /could not confirm that your request arrived.*count as one request/);
  await p.send(); assert.match(p.$(".form-status").textContent, /We could not send it\. Your answers are still here/);
  p.write("name", "Alex Changed"); await p.send();
  assert.equal(p.posts().length, 2, "changed details are not sent until the owner says so");
  p.write("name", "Alex Example"); await p.send();
  assert.equal(new Set(p.posts().map(a => a.sent.request_id)).size, 1);
  assert.match(p.$(".confirm").textContent, /We will use07797 123456 or alex@example\.test.*Not right\? Call 01534 727582/, "the receipt says how we will answer");
});

test("valuation: a privacy notice that changed meanwhile is said, and the next try carries the new one", async () => {
  let v = "v1";
  const p = await valuation((url, o) => url.endsWith("availability") ? [200, {available: true, privacy_version: v}] : o.sent.privacy_version === "v2" ? [201, {ok: true}] : [409, {error: "Privacy notice changed. Please reload and review it."}]);
  await p.mount(); p.fill(); v = "v2"; await p.send();
  assert.match(p.$(".form-status").textContent, /privacy notice has just changed.*still here/);
  assert.deepEqual(p.kept(), ALL);
  await p.send(); assert.ok(p.$(".confirm"));
});

test("valuation: the home named on /sell is already written, and its parish alone is not an address", async () => {
  const open = kept => valuation(url => url.endsWith("availability") ? OPEN : [201, {ok: true}], w => w.sessionStorage.setItem("hampton-home", kept));
  const p = await open(JSON.stringify({parish: "St Saviour", name: "La Rocque"})); await p.mount();
  assert.equal(p.$("[name=address]").value, "La Rocque, St Saviour");
  p.fill(); await p.send(); assert.equal(p.w.sessionStorage.getItem("hampton-home"), null, "it goes once it is sent");
  const only = await open(JSON.stringify({parish: "St Saviour", name: ""})); await only.mount(); only.fill(); only.write("address", "St Saviour"); await only.send();
  assert.equal(only.$(".field-err").textContent, "Add the name or number of the property, and its street");
  for (const odd of ["{oops", "null", "7"]) { const q = await open(odd); await q.mount(); assert.equal(q.$("[name=address]").value, "", odd); }
});

test("an empty answer and a wrong one are two messages; the list gets the focus and says how many", async () => {
  const p = await valuation(() => OPEN); await p.mount(); await p.send();
  assert.equal(p.w.document.activeElement, p.$(".form-errors"));
  assert.match(p.$(".form-errors p").textContent, /^Please check these 5 answers$/);
  p.fill(); p.write("phone", "077"); p.write("email", "alex@example"); await p.send();
  assert.deepEqual([...p.w.document.querySelectorAll(".form-errors li")].map(li => li.textContent), ["Check your phone number: it looks too short", "Check your email address: it should look like name@example.com"]);
});

test("a request that takes long says so, and is given up after 20 seconds", async () => {
  const timers = [], waits = [];
  const p = await valuation(url => url.endsWith("availability") ? OPEN : new Promise(() => {}), w => {
    const real = w.setTimeout.bind(w); w.setTimeout = (f, ms) => ms === 6000 ? timers.push(f) : real(f, ms);
    w.AbortSignal.timeout = ms => { waits.push(ms); return {ms}; }; });
  await p.mount(); p.fill(); await p.send();
  assert.deepEqual([p.$("button[type=submit]").textContent, p.$(".still").textContent, p.posts()[0].signal], ["Sending…", "", {ms: 20000}]);
  timers.forEach(f => f()); assert.equal(p.$(".still").textContent, "Still sending. Please keep this page open.");
});
