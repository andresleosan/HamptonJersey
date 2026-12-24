// The property categories: /properties with one kind chosen and, under its list, what to know before asking about them. Which
// listings each one shows is inCategory in site/pages.js. The words must stay true with any number of listings, none included.
import pages from "../../site/pages.js";
import { page as contentPage, table, list, link, src, OWNERS, REGISTER, PHONE, TEL, FOR_SALE, TO_RENT, BUSINESSES } from "./layout.js";

const categories = { sale: FOR_SALE, rent: TO_RENT, business: BUSINESSES };
const draw = (p, PUB) => `<script src="/catalog.js" defer></script>\n${pages.catalogHtml({ PUB, categories, filter: { ...pages.NO_FILTER, op: p.op } }, p)}`;
const page = p => contentPage({ ...p, chapters: true, opening: draw(p, []) });
// PUB: every listing the website shows, for the counts of the other kinds too.
export const withListings = (p, PUB) => p.html.replace(draw(p, []), () => draw(p, PUB));
const updated = "2026-12-24";
const notAdvice = "This page is general information, not legal or tax advice.";

export const forSale = page({
  path: "/properties/for-sale", type: "CollectionPage", op: "sale", updated,
  title: "Houses for Sale in Jersey | Hampton Estates Jersey",
  description: "Houses, apartments and bungalows for sale in Jersey, Channel Islands, with Hampton Estates. See photos and prices, then book a viewing in St Helier.",
  h1: "Houses and apartments for sale in Jersey",
  summary: "Homes for sale in Jersey with Hampton Estates now, and what a buyer needs to know first.",
  crumbs: [["Home", "/"], ["Properties", "/properties"], ["Homes for sale", "/properties/for-sale"]],
  intro: "Seen one you like? We show homes Monday to Saturday, in person or by live video.",
  sections: [
    { id: "who", toc: "Who can buy", h2: "Who can buy property in Jersey?",
      answer: "People with Permanent Entitled or Entitled status can buy any number of homes. Someone with Licensed status can buy one, to live in. With Entitled for Work Only or Licensed for Lease Only, you can buy only jointly with a partner who holds one of those three. A person with Standard status cannot buy a home in Jersey.",
      body: `<p>Source: ${src("housing", "Government of Jersey housing guidance")}. ${link("/guides/jersey-housing-qualifications", "Check your housing status")} before you book a viewing.</p>` },
    { id: "costs", toc: "Costs", h2: "What costs should buyers plan for?",
      figures: [["£8,000", "in stamp duty on a £500,000 home that you will live in."], ["£1,500", "for a first-time buyer who qualifies."]],
      answer: "The largest cost after the price is stamp duty. On a £500,000 home that you will live in, it is £8,000, and a first-time buyer who qualifies pays £1,500. Add your lawyer's fee, the searches and a survey if you want one. A mortgage can add duty too, usually above £600,000 or if you will not live there.",
      body: `<p>Bands from the ${src("ltt", "Government of Jersey rates page")}; the examples are our own arithmetic and leave out fixed charges. The full table is in our ${link("/guides/buying-property-in-jersey", "guide to buying property in Jersey")}.</p>` },
    { id: "register", toc: "Register", h2: "Tell us what you are looking for",
      body: `<p>${link(REGISTER, "Register your search")} with your budget and the parishes you prefer. If you have a home to sell first, see ${link("/sell", "how selling works")}.</p>` },
  ],
  sources: ["housing", "ltt"], note: notAdvice,
  aside: [REGISTER, "Register your search"],
  band: { h2: "Selling a home of your own?", text: "We will tell you what it could sell for, free of charge.", links: [["/valuations", "Ask for a free valuation"], ["/sell", "How selling works"]] },
});

