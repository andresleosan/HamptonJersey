// What Hampton Estates does for owners. Facts about the agency are the ones the website already states; anything about
// Jersey law or the market carries its source.
import { page, people, crumbsNav, buttons, table, steps, list, link, src, FORM_SCRIPT, PHONE, TEL, OWNERS, BUSINESSES } from "./layout.js";
import { ownerForm } from "../../site/owner.js";
import pages from "../../site/pages.js";

const updated = "2026-12-23";
const notAdvice = "This page is general information, not legal, tax or financial advice.";

export const valuations = page({
  path: "/valuations", type: "Service", service: "Property valuation", updated,
  title: "Free Property Valuation in Jersey | Hampton Estates Jersey",
  description: "Find out what your Jersey home, rental or business premises could be worth. Free valuations from a family agency in St Helier. Call 01534 727582.",
  h1: "Free property valuations in Jersey",
  summary: "Free valuations for owners who are thinking of selling or letting a property in Jersey.",
  crumbs: [["Home", "/"], ["Valuations", "/valuations"]],
  lead: "Thinking of selling or letting in Jersey, Channel Islands? We will tell you what your property could achieve, free of charge. You deal with a small family team on Bath Street, St Helier.",
  // The form for owners, drawn here so that it is in view before any script runs; site/form-page.js makes it work.
  form: `<section class="ask land" id="request" aria-labelledby="request-h" data-form="owner">
<h2 class="heading" id="request-h">Ask for your free valuation</h2>
<p>Send us the details and the team will contact you. If you would rather talk, call <a class="num" href="${TEL}">${PHONE}</a>.</p>
<noscript><style>.owner-form{display:none!important}</style><p class="notice">The form needs JavaScript. Please call us instead.</p></noscript>
${ownerForm(true)}
</section>
${FORM_SCRIPT}`,
  sections: [
    { id: "included", h2: "What do you get from a free valuation?",
      answer: "You get our view of the price your property could sell for in Jersey, or the rent it could let for. There is no charge. You can use it to decide whether to sell, let or stay where you are, and to work out what you could afford to do next.",
      body: `<p>Ask how we reached the figure. A valuation is easier to judge when you can see what it rests on, so it is a fair question to put to any agent you speak to.</p>
<p>We also give free valuations of property outside the island.</p>` },
    { id: "value", h2: "What affects the value of a home in Jersey?",
      answer: "Location, size, condition, parking and outside space all matter, as they do anywhere. In Jersey, three more things count: whether the home is freehold, flying freehold or share transfer, whether it is Qualified or Registered, and whether any restriction limits who can buy it or live in it.",
      body: `<p>Restrictions narrow the number of people who can buy. Some homes are reserved for first-time buyers, and some developments have a minimum age. Our guide to ${link("/guides/jersey-housing-qualifications", "Jersey housing qualifications")} explains who can buy what.</p>
<p>Published figures are a useful check on any valuation. The median 3-bedroom house sold for £709,000 and the median 2-bedroom flat for £465,000 in Jersey between July and September 2026.</p>
${table("t-median", "Median sale prices in Jersey, third quarter of 2026", ["Type of home", "Median price"], [["1-bedroom flat", "£297,000"], ["2-bedroom flat", "£465,000"], ["2-bedroom house", "£560,000"], ["3-bedroom house", "£709,000"], ["4-bedroom house", "£1,050,000"]], [1])}
<p>Source: ${src("prices", "Statistics Jersey")}, published 5 November 2026. The report counts 270 sales in the quarter, so the figures can move from one quarter to the next. It leaves out homes restricted to first-time buyers and those sold through the affordable housing gateway. Overall, prices were almost unchanged over the year.</p>` },
    { id: "surveyor", h2: "Is an agent's valuation the same as a surveyor's?",
      answer: "No. An agent's valuation is an opinion of the price a property should reach on the market, used to set an asking price or a rent. A surveyor's valuation is a formal report, usually paid for, which a mortgage lender or a court may ask for. A survey also looks at the building's condition.",
      body: `<p>You may meet both in the same sale. We help you choose an asking price at the start. Once you have accepted an offer, the buyer may arrange a survey, and the buyer's lender may want its own valuation (${src("consultation", "Government of Jersey")}).</p>
<p>If you need a figure for a court case, an estate or a loan, ask your lawyer or lender what kind of report they will accept before you order one.</p>` },
    { id: "ready", h2: "What should you have ready for a valuation?",
      answer: "Nothing is essential, and you can ask for a valuation with only the address. It helps to know how you own the property, what work has been done and when, and what you pay in service charges if it is a flat. For a let property, have the tenancy agreement and the current rent.",
      body: list(["The address and the type of property", "Freehold, flying freehold or share transfer, if you know", "Plans, planning permissions and guarantees for past building work", "Service charge statements, for a flat", "The tenancy agreement and rent, if it is let", "Whether you hope to sell, let or compare the two"]) },
    { id: "rental-business", h2: "Can you value a rental or a business?",
      answer: "Yes. We can suggest a rent for a home you plan to let, as well as a sale price. Owners of cafés, restaurants, shops, lodging houses and other business premises in Jersey can ask us too. Tell us whether you own the building, hold a lease or run the business from it.",
      body: `<p>There is more on each in ${link("/landlords", "letting your property")} and ${link("/sell-a-business", "selling a business")}. For a home, see ${link("/sell", "how selling in Jersey works")}.</p>` },
  ],
  sources: ["prices", "consultation"], note: notAdvice,
  aside: ["#request", "Ask for a valuation"],
  band: { h2: "Find out what your property could achieve", text: "Send us the address and tell us whether you want to sell or let. Valuations are free.",
    links: [["#request", "Ask for a valuation"], ["/contact", "Contact the office"]] },
});

