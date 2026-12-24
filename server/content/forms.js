// The pages that are a form: /register and /alerts. The server sends what they are for and the phone; site/form-page.js
// draws the form. (The valuation form has its place on /valuations, in services.js.)
import { FORM_SCRIPT, PHONE, TEL, byline, crumbsNav, link } from "./layout.js";
import pages from "../../site/pages.js";

const updated = "2026-12-24";
const CALL = `<a class="num" href="${TEL}">${PHONE}</a>`;

// form: the key of the form in site/form-page.js. after: what to read under it or, with beside, next to it under the heading. extra:
// something of the server's the form uses.
const formPage = ({ lead, form, after, beside = false, extra = "", ...entry }) => ({ ...entry, type: "WebPage", updated, html: `<article class="form-page apply land${beside ? " beside" : ""}">
<header class="page-head sea"><div>${crumbsNav(entry.crumbs)}
<h1>${entry.h1}</h1>
<p class="lead">${lead}</p></div></header>
<div class="apply-body" data-form="${form}"><p class="hint" role="status">Loading the form…</p>
<noscript><style>[data-form]>.hint{display:none}</style><p class="notice">This form needs JavaScript. Please call us on ${CALL} instead.</p></noscript></div>
<div class="copy${beside ? " sea" : ""}"><section>${after}
${byline(updated)}</section></div>
</article>
${extra}
${FORM_SCRIPT}` });

export const register = formPage({
  path: "/register",
  title: "Register Your Property Search | Hampton Estates Jersey",
  description: "Tell Hampton Estates what you want to rent or buy in Jersey. We look for homes and businesses that match your search and contact you within one working day.",
  h1: "Register your search",
  summary: "The form to tell Hampton Estates what home or business you want to rent or buy in Jersey.",
  crumbs: [["Home", "/"], ["Register your search", "/register"]],
  lead: `Tell us what you want to rent or buy in Jersey, and we will look for homes and businesses that match. If you would rather talk, call ${CALL}.`,
  form: "apply",
  extra: `<template id="island">${pages.isla({ pick: true })}${pages.OSM}</template>`,
  after: `<h2 class="heading">After you send it</h2>
<p>A new search is active straight away. We will be in touch within one working day, and will ask about any details we need to confirm. We cannot promise that a suitable property is available now.</p>
<p>If you only want an email when a new home appears, you can ${link("/alerts", "set up property alerts")}. You can also look through ${link("/properties", "the properties we have now")}.</p>`,
});

export const alerts = formPage({
  path: "/alerts",
  title: "Property Alerts by Email | Hampton Estates Jersey",
  description: "Get an email when a new home to rent or buy in Jersey matches what you want. Choose the parish, price and bedrooms, and stop the alerts whenever you like.",
  h1: "Email me new homes",
  summary: "The form to receive an email when a new home to rent or buy in Jersey matches a saved search.",
  crumbs: [["Home", "/"], ["Email me new homes", "/alerts"]],
  lead: "Leave your email and what you are looking for. We will email you when a new home matches.",
  form: "alerts", beside: true,
  after: `<h2 class="heading">How the alerts work</h2>
<p>We first send you an email with a link to confirm. After that you get at most one email a day for each saved search, with the new or changed homes that match it. Every alert has a link to stop them.</p>
<p>If you would like us to look for you as well, ${link("/register", "register your search")} or call ${CALL}.</p>`,
});
