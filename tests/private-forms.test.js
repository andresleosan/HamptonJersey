// Run: node --test tests/private-forms.test.js
// The pages a client opens with a private link, in jsdom with a made-up API: 999 is read before any form, what is wrong is said beside
// its question and leaves when it is answered, and what is sent stays as it was.
const {test, afterEach} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {JSDOM} = require("jsdom");

const read = f => readFileSync(join(__dirname, "../site", f), "utf8");
const tick = () => new Promise(r => setTimeout(r, 15));
const windows = [];
afterEach(() => windows.splice(0).forEach(w => w.close()));

// api(url, sent): [status, body]. The page's module runs as a script, after fields.js as in the page.
async function open(name, api, hash = "") {
  const html = read(`${name}.html`), inline = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(html.indexOf('<script src="/fields.js">') < html.indexOf('<script type="module"'), "fields.js comes first");
  const asked = [], body = html.match(/<body>([\s\S]*?)<script/)[1];
  const {window: w} = new JSDOM(`<body>${body}<script>${read("fields.js")}</script><script>${inline ?? read(`${name}.js`)}</script></body>`,
    {url: `https://example.test/${name}${hash}`, runScripts: "dangerously", pretendToBeVisual: true, beforeParse(w) {
      w.crypto.randomUUID ??= () => "00000000-0000-4000-8000-000000000000";
      w.Element.prototype.scrollIntoView = () => {};
      w.fetch = async (url, o = {}) => {
        const sent = o.body && JSON.parse(o.body); asked.push({url, sent});
        const [status, answer] = api(url, sent);
        return {ok: status < 400, status, json: async () => answer};
      };
    }});
  windows.push(w);
  await tick();
  const $ = s => w.document.querySelector(s);
  return {w, $, asked, says: () => [...w.document.querySelectorAll(".field-err")].map(e => e.textContent),
    write: (name, value) => { const c = $(`[name="${name}"]`); c.value = value; c.dispatchEvent(new w.Event("input", {bubbles: true})); },
    press: text => [...w.document.querySelectorAll("button")].find(b => b.textContent === text).click(),
    send: async () => { $("form").dispatchEvent(new w.Event("submit", {bubbles: true, cancelable: true})); await tick(); }};
}
const beside = (p, name) => { const c = p.$(`[name="${name}"]`), id = c.getAttribute("aria-describedby");
  assert.equal(c.getAttribute("aria-invalid"), "true", `${name} is marked`);
  return c.closest(".field").querySelector(`#${id}`).textContent; };

test("a repair: 999 is read first at every step, before the form and its errors, and not in the foot", async () => {
  const first = p => { const link = p.$("main a[href='tel:999']"), card = p.$("main .card");
    assert.equal(link.parentElement.textContent, "If anyone is in danger, call 999 first."); assert.equal(card.firstElementChild, link.parentElement); };
  let session = false;
  const p = await open("repair-report", url => url.endsWith("challenge") ? [202, {challenge_id: "c"}] : url.endsWith("verify") ? (session = true, [200, {}])
    : url === "/api/repair-report" ? [200, {address: "1 Synthetic Lane", reports_left: 10}] : [200, {}], "#token");
  first(p); // before asking for the code
  await p.send(); first(p);
  p.write("code", "123456"); await p.send(); assert.ok(session);
  first(p); await p.send(); assert.equal(p.$(".form-errors p").textContent, "Please check these 2 answers"); first(p);
  first(await open("repair-report", () => [200, {address: "1 Synthetic Lane", reports_left: 0}]));
  first(await open("repair-report", () => [404, {}]));
  assert.doesNotMatch(p.$("footer").textContent, /999/);
});

test("a repair: each error is beside its question, leaves when it is answered, and the report sent is the same as ever", async () => {
  const p = await open("repair-report", (url, sent) => sent ? [200, {receipt: {id: "ab12cd34-0"}}] : [200, {address: "1 Synthetic Lane", reports_left: 10}]);
  await p.send();
  assert.equal(beside(p, "title"), "Say what needs repairing."); assert.equal(beside(p, "urgency"), "Choose how urgent it is.");
  p.write("title", "Kitchen tap leaking"); assert.deepEqual(p.says(), ["Choose how urgent it is."]);
  assert.equal(p.$("[name=title]").hasAttribute("aria-invalid"), false);
  p.$("[name=urgency][value=routine]").click(); assert.deepEqual(p.says(), []);
  await p.send();
  const {operation_id, ...sent} = p.asked.at(-1).sent;
  assert.ok(operation_id); assert.deepEqual(sent, {title: "Kitchen tap leaking", detail: "", urgency: "routine"});
});

