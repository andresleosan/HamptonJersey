// The viewing form (site/booking.js) and what the forms share (site/fields.js), in jsdom with a made-up API.
const {test, afterEach} = require("node:test");
const assert = require("./loose-assert.cjs");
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

// before(w): the window, before its scripts. free(url): the availability it answers with, or an error.
async function open(pre, {tsKey = "key", answer, free = () => null, before = () => {}, pub = [HOME]} = {}) {
  const sent = [], asked = []; let taken = false;
  const {window: w} = new JSDOM(`<div id="slot"></div>${["lib.js", "pages.js", "fields.js", "booking.js"].map(f => `<script>${read(f)}</script>`).join("")}`,
    {url: "https://example.test/", runScripts: "dangerously", pretendToBeVisual: true, beforeParse(w) {
      w.IntersectionObserver = class { constructor(cb) { this.cb = cb; } disconnect() {} observe() { this.cb([{isIntersecting: true}], this); } };
      w.Element.prototype.scrollIntoView = () => {};
      w.turnstile = {render(el, o) { w.widget = o; el.innerHTML = '<input type="hidden" name="cf-turnstile-response" value="token">'; return "w"; }, reset() { w.resets = (w.resets ?? 0) + 1; }};
      w.fetch = async (url, o) => {
        if (!o?.body) { asked.push(url); const own = free(url); return {ok: true, json: async () => own ?? slots(taken)}; }
        sent.push(JSON.parse(o.body)); const [status, body] = await answer(sent.length); taken = status === 409;
        return {ok: status < 400, status, json: async () => body};
      };
      before(w);
    }});
  windows.push(w);
  const slot = w.document.querySelector("#slot"), $ = s => slot.querySelector(s);
  w.bookViewing(slot, pre, {PUB: pub, TEAM, tsKey, tsReady: Promise.resolve()}); await tick();
  return {w, $, sent, asked, press: s => $(s).click(), send: async () => { $("form").dispatchEvent(new w.Event("submit", {bubbles: true, cancelable: true})); await tick(); },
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
  assert.deepEqual(said(), ["Choose a day", "Enter your name", "Enter your email address"]);
  assert.equal(w.document.activeElement, $(".form-errors"), "the list gets the focus");
  assert.deepEqual([$("[name=name]").getAttribute("aria-invalid"), $(`#${$("[name=name]").getAttribute("aria-describedby")}`).textContent], ["true", "Enter your name"]);
  assert.equal($("[name=phone]").value, "07797 123456");
  press("[name=date]"); await tick();
  assert.deepEqual(said(), ["Enter your name", "Enter your email address"], "an answered field leaves the list");
  write("name", "Alex Example"); write("email", "alex@"); await send();
  assert.deepEqual(said(), ["Choose a time", "Check your email address: it should look like name@example.com"]);
  press("[name=time][value='10:30']"); write("email", "alex@example.test");
  assert.equal($(".form-errors").textContent, "");
  await send(); await send();
  assert.equal(sent.length, 1, "it cannot be sent twice");
  assert.deepEqual([$("button[type=submit]").textContent, $("button[type=submit]").disabled], ["Sending…", true]);
  assert.deepEqual(sent[0], {listing_id: "HE-R001", negotiator_id: 2, kind: "In person", date: "2027-01-04", time: "10:30",
    name: "Alex Example", email: "alex@example.test", phone: "07797 123456", turnstile: "token"});
  release(); await tick();
  assert.match($(".confirm").textContent, /Thank you\. We\shave your request\.\s*Joshua Franco will contact you to confirm the viewing\./);
  assert.ok($(".confirm img[src='/assets/team/joshua-franco.jpg']"), "with who answers");
  assert.equal(w.document.activeElement, $(".confirm"));
});