// /sell opens with the photo of a home we are selling now, chosen when the page is served; without one the heading does without.
const PHOTO = "<!--photo-->", ACTIONS = [["/valuations", "Book a free valuation"], [TEL, `Call ${PHONE}`]];
const homePhoto = PUB => {
  const p = pages.leadHome(PUB.filter(x => pages.inCategory(x, "sale") && !pages.isTrade(x))), f = p && pages.coverOf(p);
  return f ? `<div class="ph${f.height > f.width ? " tall" : ""}">${pages.foto(f, "wide", { alt: `${p.title}, a home we are selling now`, first: true })}</div>` : "";
};
const sellHeading = ({ h1, crumbs, lead }) => { const name = pages.nameFit(h1);
  return `<header class="page-head pictured sea ${name.cls}" style="${name.style}">${crumbsNav(crumbs)}<h1>${name.html}</h1>
${PHOTO}
<div class="say"><p>${lead}</p>${buttons(ACTIONS)}</div></header>`; };
// The cover of your home: choosing a parish lights it with CSS alone; site/cover.js writes its name and the home's. Nothing is sent.
const cover = `<section class="cover-maker lights land" aria-labelledby="cover-h"><div class="cover-ask"><h2 class="heading" id="cover-h">Which parish is your home in?</h2>
<fieldset class="parish-pick"><legend class="sr">Parish</legend>${Object.keys(pages.PARISHES).map(name =>
  `<label><input type="radio" name="cover-parish" value="${name}" data-p="${pages.slug(name)}"${name === "St Saviour" ? " checked" : ""}><span>${name}</span></label>`).join("")}</fieldset>
<label class="field" id="cover-field"><span>What is it called?</span><input id="cover-input" type="text" maxlength="40" autocomplete="off" placeholder="Its name, or number and street"></label>
<p class="hint">See how it would look for sale. This stays on your screen: nothing is sent.</p>
<a class="btn" href="${OWNERS}">Ask what it could sell for</a></div>
<div class="cover sea" aria-live="polite"><p class="lead">For sale in <span class="cover-where"><span id="cover-parish">St Saviour</span>, </span>Jersey</p>
${pages.isla({ pick: true })}
<div><p class="cover-name" id="cover-name" style="--w:${pages.nameFit("Your home").narrow}">Your home</p>${pages.OSM}</div></div>
<script type="module" data-shell src="/cover.js"></script></section>`;
const friday = `<section class="friday sea" id="royal-court" aria-labelledby="rc-h"><p class="friday-word" aria-hidden="true">Friday</p><div class="split"><div class="side"><h2 class="voice" id="rc-h">What happens at the Royal Court when you sell?</h2></div>
<div class="body prose"><p class="lead">The contract of sale is passed before the Royal Court of Jersey, which sits for property on Friday afternoons. Buyer and seller attend in person or appoint someone to act for them. The sale is not certain until that moment. The contract is then recorded in the Public Registry.</p>
<p>A freehold house sale in Jersey, Channel Islands, completes in the Royal Court, and there is no exchange of contracts before it.</p>
<p>The contract has to be presented by a qualified lawyer, such as an advocate or solicitor of the Royal Court (${src("registry", "Public Registry")}). The Friday sitting is described in the ${src("chambers", "Chambers real estate guide")}.</p>
<p>By custom, a set of keys is handed over when the contract is passed, but the seller often has until around midday on the Saturday to move out. The seller is usually paid on the second working day after the contract is passed (${src("mourantSale", "Mourant")}). Ask your lawyer to confirm both for your sale, above all if you are buying another home with the money.</p></div></div></section>`;

