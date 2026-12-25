import { CRITERIA, hasAnswer, hasHouseholdPets, notApplicable, prioritiesFor } from "./requirements.js";
// "Register your search" (spec §5), on its page /register (server/content/forms.js draws the page; form-page.js imports
// this module). Values from the API or the visitor reach the page only through esc() or textContent.

const CALL = '<a class="num" href="tel:+441534727582">01534 727582</a>';
const STORE = "hampton-apply";
// As lib.js, which this page does not load.
const jerseyToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Jersey" }).format(new Date());

// The receipt is intentionally independent of the person's answers and of any matching result. REG-12: a new search
// is active as soon as it is saved, but the same words must stay true for a repeat and for someone whose phone or
// email is already on another contact: both only go to the team.
// kind: what they look for, "rent", "sale" or "business", for the way on; the words are the same for everybody.
export function showRegistrationConfirmation(body, kind) {
  const [path, what] = { __proto__: null, rent: ["/to-rent", "homes to rent"], sale: ["/for-sale", "homes for sale"], business: ["/commercial", "commercial property"] }[kind] ?? ["", "properties"];
  thanks(body, { title: "Thank you. We\u00a0have your search.", who: "team",
    lead: "We will be in touch within one working day, and will ask about anything we need to check. If you are new to us, we start looking straight away. If you have registered before, we will compare this search with your earlier one before we start.",
    next: `<a class="btn ghost" href="/properties${path}">See our ${what}</a>` });
}
// Answers kept in this tab so a reload loses nothing; personal details and consents never are (DESIGN.md).
const PRIVATE = ["name", "email", "phone", "preferred_channel", "best_time", "requirements", "housing_status", "privacy",
  "marketing", "viewing_availability", "preferred_language", "household_adults", "household_children", "household_children_status", "household_children_ages"];
