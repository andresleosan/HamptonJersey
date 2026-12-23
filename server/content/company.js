// The company: who it is and where it is. The names, roles and phones come from the same file as the home page's team.
import team from "../../site/data/team.json" with { type: "json" };
import { page, list, link, src, PHONE, TEL, OWNERS, REGISTER, FOR_SALE, TO_RENT, BUSINESSES } from "./layout.js";

const updated = "2026-12-23";
const BIOS = {
  "Gilberto Franco": "Founded Hampton Estates in 1982 and has guided generations of Jersey families through buying, selling and letting.",
  "Joshua Franco": "Handles day-to-day sales and lettings, from first viewing to completion. Your first call for viewings, offers and rental enquiries.",
};
const teamBlock = `<section class="block team" id="team" aria-labelledby="team-h"><div class="wrap"><h2 id="team-h">Meet the team</h2>
<div class="team-grid">${team.map(t => `<article class="agent"><img src="${t.photo}" alt="${t.name}" loading="lazy">
<div class="info"><div><h3>${t.name}</h3><div class="role">${t.role}</div></div><p>${BIOS[t.name] || ""}</p>
<div class="contact num">${t.phone ? `<span>Mobile ${t.phone}</span>` : ""}<span>Office ${t.office}</span></div></div></article>`).join("")}</div></div></section>`;

export const about = page({
  path: "/about", type: "AboutPage", updated,
  title: "About Hampton Estates Jersey | Family Agency since 1982",
  description: "Hampton Estates Jersey is a family-run agency founded in 1982 at 42 Bath Street, St Helier. Meet the people who will handle your sale, let or purchase.",
  h1: "About Hampton Estates Jersey",
  summary: "Who runs Hampton Estates Jersey, what the agency does and where it is.",
  crumbs: [["Home", "/"], ["About", "/about"]],
  lead: "Hampton Estates Jersey is a family-run estate agency at 42 Bath Street, St Helier, Jersey, in the Channel Islands. Gilberto Franco founded it in 1982. We sell homes, let homes, sell businesses and give free valuations.",
  actions: [["/contact", "Contact our St Helier office"], ["/properties", "See current properties"]],
  feature: teamBlock,
  sections: [
    { id: "who", h2: "Who are Hampton Estates?",
      answer: "Hampton Estates Jersey is a family firm of estate agents in St Helier, Jersey, in the Channel Islands. Gilberto Franco founded it in 1982 and is the Managing Director. Joshua Franco is the Negotiator and looks after day-to-day sales and lettings. The office is at 42 Bath Street, JE2 4ST.",
      body: `<p>You may see us written as Hampton Estates or Hampton Estates Jersey. Both are this office: 42 Bath Street, telephone <a class="num" href="${TEL}">${PHONE}</a>, website www.hamptonestatesjersey.com. We appear under Hampton Estates on the ${src("agents", "Government of Jersey's list of estate agents")}.</p>` },
    { id: "do", h2: "What do we do?",
      answer: "We act for owners who want to sell or let property in Jersey, and we help buyers and tenants find it. That covers houses, flats and bungalows, and also businesses such as cafés, restaurants and lodging houses. Valuations are free. From time to time we have property outside the island as well.",
      body: list([`${link("/sell", "Selling homes")} in St Helier and the other parishes`, `${link("/landlords", "Letting homes")} for landlords`, `${link("/sell-a-business", "Selling businesses and commercial premises")}`, `${link("/valuations", "Free property valuations")} for sale or rent`]) + `<p>You can see what we have now: ${link(FOR_SALE, "homes for sale")}, ${link(TO_RENT, "homes to rent")} and ${link(BUSINESSES, "businesses for sale")}.</p>` },
    { id: "work", h2: "How do we work?",
      answer: "You deal with the family directly. Viewings run from Monday to Saturday and start from our Bath Street office, or we can show you a property by live video if you are not in Jersey. If nothing suits you today, register your search and the team will be in touch.",
      body: `<p>Our ${link("/guides", "Jersey property guides")} explain the rules on buying, renting and letting here. Each one links to the official source, so you can check it for yourself.</p>` },
  ],
  sources: ["agents"], note: `The rest of this page is our own information. If anything is out of date, tell us on ${PHONE}.`,
  aside: ["/contact", "Contact the office"],
  band: { h2: "Come and talk to us", text: "Call the office, visit us on Bath Street or send us the details of your property.",
    links: [["/contact", "Contact the office"], ["/valuations", "Free property valuation"]] },
});

