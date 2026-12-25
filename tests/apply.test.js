// Run: node --test tests/apply.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
require("../site/fields.js"); // as index.html and form-page.js do

// site/apply.js is a browser ES module next to a type-less package.json; importing its source as a data: URL loads
// it as ESM without Node's module-type warning.
const src = fs.readFileSync(path.join(__dirname, "..", "site", "apply.js"), "utf8");

test("commercial form carries its own amounts and does not send home criteria", async () => {
  const { toBody } = await load();
  const b = toBody(answers({ search_category: "commercial", commercial_kind: "both", commercial_use: "Retail",
    area_min: "50", area_max: "100", area_unit: "sqm", commercial_rent: "12,000", commercial_rent_period: "year",
    commercial_premium: "20,000", bedrooms_min: "2" }));
  assert.equal(b.search_category, "commercial");
  assert.equal(b.commercial_rent, 12000);
  assert.equal(b.commercial_rent_period, "year");
  assert.equal(b.commercial_premium, 20000);
  assert.equal(b.bedrooms_min, undefined);
  assert.equal(toBody(answers({ search_category: "residential", commercial_use: "Retail" })).commercial_use, undefined);
});

test("both operations submit separate rent and purchase budgets", async () => {
  const { toBody } = await load();
  const b = toBody(answers({ operation: "both", budget_max_rent: "2,000", budget_max_buy: "650,000" }));
  assert.deepEqual(b.searches, [{ operation: "rent", budget_max: 2000 }, { operation: "buy", budget_max: 650000 }]);
  const commercial = toBody(answers({ search_category: "commercial", operation: "both", budget_max_rent: "2000", budget_max_buy: "650000" }));
  assert.deepEqual(commercial.searches, [{ operation: "rent" }, { operation: "buy" }]);
});

test("both operations with a must-have budget validate as known separate ceilings", async () => {
  const {toBody}=await load();
  const {validateApplicant}=await import('../server/applicants.js');
  const b=toBody(answers({operation:'both',budget_max_rent:'2000',budget_max_buy:'500000',parking_spaces:'0',pets:['none'],
    name:'Combined search',email:'combined@example.test',phone:'07797000123',privacy:['yes'],
    requirement_priorities:{version:1,values:{budget:'must'},unknown:[]}}));
  assert.equal(b.requirement_priorities.unknown.includes('budget'),false);
  for(const search of b.searches){
    const r=validateApplicant({...b,...search},{publicForm:true});
    assert.equal(r.errors,undefined,JSON.stringify(r.errors));
    assert.equal(r.value.applicant.budget_max,search.budget_max);
    assert.equal(JSON.parse(r.value.applicant.requirement_priorities).values.budget,'must');
  }
});
const load = () => import("data:text/javascript," + encodeURIComponent(src.replaceAll('"./requirements.js"', JSON.stringify(require("node:url").pathToFileURL(path.join(__dirname,"../site/requirements.js")).href)) + "\nexport { checkStep, wizard };"));

// What the wizard reads from the form: text as strings, radios as one value or "", checkbox groups as lists.
const answers = o => ({
  operation: "rent", parishes_wanted: [], parishes_excluded: [], near: "", property_types: [], bedrooms_min: "2",
  bedrooms_ideal: "", bathrooms_min: "", parking_spaces: "", outdoor: [], furnished: "", pets: [], pets_cat: "1",
  pets_dog: "1", pets_other: "1", budget_max: "", budget_min: "", budget_stretch: "", move_in_date: "",
  lease_term_months: "", buyer_position: "", mortgage_aip: "", housing_status: "", household_adults: "",
  household_children: "", name: "", email: "", phone: "", preferred_channel: "", best_time: "", requirements: "",
  privacy: [], marketing: [], ...o,
});