const sellEntry = {
  path: "/sell", type: "Service", service: "Residential property sales", updated,
  title: "Sell Your House in Jersey | Hampton Estates Jersey",
  description: "How selling a home in Jersey works, from valuation to the Royal Court: the steps, the costs and what your agent does. Start with a free valuation.",
  h1: "Sell your home in Jersey",
  summary: "How a home is sold in Jersey: the steps, who pays what, how long it takes and what happens at the Royal Court.",
  crumbs: [["Home", "/"], ["Sell", "/sell"]],
  lead: "We value your home in Jersey free of charge, advertise it with photographs and full details, and show buyers round. You deal with a small family team on Bath Street, from the first viewing through to completion.",
};
export const sell = page({ ...sellEntry, signed: "end",
  opening: sellHeading(sellEntry),
  feature: people("hampton", "What will Hampton Estates do for you?", `<p>Viewings run from Monday to Saturday, in person or by live video, and you deal with the family directly.</p>
<p>Live video helps when a buyer is moving to Jersey and cannot travel yet. People also register what they are looking for with us, so tell us early if you are thinking of selling.</p>
<p>${link("/about", "Meet the team")}, see ${link("/properties", "the properties we have now")}, or read ${link("/guides/buying-property-in-jersey", "how buyers pay for and complete a purchase")}.</p>`) + "\n" + cover,
  sections: [
    { id: "process", h2: "How does selling a house in Jersey work?",
      answer: "You set a price, advertise the home and accept an offer. The buyer then arranges the mortgage and any survey while the lawyers check the title and draft the contract. A freehold or flying freehold sale completes when the contract is passed before the Royal Court. A share transfer sale completes without the court.",
      body: `${steps(["Get a valuation and agree an asking price with your agent.", "Appoint a Jersey lawyer and gather your paperwork before the home is advertised.", "Advertise the home and hold viewings.", "Compare offers. Ask how each buyer will pay and whether they have a home to sell first.", "Accept an offer. The buyer's lawyer, lender and surveyor do their checks.", "Pass the contract before the Royal Court, or sign the share transfer, and hand over the keys."])}
<div class="binding"><p class="heading">Accepting an offer does not bind either side.</p>
<p>A ${src("consultation", "Government of Jersey paper from October 2026")} says Jersey has no equivalent of the English exchange of contracts between an accepted offer and completion. Some buyers and sellers sign a pre-sale agreement in the meantime. It is optional, so ask your lawyer whether it would help you.</p></div>` },
    { id: "royal-court", h2: "What happens at the Royal Court when you sell?", full: friday },
    { id: "costs", h2: "What does it cost to sell a house in Jersey?",
      answer: "A seller in Jersey normally pays an estate agent and a lawyer. Fees are agreed with each of them, so ask for both in writing before you commit. The buyer pays the stamp duty. If you have a mortgage, it is repaid from the sale price before the balance reaches you.",
      body: `${table("t-costs", "Who pays for what in a Jersey sale", ["Cost", "Who pays", "How it is set"], [
        ["Estate agent's fee or commission", "Seller", "Agreed with your agent. Ask for a written quote"],
        ["Seller's lawyer", "Seller", "Agreed with the lawyer at the start"],
        ["Existing mortgage", "Seller", "Repaid from the sale price"],
        ["Parish and Island rates", "Shared", "Divided between buyer and seller in the contract"],
        ["Stamp duty or land transaction tax", "Buyer", `Set by law. See ${link("/guides/buying-property-in-jersey#stamp-duty", "the 2026 bands")}`],
        ["Survey and buyer's searches", "Buyer", "Set by the surveyor and by each office"]])}
<p>Source for the lawyer, mortgage, rates and stamp duty lines: ${src("mourantSale", "Mourant")}, a Jersey law firm.</p>` },
    { id: "time", h2: "How long does it take to sell a house in Jersey?",
      answer: "The Government of Jersey says only that a sale may take weeks or months. What decides it is the buyer's finance, whether other sales have to happen first, and what the searches and survey turn up. Having your paperwork ready before you advertise saves you one avoidable wait.",
      body: `<p>Be wary of anyone who promises a date. A Government consultation paper names three things that slow a sale down: finance, property chains and problems found during legal enquiries or surveys (${src("consultation", "Government of Jersey")}).</p>` },
    { id: "tenure", h2: "Freehold, flying freehold or share transfer: what changes for a seller?",
      answer: "Freehold and flying freehold homes are sold by a contract passed before the Royal Court. With share transfer, you sell shares in the company that owns the building, and those shares carry the right to live in the home. That sale has its own legal process and does not go through the court.",
      body: `${table("t-tenure", "The three common forms of ownership in Jersey", ["Form", "What you are selling", "Royal Court"], [["Freehold", "The land and the building", "Yes"], ["Flying freehold", "A unit in a larger building, with rights and duties over the shared parts", "Yes"], ["Share transfer", "Shares in the company that owns the building", "No"]])}
<p>Source: ${src("consultation", "Government of Jersey")}. If you are not sure which you have, your lawyer can tell you from the papers you signed when you bought.</p>` },
    { id: "paperwork", h2: "What paperwork should a seller prepare?",
      answer: "Gather what a careful buyer will ask about: planning history, past building work, boundaries, rights of way, drainage and any service charges. Sellers of homes are also expected to complete the Standard Seller Questionnaire, introduced in 2019. Your lawyer will send it to you, and it pays to answer it early.",
      body: `<p>A Jersey home is normally sold in the state it is in on the day of the contract, but a buyer can rely on what you wrote in the questionnaire, so answer it with care (${src("mourantSale", "Mourant")}). The list of what buyers ask about comes from the ${src("consultation", "Government of Jersey")}.</p>` },
    { id: "tenant", h2: "Can you sell a house in Jersey with a tenant in it?",
      answer: "Yes, and the rented dwelling licence passes to the new owner with the property. If you want it empty, selling is a valid reason to end a periodic tenancy, with at least three months' notice, or six if the tenancy has lasted five years or more. It does not apply during an initial fixed term.",
      body: `<p>The new owner must be reported within 28 days so that the licence can be updated (${src("licence", "Government of Jersey")}). Notice periods are in the ${src("tenancyGuide", "official guide to the tenancy law")} and in our summary of ${link("/guides/jersey-landlord-rules", "Jersey landlord rules")}.</p>` },
  ],
  sources: ["consultation", "mourantSale", "registry", "chambers", "licence", "tenancyGuide"], note: notAdvice,
  aside: ["/valuations", "Free valuation"],
  band: { h2: "Start with a free valuation", text: "Send us the address of your home. We will tell you what it could sell for and answer your questions about the next step.",
    links: [[OWNERS, "Tell us about your home"], ["/valuations", "How valuations work"]] },
});
export const sellPage = PUB => sell.html.replace(PHOTO, () => homePhoto(PUB));

