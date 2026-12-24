// What Hampton Estates does for owners. Facts about the agency are the ones the website already states; anything about
// Jersey law or the market carries its source.
import { page, crumbsNav, buttons, table, bar, steps, list, link, src, withToday, offered, homesNow, homePhoto, nameOf, showing, face, portraitFirst, FORM_SCRIPT, PHONE, TEL, OWNERS, BUSINESSES } from "./layout.js";
import { ownerForm } from "../../site/owner.js";
import lib from "../../site/lib.js";
import pages from "../../site/pages.js";
import team from "../team.cjs";

const ON_OFFER = "<!--on offer-->", PHOTO = "<!--photo-->", HOMES = "<!--homes-->"; // where today's listings go
const updated = "2026-12-23";
const notAdvice = "This page is general information, not legal, tax or financial advice.";

export const valuations = page({
  path: "/valuations", type: "Service", service: "Property valuation", updated,
  title: "Free Property Valuation in Jersey | Hampton Estates Jersey",
  description: "Find out what your Jersey home, rental or business premises could be worth. Free valuations from a family agency in St Helier. Call 01534 727582.",
  h1: "Free property valuations in Jersey",
  summary: "Free valuations for owners who are thinking of selling or letting a property in Jersey.",
  crumbs: [["Home", "/"], ["Valuations", "/valuations"]],
  lead: "Thinking of selling or letting? We will tell you what your property could achieve, free of charge.",
  // Who answers, beside the form from the first moment; the form, drawn here so that it is in view before any script runs
  // (site/form-page.js makes it work); and what comes after sending it, under the faces or, on a phone, under the button. Over the
  // form, only for whoever comes from /sell, the home they named there (site/arrival.js).
  form: `<section class="asked" id="people" aria-labelledby="people-h"><h2 id="people-h">You deal with the family directly</h2>
<div class="faces">${team.map(t => `<div class="agent-mini">${pages.portrait(t, true)}<p><b>${t.name}</b><br>${t.role}</p></div>`).join("")}</div></section>
<section class="ask land" id="request" aria-labelledby="request-h" data-form="owner">
<div class="your-place sea" hidden><p class="voice"></p>${pages.isla({ pick: true })}<p class="named-home"><b class="flush"></b></p></div><script data-shell src="/arrival.js"></script>
<h2 class="title" id="request-h">Tell us about your property</h2>
<noscript><style>.owner-form,.before{display:none!important}</style><p class="notice">The form needs JavaScript. Please call us on <a class="num" href="${TEL}">${PHONE}</a> and we will take the details of your property.</p></noscript>
<p class="before">Send us these details and one of us will contact you. If you would rather talk, call <a class="num" href="${TEL}">${PHONE}</a>.</p>
<p class="before hint">Selling a business? When we contact you, tell us first what you want kept private.</p>
${ownerForm(true)}
</section>
<section class="asked next" aria-labelledby="after-h"><h2 id="after-h">What happens next</h2>
${steps(["One of us gets in touch with you.", "We tell you what we think it could sell or let for.", "You decide whether to sell, let or stay where you are."])}</section>
${FORM_SCRIPT}`,
  chapters: true, aside: ["#request", "Free valuation"],
  sections: [
    { id: "included", h2: "What do you get from a free valuation?", toc: "What you get",
      answer: "You get our view of the price your property could sell for in Jersey, or the rent it could let for, free of charge. Ask us how we reached it: a figure is easier to judge when you can see what it rests on. Then decide whether to sell, let or stay where you are." },
    { id: "value", h2: "What affects the value of a home in Jersey?", toc: "What affects value",
      answer: "Location, size, condition, parking and outside space all matter, as they do anywhere. In Jersey, three more things count: whether the home is freehold, flying freehold or share transfer, whether it is Qualified or Registered, and whether any restriction limits who can buy it or live in it.",
      body: `<p>Some homes are reserved for first-time buyers and some developments have a minimum age, so fewer people can buy them. Our guide explains ${link("/guides/jersey-housing-qualifications", "who can buy what in Jersey")}.</p>
${table("t-median", "Median sale prices in Jersey, third quarter of 2026", ["Type of home", "Median price"], [["1-bedroom flat", 297000], ["2-bedroom flat", 465000], ["2-bedroom house", 560000], ["3-bedroom house", 709000], ["4-bedroom house", 1050000]].map(([home, price]) =>
    [home, bar(price, 1050000, `£${price.toLocaleString("en-GB")}`)]))}
<p>Source: ${src("prices", "Statistics Jersey")}, published 5 November 2026. With 270 sales in the quarter, the figures can move from one quarter to the next. Homes restricted to first-time buyers and those sold through the affordable housing gateway are left out. Overall, prices were almost unchanged over the year.</p>` },
    { id: "surveyor", h2: "Is an agent's valuation the same as a surveyor's?", toc: "Agent or surveyor", say: "What it could sell for, and why.",
      answer: "No. An agent's valuation, like ours, is an opinion of the price a property should reach on the market, used to set an asking price or a rent. A surveyor's valuation is a formal report, usually paid for, which a mortgage lender or a court may ask for. A survey also looks at the building's condition.",
      body: `<p>You may meet both in one sale: ours at the start, and the one the buyer's lender may want once you have accepted an offer (${src("consultation", "consultation paper, October 2026")}). For a court case, an estate or a loan, ask your lawyer or lender what kind of report they accept before you order one.</p>` },
    { id: "ready", h2: "What should you have ready for a valuation?", toc: "What to have ready",
      answer: "You do not need any papers to ask for a valuation. We need your name, phone and email, the property's address and whether you want to sell or let. If you have them to hand, the four things below help us too.",
      items: [["How you own it", "Papers that show whether it is freehold, flying freehold or share transfer"], ["Guarantees", "Any the building has"], ["Service charge", "If you pay one"], ["Tenancy agreement", "If someone rents it"]] },
    { id: "rental-business", h2: "Can you value a rental or a business?", toc: "Rentals and businesses",
      answer: "Yes, and property outside the island too. We can suggest a rent for a home you plan to let, as well as a sale price. We also value cafés, restaurants, shops, lodging houses and other business premises. Tell us whether you own the building, hold a lease or run the business from it.",
      body: list([link("/sell", "How selling a home works"), link("/landlords", "Letting your property"), link("/sell-a-business", "Selling a business")]) },
  ],
  sources: ["prices", "consultation"], note: notAdvice,
  band: { h2: "Would you rather talk first?", text: "Call the office and ask for Gilberto or Joshua Franco. The valuation is free either way.",
    links: [[TEL, `Call ${PHONE}`], ["/contact", "Find our office"]] },
});