export const contact = page({
  path: "/contact", type: "ContactPage", updated,
  title: "Contact Hampton Estates Jersey | 42 Bath Street, St Helier",
  description: "Call 01534 727582 or visit Hampton Estates Jersey at 42 Bath Street, St Helier, JE2 4ST. Book a viewing or ask for a free valuation.",
  h1: "Contact Hampton Estates Jersey",
  summary: "Address, telephone and how to book a viewing or a valuation.",
  crumbs: [["Home", "/"], ["Contact", "/contact"]],
  lead: `Call <a class="num" href="${TEL}">${PHONE}</a> or visit us at 42 Bath Street, St Helier, Jersey JE2 4ST, Channel Islands. We are a family estate agency, established in 1982.`,
  actions: [[TEL, `Call ${PHONE}`], [OWNERS, "Sell or let your property"]],
  sections: [
    { id: "where", h2: "Where are we?",
      answer: "Our office is at 42 Bath Street in St Helier, Jersey, in the Channel Islands. The postcode is JE2 4ST. If you are calling from outside the UK and the Channel Islands, dial +44 1534 727582. It is worth calling before you come in, so that someone is free to see you.",
      body: `<p><b>Hampton Estates Jersey</b><br>42 Bath Street<br>St Helier<br>Jersey JE2 4ST<br>Channel Islands</p>
<p>Office: <a class="num" href="${TEL}">${PHONE}</a><br>Email: <a href="mailto:francopropertiesjersey@gmail.com">francopropertiesjersey@gmail.com</a></p>
<p>${link("https://www.google.com/maps/search/?api=1&amp;query=42%20Bath%20Street%2C%20St%20Helier%2C%20Jersey%20JE2%204ST", "Open the address in Google Maps")}</p>` },
    { id: "viewing", h2: "How do you book a viewing?",
      answer: "Open the property on our website and choose Book a viewing. Pick a time and whether you want to go in person or watch by live video. Viewings run Monday to Saturday. You can also call the office, tell us which property you would like to see and agree a time.",
      body: `<p>Start with ${link("/properties", "our current properties")}. If you plan to rent, check ${link("/guides/jersey-housing-qualifications", "which homes your residential status allows")} first, and have your registration card to hand.</p>` },
    { id: "valuation", h2: "How do you ask for a valuation?",
      answer: "Fill in the Sell or let form with the address of the property and your contact details, and tick the box to ask for a valuation. The team will contact you. Valuations are free, whether you are thinking of selling or letting. You can also ask for one by telephone.",
      body: `<p>${link(OWNERS, "Open the Sell or let form")}, or read what a ${link("/valuations", "free property valuation")} tells you. Selling a café, shop or lodging house? See ${link("/sell-a-business", "selling a business in Jersey")}.</p>` },
    { id: "register", h2: "If we do not have the right home yet",
      body: `<p>${link(REGISTER, "Register your search")} with your budget and the parishes you prefer, and our team will be in touch. You can also ${link("/about#team", "meet the team")} before you call.</p>` },
  ],
  aside: ["/properties", "See properties"],
  band: { h2: "Do you own a property in Jersey?", text: "Tell us whether you want to sell or let it. Valuations are free.",
    links: [[OWNERS, "Sell or let your property"], ["/valuations", "How valuations work"]] },
});
