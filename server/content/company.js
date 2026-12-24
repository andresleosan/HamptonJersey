// The company: who it is and where it is.
import team from "../team.cjs";
import { page, link, src, crumbsNav, buttons, withToday, homesNow, homePhoto, portraitFirst, FORM_SCRIPT, PHONE, TEL, OWNERS, REGISTER } from "./layout.js";
import pages from "../../site/pages.js";

const updated = "2026-12-23";
const EMAIL = link("mailto:francopropertiesjersey@gmail.com", "francopropertiesjersey<wbr>@gmail.com"); // on a narrow phone it breaks before the @
const phone = (label, n) => `<a href="tel:+44${n.replace(/\D/g, "").slice(1)}">${label} ${n}</a>`;
// "About / Hampton Estates Jersey": the first word on a line of its own and, in a narrow column, the last one too (.wide).
const twoLines = h1 => h1.replace(/^(\w+) (.+) (\w+)$/, '$1 <br>$2 <br class="wide">$3');

// /about opens with the two of us, whole and large, and the year.
const BIOS = ["Founded Hampton Estates in 1982 and has guided generations of Jersey families through buying, selling and letting.",
  "Handles day-to-day sales and lettings, from first viewing to completion. Your first call for viewings, offers and rental enquiries."];
const PHOTO = "<!--photo-->";
const aboutEntry = {
  path: "/about", type: "AboutPage", updated,
  title: "About Hampton Estates Jersey | Family Agency since 1982",
  description: "Hampton Estates Jersey is a family-run agency founded in 1982 at 42 Bath Street, St Helier. Meet the people who will handle your sale, let or purchase.",
  h1: "About Hampton Estates Jersey",
  summary: "Who runs Hampton Estates Jersey, what the agency does and where it is.",
  crumbs: [["Home", "/"], ["About", "/about"]],
  lead: "We sell and let homes, and sell businesses, across Jersey.",
};
export const about = withToday(page({ ...aboutEntry, chapters: true, index: false,
  opening: `<header class="family sea">${crumbsNav(aboutEntry.crumbs)}
<h1>${twoLines(aboutEntry.h1)}</h1>
<p class="lead">${aboutEntry.lead}</p>
<p class="year num"><span>Since</span> <b class="flush" style="${pages.fitLine("1982")}">1982</b></p>
<div class="two">${team.map(portraitFirst).join("")}</div></header>
<section class="names land" id="team" aria-label="The two of us">${team.map((t, i) => `<article><h2 class="title">${t.name}</h2><p class="role">${t.role}</p><p>${BIOS[i]}</p>
<div class="phones num">${t.phone ? phone("Mobile", t.phone) : ""}${phone("Office", t.office)}</div></article>`).join("")}</section>`,
  sections: [
    { id: "who", h2: "Who are we?",
      answer: "We are a family firm of estate agents in St Helier, here since 1982. Gilberto Franco is the Managing Director and Joshua Franco is the Negotiator. Whether you have a home to sell or are looking for one, ring us and ask for either. Call before you come in, too, so that one of us is free to see you.",
      body: `<p class="proof">The ${src("agents", "Government of Jersey's list of estate agents")} has us as Hampton Estates.</p>` },
    { id: "work", h2: "How do we work?", say: "You deal with the family directly.", photo: PHOTO,
      answer: "We show homes from Monday to Saturday, in person, or by live video if you are not in Jersey. If nothing suits you today, register your search and we will be in touch. For owners, it starts with a free valuation of the home, the rental or the business.",
      body: `<p>Our ${link("/guides", "Jersey property guides")} explain the rules on buying, renting and letting here, with links to the official sources.</p>` },
    { id: "do", h2: "What do we do?",
      answer: "We act for owners who want to sell or let property in Jersey, and we help buyers and tenants find it. That covers houses, flats and bungalows, and also businesses such as cafés, restaurants and lodging houses. From time to time we have property outside the island as well.",
      body: pages.ledger([["/sell", "Selling your home", "Start with a free valuation. We advertise your home and show buyers round."], ["/landlords", "Letting your property", "Find out what rent to ask, then let us show your property to tenants."],
        ["/sell-a-business", "Selling a business", "We sell restaurants, cafés, lodging houses and commercial premises."], ["/valuations", "Free valuation", "Ask what your home, rental or business premises could be worth."]]) },
  ],
  band: { h2: "Come and talk to us.", text: "Or ring first, and one of us will be free to see you.", links: [["/contact", "Contact us"], ["/properties", "See our properties"]] },
}), [PHOTO, PUB => homePhoto(homesNow(PUB, "sale")[0])]);

