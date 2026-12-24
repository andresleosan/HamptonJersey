// The website's content pages (services, about, contact, guides, property categories). This list is the only place a page
// is declared: its route, <title>, breadcrumbs, JSON-LD, sitemap entry and /llms.txt line all come from here.
//
// { path: "/sell",              no trailing slash; its Function in functions/ is one line re-exporting content-page.js
//   title, description,         unique across the site
//   h1,                         the page's only <h1>
//   updated: "2026-12-23",      the last real review: shown on the page, dateModified and <lastmod>
//   published: "2026-12-23",    guides only: the day it first came out, shown on the page and datePublished
//   crumbs: [["Home", "/"], ["Sell", "/sell"]],
//   type: "Service" | "AboutPage" | "ContactPage" | "Article" | "CollectionPage" | "WebPage",
//   summary,                    one plain sentence for /llms.txt and for links from other pages
//   op, empty,                  only on property categories: "sale" | "rent" | "business", and what to say without listings
//   trade: true,                a page about businesses: the darker blue
//   service, parts,             JSON-LD only: the kind of service, and the pages a collection holds
//   priced,                     only on the buying guide: its html for an address with ?price=
//   html }                      what goes inside <main>, trusted markup written in this folder
// Pages are written with page() in layout.js.
import { valuations, sell, landlords, sellABusiness } from "./services.js";
import { about, contact } from "./company.js";
import { forSale, commercial, toRent } from "./categories.js";
import { guidesIndex, qualifications, buying, landlordRules } from "./guides.js";
import { register, alerts } from "./forms.js";
import { privacy } from "./privacy.js";

export const PAGES = [valuations, sell, landlords, sellABusiness, forSale, commercial, toRent, about, contact, guidesIndex, qualifications, buying, landlordRules, register, alerts, privacy];
