import { CRITERIA, hasAnswer, hasHouseholdPets, notApplicable, prioritiesFor, budgetLimitNote } from "./requirements.js";
// "Register your search" (spec §5), on its page /register (server/content/forms.js draws the page; form-page.js imports
// this module). Values from the API or the visitor reach the page only through esc() or textContent.

const CALL = '<a class="num" href="tel:+441534727582">01534 727582</a>';
const STORE = "hampton-apply";
// As lib.js, which this page does not load.
const jerseyToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Jersey" }).format(new Date());

// The receipt is intentionally independent of the person's answers and of any matching result. REG-12: a new search
// is active as soon as it is saved, but the same words must stay true for a repeat and for someone whose phone or
// email is already on another contact: both only go to the team.
export function showRegistrationConfirmation(body) {
  thanks(body, { title: "Thank you. Your search is with our team.", who: "team",
    lead: "A new search is active straight away. If you have registered before, the team looks at it with your earlier one first. We will be in touch within one working day, and will ask about any details we need to confirm.",
    next: '<a class="btn ghost" href="/properties">See our properties</a>' });
}
// Answers kept in this tab so a reload loses nothing; personal details and consents never are (DESIGN.md).
const PRIVATE = ["name", "email", "phone", "preferred_channel", "best_time", "requirements", "housing_status", "privacy",
  "marketing", "viewing_availability", "preferred_language", "household_adults", "household_children", "household_children_status", "household_children_ages"];
const STEPS = [
  { title: "What are you looking for?", fields: ["operation", "search_category", "commercial_kind"] },
  { title: "Where?", fields: ["area_answer", "parishes_wanted", "preferred_parish", "parishes_excluded", "near"] },
  { title: "Property details", fields: ["property_types", "bedrooms_min", "bedrooms_max", "bedrooms_ideal", "bathrooms_min", "commercial_use", "area_min", "area_max", "area_unit"] },
  { title: "Parking, outdoor space and pets", fields: ["parking_spaces", "outdoor", "furnished", "pets", "pets_cat",
    "pets_dog", "pets_other", "requirement_priorities"] },
  { title: "Budget and timing", fields: ["viewing_availability", "budget_max", "budget_min", "budget_stretch", "budget_max_rent", "budget_max_buy", "move_in_date",
    "lease_term_months", "buyer_position", "mortgage_aip", "commercial_purchase", "commercial_rent", "commercial_rent_period", "commercial_premium", "commercial_expenses"] },
  { title: "Living in Jersey", fields: ["housing_status", "household_adults", "household_children_status", "household_children", "household_children_ages"] },
  { title: "About you", fields: ["name", "email", "phone", "preferred_channel", "best_time", "requirements", "preferred_language",
    "privacy", "marketing"] },
];
const FIELDS = new Set(STEPS.flatMap(s => s.fields));
const ONLY = { rent: ["furnished", "lease_term_months"], buy: ["buyer_position", "mortgage_aip"] };
const CHOICES = ["operation", "furnished", "buyer_position", "mortgage_aip", "housing_status", "household_children_status", "preferred_channel", "search_category", "commercial_kind", "area_unit", "commercial_rent_period", "area_answer", "preferred_parish"];
const TEXT = ["near", "move_in_date", "name", "email", "phone", "best_time", "requirements", "commercial_use", "preferred_language"];
const LISTS = ["parishes_wanted", "parishes_excluded", "property_types", "outdoor"];
const INTS = ["bedrooms_min", "bedrooms_max", "bedrooms_ideal", "bathrooms_min", "parking_spaces", "lease_term_months",
  "household_adults", "household_children", "pets_cat", "pets_dog", "pets_other"];
const MONEY = ["budget_min", "budget_max", "budget_stretch", "budget_max_rent", "budget_max_buy", "commercial_purchase", "commercial_rent", "commercial_premium", "commercial_expenses", "area_min", "area_max"];
const HOME_ONLY = ["property_types", "bedrooms_min", "bedrooms_max", "bedrooms_ideal", "bathrooms_min", "parking_spaces", "outdoor", "furnished", "pets", "household_adults", "household_children", "household_children_status", "housing_status", "budget_min", "budget_max", "budget_stretch", "lease_term_months", "buyer_position", "mortgage_aip"];
const COMMERCIAL_ONLY = ["commercial_kind", "commercial_use", "area_min", "area_max", "area_unit", "commercial_purchase", "commercial_rent", "commercial_rent_period", "commercial_premium", "commercial_expenses"];

// "£1,500" → 1500; empty → null (never 0); anything else stays text, for the check or the server to refuse.
const number = s => {
  const t = String(s ?? "").replace(/[£,\s]/g, "");
  return t === "" ? null : Number.isFinite(Number(t)) ? Number(t) : t;
};