// /contact is laid out apart from the other pages: the phone is its headline, with the two who answer it over the number, and the
// general viewing form comes before the text. The address is said once, where the map is, and in the footer.
const contactPage = { path: "/contact", type: "ContactPage", updated,
  title: "Contact Hampton Estates Jersey | 42 Bath Street, St Helier",
  description: "Call 01534 727582 or visit Hampton Estates Jersey at 42 Bath Street, St Helier, JE2 4ST. Book a viewing or ask for a free valuation.",
  h1: "Contact Hampton Estates Jersey",
  summary: "Address, telephone and how to book a viewing or a valuation.",
  crumbs: [["Home", "/"], ["Contact", "/contact"]] };
export const contact = { ...contactPage, html: `<header class="call-us sea">${crumbsNav(contactPage.crumbs)}
<h1>${twoLines(contactPage.h1)}</h1>
<a class="phone-name num flush" style="${pages.fitLine(PHONE)}" href="${TEL}">${PHONE}</a>
<p class="email-name">Email ${EMAIL}</p>
<div class="two">${team.map(portraitFirst).join("")}</div>
<div class="say"><p class="voice">Ask for Gilberto or&nbsp;Joshua.</p>
${buttons([["#viewing", "Book a viewing"], [OWNERS, "Ask for a free valuation"]])}</div></header>
<section class="split viewing land" id="viewing" tabindex="-1" aria-labelledby="viewing-h">
<div class="side"><div class="stay"><h2 class="viewing-title" id="viewing-h">Book a viewing</h2>
<p>Choose the property, or leave it as a general enquiry, then your agent and a slot that suits you. Viewings run Monday to Saturday, in person or by live video.</p>
<p class="hint">Start with ${link("/properties", "our properties")}. If you plan to rent, check ${link("/guides/jersey-housing-qualifications", "which homes your residential status allows")} first, and have your registration card to hand.</p></div></div>
<div class="body" id="book-slot" data-form="booking"><p class="notice">Call <a class="num" href="${TEL}">${PHONE}</a> or email ${EMAIL} to book a viewing, Monday to Saturday.</p></div>
</section>
<div class="trio land copy"><section id="where"><h2>Before you come&nbsp;in</h2>
<p>Give us a ring first, so that one of us is free to see you. From abroad, dial <a class="num" href="${TEL}">+44 1534 727582</a>.</p>
<p>${link("https://www.google.com/maps/search/?api=1&amp;query=42%20Bath%20Street%2C%20St%20Helier%2C%20Jersey%20JE2%204ST", "Open 42&nbsp;Bath&nbsp;Street in Google Maps")}</p></section>
<section id="valuation"><h2>If you are selling or&nbsp;letting</h2>
<p>${link(OWNERS, "Ask for a free valuation")}. There is nothing to prepare. If you would rather talk, call and ask for Gilberto or Joshua.</p>
<p>For a café, shop or lodging house, see ${link("/sell-a-business", "selling a business in Jersey")}.</p></section>
<section id="register"><h2>If we do not have the right home&nbsp;yet</h2>
<p>${link(REGISTER, "Register your search")} with your budget and the parishes you prefer, and we will be in touch.</p>
<p>${link("/about#team", "Meet the two of us")} before you call.</p></section></div>
${FORM_SCRIPT}` };
