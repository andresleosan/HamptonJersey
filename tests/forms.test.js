// Run: node --test tests/forms.test.js
// The valuation form (site/owner.js), the alerts and the chat, in jsdom with a made-up API: nothing written is ever lost, "Sending…"
// always ends, and nobody ends up with two requests. The viewing form has its own file (booking.test.js).
const {test, afterEach} = require("node:test");
const assert = require("./loose-assert.cjs");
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
      w.confirm = () => assert.fail("no window of the browser's own");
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
  assert.match(p.$(".confirm").textContent, /Thank you\. We\shave your request\./);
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
  assert.match(p.$(".confirm").textContent, /Your contact details07797 123456, alex@example\.test.*Not right\? Call 01534 727582/, "the receipt says how we will answer");
  assert.ok(p.$(".confirm").textContent.includes("12\u00a0Example Road, St\u00a0Helier"), "a number and its street, St and its saint, stay together");
});

test("valuation: a privacy notice that changed meanwhile is said, and the next try carries the new one", async () => {
  let v = "v1";
  const p = await valuation((url, o) => url.endsWith("availability") ? [200, {available: true, privacy_version: v}] : o.sent.privacy_version === "v2" ? [201, {ok: true}] : [409, {error: "Privacy notice changed. Please reload and review it."}]);
  await p.mount(); p.fill(); v = "v2"; await p.send();
  assert.match(p.$(".form-status").textContent, /privacy notice has just changed.*still here/);
  assert.deepEqual(p.kept(), ALL);
  await p.send(); assert.ok(p.$(".confirm"));
});

test("valuation: the home named on /sell opens the form, is already in its address and is deleted as it is read", async () => {
  const {valuations} = await import("../server/content/services.js");
  const request = valuations.html.match(/<section class="ask land" id="request"[\s\S]*?<\/section>/)[0].replace('<script data-shell src="/arrival.js"></script>', `<script>${read("arrival.js")}</script>`);
  const open = async left => {
    const p = page("owner.js", url => url.endsWith("availability") ? OPEN : [201, {ok: true}], {html: request, before: w => { w.sessionStorage.setItem("hampton-home", left); w.HTMLCanvasElement.prototype.getContext = () => null; }});
    assert.equal(p.w.sessionStorage.getItem("hampton-home"), null, "deleted before the form is even drawn");
    await p.w.mountOwner(p.$("#request"), O); return p;
  };
  const shown = p => p.$(".your-place").hidden ? null : [p.$(".your-place .voice").textContent, p.$(".named-home").textContent, p.$(".your-place .on")?.getAttribute("class") ?? ""];
  const p = await open(JSON.stringify({parish: "St Saviour", name: "La <b>Rocque</b>"}));
  assert.deepEqual(shown(p), ["Your home in St Saviour", "La <b>Rocque</b>", "p-st-saviour on"]);
  assert.deepEqual([p.$("[name=address]").value, p.$("[name=operation]:checked").value], ["La <b>Rocque</b>, St Saviour", "sale"], "and it is for sale");
  const only = await open(JSON.stringify({parish: "St Ouen", name: ""}));
  assert.deepEqual(shown(only), ["Your home in", "St Ouen", "p-st-ouen on"]);
  only.pick("[name=operation][value=sale]"); only.write("name", "Alex"); only.write("phone", "07797 123456"); only.write("email", "alex@example.test"); await only.send();
  assert.equal(only.$(".field-err").textContent, "Complete the address: name or number, street and parish", "a parish alone is not an address");
  assert.deepEqual(shown(await open(JSON.stringify({parish: "", name: "Joy"}))), ["Your home in Jersey", "Joy", ""]);
  for (const odd of ["{oops", "null", "7", '{"name":{},"parish":3}']) { const q = await open(odd); assert.deepEqual([shown(q), q.$("[name=address]").value], [null, ""], odd); }
});

