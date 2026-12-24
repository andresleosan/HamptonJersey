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
    assert.equal(receipt.querySelector('h2').textContent, 'Thank you. We have received your search request.');
    // REG-12: says the search is active and what happens next, with no promise of availability, count or prior-contact hint.
    assert.deepEqual([...receipt.querySelectorAll('p')].map(p => p.textContent), [
      'A new search is active straight away: we look for suitable properties while our team checks any missing details. If any of your contact details were registered with us before, the team will review this request alongside the earlier searches first.',
      "We'll be in touch within one working day and will ask about any details we need to confirm. We cannot promise that a suitable property is available now."]);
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
      if(!commercial) { choice('parking_spaces','unknown'); choice('pets','unknown'); form.querySelector('[data-must="parking"]').click(); }
      next();
      if(!commercial) {fill('budget_max_rent','2000');fill('budget_max_buy','500000');}
      next(); next(); fill('name','Synthetic Person'); fill('email','synthetic@example.test'); fill('phone','07797000997');
      choice('privacy','yes'); await new Promise(setImmediate); next(); await new Promise(setImmediate);
      const receipt=dom.window.document.querySelector('.confirm'); assert.ok(receipt,'valid fixture reaches receipt');
      receipts.push(receipt.textContent.replace(/\s+/g,' ').trim());
      dom.window.close();
    }
    assert.ok(receipts.every(receipt=>receipt===receipts[0]));
    assert.match(receipts[0],/we'll be in touch within one working day/i);
    assert.match(receipts[0],/A new search is active straight away/);
    assert.match(receipts[0],/cannot promise that a suitable property is available/);
    assert.doesNotMatch(receipts[0],/matches found|SYNTHETIC PRIVATE MARKER/i);
  } finally {
    for(const [key,value] of Object.entries(originals)) {
      if(value===undefined) delete globalThis[key]; else globalThis[key]=value;
    }
  }
});