// ---------- /sell opens with the owner's own home: its parish on the island, and its name as large as those of our listings ----------
// Choosing a parish lights it with CSS alone; site/cover.js writes the name, and takes both to the valuation form. Nothing is sent.
const at = (n, from, size) => `${((n - from) / size * 100).toFixed(1)}%`; // from the units of the island to a share of its box
const yourHome = ({ h1, crumbs, lead }) => `<header class="your-home lights sea">${crumbsNav(crumbs)}
<h1>${h1.replace(" in ", " <br>in ")}</h1>
<p class="lead">${lead}</p>
<div class="which" role="radiogroup" aria-labelledby="which-h"><h2 class="voice" id="which-h">Which parish is your home in?</h2>
<div class="map">${pages.isla({ pick: true })}
<div class="parish-pick">${Object.entries(pages.PARISHES).map(([name, [x, y]]) =>
  `<label style="--x:${at(x, -6, 1012)};--y:${at(y, -6, 640)}"><input type="radio" name="parish" value="${name}" data-p="${pages.slug(name)}"><span>${name.replace(" ", "&nbsp;")}</span></label>`).join("")}</div></div></div>
<div class="home-name"><label for="home-name">And its name, or number and street?</label>
<input id="home-name" type="text" maxlength="40" autocomplete="off" autocapitalize="words" enterkeyhint="done" spellcheck="false" placeholder="Your home" style="${pages.fitLine("Your home")}"></div>
<div class="home-go"><p class="lead" aria-live="polite">For sale in <span id="home-parish">Jersey</span></p>
<a class="btn" href="${OWNERS}">Ask for a free valuation</a></div>
<script type="module" data-shell src="/cover.js"></script></header>`;