export const landlords = page({
  path: "/landlords", type: "Service", service: "Residential lettings", updated,
  title: "Letting Agents in Jersey for Landlords | Hampton Estates",
  description: "Let your Jersey property through a family agency in St Helier, established in 1982. Free rental valuation, viewings Monday to Saturday. Call 01534 727582.",
  h1: "Let your property in Jersey",
  summary: "How to let a home in Jersey through Hampton Estates, and what a landlord needs in place first.",
  crumbs: [["Home", "/"], ["Landlords", "/landlords"]],
  signed: "end", lead: "We suggest a rent for your property in Jersey, free of charge, advertise the home on our website and show it to prospective tenants. This page also covers who can rent it and what the law asks of you before a tenant moves in.",
  actions: [[OWNERS, "Tell us about your property"], [TEL, `Call ${PHONE}`]],
  sections: [
    { id: "how", h2: "How does letting with Hampton Estates work?",
      answer: "You tell us about the property and we suggest a rent, free of charge. We then advertise the home on our website and show it to prospective tenants from Monday to Saturday, in person or by live video. Joshua Franco handles day-to-day lettings and is your first call for rental enquiries.",
      body: `${steps(["Send us the address through the Sell or let form, or call the office.", "Agree an asking rent and the date the home will be free.", "Check that your licence and safety reports are in order.", "We advertise the home and arrange viewings.", "Choose your tenant, check their registration card and sign the agreement."])}
<p>Before you decide, ask us which parts of the work we would do and which would stay with you, and ask for the cost in writing.</p>` },
    { id: "rent", h2: "How much rent could you ask in Jersey?",
      answer: "It depends on the home's size, condition, parish and housing category, and on what else is available that month. Across Jersey, advertised rents were 1% higher in the year to September 2026 than in the year before. We can suggest a figure for your own property, free of charge.",
      body: `<p>That figure comes from ${src("prices", "Statistics Jersey")}. It measures the rents that are advertised, which may not be the rents finally agreed.</p>
<p>Set the first rent with care. You are free to agree it at the start of a new tenancy, but the law limits later increases to once a year and, in most cases, to the rise in the Jersey Retail Prices Index (${src("tenancyGuide", "official guide")}). You can ask for a ${link("/valuations", "free rental valuation")}.</p>` },
    { id: "who", h2: "Who can rent a Qualified or a Registered home?",
      answer: "Every home in Jersey is either Qualified or Registered. Qualified homes can be let to people with Permanent Entitled, Entitled, Licensed or Licensed for Lease Only status. Registered homes can be let to anyone with a residential status. You must check the tenant's registration card before they move in.",
      body: `<p>Check that the card is in date as well (${src("landlordCards", "Government of Jersey")}). About 90% of homes are Qualified. If you do not know which yours is, the Employment, Social Security and Housing department can tell you.</p>
<p>Read more on ${link("/guides/jersey-housing-qualifications", "who can rent Qualified or Registered housing")}.</p>` },
    { id: "before", h2: "What do you need in place before you let?",
      answer: "You need a Rented Dwellings Licence for the property, a current electrical report, an annual gas inspection if there is a gas supply, and smoke alarms on every storey. You also need a written tenancy agreement and a condition report. The deposit must go into the island's protection scheme within 30 days.",
      body: `${table("t-before", "Before you let a home in Jersey", ["What", "Detail"], [["Rented Dwellings Licence", "£61.50, valid for two years, one for each home"], ["Electrical report (EICR)", "Valid for five years. A new tenant gets a copy when they move in"], ["Gas inspection", "Every year, by a Gas Safe registered engineer"], ["Smoke alarms", "One on every storey"], ["Carbon monoxide alarm", "In each habitable room where fuel is burned"], ["Deposit", "Protected with MyDeposits Jersey within 30 days of receipt"]])}
<p>Sources: ${src("licence", "Rented Dwellings Licence")} and ${src("deposits", "deposit protection")}, both Government of Jersey.</p>` },
    { id: "april-2026", h2: "What changed for landlords in April 2026?",
      answer: "The amended Residential Tenancy Law came into force on 15 April 2026. New tenancies start with a fixed term of up to three years or run as periodic from day one. Rent can rise once a year, with two months' notice. A landlord now needs a year's notice to end a periodic tenancy without a reason.",
      body: `<p>Shorter periods apply when you have one of the reasons in the law, such as selling or moving in yourself (${src("tenancyGuide", "official guide")}). Our guide to ${link("/guides/jersey-landlord-rules", "Jersey landlord rules")} has the full table.</p>` },
    { id: "talk", h2: "Talk to us about your property",
      body: `<p>We are letting agents in St Helier, Jersey, Channel Islands, and we let homes across the island for their owners.</p>
<p>Send us the address through the ${link(OWNERS, "Sell or let form")}, or call <a class="num" href="${TEL}">${PHONE}</a>. If you are weighing up a sale instead, see ${link("/sell", "how selling a home in Jersey works")}.</p>` },
  ],
  sources: ["prices", "tenancyGuide", "landlordCards", "licence", "deposits"], note: notAdvice,
  aside: [OWNERS, "Let your property"],
  band: { h2: "Thinking of letting your property?", text: "Send us the address and the date it will be free. We will suggest a rent and tell you what to put in place first.",
    links: [[OWNERS, "Tell us about your property"], ["/valuations", "Free rental valuation"]] },
});