test("a time taken meanwhile: the day stays, the time is asked for again and nothing typed is lost; a server out of reach leaves the phone", async () => {
  const {w, $, press, send, write, said} = await open({}, {answer: async n => { if (n === 1) return [409, {error: "That time was just booked. Please choose another."}]; throw new TypeError(); }});
  assert.deepEqual([...$("select").options].map(o => o.textContent), ["General enquiry or valuation", "Le <Bernage>, £500,000"]);
  press("[name=negotiator][value='2']"); press("[name=date]"); press("[name=time][value='10:30']"); write("name", "Alex"); write("email", "a@example.test");
  await send();
  assert.deepEqual([said(), $(".field-err").textContent], [[], "That time has just been taken. Please choose another: the rest of your answers are still here."], "one alone is said once, under its field");
  assert.deepEqual([$("[name=date]:checked").value, $("[name=time]:checked"), $("[name=time][value='10:30']").disabled, $("[name=name]").value, w.resets], ["2027-01-04", null, true, "Alex", 1]);
  press("[name=time][value='10:00']"); await send();
  assert.match($(".form-status").textContent, /did not reach us\. Your answers are still here.*01534 727582/);
  assert.deepEqual([$("[name=name]").value, $("button[type=submit]").disabled, $("button[type=submit]").textContent], ["Alex", false, "Request an appointment"]);
});

test("without the anti-spam key nobody fills in a form that cannot be sent; the check is the small one where the usual does not fit", async () => {
  const {$} = await open({prop: "HE-R001"}, {tsKey: null});
  assert.equal($("form").dataset.closed, "all");
  assert.match($(".form-status").textContent, /Please call 01534 727582/);
  const {w} = await open({prop: "HE-R001"}); // jsdom gives every box a width of 0
  assert.deepEqual([w.widget.size, w.widget.theme], ["compact", "light"]);
});

test("the first free time is said before anything is asked, and pressing it chooses its day and time", async () => {
  const {$, press} = await open({prop: "HE-R001", agent: "Joshua Franco"});
  assert.match($(".next-free").textContent, /^Next free viewing: Monday 4 January, 10:00$/);
  assert.ok($(".next-free").compareDocumentPosition($(".agents")) & 4, "over the agents");
  press("[data-next]");
  assert.deepEqual([$("[name=date]:checked").value, $("[name=time]:checked").value], ["2027-01-04", "10:00"]);
  press("[name=negotiator][value='1']"); // nothing free with this one: it says with whom there is
  assert.match($(".next-free").textContent, /^Next free viewing: Monday 4 January, 10:00 with Joshua Franco$/);
  press("[data-next]"); assert.equal($("[name=negotiator]:checked").value, "2");
});

test("a bank holiday is never offered as the next free time, and can still be chosen; a general enquiry has a time, not a viewing", async () => {
  const free = () => ({negotiators: slots().negotiators, days: [{date: "2026-12-26", holiday: true, slots: {1: [{time: "10:00", booked: false}]}}, {date: "2026-12-29", slots: {1: [{time: "11:00", booked: false}]}}]});
  const {w, $, press} = await open({prop: "HE-R001"}, {free});
  w.document.body.insertAdjacentHTML("beforeend", "<p data-next-free></p>"); press("[name=negotiator][value='2']"); press("[name=negotiator][value='1']");
  assert.deepEqual([$(".next-free").textContent, w.document.querySelector("[data-next-free]").textContent], Array(2).fill("Next free viewing: Tuesday 29 December, 11:00"));
  assert.deepEqual([...w.document.querySelectorAll("[name=date]")].map(r => [r.value, r.disabled]), [["2026-12-26", false], ["2026-12-29", false]]);
  assert.equal((await open({}, {free})).$(".next-free").textContent, "Next free time: Tuesday 29 December, 11:00");
  assert.equal($("[name=date]").getAttribute("aria-label"), "Saturday 26 December, bank holiday");
});

test("the bank holidays with a free time are said in one line, and only those", async () => {
  const day = (date, holiday, booked = false) => ({date, holiday, slots: {1: [{time: "10:00", booked}], 2: []}});
  const said = async days => (await open({}, {free: () => ({negotiators: slots().negotiators, days})})).$("[data-holidays]").textContent.replaceAll("\u00a0", " ");
  assert.equal(await said([day("2026-12-26", true), day("2026-12-28", true), day("2026-12-29")]), "26 and 28 December are bank holidays.");
  assert.equal(await said([day("2026-12-28", true), day("2027-01-01", true)]), "28 December and 1 January are bank holidays.");
  assert.equal(await said([day("2026-12-26", true, true), day("2026-12-28", true)]), "28 December is a bank holiday.");
  assert.equal(await said([day("2026-12-26", true, true), day("2026-12-29")]), "");
  const {$, press} = await open({}, {free: () => ({negotiators: slots().negotiators, days: [day("2026-12-26", true)]})});
  press("[name=negotiator][value='2']"); assert.equal($("[data-holidays]").textContent, "", "nothing free with this agent");
});