// answers: {name: string | string[]} as read from the form (checkbox groups are lists). Returns the API body:
// empty answers are left out, numbers are numbers, and only the operation's own fields are sent.
export function toBody(a) {
  const b = {}, skip = a.operation === "both" ? [] : ONLY[a.operation === "rent" ? "buy" : "rent"];
  const put = (k, v) => {
    if (!skip.includes(k) && !(a.search_category === "commercial" && HOME_ONLY.includes(k))
      && !(a.search_category !== "commercial" && COMMERCIAL_ONLY.includes(k))
      && v != null && v !== "" && !(Array.isArray(v) && !v.length)) b[k] = v;
  };
  put("viewing_availability", a.viewing_availability);
  CHOICES.forEach(k => put(k, a[k]));
  TEXT.forEach(k => put(k, String(a[k] ?? "").trim()));
  LISTS.forEach(k => put(k, a[k]));
  INTS.filter(k => !k.startsWith("pets_")).forEach(k => { if (!(k === "parking_spaces" && a[k] === "unknown")) put(k, number(a[k])); });
  MONEY.filter(k => !["budget_max_rent", "budget_max_buy"].includes(k)).forEach(k => put(k, number(a[k])));
  if (a.operation === "both") {
    delete b.budget_min; delete b.budget_max; delete b.budget_stretch;
    b.searches = ["rent", "buy"].map(operation => ({ operation,
      ...(a.search_category === "commercial" ? {} : { budget_max: number(a[`budget_max_${operation}`]) }) }));
  }
  const pets = a.pets ?? [];
  if (!pets.includes("unknown")) put("pets", pets.includes("none") ? [{ kind: "none" }] : pets.map(kind => ({ kind, count: number(a[`pets_${kind}`]) })));
  if (a.requirement_priorities && a.search_category !== 'commercial') {
    const p={...a.requirement_priorities, values:{...a.requirement_priorities.values}, unknown:[]};
    for (const key of Object.keys(CRITERIA)) {
      const answered=key==='budget' && b.searches ? b.searches.every(search=>hasAnswer(key,search)) : hasAnswer(key,b);
      if ((key==='parking' && a.parking_spaces==='unknown') || (key==='pets' && pets.includes('unknown'))
        || (p.values[key]==='must' && !answered)) p.unknown.push(key);
    }
    b.requirement_priorities=prioritiesFor(p,{...b, operation:a.operation});
  }
  if (a.search_category !== 'commercial' && a.household_children_status === 'known' && Array.isArray(a.household_children_ages))
    b.household_children_ages=a.household_children_ages.map(number);
  b.privacy = (a.privacy ?? []).length > 0;
  b.marketing = (a.marketing ?? []).length > 0;
  return b;
}

// Help before Continue; the server checks everything again and its errors bring the visitor back to the step.
function checkStep(i, a) {
  const e = {}, missing = (k, msg) => { if (!String(a[k] ?? "").trim()) e[k] = msg; };
  const has = k => STEPS[i].fields.includes(k);
  if (has("viewing_availability") && a.viewing_availability?.length) {
    const slots = a.viewing_availability;
    const time = v => typeof v === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
    if (slots.length > 21 || slots.some(s => !time(s.start) || !time(s.end) || s.start >= s.end)
      || slots.some((s, i) => slots.slice(i + 1).some(t => s.day === t.day && s.start < t.end && t.start < s.end)))
      e.viewing_availability = "Choose valid, non-overlapping times with an end after the start (up to 21).";
  }
  if (has("operation")) missing("operation", "Choose to rent, to buy or both");
  if (has("search_category")) missing("search_category", "Choose what you are looking for");
  if (has('area_answer')) {
    if (!['selected','any','unknown'].includes(a.area_answer)) e.area_answer='Choose an area answer, or Not sure yet';
    if (a.area_answer==='selected' && !(a.parishes_wanted ?? []).length) e.parishes_wanted='Choose at least one parish';
    if (a.preferred_parish && !(a.parishes_wanted ?? []).includes(a.preferred_parish)) e.preferred_parish='Choose a preferred parish from the selected areas';
  }
  if (a.search_category !== "commercial" && has("bedrooms_min")) missing("bedrooms_min", "Choose the minimum bedrooms");
  if (a.search_category !== "commercial" && has("budget_max")) {
    if (a.operation === "both") { missing("budget_max_rent", "Enter your maximum rent"); missing("budget_max_buy", "Enter your maximum purchase price"); }
    else missing("budget_max", "Enter your maximum budget");
  }
  if (has('parking_spaces') && a.search_category !== 'commercial') {
    if (!String(a.parking_spaces ?? '').trim()) e.parking_spaces='Choose a number, None or Not sure';
    if (!(a.pets ?? []).length) e.pets='Tell us about pets, or choose Not sure';
  }
  if (has("household_children") && a.search_category !== "commercial" && a.household_children_status === "known")
    missing("household_children", "Enter the number of children, or 0 if none");
  if (has("name")) {
    missing("name", "Enter your name");
    missing("email", "Enter your email address");
    if (!e.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email.trim())) e.email = "Enter a valid email address";
    missing("phone", "Enter your mobile number");
    if (!(a.privacy ?? []).length) e.privacy = "Accept the privacy notice to continue";
  }
  for (const k of STEPS[i].fields) {
    if (a.search_category === "commercial" && (HOME_ONLY.includes(k) || k.startsWith("pets_"))) continue;
    if (a.search_category !== "commercial" && COMMERCIAL_ONLY.includes(k)) continue;
    if (["budget_max_rent", "budget_max_buy"].includes(k) && a.operation !== "both") continue;
    if (["budget_min", "budget_max", "budget_stretch"].includes(k) && a.operation === "both") continue;
    if (e[k] || (a.operation !== "both" && ONLY[a.operation === "rent" ? "buy" : "rent"].includes(k))) continue;
    if (k.startsWith("pets_") && !(a.pets ?? []).includes(k.slice(5))) continue;
    if (k === "parking_spaces" && a[k] === "unknown") continue;
    const n = number(a[k]);
    if (k.startsWith("pets_") && !(Number.isInteger(n) && n >= 1 && n <= 20)) e[k] = "Enter how many, from 1 to 20";
    else if (MONEY.includes(k) && typeof n === "string") e[k] = "Enter an amount in pounds, like 1,500";
    else if (INTS.includes(k) && typeof n === "string") e[k] = "Enter a whole number";
  }
  if (has("bedrooms_max") && a.search_category !== "commercial") {
    for (const k of ["bedrooms_min", "bedrooms_max"]) {
      const n = number(a[k]);
      if (n != null && !(Number.isInteger(n) && n >= 0 && n <= 20)) e[k] = "Enter a whole number from 0 to 20";
    }
    const min = number(a.bedrooms_min), max = number(a.bedrooms_max);
    if (!e.bedrooms_min && !e.bedrooms_max && min != null && max != null && min > max)
      e.bedrooms_max = "Maximum cannot be below minimum";
  }
  if (has("area_min") && a.search_category === "commercial") {
    for (const k of ["area_min", "area_max"]) {
      const n = number(a[k]);
      if (n != null && !(typeof n === "number" && n >= 0.01 && n <= 100000000)) e[k] = "Enter an area from 0.01 to 100,000,000";
    }
    const min = number(a.area_min), max = number(a.area_max);
    if ((min != null || max != null) && !a.area_unit) e.area_unit = "Choose an area unit";
    if (!e.area_min && !e.area_max && min != null && max != null && min > max)
      e.area_max = "Maximum cannot be below minimum";
  }
  return e;
}

