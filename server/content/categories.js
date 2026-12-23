// The property categories, written but NOT in PAGES: they need the listing cards drawn on the server. To publish one:
// add it to PAGES, create functions/properties/[category].js, put the cards of its `op` where CARDS is, and point
// FOR_SALE, TO_RENT and BUSINESSES in layout.js at these paths.
import { page, table, list, link, src, OWNERS, REGISTER, PHONE, TEL } from "./layout.js";

export const CARDS = "<!--cards-->";
const updated = "2026-12-23";
const notAdvice = "This page is general information, not legal or tax advice.";

const forSale = page({
  path: "/properties/for-sale", type: "CollectionPage", op: "sale", updated,
  title: "Houses for Sale in Jersey | Hampton Estates Jersey",
  description: "Houses, apartments and bungalows for sale in Jersey, Channel Islands, with Hampton Estates. See photos and prices, then book a viewing in St Helier.",
  h1: "Houses and apartments for sale in Jersey",
  summary: "Homes for sale in Jersey with Hampton Estates now, and what a buyer needs to know first.",
  crumbs: [["Home", "/"], ["Properties", "/properties"], ["For sale", "/properties/for-sale"]],
  lead: "These are the homes Hampton Estates is selling in Jersey, Channel Islands, at the moment. Viewings run Monday to Saturday, in person or by live video.",
  feature: CARDS,
  sections: [
    { id: "who", h2: "Who can buy property in Jersey?",
      answer: "People with Permanent Entitled or Entitled status can buy any number of homes. Someone with Licensed status can buy one, to live in. With Entitled for Work Only or Licensed for Lease Only, you can buy only jointly with a partner who holds one of those three. A person with Standard status cannot buy a home in Jersey.",
      body: `<p>Source: ${src("housing", "Government of Jersey housing guidance")}. ${link("/guides/jersey-housing-qualifications", "Check your housing status")} before you book a viewing.</p>` },
    { id: "costs", h2: "What costs should buyers plan for?",
      answer: "The largest cost after the price is stamp duty. On a £500,000 home that you will live in, it is £8,000, and a first-time buyer who qualifies pays £1,500. Add your lawyer's fee, the property searches, a survey if you want one, and the charge for registering a mortgage.",
      body: `<p>Bands from the ${src("ltt", "Government of Jersey rates page")}; the examples are our own arithmetic and leave out fixed charges. The full table is in our ${link("/guides/buying-property-in-jersey", "guide to buying property in Jersey")}.</p>` },
    { id: "register", h2: "Tell us what you are looking for",
      body: `<p>${link(REGISTER, "Register your search")} with your budget and the parishes you prefer. If you have a home to sell first, read about ${link("/sell", "selling before you buy")}.</p>` },
  ],
  sources: ["housing", "ltt"], note: notAdvice,
  aside: [REGISTER, "Register your search"],
  band: { h2: "Selling a home of your own?", text: "We will tell you what it could sell for, free of charge.", links: [["/valuations", "Free valuation"], ["/sell", "How selling works"]] },
});

const commercial = page({
  path: "/properties/commercial", type: "CollectionPage", op: "business", updated,
  title: "Businesses for Sale in Jersey | Hampton Estates Jersey",
  description: "Restaurants, cafés, lodging houses and commercial premises for sale in Jersey. See what is available in and around St Helier now, or tell us what you want.",
  h1: "Businesses and commercial property for sale in Jersey",
  summary: "Restaurants, cafés, lodging houses and commercial premises for sale in Jersey now.",
  crumbs: [["Home", "/"], ["Properties", "/properties"], ["Commercial", "/properties/commercial"]],
  lead: "These are the businesses and commercial premises Hampton Estates is selling in Jersey, Channel Islands. Some owners prefer to give the details in person, so call if a listing leaves something out.",
  feature: CARDS,
  sections: [
    { id: "tenure", h2: "Leasehold or freehold: what are you buying?",
      answer: "With a freehold you buy the building. With a lease you take over the right to use it for the years that are left, and you pay rent. You may also be buying the business: its goodwill, equipment and stock. Ask which of these the price includes before you compare two adverts.",
      body: `${table("t-tenure", "What to ask before you buy a business in Jersey", ["If you are buying", "Ask about"], [["A freehold", "Title, planning use and any tenants"], ["A lease", "Years left, rent reviews and the landlord's consent"], ["The business", "Accounts, staff, equipment and licences"]])}
<p>Most commercial leases need the landlord's consent before they can pass to you, and there is no automatic right to stay when the term ends (${src("leasesOgier", "Ogier")}).</p>` },
    { id: "lodging-houses", h2: "What should you check before buying a lodging house in Jersey?",
      answer: "Check how many lodgers the registration allows, the income from each unit, which units share a kitchen or bathroom, and the condition of the building. A registered lodging house has a limit on numbers in each room, has to meet set standards and must have an appointed keeper to look after it.",
      body: `<p>Source: ${src("housing", "Government of Jersey housing guidance")}. Ask your lawyer what you would need to do to take over the registration.</p>` },
    { id: "licence", h2: "Do you need a licence to run a business in Jersey?",
      answer: "Usually, yes. Most people who run a business or employ staff in Jersey need a business licence, with a few exemptions. If you take over from a sole trader or a partnership, you have to apply. Owning a business does not give you a right to work in it, so check your own residential status as well.",
      body: `<p>Applications can be refused, and the ${src("businessLicence", "official guidance")} recommends applying before the change of ownership. A food business must also be registered 28 days before you start trading (${src("food", "Government of Jersey")}).</p>` },
    { id: "ask", h2: "If you want something specific",
      body: `<p>Call <a class="num" href="${TEL}">${PHONE}</a> and tell us the type of business, the area and your budget. If you own one, read ${link("/sell-a-business", "how to sell a business in Jersey")}.</p>` },
  ],
  sources: ["leasesOgier", "housing", "businessLicence", "food"], note: notAdvice,
  aside: [TEL, "Call the office"],
  band: { h2: "Selling a business?", text: "Tell us about it before you advertise. Valuations are free.", links: [["/sell-a-business", "How it works"], ["/contact", "Contact the office"]] },
});