test("valuation and alerts: whoever comes from a page about selling, or letting, finds that answered; nobody else does", async () => {
  const chosen = p => p.$("[name=operation]:checked")?.value ?? null, from = hash => w => { w.location.hash = hash; };
  for (const [hash, answer] of [["#sell", "sale"], ["#let", "rent"], ["#request", null], ["#constructor", null]]) { const p = await valuation(() => OPEN, from(hash)); await p.mount(); assert.equal(chosen(p), answer, hash); }
  for (const [hash, answer, price] of [["#rent", "rent", "Maximum rent per month"], ["#sale", "buy", "Maximum price"], ["", null, "Maximum price"]]) {
    const p = page("alerts.js", () => [200, {available: true, privacy_version: "v1", options: OPTIONS}], {before: from(hash)}); await p.w.renderAlerts(p.$("#box"), {...O, esc: s => s});
    assert.deepEqual([chosen(p), p.$("[data-price]").textContent], [answer, price], hash);
  }
});

test("an empty answer and a wrong one are two messages; the list gets the focus and says how many", async () => {
  const p = await valuation(() => OPEN); await p.mount(); await p.send();
  assert.equal(p.w.document.activeElement, p.$(".form-errors"));
  assert.match(p.$(".form-errors p").textContent, /^Please check these 5 answers$/);
  p.fill(); p.write("phone", "077"); p.write("email", "alex@example"); await p.send();
  assert.deepEqual([...p.w.document.querySelectorAll(".form-errors li")].map(li => li.textContent), ["Check your email address: it should look like name@example.com", "Check your phone number: it looks too short"]);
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

// ---------- the alerts ----------
const OPTIONS = {parishes: ["St Helier"], property_types: [["flat", "Flat"]], operation: [["rent", "To Let"], ["buy", "To Buy"]]};
test("alerts: the thanks say to which address, and going back finds everything as it was", async () => {
  const p = page("alerts.js", url => url.endsWith("availability") ? [200, {available: true, privacy_version: "v1", options: OPTIONS}] : [202, {ok: true}]);
  await p.w.renderAlerts(p.$("#box"), {...O, esc: s => s});
  p.pick("[name=operation][value=rent]"); p.$("[name=operation][value=rent]").dispatchEvent(new p.w.Event("change", {bubbles: true}));
  assert.equal(p.$("[data-price]").textContent, "Maximum rent per month");
  p.write("email", "alex@exmaple.test"); p.pick("[name=consent]"); await p.send();
  assert.match(p.$(".confirm").textContent, /We sent a link to alex@exmaple\.test\. Open it within 7 days/);
  p.pick(".confirm .linkbtn");
  assert.deepEqual([p.$("[name=email]").value, p.$("[name=consent]").checked, p.$("button[type=submit]").disabled], ["alex@exmaple.test", true, false]);
});

// ---------- the chat ----------
const said = (id, role, text) => ({id, role, from: role === "team" ? "Joshua" : null, text, at: new Date().toISOString()});
async function chatPage(api, {wide = false, stored = false} = {}) {
  const p = page("chat.js", api, {html: '<button id="btn">Message us</button>', before: w => { w.wide = wide; if (stored) w.localStorage.setItem("hampton-chat", JSON.stringify({key: "k", at: Date.now(), seen: 0})); }});
  await p.w.init({...O, btn: p.$("#btn"), chatOn: true, listing: () => null}); await p.w.toggle(); await tick();
  p.start = () => { p.write("name", "Nina"); p.write("phone", "07797 123456"); p.write("text", "Is it still available?"); };
  return p;
}

test("chat: closed half way and opened again, it is as it was left; from 600 px it does not hold the page", async () => {
  const p = await chatPage(() => [404, {}], {wide: true});
  assert.equal(p.w.modal, undefined);
  p.start(); p.pick(".chat-close"); assert.equal(p.$("dialog").open, false);
  await p.w.toggle(); assert.equal(p.$("[name=text]").value, "Is it still available?");
  p.$("dialog").dispatchEvent(new p.w.KeyboardEvent("keydown", {key: "Escape", cancelable: true})); assert.equal(p.$("dialog").open, false);
  const phone = await chatPage(() => [404, {}]); assert.equal(phone.w.modal, true);
});

test("chat: an email or a phone is enough, what is missing is said before sending, and a failure keeps the message", async () => {
  const p = await chatPage(down);
  await p.send();
  assert.deepEqual([...p.w.document.querySelectorAll(".form-errors li")].map(li => li.textContent), ["Enter your name", "Enter your email or your phone number", "Write your message", "Tick the box once you have read the privacy notice"]);
  assert.equal(p.posts().length, 0);
  p.start(); assert.equal(p.$("#e-reach"), null, "either of the two answers it"); p.pick("[name=privacy]"); await p.send();
  assert.match(p.$(".form-status").textContent, /could not confirm that your message arrived.*still here.*01534 727582/);
  assert.deepEqual([p.$("form").method, p.$("[name=text]").value], ["post", "Is it still available?"]);
});

test("chat: a phone without its area code is said before sending", async () => {
  const p = await chatPage(down); p.start(); p.pick("[name=privacy]"); p.write("phone", "727582"); await p.send();
  assert.deepEqual([p.$(".field-err").textContent, p.posts().length], ["Start with the area code, like 01534 or 07797", 0]);
});

test("chat: a chat that ends while the visitor writes leaves what was written in the new form", async () => {
  let alive = true;
  const p = await chatPage(() => alive ? [200, {listing: null, messages: [said(1, "visitor", "Hello")]}] : [401, {error: "This chat has ended. Start a new one."}], {stored: true});
  p.write("text", "I would also like"); alive = false; await p.w.refreshChat();
  assert.match(p.$(".chat-note").textContent, /has ended/);
  assert.equal(p.$(".chat-start [name=text]").value, "I would also like");
});

test("chat: a message without an answer is looked for in the conversation before it is offered again", async () => {
  const log = [said(1, "visitor", "Hello")]; let arrives = true;
  const p = await chatPage((url, o) => { if (o.method !== "POST") return [200, {listing: null, messages: [...log]}]; if (arrives) log.push(said(2, "visitor", o.sent.text)); return down(); }, {stored: true});
  p.write("text", "Tuesday?"); await p.send();
  assert.deepEqual([p.$("[name=text]").value, p.$(".form-status").textContent, p.w.document.querySelectorAll(".chat-log li").length], ["", "", 2]);
  arrives = false; p.write("text", "Or Friday?"); await p.send();
  assert.match(p.$(".form-status").textContent, /still here: try again/); assert.equal(p.$("[name=text]").value, "Or Friday?");
});

test("chat: ending it can be undone where it is said, and deleting it is asked again, never in a window of the browser", async () => {
  const p = await chatPage((url, o) => o.method === "DELETE" ? [204, null] : [200, {listing: null, messages: [said(1, "visitor", "Hello")]}], {stored: true});
  p.pick("[data-end]");
  assert.match(p.$(".chat-note").textContent, /removed from this device.*Undo/); assert.equal(p.w.localStorage.getItem("hampton-chat"), null);
  p.pick(".chat-note button"); await tick();
  assert.equal(p.w.document.querySelectorAll(".chat-log li").length, 1); assert.equal(JSON.parse(p.w.localStorage.getItem("hampton-chat")).key, "k");
  p.pick("[data-delete]"); assert.equal(p.asked.some(a => a.method === "DELETE"), false);
  p.pick("[data-sure]"); await tick(); assert.match(p.$(".chat-note").textContent, /was deleted/);
});

test("without the anti-spam key it is said before anybody writes: the valuation and the alerts", async () => {
  const p = await valuation(() => OPEN); await p.w.mountOwner(p.$("#box"), {...O, tsKey: null}); await tick();
  assert.match(p.$(".notice").textContent, /can’t take your details online right now\. Please call us on 01534 727582/); assert.equal(p.$("form"), null);
  const a = page("alerts.js", () => [200, {available: true, privacy_version: "v1", options: OPTIONS}]); await a.w.renderAlerts(a.$("#box"), {...O, tsKey: null, esc: s => s});
  assert.match(a.$(".notice").textContent, /can’t take your details online/);
});