test("the details step refuses reversed ranges and missing area units before continuing", async () => {
  const { checkStep } = await load();
  assert.ok(checkStep(2, answers({ search_category: "commercial", area_min: "100", area_max: "50", area_unit: "sqm" })).area_max);
  assert.ok(checkStep(2, answers({ search_category: "commercial", area_min: "50", area_unit: "" })).area_unit);
  assert.ok(checkStep(2, answers({ search_category: "commercial", area_min: "0", area_unit: "sqm" })).area_min);
  assert.ok(checkStep(2, answers({ search_category: "commercial", area_max: "100000001", area_unit: "sqft" })).area_max);
  assert.ok(checkStep(2, answers({ search_category: "residential", bedrooms_min: "4", bedrooms_max: "2" })).bedrooms_max);
  assert.ok(checkStep(2, answers({ search_category: "residential", bedrooms_min: "21" })).bedrooms_min);
  assert.deepEqual(checkStep(2, answers({ search_category: "residential", bedrooms_min: "0", bedrooms_max: "2" })), {});
});

test("amounts that contradict each other are said in their own step, in the words the server uses", async () => {
  const { checkStep, toBody } = await load(), { validateApplicant } = await import("../server/applicants.js");
  const a = answers({ operation: "buy", budget_max: "500,000", budget_min: "600,000", budget_stretch: "450,000" });
  const { budget_min, budget_stretch } = validateApplicant(toBody(a), { publicForm: true }).errors;
  assert.deepEqual(checkStep(4, a), { budget_min, budget_stretch });
  assert.match(budget_min, /the most you would pay/);
  assert.deepEqual(checkStep(4, { ...a, budget_min: "500000", budget_stretch: "500000" }), {});
  assert.equal(checkStep(4, { ...a, budget_max: "abc" }).budget_min, undefined, "with no amount to compare, only that one is wrong");
});

test("empty answers are left out, never sent as 0", async () => {
  const { toBody } = await load();
  assert.deepEqual(toBody(answers({ budget_max: "£1,500" })),
    { operation: "rent", bedrooms_min: 2, budget_max: 1500, privacy: false, marketing: false });
});

test("numbers lose £, commas and spaces; parking None stays 0", async () => {
  const { toBody } = await load();
  const b = toBody(answers({ operation: "buy", budget_max: "£ 650,000", budget_min: "500000", budget_stretch: "700 000",
    parking_spaces: "0", household_adults: "2" }));
  assert.equal(b.budget_max, 650000);
  assert.equal(b.budget_min, 500000);
  assert.equal(b.budget_stretch, 700000);
  assert.equal(b.parking_spaces, 0);
  assert.equal(b.household_adults, 2);
  // Not a number: sent as typed, so the server explains what it expects.
  assert.equal(toBody(answers({ budget_max: "1.5k" })).budget_max, "1.5k");
});

test("lists stay lists and pets go as {kind, count}", async () => {
  const { toBody } = await load();
  const b = toBody(answers({ parishes_wanted: ["St Helier", "St Brelade"], property_types: ["flat"],
    pets: ["cat", "dog"], pets_cat: "2", pets_dog: "1" }));
  assert.deepEqual(b.parishes_wanted, ["St Helier", "St Brelade"]);
  assert.deepEqual(b.property_types, ["flat"]);
  assert.deepEqual(b.pets, [{ kind: "cat", count: 2 }, { kind: "dog", count: 1 }]);
  assert.deepEqual(toBody(answers({ pets: ["none"] })).pets, [{ kind: "none" }]);
});

test("only the chosen operation's own fields are sent", async () => {
  const { toBody } = await load();
  const both = { furnished: "yes", lease_term_months: "12", buyer_position: "cash", mortgage_aip: "yes" };
  const rent = toBody(answers(both)), buy = toBody(answers({ ...both, operation: "buy" }));
  assert.deepEqual([rent.furnished, rent.lease_term_months, rent.buyer_position, rent.mortgage_aip], ["yes", 12, undefined, undefined]);
  assert.deepEqual([buy.furnished, buy.lease_term_months, buy.buyer_position, buy.mortgage_aip], [undefined, undefined, "cash", "yes"]);
});

test("contact text is trimmed and consents are booleans", async () => {
  const { toBody } = await load();
  const b = toBody(answers({ name: "  Jane Le Brocq ", email: " Jane@Example.je ", phone: "07797 123456",
    privacy: ["yes"], marketing: [] }));
  assert.equal(b.name, "Jane Le Brocq");
  assert.equal(b.email, "Jane@Example.je");
  assert.equal(b.phone, "07797 123456");
  assert.equal(b.privacy, true);
  assert.equal(b.marketing, false);
});

