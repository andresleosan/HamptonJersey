// The viewing form (site/booking.js) and what the forms share (site/fields.js), in jsdom with a made-up API.
const {test, afterEach} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {JSDOM} = require("jsdom");

const read = f => readFileSync(join(__dirname, "../site", f), "utf8");
const HOME = {id: "HE-R001", title: "Le <Bernage>", operation: "sale", salePrice: 5e5, currency: "GBP", status: "For Sale"};
const TEAM = [{name: "Joshua Franco", role: "Negotiator", office: "01534 727582", photo: "/assets/team/joshua-franco.jpg"}];
const slots = taken => ({negotiators: [{id: 1, name: "Gilberto Franco", role: "MD"}, {id: 2, name: "Joshua Franco", role: "Negotiator"}],
  days: [{date: "2027-01-04", slots: {1: [], 2: [{time: "10:00", booked: false}, {time: "10:30", booked: taken}]}},
    {date: "2027-01-05", slots: {1: [], 2: []}}]});
const tick = () => new Promise(r => setTimeout(r, 5));

const windows = [];
afterEach(() => windows.splice(0).forEach(w => w.close())); // the form refreshes on a timer

async function open(pre, {tsKey = "key", answer} = {}) {
  const sent = []; let taken = false;
  const {window: w} = new JSDOM(`<div id="slot"></div>${["lib.js", "pages.js", "fields.js", "booking.js"].map(f => `<script>${read(f)}</script>`).join("")}`,
    {url: "https://example.test/", runScripts: "dangerously", pretendToBeVisual: true, beforeParse(w) {
      w.IntersectionObserver = class { constructor(cb) { this.cb = cb; } disconnect() {} observe() { this.cb([{isIntersecting: true}], this); } };
      w.turnstile = {render(el, o) { w.widget = o; el.innerHTML = '<input type="hidden" name="cf-turnstile-response" value="token">'; return "w"; }, reset() { w.resets = (w.resets ?? 0) + 1; }};
      w.fetch = async (url, o) => {
        if (!o) return {ok: true, json: async () => slots(taken)};
        sent.push(JSON.parse(o.body)); const [status, body] = await answer(sent.length); taken = status === 409;
        return {ok: status < 400, status, json: async () => body};
      };
    }});
  windows.push(w);
  const slot = w.document.querySelector("#slot"), $ = s => slot.querySelector(s);
  w.bookViewing(slot, pre, {PUB: [HOME], TEAM, tsKey, tsReady: Promise.resolve()}); await tick();
  return {w, $, sent, press: s => $(s).click(), send: async () => { $("form").dispatchEvent(new w.Event("submit", {bubbles: true, cancelable: true})); await tick(); },
    write: (name, value) => { const c = $(`[name=${name}]`); c.value = value; c.dispatchEvent(new w.Event("input", {bubbles: true})); },
    said: () => [...slot.querySelectorAll(".form-errors li")].map(li => li.textContent)};
}

test("on a listing: the home is not asked for, nobody chooses a day, and what is missing is said together and under each field", async () => {
  let release; const gate = new Promise(r => { release = r; });
  const {w, $, sent, press, send, write, said} = await open({prop: "HE-R001", agent: "Joshua Franco"}, {answer: async () => { await gate; return [201, {ok: true}]; }});
  assert.deepEqual([$("select"), $(".viewing-home").textContent, $("[name=negotiator]:checked").value], [null, "Le <Bernage> £500,000", "2"]);
  assert.equal($("[name=date]:checked"), null);
  assert.equal($("[name=date][value='2027-01-05']").disabled, true, "a day with nothing free");
  write("phone", "07797 123456");
  await send();
  assert.deepEqual(said(), ["Choose a day", "Enter your name", "Enter a valid email address"]);
  assert.equal(w.document.activeElement, $("[name=date]"), "the first one gets the focus");
  assert.deepEqual([$("[name=name]").getAttribute("aria-invalid"), $(`#${$("[name=name]").getAttribute("aria-describedby")}`).textContent], ["true", "Enter your name"]);
  assert.equal($("[name=phone]").value, "07797 123456");
  press("[name=date]"); await tick();
  assert.deepEqual(said(), ["Enter your name", "Enter a valid email address"], "an answered field leaves the list");
  write("name", "Alex Example"); write("email", "alex@"); await send();
  assert.deepEqual(said(), ["Choose a time", "Enter a valid email address"]);
  press("[name=time][value='10:30']"); write("email", "alex@example.test");
  assert.equal($(".form-errors").textContent, "");
  await send(); await send();
  assert.equal(sent.length, 1, "it cannot be sent twice");
  assert.deepEqual([$("button[type=submit]").textContent, $("button[type=submit]").disabled], ["Sending…", true]);
  assert.deepEqual(sent[0], {listing_id: "HE-R001", negotiator_id: 2, kind: "In person", date: "2027-01-04", time: "10:30",
    name: "Alex Example", email: "alex@example.test", phone: "07797 123456", turnstile: "token"});
  release(); await tick();
  assert.match($(".confirm").textContent, /Thank you, Alex Example\.\s*Joshua Franco will contact you to confirm the viewing\./);
  assert.ok($(".confirm img[src='/assets/team/joshua-franco.jpg']"), "with who answers");
  assert.equal(w.document.activeElement, $(".confirm"));
});

test("a time taken meanwhile: the day stays, the time is asked for again and nothing typed is lost; a server out of reach leaves the phone", async () => {
  const {w, $, press, send, write, said} = await open({}, {answer: async n => { if (n === 1) return [409, {error: "That time was just booked. Please choose another."}]; throw new TypeError(); }});
  assert.deepEqual([...$("select").options].map(o => o.textContent), ["General enquiry or valuation", "Le <Bernage>, £500,000"]);
  press("[name=negotiator][value='2']"); press("[name=date]"); press("[name=time][value='10:30']"); write("name", "Alex"); write("email", "a@example.test");
  await send();
  assert.deepEqual([said(), $(".field-err").textContent], [[], "That time was just booked. Please choose another."], "one alone is said once, under its field");
  assert.deepEqual([$("[name=date]:checked").value, $("[name=time]:checked"), $("[name=time][value='10:30']").disabled, $("[name=name]").value, w.resets], ["2027-01-04", null, true, "Alex", 1]);
  press("[name=time][value='10:00']"); await send();
  assert.match($(".form-status").textContent, /couldn’t reach our server\. Your details are still here\..*01534 727582/);
  assert.deepEqual([$("[name=name]").value, $("button[type=submit]").disabled, $("button[type=submit]").textContent], ["Alex", false, "Request viewing"]);
});

test("without the anti-spam key nobody fills in a form that cannot be sent; the check is the small one where the usual does not fit", async () => {
  const {$} = await open({prop: "HE-R001"}, {tsKey: null});
  assert.equal($("form").dataset.closed, "all");
  assert.match($(".form-status").textContent, /Please call 01534 727582/);
  const {w} = await open({prop: "HE-R001"}); // jsdom gives every box a width of 0
  assert.deepEqual([w.widget.size, w.widget.theme], ["compact", "light"]);
});