test("another agent or another home keeps the day and the time while they are free, and says it when they are not", async () => {
  const other = {...HOME, id: "HE-R002", title: "Second"}, both = {...slots(), days: [{date: "2027-01-04", slots: {1: [{time: "10:00", booked: false}], 2: [{time: "10:00", booked: false}, {time: "10:30", booked: false}]}}]};
  const {w, $, press} = await open({}, {pub: [HOME, other], free: url => url.includes("HE-R002") ? slots(true) : both});
  const chosen = () => [$("[name=date]:checked")?.value, $("[name=time]:checked")?.value], home = async id => { $("select").value = id; $("select").dispatchEvent(new w.Event("change", {bubbles: true})); await tick(); };
  press("[name=negotiator][value='2']"); press("[name=date]"); press("[name=time][value='10:00']");
  press("[name=negotiator][value='1']"); assert.deepEqual(chosen(), ["2027-01-04", "10:00"]);
  press("[name=negotiator][value='2']"); press("[name=time][value='10:30']");
  await home("HE-R001"); assert.deepEqual(chosen(), ["2027-01-04", "10:30"], "another home");
  await home("HE-R002"); assert.deepEqual(chosen(), ["2027-01-04", undefined]);
  assert.match($(".when [role=status]").textContent, /10:30 is not free for this property\. Please choose another time\./);
  await home(""); press("[name=time][value='10:30']"); press("[name=negotiator][value='1']");
  assert.match($(".when [role=status]").textContent, /10:30 is not free with Gilberto Franco\./);
});

test("the times are Jersey's: who is on another clock reads theirs too, and the receipt says which it is", async t => {
  const zone = process.env.TZ; process.env.TZ = "Asia/Dubai"; t.after(() => { zone === undefined ? delete process.env.TZ : process.env.TZ = zone; });
  const {w, $, press, write, send} = await open({prop: "HE-R001", agent: "Joshua Franco"}, {answer: () => [201, {ok: true}]});
  press("[data-next]");
  assert.match($(".when").textContent, /Time in Jersey/);
  assert.match($(".when [role=status]").textContent, /10:00 in Jersey is 14:00 where you are\./);
  write("name", "Alex"); write("email", "alex@example.test"); await send();
  assert.match($(".confirm").textContent, /Monday 4 January, 10:00 in Jersey \(14:00 where you are\)/);
  assert.equal(w.eval("jerseyMoment('2027-07-05', '10:00').toISOString()"), "2027-07-05T09:00:00.000Z", "summer time");
});

test("a general enquiry has the words and the receipt of an appointment, not those of a viewing", async () => {
  const {w, $, press, write, send} = await open({}, {answer: () => [201, {ok: true}]});
  assert.equal($("button[type=submit]").textContent, "Request an appointment");
  assert.doesNotMatch($("form").textContent.replace($(".when").textContent, ""), /viewing|At the property/i);
  $("select").value = "HE-R001"; $("select").dispatchEvent(new w.Event("change", {bubbles: true})); await tick();
  assert.equal($("button[type=submit]").textContent, "Request a viewing"); assert.match($("form").textContent, /At the property with your agent/);
  $("select").value = ""; $("select").dispatchEvent(new w.Event("change", {bubbles: true})); await tick();
  press("[name=negotiator][value='2']"); press("[data-next]"); write("name", "Alex"); write("email", "alex@example.test"); write("phone", "07797 123456"); await send();
  assert.match($(".confirm").textContent, /confirm the appointment\.AboutGeneral enquiry or valuation/);
  assert.match($(".confirm").textContent, /Your contact detailsalex@example\.test, 07797 123456/);
  assert.doesNotMatch($(".confirm").textContent, /viewing|Property/);
});

test("while the request travels, choosing another day does not let a second one out", async () => {
  const {$, sent, press, write, send} = await open({prop: "HE-R001", agent: "Joshua Franco"}, {answer: () => new Promise(() => {})});
  press("[data-next]"); write("name", "Alex"); write("email", "alex@example.test"); await send();
  press("[name=date]"); press("[name=time][value='10:30']");
  assert.equal($("button[type=submit]").disabled, true);
  await send(); assert.equal(sent.length, 1);
});