// trade: the title when the search is for a business or its premises. home: a step only a home has.
const STEPS = [
  { title: "What are you looking for?", fields: ["operation", "search_category", "commercial_kind"] },
  { title: "Where?", fields: ["area_answer", "parishes_wanted", "preferred_parish", "parishes_excluded", "near"] },
  { title: "What kind of home?", trade: "The space you need", fields: ["property_types", "bedrooms_min", "bedrooms_max", "bedrooms_ideal", "bathrooms_min", "commercial_use", "area_min", "area_max", "area_unit"] },
  { title: "Parking, outdoor space and pets", home: true, fields: ["parking_spaces", "outdoor", "furnished", "pets", "pets_cat",
    "pets_dog", "pets_other"] },
  { title: "Budget and timing", fields: ["viewing_availability", "budget_max", "budget_min", "budget_stretch", "budget_max_rent", "budget_max_buy", "move_in_date",
    "lease_term_months", "buyer_position", "mortgage_aip", "commercial_purchase", "commercial_rent", "commercial_rent_period", "commercial_premium", "commercial_expenses"] },
  { title: "Living in Jersey", home: true, fields: ["housing_status", "household_adults", "household_children_status", "household_children", "household_children_ages", "requirement_priorities"] },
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

// The first day and time that is wrong on its own or that overlaps one before it; -1 when all of them can be kept.
const wrongTimes = s => !/^\d\d:\d\d$/.test(s.start) || !/^\d\d:\d\d$/.test(s.end) || s.start >= s.end;
const badSlot = slots => slots.findIndex((s, i) => wrongTimes(s) || slots.slice(0, i).some(t => s.day === t.day && s.start < t.end && t.start < s.end));

// Help before Continue; the server checks everything again and its errors bring the visitor back to the step.
function checkStep(i, a) {
  const e = {}, missing = (k, msg) => { if (!String(a[k] ?? "").trim()) e[k] = msg; };
  const has = k => STEPS[i].fields.includes(k);
  if (has("viewing_availability") && a.viewing_availability?.length) {
    const slots = a.viewing_availability, i = badSlot(slots);
    if (i > -1) e.viewing_availability = wrongTimes(slots[i]) ? `Day and time ${i + 1}: choose when it starts and a later time when it ends` : `Day and time ${i + 1} overlaps another one`;
  }
  if (has("operation")) missing("operation", a.search_category === "commercial" ? "Choose one of the four options" : "Choose To rent, To buy or Both");
  if (has("search_category")) missing("search_category", "Choose what you are looking for");
  if (has('area_answer')) {
    if (!['selected','any','unknown'].includes(a.area_answer)) e.area_answer='Tell us where, or choose Not sure yet';
    if (a.area_answer==='selected' && !(a.parishes_wanted ?? []).length) e.parishes_wanted='Choose at least one parish';
    if (a.preferred_parish && !(a.parishes_wanted ?? []).includes(a.preferred_parish)) e.preferred_parish='Choose one of the parishes you picked';
  }
  if (a.search_category !== "commercial" && has("bedrooms_min")) missing("bedrooms_min", "Choose how many bedrooms you need");
  if (a.search_category !== "commercial" && has("budget_max")) {
    if (a.operation === "both") { missing("budget_max_rent", "Enter the most you would pay in rent"); missing("budget_max_buy", "Enter the most you would pay to buy"); }
    else missing("budget_max", "Enter the most you would pay");
  }
  if (has('parking_spaces') && a.search_category !== 'commercial') {
    if (!String(a.parking_spaces ?? '').trim()) e.parking_spaces='Choose a number, None or Not sure';
    if (!(a.pets ?? []).length) e.pets='Tell us about pets, or choose Not sure yet';
  }
  if (has("household_children") && a.search_category !== "commercial" && a.household_children_status === "known")
    missing("household_children", "Enter how many children will live with you");
  if (has("name")) {
    missing("name", "Enter your name");
    if (emailSlip(a.email ?? "")) e.email = emailSlip(a.email ?? "");
    if (areaSlip(a.phone)) e.phone = areaSlip(a.phone);
    if (!(a.privacy ?? []).length) e.privacy = "Tick the box once you have read the privacy notice";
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
  if (has("budget_max") && a.search_category !== "commercial" && a.operation !== "both" && !e.budget_max) {
    const [min, max, stretch] = [a.budget_min, a.budget_max, a.budget_stretch].map(number);
    if (!e.budget_min && min != null && min > max) e.budget_min = "The least cannot be more than the most you would pay";
    if (!e.budget_stretch && stretch != null && stretch < max) e.budget_stretch = "At a stretch, enter the same as the most you would pay, or more";
  }
  if (has("bedrooms_max") && a.search_category !== "commercial") {
    for (const k of ["bedrooms_min", "bedrooms_max"]) {
      const n = number(a[k]);
      if (n != null && !(Number.isInteger(n) && n >= 0 && n <= 20)) e[k] = "Enter a whole number from 0 to 20";
    }
    const min = number(a.bedrooms_min), max = number(a.bedrooms_max);
    if (!e.bedrooms_min && !e.bedrooms_max && min != null && max != null && min > max)
      e.bedrooms_max = "Your maximum cannot be fewer than your minimum";
  }
  if (has("area_min") && a.search_category === "commercial") {
    for (const k of ["area_min", "area_max"]) {
      const n = number(a[k]);
      if (n != null && !(typeof n === "number" && n >= 0.01 && n <= 100000000)) e[k] = "Enter a size in figures, like 1,500";
    }
    const min = number(a.area_min), max = number(a.area_max);
    if ((min != null || max != null) && !a.area_unit) e.area_unit = "Choose square metres or square feet";
    if (!e.area_min && !e.area_max && min != null && max != null && min > max)
      e.area_max = "The largest size cannot be below the smallest";
  }
  return e;
}


/* ---------- the search in words ---------- */
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const many = (n, one, more) => (n === 1 ? one : `${COUNT[n] ?? n} ${more}`);
const listed = (items, word) => (items.length < 2 ? items[0] ?? "" : `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`);
const saint = parish => parish.replace(/^St /, "St\u00a0");
const pounds = v => { const n = number(v); return typeof n === "number" && n > 0 ? `£${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })}` : ""; };
const dayOf = iso => { const d = new Date(`${iso}T12:00Z`); return Number.isNaN(+d) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).replace(/ /g, "\u00a0"); };
const capital = t => t.charAt(0).toUpperCase() + t.slice(1);
const parking = a => ({ 0: "", 1: "parking", 2: "parking for two", 3: "parking for three or more", unknown: "parking" })[a.parking_spaces] ?? "";
const beds = a => { const [min, max] = [a.bedrooms_min, a.bedrooms_max].map(number); return { min, max: max > min ? max : null, same: max != null && max === min }; };

// What the visitor has said so far, as we would say it: [{ step, text }], each part with the step that asked for it. Empty until they
// say what they look for. Everything in it is plain text: the page writes it with textContent.
export function searchWords(a) {
  if (!a.search_category) return [];
  const parts = [], say = (step, text) => { if (text) parts.push({ step, text }); };
  const trade = a.search_category === "commercial", { min, max, same } = beds(a);
  if (trade) say(0, { property: "Commercial property", business: "A business" }[a.commercial_kind] ?? "Commercial property or a business");
  else {
    const noun = listed(a.property_types ?? [], "or") || (min === 0 && same ? "studio" : "home"), size = min > 0 ? `${COUNT[min]}${max ? `- to ${COUNT[max]}` : ""}-bedroom ` : "";
    say(size || noun !== "home" ? 2 : 0, `A ${size}${noun}`);
  }
  say(0, { rent: " to rent", buy: " to buy", both: " to rent or buy", transfer: " to take over" }[a.operation]);
  const wanted = (a.parishes_wanted ?? []).map(saint), avoid = (a.parishes_excluded ?? []).map(saint);
  if (a.area_answer === "selected" && wanted.length) {
    const others = wanted.length - 3;
    say(1, ` in ${others > 1 ? `${wanted.slice(0, 3).join(", ")} or ${COUNT[others]} other parishes` : listed(wanted, "or")}${a.preferred_parish ? `, ideally ${saint(a.preferred_parish)}` : ""}`);
  } else say(1, { any: " anywhere in Jersey", unknown: " in Jersey" }[a.area_answer]);
  if (a.area_answer) say(1, avoid.length && (avoid.length > 3 ? `, away from ${COUNT[avoid.length]} parishes` : `, but not in ${listed(avoid, "or")}`));
  const near = String(a.near ?? "").trim();
  say(1, near && `, near ${near.length > 60 ? `${near.slice(0, 58).trim()}…` : near}`);
  if (trade) {
    const use = String(a.commercial_use ?? "").trim(), unit = { sqm: "square metres", sqft: "square feet" }[a.area_unit], [from, to] = [a.area_min, a.area_max].map(v => pounds(v).slice(1));
    say(2, use && `, for ${use.length > 60 ? `${use.slice(0, 58).trim()}…` : use}`);
    say(2, unit && (from || to) && `, ${from && to ? `${from} to ${to}` : from ? `at least ${from}` : `up to ${to}`} ${unit}`);
    const rent = pounds(a.commercial_rent), buy = pounds(a.commercial_purchase), business = pounds(a.commercial_premium);
    const most = [buy && `${buy} to buy`, rent && `${rent}${{ month: "\u00a0a\u00a0month", year: "\u00a0a\u00a0year" }[a.commercial_rent_period] ?? " in rent"}`, business && `${business} for the business`].filter(Boolean);
    say(4, most.length && `, up to ${listed(most, "and")}`);
  } else {
    const baths = number(a.bathrooms_min), extras = [a.parking_spaces !== "unknown" && parking(a), ...(a.outdoor ?? []).map(x => `a ${x}`)].filter(Boolean);
    say(2, baths > 1 && `, with ${baths === 3 ? "three or more" : COUNT[baths]} bathrooms`);
    say(3, extras.length && `, with ${listed(extras, "and")}`);
    if (a.operation !== "buy") say(3, { yes: ", furnished", no: ", unfurnished" }[a.furnished]);
    const pets = (a.pets ?? []).filter(k => ["cat", "dog", "other"].includes(k)).map(k => [k, Math.max(1, number(a[`pets_${k}`]) || 1)]);
    const others = pets.length > 1 ? ["another pet", "other pets"] : ["a pet", "pets"];
    say(3, pets.length && `, where ${listed(pets.map(([k, n]) => many(n, ...(k === "other" ? others : [`a ${k}`, `${k}s`]))), "and")} ${pets.length === 1 && pets[0][1] === 1 ? "is" : "are"} welcome`);
    const least = pounds(a.budget_min), top = pounds(a.budget_max), stretch = pounds(a.budget_stretch), month = a.operation === "rent" ? "\u00a0a\u00a0month" : "";
    if (a.operation === "both") {
      const most = [pounds(a.budget_max_rent) && `${pounds(a.budget_max_rent)}\u00a0a\u00a0month to rent`, pounds(a.budget_max_buy) && `${pounds(a.budget_max_buy)} to buy`].filter(Boolean);
      say(4, most.length && `, up to ${listed(most, "or")}`);
    } else say(4, top && `, ${least ? `${least} to` : "up to"} ${top}${month}${stretch ? ` (${stretch} at a stretch)` : ""}`);
    const lease = number(a.lease_term_months);
    if (a.operation !== "buy") say(4, lease > 0 && `, for ${many(lease, "one month", "months")}`);
  }
  say(4, a.move_in_date && dayOf(a.move_in_date) && `, from ${dayOf(a.move_in_date)}`);
  return parts;
}

// The answers that can be essential, each in a few words. KEEP: the short name of each, for the line under the sentence.
const NEED = {
  area: a => listed((a.parishes_wanted ?? []).map(saint), "or"),
  type: a => capital(listed((a.property_types ?? []).map(t => `a ${t}`), "or")),
  bedrooms: a => { const { min, max, same } = beds(a); return same ? (min ? capital(many(min, "one bedroom", "bedrooms")) : "A studio") : max ? `${min ? capital(COUNT[min]) : "Studio"} to ${COUNT[max]} bedrooms` : min ? `${capital(many(min, "one bedroom", "bedrooms"))} or more` : "A studio or larger"; },
  bathrooms: a => `${capital(many(number(a.bathrooms_min), "one bathroom", "bathrooms"))} or more`,
  parking: a => capital(parking(a)),
  garden: () => "A garden", terrace: () => "A terrace", balcony: () => "A balcony",
  furnished: a => (a.furnished === "no" ? "Unfurnished" : "Furnished"),
  budget: a => `Up to ${a.operation === "both" ? listed([pounds(a.budget_max_rent) && `${pounds(a.budget_max_rent)}\u00a0a\u00a0month to rent`, pounds(a.budget_max_buy) && `${pounds(a.budget_max_buy)} to buy`].filter(Boolean), "or")
    : `${pounds(a.budget_stretch) || pounds(a.budget_max)}${a.operation === "rent" ? "\u00a0a\u00a0month" : ""}${pounds(a.budget_stretch) && ", stretch included"}`}`,
  lease_term_months: a => `A lease of ${many(number(a.lease_term_months), "one month", "months")}`,
  move_in_date: a => `Ready for ${dayOf(a.move_in_date)}`,
  near: a => `Near ${String(a.near).trim()}`,
  children: () => "A home that suits children",
};
const KEEP = { pets: "your pets", area: "the parish", type: "the type of home", bedrooms: "the bedrooms", bathrooms: "the bathrooms", parking: "parking", garden: "the garden", terrace: "the terrace",
  balcony: "the balcony", budget: "the budget", lease_term_months: "the lease", move_in_date: "the date", near: "being near", children: "room for children" };
const answered = (key, a) => (key === "budget" && a.operation === "both" ? !!(pounds(a.budget_max_rent) || pounds(a.budget_max_buy)) : hasAnswer(key, a)) && !notApplicable(key, a);

/* ---------- the form ---------- */
const $ = (s, el) => el.querySelector(s);
// The visitor's words: the options from the server say "To Let" and "To Buy", as the panel does.
const OP_WORD = { rent: "To rent", buy: "To buy" };
const PETS = { cat: "cats", dog: "dogs", other: "other pets" };
const BUYER = { first_time: "A first-time buyer", nothing_to_sell: "A buyer with nothing to sell", needs_to_sell: "A buyer with a home to sell", cash: "A cash buyer" };

export function renderApply(body, { esc, tsKey, tsReady }) {
  // Without its anti-spam check nothing can be sent: it is said before anybody writes a word.
  const closed = (words, again) => {
    body.innerHTML = `<div class="empty" role="alert"><h2 class="heading">${words}</h2><p>Please call us on ${CALL}, or try again later.</p>
        <div class="btns"><button class="btn" type="button">Try again</button><a class="btn ghost" href="/properties">See our properties</a></div></div>`;
    $("button", body).addEventListener("click", again);
  };
  if (!tsKey) return closed("We can’t take your search online right now", () => location.reload());
  body.innerHTML = '<p class="hint" role="status">Loading the form…</p>';
  // The settings were asked for a moment ago by form-page.js: the browser still has them.
  const wait = { signal: AbortSignal.timeout(20000) };
  Promise.all([fetch("/api/applicants/options", wait).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    fetch("/api/config", wait).then(r => (r.ok ? r.json() : null)).catch(() => null)])
    .then(([options, config]) => { if (document.contains(body)) wizard(body, options, { esc, tsKey, tsReady, alerts: config?.savedSearches === true }); })
    .catch(() => { if (document.contains(body)) closed("We couldn’t load the form", () => renderApply(body, { esc, tsKey, tsReady })); });
}

function wizard(body, options, { esc, tsKey, tsReady, alerts = false }) {
  const list = k => (Array.isArray(options?.[k]) ? options[k].filter(x => Array.isArray(x) && x.length === 2) : []);
  // "(optional)" is set apart in lighter text so the question itself reads first; "(required)" is only for a screen reader, which
  // hears it from the field itself except in a group of choices.
  const opt = l => l.replace(" (optional)", " <i>(optional)</i>").replace(" (required)", "");
  const asks = l => opt(l) + (l.endsWith("(required)") ? '<span class="sr"> (required)</span>' : "");
  // Every group of choices is a grid with as many columns as it has answers (n3, n5…), so none is left alone on a line (forms.css).
  const pills = (name, items, type = "radio", req = false, cls = "") => `<div class="opts n${items.length}${cls}">${items.map(([v, l]) =>
    `<label><input type="${type}" name="${name}" value="${esc(v)}"${req ? " required" : ""}><span>${esc(l)}</span></label>`).join("")}</div>`;
  // An optional answer of one choice can be taken back: its button has its room kept and is seen once there is an answer (forms.css).
  const clears = (name, legend) => `<span id="l-${name}">${asks(legend)}</span><button class="linkbtn" type="button" data-clear="${name}">Clear<span class="sr"> ${legend.replace(" (optional)", "")}</span></button>`;
  const group = (name, legend, inner, only = "", hint = "", clear = legend.endsWith("(optional)") && inner.includes('type="radio"')) =>
    `<fieldset class="field"${only ? ` data-only="${only}"` : ""}${clear ? ` aria-labelledby="l-${name}"` : ""}><legend>${clear ? clears(name, legend) : asks(legend)}</legend>${hint ? `<p class="hint">${hint}</p>` : ""}${inner}</fieldset>`;
  // label: the words, or {rent, buy} when they follow To Let or To Buy (sync).
  const input = (name, label, attrs = "", only = "", hint = "") => `<div class="field"${only ? ` data-only="${only}"` : ""}><label for="f-${name}"${label.rent ? ` data-rent="${label.rent}" data-buy="${label.buy}"` : ""}>${opt(label.rent || label)}</label>
    ${MONEY.includes(name) && !name.startsWith("area_") ? `<div class="money"><input id="f-${name}" name="${name}" ${attrs}></div>` : `<input id="f-${name}" name="${name}" ${attrs}>`}${hint ? `<small class="hint" id="h-${name}">${hint}</small>` : ""}</div>`;
  const today = jerseyToday(), inTwoYears = `${Number(today.slice(0, 4)) + 2}${today.slice(4)}`;
  const count = `inputmode="numeric" autocomplete="off"`;
  const pets = list("pet_kinds").filter(([v]) => v !== "none");
  const money = (words, note) => ({ rent: `${words}, per month (${note})`, buy: `${words} (${note})` });
  // The twelve parishes as real checkboxes and, with them, the island the server left in the page: pressing it ticks them. It is on
  // the sea: in the blue column when there is one, over the parishes in one column.
  const wanted = list("parishes").map(([v, l]) => `<label><input type="checkbox" name="parishes_wanted" data-p="${esc(v.toLowerCase().replace(/ /g, "-"))}" value="${esc(v)}"><span>${esc(saint(l))}</span></label>`).join("");
  const island = document.getElementById("island")?.innerHTML ?? "";
  const must = (key, words = "") => `<label class="check" hidden><input type="checkbox" data-must="${key}"><span>${words}</span></label>`;
  const forgets = what => `For your privacy, ${what} are cleared if you reload the page.`;

  const steps = [
    `<p class="hint">Skip anything marked optional.${alerts ? ' If you only want an email when a new home appears, there is a shorter form: <a class="num" href="/alerts">Email me new homes</a>.' : ""}</p>`
      + group("search_category", "A home or a business? (required)", pills("search_category", [["residential", "A home"], ["commercial", "Commercial property or a business"]], "radio", true, " big"))
      + `<div data-category="commercial">${group("commercial_kind", "Premises, a business, or both? (optional)", pills("commercial_kind", [["property", "Commercial property"], ["business", "A business"], ["both", "Both"]]))}</div>`
      + group("operation", "To rent or to buy? (required)", `<div class="opts big n3">${[...list("operation"), ["both", "Both"], ["transfer", "Take over a business"]].map(([v, l]) =>
        `<label${v === "transfer" ? ' data-category="commercial"' : ""}><input type="radio" name="operation" value="${esc(v)}" required><span>${esc(OP_WORD[v] || l)}</span></label>`).join("")}</div>`),
    group("area_answer", "Any parish, or some in particular? (required)", pills("area_answer", [["selected", "Some in particular"], ["any", "Anywhere in Jersey"], ["unknown", "Not sure yet"]], "radio", true))
      + `<div data-area-selected>${group("parishes_wanted", "Which parishes would you consider? (required)", `<div class="pick-map">${island && `<div class="sea pick-isle">${island}</div>`}<div class="opts n12">${wanted}</div></div>`)}</div>
        <p class="hint area-said" role="status"></p>
        <div class="field" data-area-preferred><label for="f-preferred_parish">Which would you like most? <i>(optional)</i></label><select id="f-preferred_parish" name="preferred_parish"><option value="">No preference</option>${list("parishes").map(([v, l]) => `<option value="${esc(v)}">${esc(saint(l))}</option>`).join("")}</select></div>`
      // Rarely used, so it waits behind a link; it opens by itself when it already has an answer (sync).
      + `<details class="more"><summary class="linkbtn">Any parish to avoid?</summary>${group("parishes_excluded", "Parishes to avoid (optional)",
        pills("parishes_excluded", list("parishes").map(([v, l]) => [v, saint(l)]), "checkbox"))}</details>`
      + input("near", "Near somewhere in particular? (optional)", `maxlength="200" placeholder="Your work, a school"`),
    `<div data-category="residential">${group("property_types", "What type? (optional)", pills("property_types", list("property_types"), "checkbox"), "", "Choose as many as you like.")
      + group("bedrooms_min", "How many bedrooms, at least? (required)", pills("bedrooms_min", [[0, "Studio"], [1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5+"]], "radio", true))
      + `<details class="more-beds"><summary class="linkbtn">Add a maximum or an ideal number</summary>${group("bedrooms_max", "Bedrooms, at most (optional)", pills("bedrooms_max", [[0, "Studio"], [1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]]))
      + group("bedrooms_ideal", "Bedrooms, ideally (optional)", pills("bedrooms_ideal", [[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5+"]]))}</details>`
      + group("bathrooms_min", "How many bathrooms, at least? (optional)", pills("bathrooms_min", [[1, "1"], [2, "2"], [3, "3+"]]))}</div>`
      + `<div data-category="commercial">${input("commercial_use", "What would you use it for? (optional)", 'maxlength="200"')
      + `<div class="row-2">${input("area_min", "Smallest size (optional)", count)}${input("area_max", "Largest size (optional)", count)}</div>`
      + group("area_unit", "Measured in (optional)", pills("area_unit", [["sqm", "Square metres"], ["sqft", "Square feet"]]))}</div>`,
    group("parking_spaces", "How many parking spaces? (required)", pills("parking_spaces", [...list("parking"), ["unknown", "Not sure"]], "radio", true))
      + group("outdoor", "Any outdoor space? (optional)", pills("outdoor", list("outdoor"), "checkbox"))
      + group("furnished", "Furnished or unfurnished? (optional)", pills("furnished", list("furnished")), "rent")
      + group("pets", "Will pets live with you? (required)", pills("pets", [...list("pet_kinds"), ["unknown", "Not sure yet"]], "checkbox") + `<div class="row-2 short pet-count">${pets.map(([v, l]) =>
        `<div class="field" data-pet="${esc(v)}" hidden><label for="f-pets_${esc(v)}">How many ${esc(PETS[v] ?? l)}?</label>
          <input id="f-pets_${esc(v)}" name="pets_${esc(v)}" value="1" ${count}></div>`).join("")}</div><p class="hint" data-pets-mandatory hidden>We treat your pets as essential: we look for homes that take them.</p>`),
    `<div data-category="residential"><div data-both="no">${input("budget_max", money("The most you would pay", "required"), `${count} required`)
      + `<div class="row-2">${input("budget_stretch", money("At a stretch", "optional"), count)}${input("budget_min", money("The least you would pay", "optional"), count)}</div>`}</div>`
      + `<div class="row-2" data-both="yes">${input("budget_max_rent", "The most you would pay in rent, per month (required)", `${count} required`)}${input("budget_max_buy", "The most you would pay to buy (required)", `${count} required`)}</div>`
      + input("lease_term_months", "How long a lease, in months? (optional)", count, "rent")
      + group("buyer_position", "Which of these are you? (optional)", pills("buyer_position", list("buyer_position").map(([v, l]) => [v, BUYER[v] || l])), "buy")
      + group("mortgage_aip", "Do you have a mortgage agreed in principle? (optional)", pills("mortgage_aip", list("mortgage_aip")), "buy") + `</div>`
      + `<div data-category="commercial"><fieldset class="sums"><legend>The most you would pay</legend><div class="row-2">${input("commercial_purchase", "To buy (optional)", count)
      + input("commercial_premium", "For the business (optional)", count)
      + input("commercial_rent", "In rent (optional)", count)
      + input("commercial_expenses", "In running costs (optional)", count)}</div></fieldset>
      ${group("commercial_rent_period", "Is that rent per month or per year? (optional)", pills("commercial_rent_period", [["month", "Per month"], ["year", "Per year"]]))}</div>`
      + input("move_in_date", '<span data-category="residential">When would you like to move?</span><span data-category="commercial">When do you need it?</span> (optional)', `type="date" min="${today}" max="${inTwoYears}"`)
      + `<fieldset class="field"><legend>When could you go to viewings? <i>(optional)</i></legend><p class="hint">Only a guide: we agree each viewing with you. ${forgets("these times")}</p>
        <div data-viewing-slots></div><button class="btn ghost" type="button" name="viewing_availability" data-add-slot>Add a day and time</button></fieldset>`,
    `<p class="hint">${forgets("these answers")}</p>`
      + group("housing_status", "Which residential status do you have? (optional)", pills("housing_status", list("housing_status")), "",
        'It decides which homes you can rent or buy in Jersey. <a href="/guides/jersey-housing-qualifications" target="_blank" rel="noopener">What each status means</a> (opens in a new tab). If you have a partner, choose your own status here and tell us theirs in the last step, under “Anything else that matters?”')
      + input("household_adults", "How many adults will live there? (optional)", count, "", "Everyone aged 18 or over, you included.")
      + group("household_children_status", "Will children live with you? (optional)", pills("household_children_status", [["known", "Yes"], ["unknown", "Not sure yet"], ["not_applicable", "No"]]))
      + `<div data-children-count>${input("household_children", "How many children?", `${count} required`)}<div class="field" data-ages><p class="hint">Their ages help us suggest homes that suit all of you.</p><div class="children-ages" data-children-ages></div></div></div>
        <fieldset class="field essentials"><legend>Which of these are essential? <i>(optional)</i></legend><p class="hint">These are your answers so far. We treat anything you leave unmarked as nice to have.</p>
        <div class="needs">${Object.keys(NEED).map(k => must(k)).join("")}</div></fieldset>`,
    `<p class="hint">${forgets("your details")}</p>`
      + input("name", "Full name (required)", `autocomplete="name" autocapitalize="words" maxlength="120" required`)
      + `<div class="row-2">${input("email", "Email (required)", `type="email" autocomplete="email" maxlength="254" required`)
      + input("phone", "Phone (required)", `type="tel" autocomplete="tel" required aria-describedby="h-phone"`,
        "", "Outside the UK and the Channel Islands? Start with your country code, like +33.")}</div>`
      + group("preferred_channel", "How should we contact you? (optional)", pills("preferred_channel", list("channels")))
      + `<div class="row-2">${input("best_time", "Best time to reach you (optional)", `maxlength="200" placeholder="Weekday mornings"`)
      + input("preferred_language", "Preferred language (optional)", `maxlength="80"`)}</div>`
      + `<div class="field"><label for="f-requirements">Anything else that matters? <i>(optional)</i></label>
        <textarea id="f-requirements" name="requirements" maxlength="2000" rows="4" placeholder="A garden for the dog, close to a bus route"></textarea><span data-category="residential">${must("requirements", "This is essential")}</span></div>
      <div class="consent">
        <label class="check"><input type="checkbox" name="privacy" value="yes" required><span>I have read the
          <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> (opens in a new tab).</span></label>
        <label class="check"><input type="checkbox" name="marketing" value="yes"><span>Send me news about homes and the Jersey market (optional). You can stop at any time.</span></label>
      </div>
      <div class="ts"></div>`,
  ];
  const title = ({ title, trade }) => (trade ? `<span data-category="residential">${title}</span><span data-category="commercial">${trade}</span>` : title);
  body.innerHTML = `<div class="apply-progress"><p class="num" aria-live="polite"></p><div class="pbar" aria-hidden="true"><i></i></div></div>
    <div class="apply-note" role="status"></div>
    <form class="form" novalidate>${steps.map((html, i) => `<fieldset class="step" hidden><legend><h2 class="heading" tabindex="-1">${title(STEPS[i])}</h2></legend>${html}</fieldset>`).join("")}
      <p class="form-status" role="alert"></p>
      <div class="apply-actions"><button class="apply-back" type="button">Back</button><button class="btn" type="submit">Continue</button></div>
    </form>`;

  // The blue column writes the search down as it is told: a few words in large, each part a way back to its question, and the island.
  const page = body.closest("article"), side = page && $(".page-head > div", page), words = document.createElement("div");
  words.className = "apply-said none";
  words.innerHTML = `<p class="sr">Your search so far. Each part leads back to its question.</p><p class="voice" id="said"></p><p class="keep"></p><button class="linkbtn" type="button" aria-controls="said" hidden>Show it all</button>${island && `<div class="pick-isle">${island}</div>`}`;
  side?.append(words);
  // On a phone, from the third step on, the search is two lines, so that the question comes first; the rest is behind a button (forms.css).
  const more = $("button", words), unfold = open => {
    const voice = $(".voice", words), parts = [...voice.children];
    parts.forEach(p => p.classList.remove("cut"));
    words.classList.toggle("short", !open); more.setAttribute("aria-expanded", open); more.textContent = open ? "Show less" : "Show it all";
    // What does not fit goes by whole parts, from the last: never half an idea, and the dots say there is more.
    while (!open && voice.scrollHeight > voice.clientHeight + 4 && parts.length > 1) parts.pop().classList.add("cut");
    if (voice.lastChild) voice.lastChild.data = sent || (step === last && !$(".cut", voice)) ? "." : "…";
  };
  const fold = () => {
    const folds = step > 1 && !sent;
    words.classList.toggle("folds", folds); unfold(!folds);
    more.hidden = !folds || !($(".cut", words) || $(".keep", words).textContent);
  };
  const refold = () => { if (words.classList.contains("short")) fold(); }; // the phone turned, or the letter came late
  window.addEventListener("resize", refold); document.fonts?.ready.then(refold);
  more.addEventListener("click", () => unfold(words.classList.contains("short")));
  words.addEventListener("focusin", e => { if (e.target !== more) unfold(true); }); // the keyboard never goes to a part that cannot be seen
  page?.classList.add("registering", "lights"); // a parish lights on the island from its button, wherever the island is

  const form = $("form", body), sets = [...form.querySelectorAll("fieldset.step")], last = sets.length - 1;
  const status = $(".form-status", form), back = $(".apply-back", form), next = $("button[type=submit]", form);
  const counter = $(".apply-progress p", body), bar = $(".pbar", body), note = $(".apply-note", body);
  // check: the anti-spam check, asked for on the last step; checkSays: what it has to say, only shown there. gone: the steps with
  // answers that are not kept in the browser. area: the answers about the place before the last change, to undo it.
  let step = 0, check = null, checkSays = "", busy = false, sent = false, gone = [], area = null, badRow = 0;

  const snapshot = () => {
    const a = {};
    for (const el of form.elements) {
      if (!FIELDS.has(el.name)) continue;
      if (el.type === "checkbox") { (a[el.name] ||= []); if (el.checked) a[el.name].push(el.value); }
      else if (el.type === "radio") { a[el.name] ??= ""; if (el.checked) a[el.name] = el.value; }
      else a[el.name] = el.value;
    }
    a.requirement_priorities={version:1,values:Object.fromEntries([...form.querySelectorAll('[data-must]')].map(b=>[b.dataset.must,b.checked?'must':'preferred'])),unknown:[]};
    a.household_children_ages=[...form.querySelectorAll('[data-child-age]')].map(el=>el.value);
    a.viewing_availability = [...form.querySelectorAll("[data-slot]")].map(row => ({ day: Number(row.querySelector("select").value),
      start: row.querySelector('[data-start]').value, end: row.querySelector('[data-end]').value }));
    return a;
  };
  // The page the person came from answered the first questions, and they have not touched them nor gone on: kept as its answer, not theirs.
  let byPage = false;
  const save = () => {
    if (sent) return;
    const all = snapshot(), a = Object.fromEntries(Object.entries(all).filter(([k]) => !PRIVATE.includes(k)));
    if (a.requirement_priorities) delete a.requirement_priorities.values.children;
    // Which steps lose something on a reload; never what.
    const lost = STEPS.flatMap((s, i) => (s.fields.some(k => PRIVATE.includes(k) && all[k]?.length) ? [i] : []));
    try { sessionStorage.setItem(STORE, JSON.stringify({ step, a, byPage, gone: [...new Set([...gone, ...lost])] })); } catch { /* storage off: nothing is kept */ }
  };
  const trade = () => $("[name=search_category]:checked", form)?.value === "commercial";
  const path = () => STEPS.map((_, i) => i).filter(i => !(trade() && STEPS[i].home));
  // In one column the words are over the form: they are written as each step opens, so that nothing moves under the finger.
  const wide = () => window.innerWidth >= 900;
  const write = a => {
    const parts = searchWords(a), before = new Set([...words.querySelectorAll(".voice > *")].map(x => x.textContent)), voice = $(".voice", words);
    voice.replaceChildren(...parts.map(({ step: at, text }) => {
      const el = document.createElement(sent ? "span" : "a"); el.textContent = text;
      if (!sent) { el.href = "#"; el.dataset.go = at; }
      if (!before.has(text)) el.className = "new";
      return el;
    }), "");
    const keep = Object.keys(KEEP).concat("furnished").filter(k => k === "pets" ? (a.pets ?? []).some(x => PETS[x]) : $(`[data-must="${k}"]`, form)?.checked).map(k => KEEP[k] ?? NEED.furnished(a).toLowerCase());
    $(".keep", words).textContent = keep.length ? `Essential: ${listed(keep, "and")}.` : "";
    const long = voice.textContent.length;
    words.dataset.size = long < 48 ? "s" : long < 130 ? "m" : "l";
    words.classList.toggle("none", !parts.length);
    fold();
  };
  // Shows what fits the chosen operation and pets; hidden fields are not sent (toBody) and not checked.
  const sync = () => {
    const category = trade() ? "commercial" : "residential";
    const selectedOperation = $("[name=operation]:checked", form);
    if (category !== "commercial" && selectedOperation?.value === "transfer") selectedOperation.checked = false;
    const op = $("[name=operation]:checked", form)?.value;
    const childStatus = $("[name=household_children_status]:checked", form)?.value;
    $("[data-children-count]", form).hidden = childStatus !== "known";
    form.querySelectorAll("[data-category]").forEach(el => { el.hidden = el.dataset.category !== category; });
    form.querySelectorAll("[data-both]").forEach(el => { el.hidden = (el.dataset.both === "yes") !== (op === "both"); });
    form.querySelectorAll("[data-only]").forEach(el => { el.hidden = op !== "both" && el.dataset.only !== op; });
    form.querySelectorAll("[data-rent]").forEach(l => { l.innerHTML = opt(op === "buy" ? l.dataset.buy : l.dataset.rent); });
    $(".opts:has([name=operation])", form).className = `opts big n${category === "commercial" ? 4 : 3}`;
    const a = snapshot(), chosen = a.pets ?? [];
    const areaSelected=a.area_answer==='selected', wanted=a.parishes_wanted ?? [], preferred=$('[name=preferred_parish]',form);
    $('[data-area-selected]',form).hidden=!areaSelected && !(!a.area_answer && wanted.length);
    $('[data-area-preferred]',form).hidden=!areaSelected || (wanted.length<2 && !preferred.value);
    [...preferred.options].forEach(option=>{if(option.value){option.disabled=!wanted.includes(option.value);option.hidden=option.disabled;}});
    if(preferred.value && !wanted.includes(preferred.value))a.preferred_parish=preferred.value='';
    // Nobody is asked what to leave out before saying where.
    $("details.more", form).hidden=!a.area_answer && !(a.parishes_excluded ?? []).length;
    // Anywhere in Jersey is the whole island, less what they would avoid.
    (page ?? form).querySelectorAll(".pick-isle use").forEach(use => { const el = $(`[data-p="${use.getAttribute("href").replace("#isle-", "")}"]`, form);
      use.classList.toggle("on", a.area_answer === "any" && !!el && !(a.parishes_excluded ?? []).includes(el.value)); });
    const ages=$('[data-children-ages]',form), n=childStatus==='known' ? number(a.household_children) : null;
    const size=Number.isInteger(n) && n>=0 && n<=20 ? n : 0;
    if (ages.children.length!==size) {
      const previous=[...ages.querySelectorAll('select')].map(el=>el.value);
      ages.innerHTML=Array.from({length:size},(_,i)=>`<div class="field"><label for="child-age-${i}">Age of child ${i+1}</label><select id="child-age-${i}" data-child-age><option value="">Not given</option>${Array.from({length:18},(_,n)=>`<option value="${n}">${n===0?'Under 1':n}</option>`).join('')}</select></div>`).join('');
      ages.querySelectorAll('select').forEach((el,i)=>{el.value=previous[i]??'';});
    }
    $("[data-ages]", form).hidden = !size;
    $('[data-pets-mandatory]',form).hidden=!hasHouseholdPets({pets:chosen.map(kind=>({kind}))});
    form.querySelectorAll("[data-pet]").forEach(el => { el.hidden = !chosen.includes(el.dataset.pet); });
    $(".pet-count", form).hidden = !chosen.some(k => PETS[k]);
    // Only an answer can be essential: without it, its line is not there and is not marked.
    form.querySelectorAll('[data-must]').forEach(el=>{
      const key=el.dataset.must, on=answered(key,a), row=el.closest("label");
      row.hidden=!on; if (!on) el.checked=false; else if (NEED[key]) $("span",row).textContent=NEED[key](a);
    });
    $(".essentials", form).hidden = !$(".needs label:not([hidden])", form);
    if ((a.parishes_excluded ?? []).length) $("details.more", form).open = true;
    if (a.bedrooms_max || a.bedrooms_ideal) $("details.more-beds", form).open = true;
    if (wide()) write(a);
  };
  const slots = $("[data-viewing-slots]", form), addSlot = $("[data-add-slot]", form);
  const numberSlots = () => [...slots.children].forEach((row, i) => {
    $("legend", row).textContent = `Day and time ${i + 1}`;
    $("[data-remove]", row).innerHTML = `Remove<span class="sr"> day and time ${i + 1}</span>`;
  });
  addSlot.addEventListener("click", () => {
    if (slots.children.length >= 21) return;
    const row = document.createElement("fieldset");
    row.className = "field"; row.dataset.slot = "";
    row.innerHTML = `<legend></legend><div class="slot"><label><span>Day</span><select>${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => `<option value="${i + 1}">${d}</option>`).join("")}</select></label>
      <label><span>From</span><input type="time" data-start></label><label><span>Until</span><input type="time" data-end></label><button type="button" class="linkbtn" data-remove></button></div>`;
    $("[data-remove]", row).addEventListener("click", () => { errors.clear("viewing_availability"); row.remove(); numberSlots(); addSlot.disabled = false; addSlot.focus(); save(); });
    slots.append(row); numberSlots(); addSlot.disabled = slots.children.length >= 21; $("select", row).focus();
  });
  const controls = name => [...form.querySelectorAll(`[name="${name}"]`)];
  // The message of a day and time goes under its own row.
  const errors = formErrors(form, name => name === "viewing_availability" ? (slots.children[badRow] ? [...slots.children[badRow].querySelectorAll("select, input")] : controls(name))
    : name === "household_children_ages" ? [...form.querySelectorAll("[data-child-age]")] : controls(name));
  const said = () => { status.innerHTML = step === last ? checkSays : ""; };
  const tell = html => { note.innerHTML = html && `<p class="notice">${html}</p>`; };
  // A content blocker is noticed as the form begins, not when it ends.
  let asked = false;
  const askEarly = () => {
    if (asked) return;
    let here = false, warned = false; asked = true;
    tsReady.then(() => { here = true; if (warned) tell(""); });
    setTimeout(() => { if (!here && step < last && !sent && body.isConnected) { warned = true; tell(`Our security check has not loaded, so you may not be able to send this form. A content blocker can cause it. You can also call us on ${CALL}.`); } }, 6000);
  };
  // Each step is a place in the browser's history, so that its Back goes to the step before; the address does not change and nothing
  // of the answers goes in it. from: the step it was opened from; deep: how many places the form has added.
  const past = () => window.history.state?.apply ?? null;
  const place = (at, how) => { try { const now = past(); window.history[`${how}State`]({ apply: how === "push" ? { at, from: step, deep: (now?.deep ?? 0) + 1 } : { ...now, at } }, ""); } catch { /* the form works without it */ } };
  const go = (i, { focus = true, how = "push" } = {}) => {
    if (how) place(i, how);
    if (i !== step) tell("");
    step = i; if (i) byPage = false; gone = gone.filter(x => x > i);
    const steps = path(), a = snapshot();
    sets.forEach((s, j) => { s.hidden = j !== i; });
    body.dataset.step = i + 1;
    if (page) page.dataset.step = i + 1;
    counter.textContent = `Step ${steps.indexOf(i) + 1} of ${steps.length}`;
    bar.style.setProperty("--step", steps.indexOf(i) + 1);
    bar.style.setProperty("--total", steps.length);
    back.hidden = i === 0;
    next.textContent = i === last ? "Register my search" : "Continue";
    if (i > 0) askEarly();
    if (i === last) check ??= antiSpam($(".ts", form), { tsKey, tsReady }, html => { checkSays = html; said(); });
    said(); write(a);
    save();
    if (!focus) return;
    $("h2", sets[i]).focus({ preventScroll: true });
    const top = wide() || !page ? counter.parentElement : words;
    if (top.getBoundingClientRect().top < 0) top.scrollIntoView();
  };
  // Back to the step before, or to the one that asked for a part of the sentence. Further on, only once this one is right.
  const jump = i => {
    if (busy || i === step || (i > step && errors.show(checkStep(step, snapshot()), STEPS[step].fields))) return;
    go(i);
  };
  words.addEventListener("click", e => { const to = e.target.closest("[data-go]"); if (to) { e.preventDefault(); jump(Number(to.dataset.go)); } });
  const popped = () => {
    if (!form.isConnected) return window.removeEventListener("popstate", popped);
    const at = past()?.at;
    if (busy || !Number.isInteger(at) || at === step) return;
    go(path().filter(i => i <= at).at(-1) ?? 0, { how: "" });
  };
  window.addEventListener("popstate", popped);

  form.addEventListener("input", e => { if (["search_category", "operation"].includes(e.target.name)) byPage = false;
    if (e.target.closest("[data-slot]")) errors.clear("viewing_availability");
    if (["household_children", "requirements"].includes(e.target.name)) sync();
    if (e.target.matches("[data-child-age]")) errors.clear("household_children_ages"); save(); });
  // Where: a change that takes something away is made at once, and said with a way back.
  const whereNow = () => { const a = snapshot(); return { area_answer: a.area_answer, parishes_wanted: a.parishes_wanted, preferred_parish: a.preferred_parish, parishes_excluded: a.parishes_excluded }; };
  const areaSaid = $(".area-said", form);
  const sayArea = (text = "", before = null) => {
    areaSaid.textContent = text || (area?.area_answer === "selected" ? "Press a parish by name or on the island. Press it again to take it off." : "");
    if (!before) return;
    const undo = Object.assign(document.createElement("button"), { type: "button", className: "linkbtn", textContent: "Undo" });
    undo.addEventListener("click", () => {
      for (const name of ["area_answer", "parishes_wanted", "parishes_excluded"]) controls(name).forEach(x => { x.checked = [before[name]].flat().includes(x.value); });
      sync(); $("[name=preferred_parish]", form).value = before.preferred_parish; sync();
      area = whereNow(); sayArea(); save(); ["area_answer", "parishes_wanted"].forEach(errors.clear);
      controls("area_answer").find(x => x.checked)?.focus();
    });
    areaSaid.append(" ", undo);
  };
  const changeArea = t => {
    const before = area, preferred = $("[name=preferred_parish]", form), name = saint(t.value), favourite = before.preferred_parish && saint(before.preferred_parish);
    let text = "";
    if (t.name === "area_answer" && t.value !== "selected" && before.parishes_wanted.length) {
      controls("parishes_wanted").forEach(x => { x.checked = false; }); preferred.value = "";
      text = before.parishes_wanted.length === 1 ? `${saint(before.parishes_wanted[0])} is off your list.` : "The parishes you picked are off your list.";
    }
    if (t.name === "parishes_wanted" && !t.checked) text = `${name} is off your list${favourite === name ? ", and it was the one you liked most" : ""}.`;
    // A parish is either wanted or avoided.
    const other = { parishes_wanted: "parishes_excluded", parishes_excluded: "parishes_wanted" }[t.name];
    const twin = other && t.checked && controls(other).find(x => x.value === t.value && x.checked);
    if (twin) { twin.checked = false; text = t.name === "parishes_wanted" ? `${name} is no longer one to avoid.` : `${name} is now one to avoid, not one of your parishes.`; }
    if (preferred.value && !controls("parishes_wanted").some(x => x.checked && x.value === preferred.value)) preferred.value = "";
    area = whereNow(); sayArea(text, text && before);
  };
  form.addEventListener("change", e => {
    const t = e.target;
    const amount = MONEY.includes(t.name) ? number(t.value) : null;
    if (typeof amount === "number") t.value = amount.toLocaleString("en-GB", { maximumFractionDigits: 2 });
    if (t.name === "household_children_status" && t.value !== "known") $("[name=household_children]", form).value = "";
    // "No pets" stands alone.
    if (t.name === "pets" && t.checked)
      controls("pets").forEach(x => { if (x !== t && (["none","unknown"].includes(t.value) || ["none","unknown"].includes(x.value))) x.checked = false; });
    if (["area_answer", "parishes_wanted", "parishes_excluded", "preferred_parish"].includes(t.name)) changeArea(t);
    sync(); save();
    if (t.name === "search_category") go(step, { focus: false, how: "" }); // the number of steps may be another
  });
  form.addEventListener("click", e => {
    const name = e.target.closest("[data-clear]")?.dataset.clear;
    if (!name) return;
    controls(name).forEach(x => { x.checked = false; });
    if (name === "household_children_status") $("[name=household_children]", form).value = "";
    errors.clear(name); sync(); save(); controls(name)[0].focus();
  });
  // A parish pressed on the island is its checkbox pressed. The keyboard and screen readers use the checkboxes.
  (page ?? form).addEventListener("click", e => {
    const key = step === 1 && e.target.closest(".pick-isle use")?.getAttribute("href").replace("#isle-", "");
    if (!key) return;
    if (area.area_answer !== "selected") controls("area_answer").find(x => x.value === "selected").click();
    $(`[data-p="${key}"]`, form)?.click();
  });
  back.addEventListener("click", () => {
    if (step === 0 || busy) return;
    const to = path().filter(i => i < step).at(-1), here = past(), same = here?.at === step && here.from === to;
    go(to, { how: same ? "" : "replace" });
    if (same) window.history.back();
  });
  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (busy || next.disabled) return;
    const a = snapshot();
    said();
    errors.clear("viewing_availability"); badRow = Math.max(0, badSlot(a.viewing_availability));
    if (errors.show(checkStep(step, a), STEPS[step].fields)) return;
    if (step < last) return go(path().find(i => i > step));
    const token = check.token();
    if (!token) return;
    busy = true; const done = sending(next);
    let r, data;
    try {
      r = await postForm("/api/applicants", { ...toBody(a), turnstile: token });
      data = await r.json().catch(() => ({}));
    } catch { data = null; }
    busy = false;
    if (r?.ok) {
      sent = true;
      try { sessionStorage.removeItem(STORE); } catch { /* nothing to clear */ }
      check.remove(); write(a);
      a.parishes_wanted.forEach(p => $(`use[href="#isle-${p.toLowerCase().replace(/ /g, "-")}"]`, words)?.classList.add("on")); // the buttons that lit them go
      const deep = past()?.deep;
      showRegistrationConfirmation(body, a.search_category === "commercial" ? "business" : { rent: "rent", buy: "sale" }[a.operation]);
      if (deep) window.history.go(-deep); // Back leaves from here, not through the steps
      return;
    }
    done(); check.reset();
    // What the server refuses brings the visitor back to the first step with something to put right.
    const fields = data?.fields && typeof data.fields === "object" ? data.fields : {}, at = STEPS.findIndex(s => s.fields.some(k => fields[k]));
    if (at >= 0 && at !== step) go(at, { focus: false });
    const marked = errors.show(fields);
    // It may have arrived. A search sent twice is compared with the first by one of us (REG-12), never lost or doubled.
    if (!data) { status.innerHTML = `We could not confirm that your search arrived. Your answers are still here. Send them again, or call ${CALL}: if we already have your search, we will compare the two.`; return; }
    const sorry = marked ? "Please check the marked answers." : Object.values(fields).join(". ") || String((r.status < 500 && data.error) || "We could not send it.");
    status.textContent = `${sorry.replace(/\.?$/, ".")} Your answers are still here.`;
    if (!marked) status.insertAdjacentHTML("beforeend", ` Please try again, or call ${CALL}.`);
  });

  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(STORE)); } catch { /* nothing saved */ }
  if (saved?.a && typeof saved.a === "object") for (const el of form.elements) {
    const v = saved.a[el.name];
    if (!FIELDS.has(el.name) || PRIVATE.includes(el.name) || v === undefined || saved.byPage && ["search_category", "operation"].includes(el.name)) continue;
    if (el.type === "checkbox") el.checked = Array.isArray(v) && v.includes(el.value);
    else if (el.type === "radio") el.checked = v === el.value;
    else if (typeof v === "string") el.value = v;
  }
  if (saved?.a?.requirement_priorities?.values) form.querySelectorAll('[data-must]').forEach(el=>{
    if (el.dataset.must!=='children') el.checked=saved.a.requirement_priorities.values[el.dataset.must]==='must';
  });
  // From a page of homes to rent, for sale or of businesses, the first questions come answered (pages.js, registerFor); never over an answer of theirs.
  const [category, operation] = { __proto__: null, rent: ["residential", "rent"], sale: ["residential", "buy"], business: ["commercial"], premises: ["commercial", "rent"] }[window.location.hash.slice(1)] ?? [];
  if (category && !form.querySelector(":is([name=search_category], [name=operation]):checked"))
    form.querySelectorAll(`[name=search_category][value=${category}]${operation ? `, [name=operation][value=${operation}]` : ""}`).forEach(el => { el.checked = byPage = true; });
  sync(); area = whereNow(); sayArea();
  // Each step change puts focus on the step's heading (WCAG 2.4.3); opening the page does not: it is read from its top.
  const savedStep=Number.isInteger(saved?.step) && saved.step > 0 && saved.step <= last ? saved.step : 0;
  const lost = (Array.isArray(saved?.gone) ? saved.gone : []).filter(i => Number.isInteger(i) && path().includes(i) && i <= savedStep);
  let start = savedStep > 1 && !area.area_answer ? 1 : lost.length ? Math.min(...lost) : savedStep;
  if (!path().includes(start)) start = path().filter(i => i < start).at(-1);
  gone = lost.filter(i => i > start); // still to be filled in again further on
  try { window.history.scrollRestoration = "manual"; } catch { /* the browser's own way */ }
  go(start, { focus: false, how: "replace" });
  if (lost.length && start === Math.min(...lost)) tell("We kept your search. For your privacy, your viewing times, household and contact details were cleared: please fill them in again.");
}