const friday = `<section class="friday sea" id="royal-court" aria-labelledby="rc-h"><p class="friday-word flush" style="${pages.fitLine("Friday")}" aria-hidden="true">Friday</p><div class="split"><div class="side"><h2 class="heading" id="rc-h">What happens at the Royal Court when you sell?</h2></div>
<div class="body prose"><p class="lead">The contract of sale is passed before the Royal Court of Jersey, which sits for property on Friday afternoons. Buyer and seller attend in person or appoint someone to act for them. The sale is not certain until that moment. The contract is then recorded in the Public Registry.</p>
<p>A qualified lawyer has to present the contract (${src("registry", "Public Registry")}). The Friday sitting is described in the ${src("chambers", "Chambers real estate guide")}.</p>
<p>By custom, you hand over a set of keys when the contract is passed, but you often have until around midday on the Saturday to move out. You are usually paid on the second working day after it is passed (${src("mourantSale", "Mourant")}). Ask your lawyer to confirm both, above all if you are buying another home with the money.</p></div></div></section>`;

const sellEntry = {
  path: "/sell", type: "Service", service: "Residential property sales", updated,
  title: "Sell Your House in Jersey | Hampton Estates Jersey",
  description: "How selling a home in Jersey works, from valuation to the Royal Court: the steps, the costs and what your agent does. Start with a free valuation.",
  h1: "Sell your home in Jersey",
  summary: "How a home is sold in Jersey: the steps, who pays what, how long it takes and what happens at the Royal Court.",
  crumbs: [["Home", "/"], ["Sell", "/sell"]],
  lead: "We value your home free of charge, advertise it with photographs and full details, and show buyers round from Monday to Saturday.",
};
export const sell = withToday(page({ ...sellEntry, signed: "end", chapters: true,
  opening: yourHome(sellEntry),
  aside: ["/valuations", "Free valuation"],
  sections: [
    { id: "hampton", h2: "What will we do for you?", toc: "What we do",
      answer: "Beyond the valuation and the advert, we show your home in person or by live video, which helps when a buyer is moving to Jersey and cannot travel yet. People tell us what they are looking for before it comes up. If you are thinking of selling, tell us early.",
      body: `<div class="duo">${face("Gilberto Franco", "Founded Hampton Estates in 1982.")}${face("Joshua Franco", "Handles day-to-day sales and lettings, from first viewing to completion.")}</div>
<p class="proof">The ${src("agents", "Government of Jersey's list of estate agents")} has us as Hampton Estates.</p>` },
    { id: "process", h2: "How does selling a house in Jersey work?", toc: "How it works",
      answer: "Six steps take you from an asking price to handing over the keys. The last one is what makes Jersey different: a freehold or flying freehold sale completes when the contract is passed before the Royal Court, and nothing is certain until then. A share transfer sale completes without the court.",
      body: `${steps(["We value your home, and you agree an asking price with us.", "You appoint a Jersey lawyer and gather your paperwork before the home is advertised.", "We advertise the home and show buyers round.", "You compare offers: how each buyer will pay, and whether they have a home to sell first.", "You accept one. The buyer's lawyer, lender and surveyor do their checks.", "Your lawyer passes the contract before the Royal Court, or you sign the share transfer, and you hand over the keys."])}
<div class="binding"><p class="heading">Accepting an offer does not bind either side.</p>
<p>Jersey has no equivalent of the English exchange of contracts between an accepted offer and completion (${src("consultation", "consultation paper, October 2026")}). Some buyers and sellers sign a pre-sale agreement in the meantime. It is optional, so ask your lawyer whether it would help you.</p></div>` },
    { h2: "", full: HOMES },
    { id: "royal-court", h2: "What happens at the Royal Court when you sell?", toc: "Royal Court", full: friday },
    { id: "costs", h2: "What does it cost to sell a house in Jersey?", toc: "Costs",
      answer: "A seller in Jersey normally pays an estate agent and a lawyer. Ask for both fees in writing before you commit. The buyer pays the stamp duty. If you have a mortgage, it is repaid from the sale price before the balance reaches you.",
      body: `${table("t-costs", "Who pays for what in a Jersey sale", ["Cost", "Who pays", "How it is set"], [
        ["Estate agent's fee or commission", "Seller", "Agreed with your agent. Ask for a written quote"],
        ["Seller's lawyer", "Seller", "Agreed with the lawyer at the start"],
        ["Existing mortgage", "Seller", "Repaid from the sale price"],
        ["Parish and Island rates", "Shared", "Divided between buyer and seller in the contract"],
        ["Stamp duty or land transaction tax", "Buyer", `Set by law. See ${link("/guides/buying-property-in-jersey#stamp-duty", "the 2026 bands")}`],
        ["Survey and buyer's searches", "Buyer", "Set by the surveyor and by each office"]], [], "pays")}
<p>Source for the lawyer, mortgage, rates and stamp duty lines: ${src("mourantSale", "Mourant")}, a Jersey law firm.</p>` },
    { id: "time", h2: "How long does it take to sell a house in Jersey?", toc: "How long", say: "No one can promise you a date.", photo: PHOTO,
      answer: "Weeks or months, according to the Government of Jersey. It depends on the buyer's finance, whether other sales have to happen first, and what the searches and survey turn up. Having your paperwork ready before you advertise saves you one avoidable wait.",
      body: `<p>Source: ${src("consultation", "consultation paper, October 2026")}.</p>` },
    { id: "tenure", h2: "Freehold, flying freehold or share transfer: what changes for a seller?", toc: "Ownership",
      answer: "Freehold and flying freehold homes are sold by a contract passed before the Royal Court. With share transfer, you sell shares in the company that owns the building, and those shares carry the right to live in the home. That sale has its own legal process and does not go through the court.",
      body: `<p>If you are not sure which you have, your lawyer can tell you from the papers you signed when you bought. Our buying guide sets ${link("/guides/buying-property-in-jersey#tenure", "the three forms of ownership")} side by side.</p>` },
    { id: "paperwork", h2: "What paperwork should a seller prepare?", toc: "Paperwork",
      answer: "Gather the six things below, which a careful buyer will ask about. Sellers of homes are also expected to complete the Standard Seller Questionnaire, introduced in 2019. Your lawyer will send it to you, and it pays to answer it early.",
      body: `<p>Answer it with care. A Jersey home is normally sold in the state it is in on the day of the contract, but a buyer can rely on what you wrote in the questionnaire (${src("mourantSale", "Mourant")}).</p>`,
      items: ["Planning history", "Past building work", "Boundaries", "Rights of way", "Drainage", "Any service charges"] },
    { id: "tenant", h2: "Can you sell a house in Jersey with a tenant in it?", toc: "With a tenant",
      figures: [["3 months", "notice, at least, to end a periodic tenancy because you are selling"], ["6 months", "if the tenancy has lasted five years or more"]],
      answer: "Yes, and the rented dwelling licence passes to the new owner with the property. If you want it empty, selling is a valid reason to end a periodic tenancy, with at least three months' notice, or six if the tenancy has lasted five years or more. It does not apply during an initial fixed term.",
      body: `<p>The change of owner has to be reported within 28 days (${src("licence", "Rented Dwellings Licence")}). Notice periods are in the ${src("tenancyGuide", "official tenancy guide")} and in our summary of ${link("/guides/jersey-landlord-rules", "Jersey landlord rules")}.</p>` },
  ],
  sources: ["agents", "consultation", "mourantSale", "registry", "chambers", "licence", "tenancyGuide", "prices"], note: notAdvice,
  band: { h2: "The median 3-bedroom house in Jersey sold for £709,000.",
    big: `<p class="and-yours"><span class="flush" style="${pages.fitLine("And yours?")}">And yours?</span></p>`,
    text: `That was in the third quarter of 2026 (${src("prices", "Statistics Jersey")}). We will tell you what yours could sell for.`,
    links: [[OWNERS, "Ask for a free valuation"], ["/valuations#value", "See the other sizes"]] },
}), [PHOTO, PUB => homePhoto(homesNow(PUB, "sale")[2])], [HOMES, PUB => showing("Homes we are selling now", homesNow(PUB, "sale").slice(0, 2))]);

