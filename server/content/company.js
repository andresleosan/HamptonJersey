// The company: who it is and where it is.
import { page, people, link, src, byline, crumbsNav, grid, phrases, FORM_SCRIPT, PHONE, TEL, OWNERS, REGISTER } from "./layout.js";
import pages from "../../site/pages.js";

const updated = "2026-12-23";
const EMAIL = link("mailto:francopropertiesjersey@gmail.com", "francopropertiesjersey<wbr>@gmail.com"); // on a narrow phone it breaks before the @

export const about = page({
  path: "/about", type: "AboutPage", updated,
  title: "About Hampton Estates Jersey | Family Agency since 1982",
  description: "Hampton Estates Jersey is a family-run agency founded in 1982 at 42 Bath Street, St Helier. Meet the people who will handle your sale, let or purchase.",
  h1: "About Hampton Estates Jersey",
  summary: "Who runs Hampton Estates Jersey, what the agency does and where it is.",
  crumbs: [["Home", "/"], ["About", "/about"]],
  lead: "Whether you are selling, letting, buying or renting in Jersey, Channel Islands, you deal with the family directly.",
  actions: [["/contact", "Contact our St Helier office"], ["/properties", "See current properties"]],
  feature: people("team", "Meet the team"),
  index: false, side: '<p class="voice">A family firm on Bath Street, since 1982.</p>',
  sections: [
    { id: "who", h2: "Who are Hampton Estates?",
      answer: "We are a family firm of estate agents in St Helier. Gilberto Franco founded Hampton Estates in 1982 and is the Managing Director. Joshua Franco is the Negotiator and looks after day-to-day sales and lettings. Our office is at 42 Bath Street, and you can call either of them there." },
    { id: "do", h2: "What do we do?",
      answer: "We act for owners who want to sell or let property in Jersey, and we help buyers and tenants find it. That covers houses, flats and bungalows, and also businesses such as cafés, restaurants and lodging houses. From time to time we have property outside the island as well.",
      body: pages.ledger([["/sell", "Selling homes", "In St Helier and the other parishes."], ["/landlords", "Letting homes", "For landlords, from the rent to the viewings."],
        ["/sell-a-business", "Selling businesses", "Commercial premises too."], ["/valuations", "Free valuations", "For a sale or for a let."]]) },
    { id: "work", h2: "How do we work?",
      answer: "Viewings run from Monday to Saturday and start from our Bath Street office, or we can show you a property by live video if you are not in Jersey. If nothing suits you today, register your search and we will be in touch. For owners, it starts with a free valuation.",
      body: `<p>Our ${link("/guides", "Jersey property guides")} explain the rules on buying, renting and letting here, with links to the official sources.</p>
<p class="hint">You may also see us written as Hampton Estates Jersey, and the ${src("agents", "Government of Jersey's list of estate agents")} has us as Hampton Estates: it is the same office.</p>` },
  ],
  band: { h2: "Come and talk to us", text: "Call the office, or visit us at 42 Bath Street, St Helier.",
    links: [["/contact", "Find our office"]] },
});

// /contact is laid out apart from the other pages: the phone is its headline, with the email under it, and the general viewing form
// comes before the text. The address is said once in full, where the page opens, and once beside the text.
const contactPage = { path: "/contact", type: "ContactPage", updated,
  title: "Contact Hampton Estates Jersey | 42 Bath Street, St Helier",
  description: "Call 01534 727582 or visit Hampton Estates Jersey at 42 Bath Street, St Helier, JE2 4ST. Book a viewing or ask for a free valuation.",
  h1: "Contact Hampton Estates Jersey",
  summary: "Address, telephone and how to book a viewing or a valuation.",
  crumbs: [["Home", "/"], ["Contact", "/contact"]] };
export const contact = { ...contactPage, html: `<header class="call-us sea">${crumbsNav(contactPage.crumbs)}
<div class="say"><h1 class="voice">${phrases(contactPage.h1)}</h1>
<p class="lead">Call us, write to us, book a viewing here, or visit us at 42 Bath Street, St Helier, Jersey <span class="ours">JE2 4ST</span>, Channel Islands.</p>
<div class="btns"><a class="btn" href="#viewing">Book a viewing</a><a class="btn ghost" href="${OWNERS}">Sell or let your property</a></div></div>
${pages.isla({ on: ["St Helier"], office: "42 Bath Street" })}
<a class="phone-name num" href="${TEL}">${PHONE}</a>
<p class="email-name">${EMAIL}</p></header>
<section class="split viewing land" id="viewing" tabindex="-1" aria-labelledby="viewing-h">
<div class="side sea"><div class="stay"><h2 class="viewing-title" id="viewing-h">Book a viewing</h2>
<p>Choose the property, or leave it as a general enquiry, then your agent and a slot that suits you. Viewings run Monday to Saturday, in person or by live video.</p>
<p class="hint">Start with ${link("/properties", "our current properties")}. If you plan to rent, check ${link("/guides/jersey-housing-qualifications", "which homes your residential status allows")} first, and have your registration card to hand.</p></div></div>
<div class="body" id="book-slot" data-form="booking"><p class="notice">Call <a class="num" href="${TEL}">${PHONE}</a> or email ${EMAIL} to book a viewing, Monday to Saturday.</p></div>
</section>
${grid('<address class="voice">42 Bath Street<br>St Helier<br>Jersey JE2 4ST</address>', `<section id="where">
<h2>Where are we?</h2>
<p class="answer">Our office is at number 42 on Bath Street, in St Helier. It is worth calling before you come in, so that someone is free to see you. Viewings start from here, Monday to Saturday, or we can show you a property by live video. From abroad, dial <a class="num" href="${TEL}">+44 1534 727582</a>.</p>
<p>${link("https://www.google.com/maps/search/?api=1&amp;query=42%20Bath%20Street%2C%20St%20Helier%2C%20Jersey%20JE2%204ST", "Open the address in Google Maps")}</p>
</section>
<section id="valuation">
<h2>How do you ask for a valuation?</h2>
<p class="answer">Tell us about the property on our valuations page, and we will contact you. Valuations are free, whether you are thinking of selling or letting, and there is nothing to prepare before you ask. If you would rather talk, call the office and ask for Gilberto Franco or Joshua Franco.</p>
<p>${link(OWNERS, "Ask for a free valuation")}. Selling a café, shop or lodging house? See ${link("/sell-a-business", "selling a business in Jersey")}.</p>
</section>
<section id="register">
<h2>If we do not have the right home yet</h2>
<p>${link(REGISTER, "Register your search")} with your budget and the parishes you prefer, and we will be in touch. You can also ${link("/about#team", "meet the team")} before you call.</p>
${byline(updated)}
</section>`)}
${FORM_SCRIPT}` };