export const commercial = page({
  path: "/properties/commercial", type: "CollectionPage", op: "business", updated,
  title: "Businesses for Sale in Jersey | Hampton Estates Jersey",
  description: "Restaurants, cafés, lodging houses and commercial premises for sale in Jersey. See what is available in and around St Helier now, or tell us what you want.",
  h1: "Businesses and commercial property for sale in Jersey",
  summary: "Restaurants, cafés, lodging houses and commercial premises for sale in Jersey now.",
  crumbs: [["Home", "/"], ["Properties", "/properties"], ["Businesses for sale", "/properties/commercial"]],
  intro: "Something missing from a listing? Call us and ask.",
  sections: [
    { id: "tenure", toc: "Leasehold or freehold", h2: "Leasehold or freehold: what are you buying?",
      answer: "With a freehold you buy the building. With a lease you take over the right to use it for the years that are left, and you pay rent. You may also be buying the business: its goodwill, equipment and stock. Ask which of these the price includes before you compare two adverts.",
      body: `${table("t-tenure", "What to ask before you buy a business in Jersey", ["If you are buying", "Ask about"], [["A freehold", "Title, planning use and any tenants"], ["A lease", "Years left, rent reviews and the landlord's consent"], ["The business", "Accounts, staff, equipment and licences"]])}
<p>Most commercial leases need the landlord's consent before they can pass to you, and there is no automatic right to stay when the term ends (${src("leasesOgier", "Ogier")}).</p>` },
    { id: "lodging-houses", toc: "Lodging houses", h2: "What should you check before buying a lodging house in Jersey?",
      items: [["Lodgers", "How many the registration allows."], ["Income", "What each unit brings in."], ["Shared rooms", "Which units share a kitchen or bathroom."], ["Condition", "The state of the building."]],
      answer: "Check how many lodgers the registration allows, the income from each unit, which units share a kitchen or bathroom, and the condition of the building. A registered lodging house has a limit on numbers in each room, has to meet set standards and must have an appointed keeper to look after it.",
      body: `<p>Source: ${src("housing", "Government of Jersey housing guidance")}. Ask your lawyer what you would need to do to take over the registration.</p>` },
    { id: "licence", toc: "Licence", h2: "Do you need a licence to run a business in Jersey?",
      figures: [["28 days", "before you start trading, a food business must be registered."]],
      answer: "Usually, yes. Most people who run a business or employ staff in Jersey need a business licence, with a few exemptions. If you take over from a sole trader or a partnership, you have to apply. Owning a business does not give you a right to work in it, so check your own residential status as well.",
      body: `<p>Applications can be refused, and the ${src("businessLicence", "official guidance")} recommends applying before the change of ownership. A food business must also be registered 28 days before you start trading (${src("food", "Government of Jersey")}).</p>` },
    { id: "ask", toc: "Something specific", h2: "If you want something specific",
      body: `<p>Call <a class="num" href="${TEL}">${PHONE}</a> and tell us the type of business, the area and your budget. If you own one, read ${link("/sell-a-business", "how to sell a business in Jersey")}.</p>` },
  ],
  sources: ["leasesOgier", "housing", "businessLicence", "food"], note: notAdvice,
  aside: [TEL, "Call the office"],
  band: { h2: "Selling a business?", text: "Tell us about it before you advertise. Valuations are free.", links: [["/sell-a-business", "How it works"], ["/contact", "Contact the office"]] },
});

export const toRent = page({
  path: "/properties/to-rent", type: "CollectionPage", op: "rent", updated,
  title: "Property to Rent in Jersey | Hampton Estates Jersey",
  description: "Homes to rent in Jersey, Channel Islands. See what is available, check which homes your housing status allows and register for the next one.",
  h1: "Homes to rent in Jersey",
  summary: "Homes to rent in Jersey with Hampton Estates now, and what a tenant needs to apply.",
  crumbs: [["Home", "/"], ["Properties", "/properties"], ["Homes to rent", "/properties/to-rent"]],
  intro: "Seen one you like? We show homes Monday to Saturday, in person or by live video.",
  sections: [
    { id: "status", toc: "Your status", h2: "Which homes can you rent with your status?",
      figures: [["90%", "of homes in Jersey, more or less, are Qualified."]],
      answer: "With Permanent Entitled, Entitled, Licensed or Licensed for Lease Only status you can rent Qualified or Registered homes. With Entitled for Work Only or Standard status, you can rent a Registered home on your own. Most homes in Jersey, about 90%, are Qualified, so check the category before you book a viewing.",
      body: `<p>Source: ${src("housing", "Government of Jersey housing guidance")}. If you have a partner with a different status, read ${link("/guides/jersey-housing-qualifications", "Jersey housing qualifications explained")}.</p>` },
    { id: "apply", toc: "How to apply", h2: "What will you need to apply for a rental in Jersey?",
      answer: "You will need a valid registration card showing your status and photo identification. Landlords and agents usually also ask for proof of what you earn and for references. Get the card before you sign anything: it comes from the Customer Hub in Union Street, St Helier, and the landlord has to check it.",
      body: `<p>You must be given at least one working day to read the tenancy agreement before you sign it (${src("tenancyGuide", "official guide")}). Sources for the rest: ${src("arrange", "arranging accommodation")} and ${src("landlordCards", "landlords and registration cards")}.</p>` },
    { id: "deposits", toc: "Deposits", h2: "How are deposits protected in Jersey?",
      figures: [["30 days", "for your landlord or agent to place the deposit with MyDeposits Jersey."]],
      answer: "Your landlord or agent has to place the deposit with MyDeposits Jersey within 30 days of receiving it. It is typically one month's rent. The scheme confirms the amount to you, returns the money at the end if you have kept to the agreement, and settles disputes free of charge.",
      body: `<p>Source: ${src("deposits", "Government of Jersey, deposit protection")}. The scheme covers self-contained homes.</p>${list(["Ask for a receipt when you pay.", "Read the condition report and mark anything you disagree with.", "Keep your own photographs of the home on the day you move in."])}` },
    { id: "adverts", toc: "Adverts", h2: "If you see one of our homes advertised elsewhere",
      body: `<p>If you see one of our homes advertised somewhere else and are not sure the advert is ours, call <a class="num" href="${TEL}">${PHONE}</a> before you pay anything or send any documents.</p>` },
    { id: "register", toc: "Register", h2: "Tell us what you are looking for",
      body: `<p>${link(REGISTER, "Register your search")} with your status, budget and preferred parishes, and we will look for it. ${link("/landlords", "Letting your own property")} instead? We can help with that too.</p>` },
  ],
  sources: ["housing", "tenancyGuide", "arrange", "landlordCards", "deposits"], note: notAdvice,
  aside: [REGISTER, "Register your search"],
  band: { h2: "Do you own a home to let?", text: "We will suggest a rent, free of charge.", links: [[OWNERS, "Tell us about it"], ["/landlords", "How letting works"]] },
});