// /landlords opens with Joshua, whom the page is about, at the size of a person.
const joshuaFirst = ({ h1, crumbs, lead }) => { const t = team.find(x => x.name === "Joshua Franco");
  return `<header class="joshua sea" style="${pages.fitLine(h1.split(" in ")[0])}">${crumbsNav(crumbs)}
<h1>${h1.replace(" in ", " <br>in ")}</h1>
<div class="say"><p class="lead">${lead}</p>${buttons([[OWNERS, "Ask for a free valuation"], [TEL, `Call ${PHONE}`]])}</div>
<div class="face">${portraitFirst(t)}<p><b>${t.name}</b><br>${t.role}. Your first call for rental enquiries.</p></div></header>`; };
const landlordsEntry = {
  path: "/landlords", type: "Service", service: "Residential lettings", updated,
  title: "Letting Agents in Jersey for Landlords | Hampton Estates",
  description: "Let your Jersey property through a family agency in St Helier, established in 1982. Free rental valuation, viewings Monday to Saturday. Call 01534 727582.",
  h1: "Let your property in Jersey",
  summary: "How to let a home in Jersey through Hampton Estates, and what a landlord needs in place first.",
  crumbs: [["Home", "/"], ["Let", "/landlords"]],
  lead: "We suggest a rent, free of charge, advertise your property on our website and show it to prospective tenants.",
};
export const landlords = withToday(page({ ...landlordsEntry, signed: "end", chapters: true,
  opening: joshuaFirst(landlordsEntry),
  aside: ["/valuations", "Free valuation"],
  sections: [
    { id: "how", h2: "How does letting with us work?", toc: "How it works",
      answer: "In five steps, shared between you and us. We suggest the rent and show the home from Monday to Saturday, in person or by live video. You choose the tenant and sign the agreement. Joshua Franco handles day-to-day lettings and is your first call for rental enquiries.",
      body: `${steps(["You tell us about the home, with our form or by telephone.", "We suggest a rent, and you agree it and a start date with us.", "You check that your licence and safety reports are in order.", "We advertise the home and show it.", "You choose the tenant, check their registration card and sign."])}
<p>At the start, ask us which parts of the work we do and which stay with you, and ask for the cost in writing.</p>` },
    { h2: "", full: HOMES },
    { id: "rent", h2: "How much rent could you ask in Jersey?", toc: "Rent",
      figures: [["1%", "is how much advertised rents went up across Jersey in the year to September 2026"]],
      answer: "It depends on the home's size, condition, parish and housing category, and on what else is available that month. Across Jersey, advertised rents were 1% higher in the year to September 2026 than in the year before. We can suggest a figure for your own property, free of charge.",
      body: `<p>The 1% comes from ${src("prices", "Statistics Jersey")} and measures advertised rents, which may not be the rents finally agreed.</p>
<p>Set the first rent with care. You are free to agree it at the start of a new tenancy, but the law limits later increases to once a year and, in most cases, to the rise in the Jersey Retail Prices Index (${src("tenancyGuide", "official tenancy guide")}). Start with a ${link("/valuations", "free rental valuation")}.</p>` },
    { id: "who", h2: "Who can rent a Qualified or a Registered home?", toc: "Who can rent",
      answer: "Every home in Jersey is either Qualified or Registered. Qualified homes can be let to people with Permanent Entitled, Entitled, Licensed or Licensed for Lease Only status. Registered homes can be let to anyone with a residential status. You must check the tenant's registration card before they move in.",
      body: `<p>Check that the card is in date as well (${src("landlordCards", "landlords and registration cards")}). If you do not know which category your home is in, the Employment, Social Security and Housing department can tell you. Our guide explains ${link("/guides/jersey-housing-qualifications", "what each status can rent")}.</p>`,
      items: [["Qualified", "Permanent Entitled, Entitled, Licensed or Licensed for Lease Only"], ["Registered", "Anyone with a residential status"]] },
    { id: "before", h2: "What do you need in place before you let?", toc: "Before you let",
      answer: "You need a Rented Dwellings Licence for the property, a current electrical report, an annual gas inspection if there is a gas supply, and smoke alarms on every storey. You also need a written tenancy agreement and a condition report. The deposit must go into the island's protection scheme within 30 days.",
      body: `${table("t-before", "Before you let a home in Jersey", ["What", "Detail"], [["Rented Dwellings Licence", "£61.50, valid for two years, one for each home"], ["Electrical report (EICR)", "Valid for five years. A new tenant gets a copy when they move in"], ["Gas inspection", "By a Gas Safe registered engineer"], ["Carbon monoxide alarm", "In each habitable room where fuel is burned"], ["Deposit", "With MyDeposits Jersey"]])}
<p>Sources: ${src("licence", "Rented Dwellings Licence")} and ${src("deposits", "deposit protection")}, both Government of Jersey.</p>` },
    { id: "april-2026", h2: "What changed for landlords in April 2026?", toc: "The 2026 law",
      figures: [["1 year", "of notice to end a periodic tenancy without a reason"], ["2 months", "of notice before the rent goes up, once a year"]],
      answer: "The amended Residential Tenancy Law came into force on 15 April 2026. New tenancies start with a fixed term of up to three years or run as periodic from day one. Rent can rise once a year, with two months' notice. A landlord now needs a year's notice to end a periodic tenancy without a reason.",
      body: `<p>Shorter periods apply when you have one of the reasons in the law, such as selling or moving in yourself (${src("tenancyGuide", "official tenancy guide")}). Our guide to ${link("/guides/jersey-landlord-rules", "Jersey landlord rules")} has the full table.</p>` },
  ],
  sources: ["prices", "tenancyGuide", "landlordCards", "licence", "deposits"], note: notAdvice,
  band: { id: "talk", h2: "Call and ask for Joshua.", text: "We will suggest a rent, free of charge, and tell you what to put in place first.",
    links: [[OWNERS, "Ask for a free valuation"], [TEL, `Call ${PHONE}`]] },
}), [HOMES, PUB => showing("Homes we are letting now", offered(PUB, "rent").filter(p => pages.fillsPage(p)).slice(0, 2))]);