test("viewing options prevent advancing with invalid or overlapping times and are sent as local preferences", async () => {
  const { checkStep, toBody } = await load();
  const valid = [{ day: 1, start: "09:00", end: "12:00" }, { day: 1, start: "13:00", end: "15:00" }];
  const a = answers({ budget_max: "2000", viewing_availability: valid });
  assert.deepEqual(checkStep(4, a), {});
  assert.deepEqual(toBody(a).viewing_availability, valid);
  assert.ok(checkStep(4, { ...a, viewing_availability: [{ day: 1, start: "12:00", end: "09:00" }] }).viewing_availability);
  assert.ok(checkStep(4, { ...a, viewing_availability: [valid[0], { day: 1, start: "11:00", end: "14:00" }] }).viewing_availability);
});

test('Must-have off keeps the value and children ages keep unknown distinct from baby', async () => {
  const {toBody}=await load();
  const b=toBody(answers({parking_spaces:'2',pets:['dog'],pets_dog:'2',household_children_status:'known',household_children:'3',household_children_ages:['0','7',''],
    requirement_priorities:{version:1,values:{parking:'preferred',pets:'must',children:'must'},unknown:[]}}));
  assert.equal(b.parking_spaces,2); assert.deepEqual(b.pets,[{kind:'dog',count:2}]);
  assert.equal(b.requirement_priorities.values.parking,'preferred');
  assert.deepEqual(b.household_children_ages,[0,7,null]);
});
test('unknown parking/pets are explicit, and hidden priorities do not leak across category/operation',async()=>{
  const {toBody}=await load(), p={version:1,values:{parking:'must',pets:'preferred',furnished:'must'},unknown:[]};
  const b=toBody(answers({parking_spaces:'unknown',pets:['unknown'],requirement_priorities:p}));
  assert.equal(b.parking_spaces,undefined);assert.equal(b.pets,undefined);
  assert.ok(b.requirement_priorities.unknown.includes('parking'));assert.ok(b.requirement_priorities.unknown.includes('pets'));
  const commercial=toBody(answers({search_category:'commercial',requirement_priorities:p,household_children:'1',household_children_ages:['7']}));
  assert.equal(commercial.requirement_priorities,undefined);assert.equal(commercial.household_children_ages,undefined);
  assert.equal(toBody(answers({operation:'buy',requirement_priorities:p})).requirement_priorities.values.furnished,undefined);
});

test('the confirmation is the same accessible receipt regardless of registration or matching details', async () => {
  const { JSDOM } = require('jsdom');
  const { showRegistrationConfirmation } = await load();
  const outputs = [];
  for (const response of [{ ok:true }, { ok:true, duplicate:true, matches:['SYNTHETIC PRIVATE MARKER'] }]) {
    const dom = new JSDOM('<!doctype html><main></main>');
    const body = dom.window.document.querySelector('main');
    showRegistrationConfirmation(body, response);
    const receipt = body.querySelector('[role=status]');
    assert.equal(dom.window.document.activeElement, receipt);
    assert.equal(receipt.querySelector('h2').textContent, 'Thank you. We\u00a0have your search.');
    // REG-12: says the search is active and what happens next, with no promise of availability, count or prior-contact hint.
    assert.deepEqual([...receipt.querySelectorAll('p')].map(p => p.textContent), [
      'We will be in touch within one working day, and will ask about anything we need to check. If you are new to us, we start looking straight away. If you have registered before, we will compare this search with your earlier one before we start.']);
    assert.doesNotMatch(receipt.textContent, /\d|match|found|already|on file|viewing/i);
    assert.equal(receipt.querySelector('a').getAttribute('href'), '/properties');
    assert.equal(receipt.textContent.includes('SYNTHETIC PRIVATE MARKER'), false);
    outputs.push(receipt.outerHTML);
  }
  assert.equal(outputs[0], outputs[1]);
});