const $ = (s, el) => el.querySelector(s);
const ICONS = { rent: "key", buy: "house", both: "plus", transfer: "shop" };
// The visitor's words: the options from the server say "To Let" and "To Buy", as the panel does.
const OP_WORD = { rent: "To rent", buy: "To buy" }, OP_NOTE = { transfer: "Take over a business" };

export function renderApply(body, { esc, tsKey, tsReady }) {
  body.innerHTML = '<p class="hint" role="status">Loading the form…</p>';
  fetch("/api/applicants/options").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(options => { if (document.contains(body)) wizard(body, options, { esc, tsKey, tsReady }); })
    .catch(() => {
      if (!document.contains(body)) return;
      body.innerHTML = `<div class="empty" role="alert"><p>We couldn’t load the form right now. Try again, or call us on ${CALL}.</p>
        <button class="btn ghost" type="button">Try again</button></div>`;
      $("button", body).addEventListener("click", () => renderApply(body, { esc, tsKey, tsReady }));
    });
}

function wizard(body, options, { esc, tsKey, tsReady }) {
  const list = k => (Array.isArray(options?.[k]) ? options[k].filter(x => Array.isArray(x) && x.length === 2) : []);
  // "(optional)" is set apart in lighter text so the question itself reads first; "(required)" is only for a screen reader, which
  // hears it from the field itself except in a group of choices.
  const opt = l => l.replace(" (optional)", " <i>(optional)</i>").replace(" (required)", "");
  const asks = l => opt(l) + (l.endsWith("(required)") ? '<span class="sr"> (required)</span>' : "");
  // One choice from a short scale is a row ("seg"); any number of choices, or long labels, are tiles.
  const pills = (name, items, type = "radio", req = false, cls = type === "checkbox" ? " tiles" : " seg") => `<div class="opts${cls}">${items.map(([v, l]) =>
    `<label><input type="${type}" name="${name}" value="${esc(v)}"${req ? " required" : ""}><span>${esc(l)}</span></label>`).join("")}</div>`;
  const keyFor = {area_answer:'area',property_types:'type',bedrooms_min:'bedrooms',bathrooms_min:'bathrooms',parking_spaces:'parking',furnished:'furnished',budget_max:'budget',budget_max_rent:'budget',budget_max_buy:'budget',move_in_date:'move_in_date',lease_term_months:'lease_term_months',near:'near',requirements:'requirements',household_children_status:'children'};
  const must = key => `<button type="button" class="req-switch" role="switch" aria-checked="false" data-must="${key}" aria-label="${esc(CRITERIA[key][0])} must-have"${key==='budget' ? ' aria-describedby="budget-limit"' : ''}><span>Must-have</span><span class="req-track" aria-hidden="true"></span><span class="req-state" aria-hidden="true">Off</span></button>`;
  const group = (name, legend, inner, only = "", hint = "") =>
    `<fieldset class="field"${only ? ` data-only="${only}"` : ""}>${keyFor[name] ? `<legend class="req-heading"><span>${asks(legend)}</span>${must(keyFor[name])}</legend>` : `<legend>${asks(legend)}</legend>`}${hint ? `<p class="hint">${hint}</p>` : ""}${inner}</fieldset>`;
  // label: the words, or {rent, buy} when they follow To Let or To Buy (sync).
  const input = (name, label, attrs = "", only = "", hint = "") => { const words = `<label for="f-${name}"${label.rent ? ` data-rent="${label.rent}" data-buy="${label.buy}"` : ""}>${opt(label.rent || label)}</label>`;
    return `<div class="field"${only ? ` data-only="${only}"` : ""}>${keyFor[name] ? `<div class="req-heading">${words}${must(keyFor[name])}</div>` : words}
    ${MONEY.includes(name) && !name.startsWith("area_") ? `<div class="money"><input id="f-${name}" name="${name}" ${attrs}></div>` : `<input id="f-${name}" name="${name}" ${attrs}>`}${hint ? `<small class="hint" id="h-${name}">${hint}</small>` : ""}</div>`; };
  const today = jerseyToday(), inTwoYears = `${Number(today.slice(0, 4)) + 2}${today.slice(4)}`;
  const count = `inputmode="numeric" autocomplete="off"`;
  const pets = list("pet_kinds").filter(([v]) => v !== "none");
  const money = (rent, buy, note) => ({ rent: `${rent} per month (${note})`, buy: `${buy} (${note})` });
  // The twelve parishes as real checkboxes and, beside them, the island the server left in the page: pressing it ticks them.
  const wanted = list("parishes").map(([v, l]) => `<label><input type="checkbox" name="parishes_wanted" data-p="${esc(v.toLowerCase().replace(/ /g, "-"))}" value="${esc(v)}"><span>${esc(l)}</span></label>`).join("");
  const island = document.getElementById("island")?.innerHTML ?? "";

  const steps = [
    group("search_category", "What are you searching for? (required)", pills("search_category", [["residential", "A home"], ["commercial", "Commercial property or a business"]], "radio", true, " tiles"))
      + `<div data-category="commercial">${group("commercial_kind", "Premises, a business, or both? (optional)", pills("commercial_kind", [["property", "Commercial property"], ["business", "A business"], ["both", "Both"]], "radio", false, " tiles"))}</div>`
      + group("operation", "To rent or to buy? (required)", `<div class="opts cards">${[...list("operation"), ["both", "Both"], ["transfer", "Business transfer"]].map(([v, l]) => `<label${v === "transfer" ? ' data-category="commercial"' : ""}><input type="radio" name="operation" value="${esc(v)}" required>
      <span><svg class="icon" aria-hidden="true" focusable="false"><use href="#i-${ICONS[v] || "house"}"/></svg><span class="words"><b>${esc(OP_WORD[v] || l)}</b>${OP_NOTE[v] ? `<small>${OP_NOTE[v]}</small>` : ""}</span></span></label>`).join("")}</div>`),
    group("area_answer", "Where would you consider? (required)", pills("area_answer", [["selected","Choose areas"],["any","Anywhere in Jersey"],["unknown","Not sure yet"]], "radio", true, ""))
      + `<div data-area-selected>${group("parishes_wanted", "Parishes you’d consider (required)", `<div class="pick-map lights"><div class="opts tiles">${wanted}</div>${island && `<div>${island}</div>`}</div>`)}
        <div class="field" data-area-preferred><label for="f-preferred_parish">Preferred parish <i>(optional)</i></label><select id="f-preferred_parish" name="preferred_parish"><option value="">No preference among these areas</option>${list("parishes").map(([v,l])=>`<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select></div></div>`
      // Rarely used, so it waits behind a link; it opens by itself when it already has an answer (sync).
      + `<details class="more"><summary class="linkbtn">Add parishes to avoid</summary>${group("parishes_excluded", "Parishes to avoid (optional)",
        pills("parishes_excluded", list("parishes"), "checkbox"))}</details>`
      + input("near", "Near somewhere in particular (optional)", `maxlength="200" placeholder="Your work, a school"`),
    `<div data-category="residential">${group("property_types", "Type of home (optional)", pills("property_types", list("property_types"), "checkbox"), "", "Choose as many as you like.")
      + group("bedrooms_min", "Bedrooms, at least (required)", pills("bedrooms_min", [[0, "Studio"], [1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5+"]], "radio", true))
      + group("bedrooms_max", "Bedrooms, at most (optional)", pills("bedrooms_max", [[0, "Studio"], [1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]], "radio"))
      + group("bedrooms_ideal", "Bedrooms, ideally (optional)", pills("bedrooms_ideal", [[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5+"]], "radio"))
      + group("bathrooms_min", "Bathrooms, at least (optional)", pills("bathrooms_min", [[1, "1"], [2, "2"], [3, "3+"]], "radio"))}</div>`
      + `<div data-category="commercial">${input("commercial_use", "Intended use (optional)", 'maxlength="200"')
      + `<div class="row-2">${input("area_min", "Minimum area (optional)", count)}${input("area_max", "Maximum area (optional)", count)}</div>`
      + group("area_unit", "Area unit (optional)", pills("area_unit", [["sqm", "Square metres"], ["sqft", "Square feet"]]))}</div>`,
    `<div data-category="residential">${group("parking_spaces", "Parking spaces (required)", pills("parking_spaces", [...list("parking"), ["unknown", "Not sure"]], "radio", true))
      + group("outdoor", "Outdoor space (optional)", `<div class="req-outdoor">${list("outdoor").map(([v,l])=>`<div class="req-heading"><label class="check"><input type="checkbox" name="outdoor" value="${esc(v)}"><span>${esc(l)}</span></label>${must(v)}</div>`).join('')}</div>`)
      + group("furnished", "Furnished (optional)", pills("furnished", list("furnished")), "rent")
      + group("pets", "Pets (required)", pills("pets", [...list("pet_kinds"), ["unknown", "Not sure"]], "checkbox") + `<div class="row-2 pet-count">${pets.map(([v, l]) =>
        `<div class="field" data-pet="${esc(v)}" hidden><label for="f-pets_${esc(v)}">How many: ${esc(l)}</label>
          <input id="f-pets_${esc(v)}" name="pets_${esc(v)}" value="1" ${count}></div>`).join("")}</div><p class="req-note" data-pets-mandatory hidden>Pets must be accommodated.</p>`)}</div><p data-category="commercial" class="hint">Leave unknown details blank; our team can confirm them with you.</p>`,
    `<div data-category="residential"><div data-both="no">${input("budget_max", money("Maximum rent", "Maximum price", "required"), `${count} required`)
      + `<div class="row-2">${input("budget_min", money("Minimum rent", "Minimum price", "optional"), count)}
        ${input("budget_stretch", money("I can stretch to", "I can stretch to", "optional"), count)}</div>`}</div>`
      + `<div data-both="yes">${input("budget_max_rent", "Maximum rent per month (required)", `${count} required`)}${input("budget_max_buy", "Maximum purchase price (required)", `${count} required`)}</div><p id="budget-limit" class="req-note" hidden></p>`
      + input("lease_term_months", "Lease length in months (optional)", count, "rent")
      + group("buyer_position", "Your position (optional)", pills("buyer_position", list("buyer_position"), "radio", false, " tiles"), "buy")
      + group("mortgage_aip", "Mortgage agreement in principle (optional)", pills("mortgage_aip", list("mortgage_aip")), "buy") + `</div>`
      + `<div data-category="commercial">${input("commercial_purchase", "Maximum purchase price (optional)", count)
      + input("commercial_rent", "Maximum rent (optional)", count)
      + group("commercial_rent_period", "Rent period (optional)", pills("commercial_rent_period", [["month", "Per month"], ["year", "Per year"]]))
      + input("commercial_premium", "Maximum business transfer (optional)", count)
      + input("commercial_expenses", "Maximum expenses (optional)", count)}</div>`
      + input("move_in_date", "When do you need it? (optional)", `type="date" min="${today}" max="${inTwoYears}"`)
      + `<fieldset class="field"><legend>Usual viewing availability <i>(optional)</i></legend><p class="hint">Realistic, flexible times in Jersey help us arrange viewings. This does not book an appointment.</p>
        <div data-viewing-slots></div><button class="btn ghost" type="button" name="viewing_availability" data-add-slot>Add time option</button></fieldset>`,
    `<div data-category="residential">` + group("housing_status", "Housing status (optional)", pills("housing_status", list("housing_status"), "radio", false, " tiles"), "",
        'Your status decides which homes you can rent or buy in Jersey. <a href="/guides/jersey-housing-qualifications" target="_blank" rel="noopener">What each status means</a> (opens in a new tab).')
      + input("household_adults", "Adults, 18 or over (optional)", count)
      + group("household_children_status", "Children (optional)", pills("household_children_status", [["known", "I know how many"], ["unknown", "I don't know"], ["not_applicable", "Not applicable"]], "radio", false, " tiles"))
      + `<div data-children-count>${input("household_children", "Number of children (enter 0 if none)", `${count} required`)}<div class="children-ages" data-children-ages></div></div><p class="req-note">Children’s ages help our team understand your household. A must-have here asks us to check that the home suits your household.</p></div><p data-category="commercial" class="hint">Your search stays open until our team confirms it is resolved.</p>`,
    input("name", "Full name (required)", `autocomplete="name" autocapitalize="words" maxlength="120" required`)
      + input("email", "Email (required)", `type="email" autocomplete="email" maxlength="254" required placeholder="name@example.com"`)
      + input("phone", "Mobile (required)", `type="tel" autocomplete="tel" required aria-describedby="h-phone"`,
        "", "If it is not a UK or Channel Islands number, start with + and the country code.")
      + group("preferred_channel", "How should we contact you? (optional)", pills("preferred_channel", list("channels")))
      + input("best_time", "Best time to reach you (optional)", `maxlength="200" placeholder="Weekday mornings"`)
      + input("preferred_language", "Preferred language (optional)", `maxlength="80"`)
      + `<div class="field"><div class="req-heading"><label for="f-requirements">Anything else that matters? <i>(optional)</i></label>${must("requirements")}</div>
        <textarea id="f-requirements" name="requirements" maxlength="2000" rows="4" placeholder="A garden for the dog, close to a bus route"></textarea></div>
      <div class="consent">
        <label class="check"><input type="checkbox" name="privacy" value="yes" required><span>I have read the
          <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> (opens in a new tab).</span></label>
        <label class="check"><input type="checkbox" name="marketing" value="yes"><span>Send me news about homes and the Jersey market (optional). You can stop at any time.</span></label>
      </div>
      <div class="ts"></div>`,
  ];
  body.innerHTML = `<p class="hint">Seven short steps. You can leave out whatever is marked optional. Turn on Must-have for requirements that are essential for your new home.</p>
    <div class="apply-progress"><p class="num" aria-live="polite"></p><div class="pbar" aria-hidden="true"><i></i></div></div>
    <form class="form" novalidate>${steps.map((html, i) => `<fieldset class="step" hidden><legend><h2 class="heading" tabindex="-1">${STEPS[i].title}</h2></legend>${html}</fieldset>`).join("")}
      <p class="form-status" role="alert"></p>
      <div class="apply-actions"><button class="apply-back" type="button">Back</button><button class="btn" type="submit">Continue</button></div>
    </form>`;

  const form = $("form", body), sets = [...form.querySelectorAll("fieldset.step")], last = sets.length - 1;
  const status = $(".form-status", form), back = $(".apply-back", form), next = $("button[type=submit]", form);
  const counter = $(".apply-progress p", body), bar = $(".pbar", body);
  // check: the anti-spam check, asked for on the last step; checkSays: what it has to say, only shown there.
  let step = 0, check = null, checkSays = "", busy = false, lastAreaChoice = '', lastPreferred = '';

  const snapshot = () => {
    const a = {};
    for (const el of form.elements) {
      if (!FIELDS.has(el.name)) continue;
      if (el.type === "checkbox") { (a[el.name] ||= []); if (el.checked) a[el.name].push(el.value); }
      else if (el.type === "radio") { a[el.name] ??= ""; if (el.checked) a[el.name] = el.value; }
      else a[el.name] = el.value;
    }
    a.requirement_priorities={version:1,values:Object.fromEntries([...form.querySelectorAll('[data-must]')].map(b=>[b.dataset.must,b.getAttribute('aria-checked')==='true'?'must':'preferred'])),unknown:[]};
    a.household_children_ages=[...form.querySelectorAll('[data-child-age]')].map(el=>el.value);
    a.viewing_availability = [...form.querySelectorAll("[data-slot]")].map(row => ({ day: Number(row.querySelector("select").value),
      start: row.querySelector('[data-start]').value, end: row.querySelector('[data-end]').value }));
    return a;
  };
  const save = () => {
    const a = Object.fromEntries(Object.entries(snapshot()).filter(([k]) => !PRIVATE.includes(k)));
    if (a.requirement_priorities) delete a.requirement_priorities.values.children;
    try { sessionStorage.setItem(STORE, JSON.stringify({ step, a })); } catch { /* storage off: nothing is kept */ }
  };
  // Shows what fits the chosen operation and pets; hidden fields are not sent (toBody) and not checked.
  const sync = () => {
    const category = $("[name=search_category]:checked", form)?.value || "residential";
    const selectedOperation = $("[name=operation]:checked", form);
    if (category !== "commercial" && selectedOperation?.value === "transfer") selectedOperation.checked = false;
    const op = $("[name=operation]:checked", form)?.value;
    const childStatus = $("[name=household_children_status]:checked", form)?.value;
    $("[data-children-count]", form).hidden = childStatus !== "known";
    form.querySelectorAll("[data-category]").forEach(el => { el.hidden = el.dataset.category !== category; });
    form.querySelectorAll("[data-both]").forEach(el => { el.hidden = (el.dataset.both === "yes") !== (op === "both"); });
    form.querySelectorAll("[data-only]").forEach(el => { el.hidden = op !== "both" && el.dataset.only !== op; });
    form.querySelectorAll("[data-rent]").forEach(l => { l.innerHTML = opt(op === "buy" ? l.dataset.buy : l.dataset.rent); });
    const a = snapshot(), chosen = a.pets ?? [];
    const areaSelected=a.area_answer==='selected', wanted=a.parishes_wanted ?? [], preferred=$('[name=preferred_parish]',form);
    $('[data-area-selected]',form).hidden=!areaSelected && !(!a.area_answer && wanted.length);
    $('[data-area-preferred]',form).hidden=!areaSelected || (wanted.length<2 && !preferred.value);
    [...preferred.options].forEach(option=>{if(option.value){option.disabled=!wanted.includes(option.value);option.hidden=option.disabled;}});
    if(preferred.value && !wanted.includes(preferred.value))preferred.value='';
    // Nobody is asked what to leave out before saying where.
    $("details.more", form).hidden=!a.area_answer && !(a.parishes_excluded ?? []).length;
    const limit=$('#budget-limit',form), note=budgetLimitNote(a);
    limit.textContent=note; limit.hidden=!note;
    const ages=$('[data-children-ages]',form), n=childStatus==='known' ? number(a.household_children) : null;
    const size=Number.isInteger(n) && n>=0 && n<=20 ? n : 0;
    if (ages.children.length!==size) {
      const previous=[...ages.querySelectorAll('select')].map(el=>el.value);
      ages.innerHTML=Array.from({length:size},(_,i)=>`<div class="field"><label for="child-age-${i}">Child ${i+1} age</label><select id="child-age-${i}" data-child-age><option value="">To confirm</option>${Array.from({length:18},(_,n)=>`<option value="${n}">${n===0?'Under 1':n}</option>`).join('')}</select></div>`).join('');
      ages.querySelectorAll('select').forEach((el,i)=>{el.value=previous[i]??'';});
    }
    const facts={...a,pets:chosen.map(kind=>({kind}))};
    $('[data-pets-mandatory]',form).hidden=!hasHouseholdPets(facts);
    form.querySelectorAll('[data-must]').forEach(btn=>{
      btn.hidden=category==='commercial';
      btn.disabled=notApplicable(btn.dataset.must,facts);
      if (btn.disabled) btn.setAttribute('aria-checked','false');
      $('.req-state',btn).textContent=btn.getAttribute('aria-checked')==='true'?'On':'Off';
    });
    if ((a.parishes_excluded ?? []).length) $("details.more", form).open = true;
    form.querySelectorAll("[data-pet]").forEach(el => { el.hidden = !chosen.includes(el.dataset.pet); });
  };
  const slots = $("[data-viewing-slots]", form), addSlot = $("[data-add-slot]", form);
  const numberSlots = () => [...slots.children].forEach((row, i) => {
    $("legend", row).textContent = `Time option ${i + 1}`;
    $("[data-remove]", row).textContent = `Remove option ${i + 1}`;
  });
  addSlot.addEventListener("click", () => {
    if (slots.children.length >= 21) return;
    const n = slots.children.length + 1, row = document.createElement("fieldset");
    row.className = "field"; row.dataset.slot = "";
    row.innerHTML = `<legend>Time option ${n}</legend><div class="slot"><label class="field"><span>Day</span><select>${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => `<option value="${i}"${i === 1 ? " selected" : ""}>${d}</option>`).join("")}</select></label>
      <label class="field"><span>From</span><input type="time" data-start></label><label class="field"><span>Until</span><input type="time" data-end></label></div><button type="button" class="linkbtn" data-remove>Remove option</button>`;
    $("[data-remove]", row).addEventListener("click", () => { row.remove(); numberSlots(); errors.clear("viewing_availability"); addSlot.disabled = false; addSlot.focus(); });
    slots.append(row); numberSlots(); addSlot.disabled = slots.children.length >= 21; $("select", row).focus();
  });
  form.addEventListener('click',e=>{
    const btn=e.target.closest('[data-must]'); if (!btn || btn.disabled) return;
    const checked=btn.getAttribute('aria-checked')!=='true';
    form.querySelectorAll(`[data-must="${btn.dataset.must}"]`).forEach(b=>b.setAttribute('aria-checked',String(checked)));
    sync();save();
  });
  const controls = name => [...form.querySelectorAll(`[name="${name}"]`)];
  const errors = formErrors(form, name => name === "viewing_availability" ? [...form.querySelectorAll("[data-slot] select, [data-slot] input"), ...controls(name)]
    : name === "household_children_ages" ? [...form.querySelectorAll("[data-child-age]")] : controls(name));
  const said = () => { status.innerHTML = step === last ? checkSays : ""; };
  const go = (i, focus = true) => {
    step = i;
    sets.forEach((s, j) => { s.hidden = j !== i; });
    body.dataset.step = i + 1;
    counter.textContent = `Step ${i + 1} of ${sets.length}`;
    bar.style.setProperty("--step", i + 1);
    bar.style.setProperty("--total", sets.length);
    back.hidden = i === 0;
    next.textContent = i === last ? "Register my search" : "Continue";
    next.disabled = i === last && !tsKey;
    if (i === last) check ??= antiSpam($(".ts", form), { tsKey, tsReady }, html => { checkSays = html; said(); });
    said();
    save();
    if (!focus) return;
    $("h2", sets[i]).focus({ preventScroll: true });
    if (counter.getBoundingClientRect().top < 0) counter.parentElement.scrollIntoView();
  };

  form.addEventListener("input", e => { if (e.target.closest("[data-slot]")) errors.clear("viewing_availability");
    if (e.target.name === "household_children") sync();
    if (e.target.matches("[data-child-age]")) errors.clear("household_children_ages"); save(); });
  form.addEventListener("change", e => {
    const t = e.target;
    const amount = MONEY.includes(t.name) ? number(t.value) : null;
    if (typeof amount === "number") t.value = amount.toLocaleString("en-GB", { maximumFractionDigits: 2 });
    if (t.name === "household_children_status" && t.value !== "known") $("[name=household_children]", form).value = "";
    const preferred=$('[name=preferred_parish]',form);
    if(t.name==='area_answer'){
      if(t.value!=='selected' && (controls('parishes_wanted').some(x=>x.checked)||preferred.value)){
        if(!window.confirm('Changing this answer removes the selected and preferred areas. Continue?')){
          t.checked=false;const previous=controls('area_answer').find(x=>x.value===lastAreaChoice);if(previous)previous.checked=true;
          sync();save();return;
        }
        controls('parishes_wanted').forEach(x=>{x.checked=false;});preferred.value='';
      }
      lastAreaChoice=t.value;
    }
    if(t.name==='preferred_parish' && lastPreferred && lastPreferred!==t.value
      && !window.confirm('Change or remove your preferred parish?')){t.value=lastPreferred;sync();save();return;}
    if(t.name==='parishes_wanted'&&!t.checked){
      const clearsPreference=preferred.value===t.value;
      if(!window.confirm(clearsPreference ? 'Removing this area also removes your preferred parish. Continue?' : 'Remove this selected parish?')){t.checked=true;sync();save();return;}
      if(clearsPreference)preferred.value='';
    }
    // "No pets" stands alone; a parish is either wanted or avoided.
    if (t.name === "pets" && t.checked)
      controls("pets").forEach(x => { if (x !== t && (["none","unknown"].includes(t.value) || ["none","unknown"].includes(x.value))) x.checked = false; });
    const other = { parishes_wanted: "parishes_excluded", parishes_excluded: "parishes_wanted" }[t.name];
    if (other && t.checked) for(const x of controls(other)) if(x.value===t.value&&x.checked){
      const clearsPreference=other==='parishes_wanted'&&preferred.value===t.value;
      if(!window.confirm(clearsPreference ? 'Moving this parish will also clear your preferred parish. Continue?' : 'This parish is already in the other list. Move it?')){t.checked=false;sync();save();return;}
      x.checked=false;if(other==='parishes_wanted'&&preferred.value===t.value)preferred.value='';
    }
    sync(); lastPreferred=preferred.value; save();
  });
  // A parish pressed on the island is its checkbox pressed. The keyboard and screen readers use the checkboxes.
  $(".pick-map .island", form)?.addEventListener("click", e => {
    const key = e.target.closest("use")?.getAttribute("href").replace("#isle-", "");
    if (key) $(`[data-p="${key}"]`, form)?.click();
  });
  back.addEventListener("click", () => { if (step > 0 && !busy) go(step - 1); });
  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (busy || next.disabled) return;
    const a = snapshot();
    said();
    if (errors.show(checkStep(step, a), STEPS[step].fields)) return;
    if (step < last) return go(step + 1);
    const token = check.token();
    if (!token) return;
    busy = true; const done = sending(next);
    let r, data;
    try {
      r = await fetch("/api/applicants", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...toBody(a), turnstile: token }) });
      data = await r.json().catch(() => ({}));
    } catch { data = null; }
    busy = false;
    if (r?.ok) {
      try { sessionStorage.removeItem(STORE); } catch { /* nothing to clear */ }
      check.remove();
      showRegistrationConfirmation(body);
      return;
    }
    done(); check.reset();
    // What the server refuses brings the visitor back to the first step with something to put right.
    const fields = data?.fields && typeof data.fields === "object" ? data.fields : {}, at = STEPS.findIndex(s => s.fields.some(k => fields[k]));
    go(at < 0 ? step : at, false);
    const marked = errors.show(fields), sorry = !data ? "We couldn’t reach our server." : marked ? "Please check the highlighted fields." : Object.values(fields).join(". ") || String(data.error || "Something went wrong.");
    status.textContent = `${sorry.replace(/\.?$/, ".")} Your answers are still here.`;
    if (!marked) status.insertAdjacentHTML("beforeend", ` Please try again, or call ${CALL}.`);
  });

  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(STORE)); } catch { /* nothing saved */ }
  if (saved?.a && typeof saved.a === "object") for (const el of form.elements) {
    const v = saved.a[el.name];
    if (!FIELDS.has(el.name) || PRIVATE.includes(el.name) || v === undefined) continue;
    if (el.type === "checkbox") el.checked = Array.isArray(v) && v.includes(el.value);
    else if (el.type === "radio") el.checked = v === el.value;
    else if (typeof v === "string") el.value = v;
  }
  if (saved?.a?.requirement_priorities?.values) form.querySelectorAll('[data-must]').forEach(btn=>{
    if (btn.dataset.must!=='children') btn.setAttribute('aria-checked',String(saved.a.requirement_priorities.values[btn.dataset.must]==='must'));
  });
  lastAreaChoice=$('[name=area_answer]:checked',form)?.value || '';
  lastPreferred=$('[name=preferred_parish]',form).value;
  sync();
  // Each step change puts focus on the step's heading (WCAG 2.4.3); opening the page does not: it is read from its top.
  const savedStep=Number.isInteger(saved?.step) && saved.step > 0 && saved.step <= last ? saved.step : 0;
  go(savedStep > 1 && !lastAreaChoice ? 1 : savedStep, false);
}