// /sell-a-business opens with what we are selling, as a price list: no photos there, a business may not want to be seen.
const BOARD = 6; // more than these do not fit the first screen
const board = homes => !homes.length ? "" : `<div class="board" id="now"><h2>Businesses we are selling now</h2><ul>${homes.slice(0, BOARD).map(p =>
  `<li><a href="/p/${p.id}"><b>${nameOf(p)}</b><span>${lib.esc(pages.placeOf(p))}</span><span class="num">${lib.esc(pages.priceText(p))}</span></a></li>`).join("")}</ul>
<p>${link(BUSINESSES, homes.length > BOARD ? `See all ${homes.length}, with photos` : "See them with photos")}</p></div>`;
const businessEntry = {
  path: "/sell-a-business", type: "Service", service: "Sale of businesses and commercial premises", updated,
  title: "Sell a Business in Jersey | Hampton Estates Jersey",
  description: "Selling a restaurant, café, shop or lodging house in Jersey? Talk to a St Helier family agency established in 1982 before you advertise. Free valuation.",
  h1: "Sell your business or commercial premises in Jersey",
  summary: "How a café, restaurant, shop, lodging house or other commercial property is sold in Jersey, including leases, GST and licences.",
  crumbs: [["Home", "/"], ["Sell a business", "/sell-a-business"]],
  lead: "Selling a restaurant, café, shop or lodging house? Tell us what you want kept private, and we will tell you, free of charge, what we think it could sell for.",
};
export const sellABusiness = withToday(page({ ...businessEntry, signed: "end", chapters: true,
  opening: `<header class="for-trade sea">${crumbsNav(businessEntry.crumbs)}
<h1>${businessEntry.h1}</h1>
<div class="say"><p class="lead">${businessEntry.lead}</p>${buttons([[TEL, `Call ${PHONE}`], [OWNERS, "Ask for a free valuation"]])}</div>
${ON_OFFER}</header>`,
  aside: [TEL, "Call us"],
  sections: [
    { id: "what", h2: "What are you selling: the lease, the freehold or the business?", toc: "What you sell",
      answer: "It can be any of the three, or a mix. The freehold is the building. The lease is your right to use someone else's building. The business is the trade itself: goodwill, equipment and stock. Settle this first, because it decides who can buy, what paperwork is needed and how the price is made up.",
      items: [["The freehold", "A buyer will check the title, planning use and any tenants."], ["The lease", "A buyer will check the years left, rent reviews and the landlord's consent."], ["The business", "A buyer will check the accounts, staff and licences."]] },
    { id: "value", h2: "How is a small business valued?", toc: "Value",
      answer: "Buyers look at what the business earns, what the premises are worth and what they would have to spend. For a café or restaurant that means trading figures, the rent, the years left on the lease and the state of the kitchen. For a lodging house, it is mainly the income and the building.",
      body: `<p>We can give you a first idea of the price free of charge, for the premises and the sale as a whole. Your accountant is the right person to prepare the trading figures. Have three things to hand:</p>
${list(["the last few years of accounts", "the lease", "a list of the equipment that is included"])}` },
    { id: "lease", h2: "What happens to the lease when you sell a business in Jersey?", toc: "The lease",
      figures: [["9 years", "A longer lease than this is passed before the Royal Court and registered"]],
      answer: "The lease itself decides. Most commercial leases in Jersey need the landlord's consent before they can pass to a buyer, so read yours before you advertise. A business tenant has no automatic right to stay when the term ends, which makes the number of years left an important part of the price.",
      body: `<p>Leases of more than nine years are passed before the Royal Court and registered. Leases of nine years or less are not, unless they include an option to renew beyond nine years. The outgoing tenant is normally released once the lease has been passed on. These points come from two Jersey law firms, ${src("leasesOgier", "Ogier")} and ${src("leasesMourant", "Mourant")}. Your own lawyer can say how they apply to your lease.</p>` },
    { h2: "", full: HOMES },
    { id: "gst", h2: "Is GST due when you sell a business in Jersey?", toc: "GST",
      answer: "It depends on what you sell. A seller registered for GST usually has to account for it on business assets. If the buyer takes over a working business and carries on the same trade, the sale may be free of GST as the transfer of a going concern. The buyer must then be registered too.",
      body: `<p>Selling the equipment on its own does not qualify, because the buyer has to receive a business that can keep running. If you charge GST when you should not have, you will have to refund it. The conditions are on the ${src("togc", "Government of Jersey GST page")}, and the Taxes Office will answer questions about your own case.</p>` },
    { id: "licences", h2: "Does the business licence pass to the buyer?", toc: "Licences",
      figures: [["60%", "of its shares, at least, must belong to people with one of the statuses named here, or a company needs a new licence"], ["28 days", "before trading starts, a food business has to be registered by its new owner"]],
      answer: "Not automatically. When a sole trader or partnership changes hands, the new owner has to apply to the Government's Business Hub. A company needs a new licence if less than 60% of its shares will belong to people with Permanent Entitled, Entitled, Entitled for Work Only or Licensed status.",
      body: `<p>Applications can be refused, so the ${src("businessLicence", "business licensing guidance")} recommends applying before the change of ownership. Buying a business does not give the buyer a right to work in it either: that depends on their own status.</p>
<p>A food business has to be registered by its new owner, 28 days before trading starts (${src("food", "registering a food business")}). If you sell alcohol, ask about the licence early, as the rules are due to change in 2027. Write to ${link("mailto:liquorlicensing@gov.je", "liquorlicensing@gov.je")}.</p>` },
    { id: "lodging-house", h2: "How do you sell a lodging house in Jersey?", toc: "Lodging houses",
      answer: "Buyers will want to see the registration, the number of units and lodgers it allows, the income from each unit and the state of the building. A registered lodging house has limits on how many people can stay, must meet set standards and must have a named keeper, so have those papers ready.",
      body: `<p>Those duties are set out in the Government's ${src("housing", "housing guidance")}. Say plainly which units are self-contained and which share a kitchen or bathroom, because the occupiers' rights differ. If you call your property a guest house, check how it is registered before you advertise it. Your lawyer can say what the buyer must do to take over the registration.</p>` },
    { id: "confidential", h2: "Can you keep the sale of a business confidential?", toc: "Keeping it private", say: "Tell us what you want kept private.",
      answer: "To a large extent, if you tell us what you want kept private before anything is advertised. An advert can give the type of business, the part of town and the price without naming it, and invite buyers to ask for the rest in confidence. Staff, suppliers and customers can then hear about it from you.",
      body: `<p>Decide early who may see the accounts and at what point. You could release them only once a buyer has viewed and shown how they would pay.</p>` },
  ],
  sources: ["leasesOgier", "leasesMourant", "togc", "businessLicence", "food", "housing"], note: notAdvice,
  band: { h2: "Talk to us before you advertise.", text: "Call and ask for Gilberto or Joshua. Advice and valuations are free.",
    who: ["Gilberto Franco", "Joshua Franco"], links: [[TEL, `Call ${PHONE}`], [OWNERS, "Ask for a free valuation"]] },
}), [ON_OFFER, PUB => board(offered(PUB, "business"))], [HOMES, PUB => showing("Businesses we are selling now", offered(PUB, "business").filter(p => pages.fillsPage(p)).slice(0, 2))]);