test('the wizard gives new, repeated and commercial submissions the same one-day receipt', async () => {
  const { JSDOM } = require('jsdom');
  const { OPTIONS } = await import('../server/applicants.js');
  const { wizard } = await load();
  const originals = Object.fromEntries(['window','document','sessionStorage','fetch','jerseyToday'].map(k => [k,globalThis[k]]));
  const receipts = [];
  try {
    for (const {commercial,response} of [
      {commercial:false,response:{ok:true}},
      {commercial:false,response:{ok:true,duplicate:true,name:'SYNTHETIC PRIVATE MARKER',matches:['SYNTHETIC PRIVATE MARKER']}},
      {commercial:true,response:{ok:true}},
    ]) {
      const dom = new JSDOM('<!doctype html><main class="apply"><div class="apply-body"></div></main>',{url:'https://example.test/'});
      globalThis.window = dom.window; globalThis.document = dom.window.document;
      globalThis.sessionStorage = dom.window.sessionStorage;
      globalThis.jerseyToday = () => '2026-11-13';
      globalThis.fetch = async (url,options) => url === '/api/applicants/options'
        ? {ok:true,json:async()=>OPTIONS} : {ok:true,json:async()=>response};
      dom.window.turnstile = {render(container) {
        const input = dom.window.document.createElement('input'); input.name='cf-turnstile-response'; input.value='synthetic';
        container.append(input); return 'fixture';
      },remove(){},reset(){}};
      wizard(dom.window.document.querySelector('.apply-body'), OPTIONS, {esc:s=>String(s),tsKey:'synthetic',tsReady:Promise.resolve()});
      const form = dom.window.document.querySelector('.apply form'); assert.ok(form);
      const choice = (name,value) => { const el=form.querySelector(`[name="${name}"][value="${value}"]`); assert.ok(el); el.click(); };
      const fill = (name,value) => {const el=form.querySelector(`[name="${name}"]`);el.value=value;el.dispatchEvent(new dom.window.Event('input',{bubbles:true}));};
      const next=()=>form.querySelector('button[type=submit]').click();
      choice('search_category',commercial?'commercial':'residential');
      if(commercial) choice('commercial_kind','property');
      choice('operation',commercial?'rent':'both'); next();
      choice('area_answer','any'); next(); if(!commercial) choice('bedrooms_min','2'); next();
      // Who looks for premises is not taken through the steps of a home.
      if(!commercial) { choice('parking_spaces','unknown'); choice('pets','unknown'); next(); fill('budget_max_rent','2000');fill('budget_max_buy','500000'); }
      next(); if(!commercial) { form.querySelector('[data-must="parking"]').click(); next(); }
      assert.equal(form.querySelectorAll('fieldset.step')[6].hidden,false); fill('name','Synthetic Person'); fill('email','synthetic@example.test'); fill('phone','07797000997');
      choice('privacy','yes'); await new Promise(setImmediate); next(); await new Promise(setImmediate);
      const receipt=dom.window.document.querySelector('.confirm'); assert.ok(receipt,'valid fixture reaches receipt');
      const on=receipt.querySelector('.btn'); assert.equal(on.getAttribute('href'),commercial?'/properties/commercial':'/properties','the way on is to what they asked for'); on.remove();
      receipts.push(receipt.textContent.replace(/\s+/g,' ').trim());
      dom.window.close();
    }
    assert.ok(receipts.every(receipt=>receipt===receipts[0]));
    assert.match(receipts[0],/we will be in touch within one working day/i);
    assert.match(receipts[0],/If you are new to us, we start looking straight away/);
    assert.doesNotMatch(receipts[0],/matches found|SYNTHETIC PRIVATE MARKER/i);
  } finally {
    for(const [key,value] of Object.entries(originals)) {
      if(value===undefined) delete globalThis[key]; else globalThis[key]=value;
    }
  }
});