export const sellABusiness = page({
  path: "/sell-a-business", type: "Service", service: "Sale of businesses and commercial premises", updated,
  title: "Sell a Business in Jersey | Hampton Estates Jersey",
  description: "Selling a restaurant, café, shop or lodging house in Jersey? Talk to a St Helier family agency established in 1982 before you advertise. Free valuation.",
  h1: "Sell your business or commercial premises in Jersey",
  summary: "How a café, restaurant, shop, lodging house or other commercial property is sold in Jersey, including leases, GST and licences.",
  crumbs: [["Home", "/"], ["Sell a business", "/sell-a-business"]],
  signed: "end", lead: "Selling a restaurant, café, shop or lodging house in Jersey? Talk to us before you advertise. Tell us what you want kept private, and we will give you a free first view of the price.",
  actions: [[TEL, `Call ${PHONE}`], [OWNERS, "Send us the details"]],
  sections: [
    { id: "what", h2: "What are you selling: the lease, the freehold or the business?",
      answer: "It can be any of the three, or a mix. The freehold is the building. The lease is your right to use someone else's building. The business is the trade itself: goodwill, equipment and stock. Settle this first, because it decides who can buy, what paperwork is needed and how the price is made up.",
      body: table("t-what", "Three things a Jersey owner might sell", ["What", "What the buyer gets", "What to check first"], [["Freehold", "The building, sold with or without the business", "Title, planning use and any tenants"], ["Lease", "Your remaining term, on the lease's own conditions", "Years left, rent reviews and the landlord's consent"], ["Business", "Goodwill, equipment and stock", "Accounts, staff and licences"]]) },
    { id: "value", h2: "How is a small business valued?",
      answer: "Buyers look at what the business earns, what the premises are worth and what they would have to spend. For a café or restaurant that means trading figures, the rent, the years left on the lease and the state of the kitchen. For a lodging house, it is mainly the income and the building.",
      body: `<p>We can give you a free first view of the price for the premises and the sale as a whole. Your accountant is the right person to prepare the trading figures a buyer will want to see. Have three things to hand: the last few years of accounts, the lease, and a list of the equipment that is included.</p>` },
    { id: "lease", h2: "What happens to the lease when you sell a business in Jersey?",
      answer: "The lease itself decides. Most commercial leases in Jersey need the landlord's consent before they can pass to a buyer, so read yours before you advertise. A business tenant has no automatic right to stay when the term ends, which makes the number of years left an important part of the price.",
      body: `<p>Leases of more than nine years are passed before the Royal Court and registered. Leases of nine years or less are not, unless they include an option to renew beyond nine years. In Jersey the outgoing tenant is normally released once the lease has been passed on. These points come from two Jersey law firms, ${src("leasesOgier", "Ogier")} and ${src("leasesMourant", "Mourant")}. Ask your own lawyer how they apply to your lease.</p>` },
    { id: "gst", h2: "Is GST due when you sell a business in Jersey?",
      answer: "It depends on what you sell. A seller registered for GST usually has to account for it on business assets. If the buyer takes over a working business and carries on the same trade, the sale may be free of GST as the transfer of a going concern. The buyer must then be registered too.",
      body: `<p>Selling the equipment on its own does not qualify, because the buyer has to receive a business that can keep running. If you charge GST when you should not have, you will have to refund it. The conditions are on the ${src("togc", "Government of Jersey GST page")}, and the Taxes Office will answer questions about your own case.</p>` },
    { id: "licences", h2: "Does the business licence pass to the buyer?",
      answer: "Do not assume so. When a sole trader or partnership changes hands, the new owner has to apply to the Government's Business Hub. A company needs a new licence if less than 60% of its shares will belong to people with Permanent Entitled, Entitled, Entitled for Work Only or Licensed status.",
      body: `<p>Applications can be refused, so the ${src("businessLicence", "official guidance")} recommends applying before the change of ownership. Buying a business does not give the buyer a right to work in it either: that depends on their own status.</p>
<p>A food business has to be registered by its new owner, 28 days before trading starts (${src("food", "Government of Jersey")}). If you sell alcohol, ask about the licence early, as the rules are due to change in 2027. Write to liquorlicensing@gov.je.</p>` },
    { id: "lodging-house", h2: "How do you sell a lodging house in Jersey?",
      answer: "Buyers will want to see the registration, the number of units and lodgers it allows, the income from each unit and the state of the building. A registered lodging house has limits on how many people can stay, must meet set standards and must have a named keeper, so have those papers ready.",
      body: `<p>Those duties are set out in the Government's ${src("housing", "housing guidance")}. Say plainly which units are self-contained and which share a kitchen or bathroom, because the occupiers' rights differ. If you call your property a guest house, check how it is registered before you advertise it. Ask your lawyer what the buyer must do to take over the registration.</p>` },
    { id: "confidential", h2: "Can you keep the sale of a business confidential?",
      answer: "Tell us what you want kept private before anything is advertised. An advert can give the type of business, the part of town and the price without naming it, and invite buyers to ask for the rest in confidence. That way staff, suppliers and customers can hear about it from you.",
      body: `<p>Decide early who may see the accounts and at what point. You could release them only once a buyer has viewed and shown how they would pay.</p>` },
    { id: "now", h2: "Businesses we are selling now",
      body: `<p>We are estate agents who sell business premises as well as homes: restaurants, cafés, shops and lodging houses in Jersey, Channel Islands.</p>
<p>See the current ${link(BUSINESSES, "businesses for sale in Jersey")}, with the price where the owner has chosen to publish it. If you are ready to talk about yours, start with a ${link("/valuations", "free valuation")}.</p>` },
  ],
  sources: ["leasesOgier", "leasesMourant", "togc", "businessLicence", "food", "housing"], note: notAdvice,
  aside: [BUSINESSES, "Businesses for sale"],
  band: { h2: "Talk to us before you advertise", text: "Call and ask for Gilberto Franco or Joshua Franco. Advice and valuations are free.",
    links: [[TEL, `Call ${PHONE}`], ["/contact", "Visit the office"]] },
});