test("a phone is optional but, given, it has to be one", async () => {
  const {$, sent, press, write, send} = await open({prop: "HE-R001", agent: "Joshua Franco"}, {answer: () => [201, {ok: true}]});
  press("[data-next]"); write("name", "Alex"); write("email", "alex@example.test"); write("phone", "0779"); await send();
  assert.deepEqual([$("#e-phone").textContent, sent.length], ["Check your phone number: it looks too short", 0]);
  write("phone", " "); await send(); assert.equal(sent.length, 1);
});

test("a tab open since yesterday: a day that no longer counts is said, others are asked for, and so they are on coming back to it", async () => {
  let days = slots().days;
  const {w, $, asked, press, write, send} = await open({prop: "HE-R001", agent: "Joshua Franco"}, {free: () => ({...slots(), days}),
    answer: () => { days = [{...days[0], date: "2027-01-06"}]; return [400, {fields: {date: "Choose a date from tomorrow, within 60 days"}}]; }});
  press("[data-next]"); write("name", "Alex"); write("email", "alex@example.test"); await send();
  assert.deepEqual([$(".field-err").textContent, $("[name=date]").value, $("[name=name]").value], ["That day can no longer be booked online. Please choose another.", "2027-01-06", "Alex"]);
  assert.ok($("[name=date]").closest("fieldset").contains($(".field-err")));
  assert.equal($("[data-times]").textContent, "Choose a day to see the free times.", "nothing is said of its time");
  const back = async today => { w.eval(`jerseyMoment; globalThis.Date = class extends Date { constructor(...a) { a.length ? super(...a) : super("${today}T12:00:00Z"); } }`); const n = asked.length; w.document.dispatchEvent(new w.Event("visibilitychange")); await tick(); return asked.length - n; };
  assert.equal(await back("2027-01-05"), 0, "still ahead");
  assert.equal(await back("2027-01-06"), 1); assert.equal($("[name=name]").value, "Alex");
  w.document.querySelector("#slot").remove(); assert.equal(await back("2027-01-06"), 0, "it has left the page");
});

test("a form that has left the page stops asking for the availability", async () => {
  const minute = [];
  const {w, $, asked} = await open({prop: "HE-R001"}, {before: w => { const real = w.setTimeout.bind(w); w.setTimeout = (f, ms) => ms === 60000 ? minute.push(f) : real(f, ms); }});
  const n = asked.length; w.document.querySelector("#slot").remove();
  for (const f of [...minute]) await f(); await tick();
  assert.deepEqual([n, asked.length, minute.length], [1, 1, 1]);
});

test("no answer to a request: if its time is now taken it may be ours, and nobody is sent to book another without a call", async () => {
  let gone = false;
  const {$, press, write, send} = await open({prop: "HE-R001", agent: "Joshua Franco"}, {answer: () => { gone = true; throw new TypeError(); }, free: () => slots(gone)});
  press("[name=date]"); press("[name=time][value='10:30']"); write("name", "Alex"); write("email", "alex@example.test"); await send();
  assert.match($(".form-status").textContent, /10:30 on Monday 4 January is now taken, perhaps by your own request\. Please call 01534 727582 before you choose another time/);
  assert.equal($("[name=name]").value, "Alex");
});

test("the free times cannot be asked for: what was typed stays in sight, with another try", async () => {
  let up = true;
  const {w, $, press, write} = await open({}, {free: () => { if (!up) throw new TypeError(); return null; }});
  press("[name=negotiator][value='2']"); press("[data-next]"); write("name", "Alex");
  up = false; $("select").dispatchEvent(new w.Event("change", {bubbles: true})); await tick();
  assert.deepEqual([$("form").dataset.closed, $("[name=name]").value], [undefined, "Alex"]);
  assert.match($(".agents").textContent, /We can’t see the free times right now\..*01534 727582/);
  up = true; press("[data-retry]"); await tick();
  assert.deepEqual([$("[name=date]:checked").value, $("[name=time]:checked").value], ["2027-01-04", "10:00"], "and the day chosen comes back");
});