test('the search in words says what was answered, and nothing before that', async () => {
  const { searchWords } = await load();
  const words = o => searchWords(answers({ bedrooms_min: "", operation: "", ...o })).map(p => p.text).join("").replaceAll("\u00a0", " ");
  assert.equal(words({}), "");
  assert.equal(words({ search_category: "residential" }), "A home");
  assert.equal(words({ search_category: "residential", operation: "rent", area_answer: "selected", parishes_wanted: ["St Helier", "St Saviour"], property_types: ["flat"], bedrooms_min: "2",
    parking_spaces: "2", outdoor: ["garden"], furnished: "yes", pets: ["dog", "cat"], pets_cat: "2", budget_max: "1,900", budget_stretch: "2000", move_in_date: "2027-03-01" }),
  "A two-bedroom flat to rent in St Helier or St Saviour, with parking for two and a garden, furnished, where a dog and two cats are welcome, up to £1,900 a month (£2,000 at a stretch), from 1 March 2027");
  assert.equal(words({ search_category: "residential", operation: "both", area_answer: "any", parishes_excluded: ["Trinity"], property_types: ["house", "cottage"], bedrooms_min: "2", bedrooms_max: "4", pets: ["other"], budget_max_rent: "2000", budget_max_buy: "650000" }),
    "A two- to four-bedroom house or cottage to rent or buy anywhere in Jersey, but not in Trinity, where a pet is welcome, up to £2,000 a month to rent or £650,000 to buy");
  assert.equal(words({ search_category: "commercial", commercial_kind: "business", operation: "transfer", area_answer: "unknown", commercial_use: "a café", area_min: "50", area_unit: "sqm", commercial_premium: "60000", bedrooms_min: "2", pets: ["dog"] }),
    "A business to take over in Jersey, for a café, at least 50 square metres, up to £60,000 for the business");
  assert.equal(words({ search_category: "residential", bedrooms_min: "0", bedrooms_max: "0" }), "A studio");
});

test('without the anti-spam key the form is closed at its door, with the phone', async () => {
  const { JSDOM } = require('jsdom'), { renderApply } = await load(), old = globalThis.document, dom = new JSDOM('<main></main>');
  globalThis.document = dom.window.document;
  try {
    const body = dom.window.document.querySelector('main'); renderApply(body, { esc: String, tsKey: null, tsReady: Promise.resolve() });
    assert.ok(!body.querySelector('form')); assert.ok(body.querySelector('[role=alert] a[href="tel:+441534727582"]'));
  } finally { globalThis.document = old; }
});