const toRent = page({
  path: "/properties/to-rent", type: "CollectionPage", op: "rent", updated,
  title: "Property to Rent in Jersey | Hampton Estates Jersey",
  description: "Homes to rent in Jersey, Channel Islands. See what is available, check which homes your housing status allows and register for the next one.",
  h1: "Homes to rent in Jersey",
  summary: "Homes to rent in Jersey with Hampton Estates now, and what a tenant needs to apply.",
  crumbs: [["Home", "/"], ["Properties", "/properties"], ["To rent", "/properties/to-rent"]],
  lead: "These are the homes Hampton Estates has to rent in Jersey, Channel Islands, today. If none of them suits you, register your search and we will tell you about others.",
  feature: CARDS,
  sections: [
    { id: "status", h2: "Which homes can you rent with your status?",
      answer: "With Permanent Entitled, Entitled, Licensed or Licensed for Lease Only status you can rent Qualified or Registered homes. With Entitled for Work Only or Standard status, you can rent a Registered home on your own. Most homes in Jersey, about 90%, are Qualified, so check the category before you book a viewing.",
      body: `<p>Source: ${src("housing", "Government of Jersey housing guidance")}. If you have a partner with a different status, read ${link("/guides/jersey-housing-qualifications", "Jersey housing qualifications explained")}.</p>` },
    { id: "apply", h2: "What will you need to apply for a rental in Jersey?",
      answer: "You will need a valid registration card showing your status and photo identification. Landlords and agents usually also ask for proof of what you earn and for references. Get the card before you sign anything: it comes from the Customer Hub in Union Street, St Helier, and the landlord has to check it.",
      body: `<p>You must be given at least one working day to read the tenancy agreement before you sign it (${src("tenancyGuide", "official guide")}). Sources for the rest: ${src("arrange", "arranging accommodation")} and ${src("landlordCards", "landlords and registration cards")}.</p>` },
    { id: "deposits", h2: "How are deposits protected in Jersey?",
      answer: "Your landlord or agent has to place the deposit with MyDeposits Jersey within 30 days of receiving it. It is typically one month's rent. The scheme confirms the amount to you, returns the money at the end if you have kept to the agreement, and settles disputes free of charge.",
      body: `<p>Source: ${src("deposits", "Government of Jersey, deposit protection")}. The scheme covers self-contained homes.</p>${list(["Ask for a receipt when you pay.", "Read the condition report and mark anything you disagree with.", "Keep your own photographs of the home on the day you move in."])}` },
    { id: "register", h2: "Hear about the next home first",
      body: `<p>${link(REGISTER, "Register your search")} with your status, budget and preferred parishes, and our team will be in touch. ${link("/landlords", "Letting your own property")} instead? We can help with that too.</p>` },
  ],
  sources: ["housing", "tenancyGuide", "arrange", "landlordCards", "deposits"], note: notAdvice,
  aside: [REGISTER, "Register your search"],
  band: { h2: "Do you own a home to let?", text: "We will suggest a rent, free of charge.", links: [[OWNERS, "Tell us about it"], ["/landlords", "How letting works"]] },
});

export const CATEGORIES = [forSale, commercial, toRent];