test("a wrong code is said beside the code and leaves when it is corrected; a failed network, over the buttons", async () => {
  for (const name of ["repair-report", "rental-application"]) {
    let down = false;
    const p = await open(name, url => { if (down) throw Error("network"); return url.endsWith("challenge") ? [202, {challenge_id: "c"}] : url.endsWith("verify") ? [400, {error: "That code is not right."}] : [200, {}]; }, "#token");
    await p.send(); p.write("code", "000000"); await p.send();
    assert.equal(beside(p, "code"), "That code is not right.");
    p.write("code", "000001"); assert.deepEqual(p.says(), []);
    down = true; await p.send(); assert.match(p.$("[role=alert]").textContent, /^We could not connect/); assert.deepEqual(p.says(), []);
  }
});

test("a rental application: the work, and each answer the server refuses, are said beside their own question", async () => {
  let answer = [400, {fields: {income_1: "Enter whole pounds.", reference_0: "Give the referee.", guarantor: "Give the guarantor.", dependants: "Enter a number."}}];
  const p = await open("rental-application", (url, sent) => sent ? answer : [200, {status: "draft", address: "1 Synthetic Lane", rent: 1950, revision: 1}]);
  await p.send();
  assert.equal(beside(p, "work"), "Choose your work situation."); assert.equal(p.w.document.activeElement.name, "work"); assert.equal(p.asked.length, 1, "nothing sent");
  p.$("[name=work][value=employed]").click(); assert.deepEqual(p.says(), []);
  p.press("Add another income"); p.press("Add a referee");
  p.write("amount-2", "lots"); p.write("period-2", "annual"); p.write("ref-name-2", "Synthetic Referee"); // the first row is left empty: it is not sent
  p.$("[name=has-guarantor]").click(); p.write("guarantor-email", "g@example.test"); p.write("dependants", "x");
  await p.send();
  assert.equal(beside(p, "amount-2"), "Enter whole pounds."); assert.equal(beside(p, "ref-email-2"), "Give the referee.");
  assert.equal(beside(p, "guarantor-name"), "Give the guarantor."); assert.equal(beside(p, "dependants"), "Enter a number.");
  assert.equal(p.says().length, 4); assert.equal(p.w.document.activeElement.className, "form-errors"); assert.equal(p.$("[role=alert]").textContent, "");
  assert.deepEqual(p.asked.at(-1).sent.answers.references, [{kind: "landlord", name: "Synthetic Referee", email: ""}]);
  assert.deepEqual(p.asked.at(-1).sent.answers.incomes.map(i => i.period), ["monthly", "annual"], "with no amount, no period is asked for");
  p.write("amount-2", "200"); assert.equal(p.says().length, 3);
  // How often it is paid is never supposed: a year's pay would go in as a month's.
  p.write("period-2", ""); answer = [400, {fields: {income_1: "Choose how often it is paid."}}]; await p.send();
  assert.equal(p.asked.at(-1).sent.answers.incomes[1].period, ""); assert.equal(beside(p, "period-2"), "Choose how often it is paid.");
  answer = [400, {fields: {incomes: "Add from 1 to 4 incomes."}}]; await p.send(); // about no field in particular
  assert.equal(p.$("[role=alert]").textContent, "Add from 1 to 4 incomes.");
});

test("a selection: the missing answer is asked for beside the answers of its home; facts go with commas and keep their numbers", async () => {
  const home = id => ({match_id: id, choice: null, photos: [], listing: {title: `Synthetic home ${id}`, operation: "rent", rent: 1950, location: "St Helier", bedrooms: 1, bathrooms: 2}});
  const p = await open("presentation", (url, sent) => sent ? [200, {}] : url.endsWith("options") ? [200, {options: [home(1), home(2)]}] : [404, {}]);
  assert.equal(p.$(".facts").textContent, "St Helier, 1\u00a0bedroom, 2\u00a0bathrooms");
  await p.send();
  assert.equal(beside(p, "choice-1"), "Choose an answer first."); assert.equal(p.says().length, 1);
  p.$("[name=choice-1]").click(); assert.deepEqual(p.says(), []);
  await p.send(); assert.deepEqual(p.asked.at(-1).sent, {match_id: 1, choice: "interested", reason: ""});
});