// Runs f with the wizard on a page of its own; fetch: what the server answers.
async function onPage(f, fetch) {
  const { JSDOM } = require('jsdom'), { OPTIONS } = await import('../server/applicants.js'), { wizard, renderApply } = await load();
  const names = ['window', 'document', 'sessionStorage', 'fetch'], old = Object.fromEntries(names.map(k => [k, globalThis[k]]));
  const dom = new JSDOM('<!doctype html><main></main>', { url: 'https://example.test/' }), { document } = dom.window, main = document.querySelector('main');
  dom.window.turnstile = { render(box) { box.innerHTML = '<input name="cf-turnstile-response" value="x">'; return 'w'; }, reset() {}, remove() {} };
  Object.assign(globalThis, { window: dom.window, document, sessionStorage: dom.window.sessionStorage, fetch });
  const $ = s => main.querySelector(s), type = (n, v) => { const el = $(`[name="${n}"]`); el.value = v; el.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  try {
    await f({ $, main, document, renderApply, type, draw: () => wizard(main, OPTIONS, { esc: String, tsKey: 'x', tsReady: Promise.resolve() }), kept: () => JSON.parse(dom.window.sessionStorage.getItem('hampton-apply')).a,
      at: () => [...main.querySelectorAll('.step')].findIndex(s => !s.hidden), pick: (n, v) => $(`[name="${n}"][value="${v}"]`).click(), next: () => $('[type=submit]').click() });
  } finally { for (const k of names) old[k] === undefined ? delete globalThis[k] : globalThis[k] = old[k]; dom.window.close(); }
}

test('a phone as it is dialled inside Jersey is asked for its area code before it is sent', async () => {
  const { checkStep } = await load(), said = phone => checkStep(6, answers({ name: 'A', email: 'a@example.test', privacy: ['yes'], phone })).phone;
  assert.equal(checkStep(6, answers({ name: 'A', email: 'a@example', privacy: ['yes'], phone: '01534 727582' })).email, emailSlip('a@example'), 'the words of the other forms');
  assert.equal(said('727582'), 'Start with the area code, like 01534 or 07797');
  assert.equal(said(' '), 'Enter your phone number'); assert.equal(said('0779'), 'Check your phone number: it looks too short');
  // What the server takes is never stopped here.
  const { normalizePhone } = await import('../server/applicants.js');
  for (const phone of ['01534 727582', '(01534) 727582', '+44 1534 727582', '(+44) 1534 727582', '0033 6 12 34 56 78', ' 07797-123456'])
    assert.ok(normalizePhone(phone) && said(phone) === undefined, phone);
});

test('an optional answer of one choice can be taken back; a required one cannot', () => onPage(({ $, main, document, draw, pick, type, kept }) => {
  draw(); pick('search_category', 'residential'); pick('bedrooms_max', '2'); pick('bedrooms_ideal', '3');
  $('[data-clear=bedrooms_max]').click();
  assert.deepEqual([$('[name=bedrooms_max]:checked'), kept().bedrooms_max, kept().bedrooms_ideal], [null, '', '3']);
  assert.equal(document.activeElement, $('[name=bedrooms_max]'), 'the keyboard goes on from the question');
  pick('household_children_status', 'known'); type('household_children', '2'); $('[data-clear=household_children_status]').click();
  assert.deepEqual([$('[data-children-count]').hidden, $('[name=household_children]').value], [true, '']);
  const single = [...new Set([...main.querySelectorAll('[type=radio]')].filter(r => !r.required).map(r => r.name))];
  assert.deepEqual([...main.querySelectorAll('[data-clear]')].map(b => b.dataset.clear).sort(), single.sort());
  for (const b of main.querySelectorAll('[data-clear]')) assert.doesNotMatch(document.getElementById(b.closest('fieldset').getAttribute('aria-labelledby')).textContent, /Clear/, 'the name of the group is the question alone');
}));

test('from a page of homes to rent the first questions come answered, but never over what the person chose', () => onPage(({ $, main, draw, pick, at, next }) => {
  const hash = main.ownerDocument.defaultView.location, chosen = () => ['search_category', 'operation'].map(n => $(`[name=${n}]:checked`)?.value);
  for (const [from, want] of [['#rent', ['residential', 'rent']], ['#sale', ['residential', 'buy']], ['#business', ['commercial', undefined]], ['#parishes', [undefined, undefined]], ['#constructor', [undefined, undefined]]]) {
    hash.hash = from; main.ownerDocument.defaultView.sessionStorage.clear(); draw(); assert.deepEqual([chosen(), at()], [want, 0], from);
  }
  hash.hash = ''; main.ownerDocument.defaultView.sessionStorage.clear(); draw(); pick('search_category', 'commercial'); pick('operation', 'buy');
  hash.hash = '#rent'; draw(); assert.deepEqual(chosen(), ['commercial', 'buy']);
  // What a page answered is not theirs: the next page they come from answers again, until they touch it or go on.
  main.ownerDocument.defaultView.sessionStorage.clear();
  for (const [from, want] of [['#rent', ['residential', 'rent']], ['#sale', ['residential', 'buy']], ['#sale', ['residential', 'buy']], ['', [undefined, undefined]], ['#premises', ['commercial', 'rent']], ['#rent', ['residential', 'rent']]]) { hash.hash = from; draw(); assert.deepEqual(chosen(), want, from); }
  next(); assert.equal(at(), 1); hash.hash = '#sale'; draw(); assert.deepEqual([chosen(), at()], [['residential', 'rent'], 1], 'gone on with: theirs');
  $('.apply-actions [type=button]').click(); assert.equal(at(), 0); hash.hash = '#sale'; draw(); assert.deepEqual([chosen(), at()], [['residential', 'rent'], 0], 'and back at the first step too');
}));

test('on a phone the sentence is cut by whole ideas, and the rest is a press away', () => onPage(({ $, main, draw, pick, next, type }) => {
  const page = main.ownerDocument.createElement('article'); page.innerHTML = '<div class="page-head"><div></div></div>'; main.replaceWith(page); page.append(main);
  draw(); const voice = page.querySelector('.voice'), more = page.querySelector('.apply-said > button'), seen = () => [...voice.childNodes].filter(n => !n.classList?.contains('cut')).map(n => n.textContent).join('');
  Object.defineProperties(voice, { clientHeight: { get: () => 40 }, scrollHeight: { get: () => seen().length > 50 ? 60 : 40 } }); // two lines of 25 letters
  pick('search_category', 'residential'); pick('operation', 'rent'); next(); pick('area_answer', 'any'); next(); pick('bedrooms_min', '2'); next();
  assert.deepEqual([seen(), more.hidden], ['A two-bedroom home to rent anywhere in Jersey…', true], 'it fits');
  pick('parking_spaces', '0'); pick('pets', 'unknown'); next(); type('budget_max', '2000'); next();
  assert.deepEqual([seen(), more.hidden], ['A two-bedroom home to rent anywhere in Jersey…', false]);
  next(); assert.equal(seen(), 'A two-bedroom home to rent anywhere in Jersey…', 'nor a full stop where it is cut');
  more.click(); assert.equal(seen().replaceAll('\u00a0', ' '), 'A two-bedroom home to rent anywhere in Jersey, up to £2,000 a month.');
  more.click(); assert.equal(seen(), 'A two-bedroom home to rent anywhere in Jersey…');
}));

test('viewings are Monday to Saturday, and so are the days on offer', () => onPage(({ $, draw }) => {
  draw(); $('[data-add-slot]').click();
  assert.deepEqual([...$('[data-slot] select').options].map(o => `${o.value} ${o.textContent}`), ['1 Monday', '2 Tuesday', '3 Wednesday', '4 Thursday', '5 Friday', '6 Saturday']);
  assert.equal($('[data-slot] select').value, '1');
}));

test('no answer from the server: the page does not say that the search did not arrive', () => onPage(async ({ $, draw, pick, next, type, at }) => {
  draw(); pick('search_category', 'commercial'); pick('operation', 'rent'); next(); pick('area_answer', 'any'); next(); next(); next(); assert.equal(at(), 6);
  type('name', 'A'); type('email', 'a@example.test'); type('phone', '07797000997'); pick('privacy', 'yes'); await new Promise(setImmediate); next(); await new Promise(setImmediate);
  assert.equal($('.form-status').textContent, 'We could not confirm that your search arrived. Your answers are still here. Send them again, or call 01534 727582: if we already have your search, we will compare the two.');
}, async () => { throw new TypeError(); }));

test('neither of the two requests that open the form waits for ever', () => {
  const asked = [];
  return onPage(({ main, renderApply }) => { renderApply(main, { esc: String, tsKey: 'x', tsReady: Promise.resolve() }); assert.deepEqual(asked.map(o => !!o?.signal), [true, true]); },
    (url, o) => { asked.push(o); return new Promise(() => {}); });
});

test('the browser keeps which steps lose their answers on a reload, never the answers, and returns there saying so', async () => {
  const { JSDOM } = require('jsdom'), { OPTIONS } = await import('../server/applicants.js'), { wizard } = await load();
  const names = ['window', 'document', 'sessionStorage'], old = Object.fromEntries(names.map(k => [k, globalThis[k]]));
  const dom = new JSDOM('<!doctype html><main></main>', { url: 'https://example.test/' }), { document } = dom.window, main = document.querySelector('main');
  Object.assign(globalThis, { window: dom.window, document, sessionStorage: dom.window.sessionStorage });
  const at = () => [...main.querySelectorAll('.step')].findIndex(s => !s.hidden), pick = (n, v) => main.querySelector(`[name="${n}"][value="${v}"]`).click(), next = () => main.querySelector('[type=submit]').click();
  const type = (n, v) => { const el = main.querySelector(`[name="${n}"]`); el.value = v; el.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  const draw = () => wizard(main, OPTIONS, { esc: String, tsKey: 'x', tsReady: new Promise(() => {}) });
  try {
    draw(); pick('search_category', 'residential'); pick('operation', 'rent'); next(); pick('area_answer', 'any'); next(); pick('bedrooms_min', '2'); next();
    pick('parking_spaces', '0'); pick('pets', 'none'); next(); type('budget_max', '1500'); next();
    pick('housing_status', 'licensed_lease_only'); next(); type('name', 'Private Person'); assert.equal(at(), 6);
    const stored = dom.window.sessionStorage.getItem('hampton-apply');
    assert.doesNotMatch(stored, /Private Person|licensed_lease_only|housing_status/); assert.deepEqual(JSON.parse(stored).gone, [5, 6]);
    draw(); assert.equal(at(), 5); assert.match(main.querySelector('.apply-note').textContent, /We kept your search/);
    next(); assert.equal(at(), 6); draw(); assert.equal(at(), 6, 'what was left blank on purpose is not asked for again');
  } finally { for (const k of names) old[k] === undefined ? delete globalThis[k] : globalThis[k] = old[k]; }
});
