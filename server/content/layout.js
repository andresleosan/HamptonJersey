// The one template of the content pages. Each page file gives its facts and its words; this turns them into the entry PAGES
// holds. Everything here is our own markup: nothing comes from a visitor or from D1. The pieces are DESIGN.md's.
import { SOURCES } from "./sources.js";
import team from "../team.cjs";
import pages from "../../site/pages.js";

export const PHONE = "01534 727582", TEL = "tel:+441534727582";
// OWNERS: the form for owners, for a valuation, a sale or a letting.
export const OWNERS = "/valuations#request", REGISTER = "/register";
export const FORM_SCRIPT = '<script type="module" data-shell src="/form-page.js"></script>';
export const FOR_SALE = "/properties/for-sale", TO_RENT = "/properties/to-rent", BUSINESSES = "/properties/commercial";

export const longDate = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const link = (href, text) => `<a href="${href}">${text}</a>`;
export const src = (key, text) => link(`#src-${key}`, text);

// head: column names. rows: the first cell names the row. num: right-aligned columns, by index. A table of words stacks on a
// phone, and one of figures only at 200 % zoom (site/content.css): each cell says its column, and the roles keep it a table.
export const table = (id, caption, head, rows, num = []) => {
  const cls = i => num.includes(i) ? ' class="num"' : "", role = r => ` role="${r}"`;
  return `<div class="table"><table${num.length ? "" : ' class="stack"'} role="table"><caption id="${id}">${caption}</caption>
<thead${role("rowgroup")}><tr${role("row")}>${head.map((h, i) => `<th scope="col"${role("columnheader")}${cls(i)}>${h}</th>`).join("")}</tr></thead>
<tbody${role("rowgroup")}>${rows.map(r => `<tr${role("row")}>${r.map((c, i) => !i ? `<th scope="row"${role("rowheader")}>${c}</th>`
    : `<td${role("cell")}${cls(i)} data-label="${head[i]}">${c}</td>`).join("")}</tr>`).join("\n")}</tbody></table></div>`;
};
export const steps = items => `<ol class="steps">${items.map(x => `<li><span>${x}</span></li>`).join("")}</ol>`;
export const list = items => `<ul>${items.map(x => `<li>${x}</li>`).join("")}</ul>`;

export const crumbsNav = pages.crumbs;
const day = iso => `<time datetime="${iso}">${longDate(iso)}</time>`;
export const byline = (date, text = "Last reviewed", published) => `<p class="byline"><span>Published by Hampton Estates.</span><span>${text} ${day(date)}.</span>${
  published ? `<span>First published ${day(published)}.</span>` : ""}</p>`;
export const buttons = links => `<div class="btns">${links.map(([href, text], i) => `<a class="btn${i ? " ghost" : ""}" href="${href}">${text}</a>`).join("")}</div>`;
// "Buying property in Jersey: the steps and the costs": a title breaks first after its colon.
const phrases = title => title.includes(": ") ? title.split(/(?<=:) /).map(t => `<span class="phrase">${t}</span>`).join(" ") : title;

const BIOS = {
  "Gilberto Franco": "Founded Hampton Estates in 1982 and has guided generations of Jersey families through buying, selling and letting.",
  "Joshua Franco": "Handles day-to-day sales and lettings, from first viewing to completion. Your first call for viewings, offers and rental enquiries.",
};
const phone = (label, n) => `<a href="tel:+44${n.replace(/\D/g, "").slice(1)}">${label} ${n}</a>`;
// The family, beside a heading and a few words.
export const people = (id, h2, say = "") => `<section class="people land" id="${id}" aria-labelledby="${id}-h"><div class="people-say"><h2 class="heading" id="${id}-h">${h2}</h2>${say}</div>
${team.map(t => `<article class="person">${pages.portrait(t)}
<h3>${t.name}</h3><p class="role">${t.role}</p><p>${BIOS[t.name] || ""}</p>
<div class="phones num">${t.phone ? phone("Mobile", t.phone) : ""}${phone("Office", t.office)}</div></article>`).join("\n")}</section>`;

// toc: [id, name] of each part. The current one is marked by the browser itself where it knows how (site/content.css).
export const contents = toc => `<nav class="toc" aria-labelledby="toc-h"><h2 id="toc-h">On this page</h2><ul>${toc.map(([id, t]) => `<li><a href="#${id}">${t}</a></li>`).join("")}</ul></nav>`;
export const contactBox = ([href, text]) => `<aside class="contact-box" aria-labelledby="ask-h"><h2 id="ask-h">Ask Hampton Estates</h2>
<address><a class="phone-lg num" href="${TEL}">${PHONE}</a><p>42 Bath Street, St Helier</p></address>
<a class="btn ghost" href="${href}">${text}</a></aside>`;
// The cut: what stays, on the sea, and what is read.
export const grid = (side, body, cls = "copy") => `<div class="split page-grid land"><div class="side sea"><div class="stay">${side}</div></div>
<div class="body ${cls}">
${body}
</div></div>`;

// lead, actions   under the H1
// form            a block with a form, beside the heading on a wide screen and right under it on a phone
// opening         in place of the whole heading, breadcrumbs included: its own <h1>
// feature         a full-width block between the heading and the text
// sections        { id, h2, toc (short name), answer (what to read if you read one paragraph), body }
//                 or { id, h2, full }: its own markup, the whole width of the page
// sources         keys of SOURCES; note: the line that closes them
// signed          who publishes it and when the sources were checked: "end" after them, "top" under the H1 (the guides); without
//                 it, only the date, over the list. A category of properties is always "end"
// aside           [href, text] of the link in the contact box
// more            other pages to read next: [path, title, text]
// band            { h2, text, links } closing the page
export function page({ lead, actions, form, opening, feature = "", sections, sources = [], note, signed, aside, more, band, ...entry }) {
  const { crumbs, h1, updated, published } = entry;
  signed ??= entry.op && "end";
  const heading = `<h1>${phrases(h1)}</h1>\n<p class="lead">${lead}</p>${signed === "top" ? "\n" + byline(updated, "Sources checked", published) : ""}${actions ? "\n" + buttons(actions) : ""}`;
  const top = opening || (form ? `<div class="with-form sea"><header class="page-head">${crumbsNav(crumbs)}\n${heading}</header>\n${form}</div>`
    : `<div class="sea">${crumbsNav(crumbs)}\n<header class="page-head">${heading}</header></div>`);
  const cited = sources.length && `<section class="sources" id="sources">
<h2>Sources</h2>
${signed === "end" ? "" : `<p class="checked">Checked ${day(updated)}.</p>\n`}<ol>${sources.map(k => `<li id="src-${k}"><a href="${SOURCES[k][1]}">${SOURCES[k][0]}</a>.</li>`).join("\n")}</ol>
<p>${note}</p>${signed === "end" ? "\n" + byline(updated, "Sources checked") : ""}
</section>`;
  // The text in one piece, or in several with a full-width part between two of them.
  const runs = [[]];
  for (const s of sections) s.full ? runs.push(s.full, []) : runs.at(-1).push(`<section id="${s.id}">
<h2>${phrases(s.h2)}</h2>
${s.answer ? `<p class="answer">${s.answer}</p>\n` : ""}${s.body || ""}
</section>`);
  if (cited) runs.at(-1).push(cited);
  const toc = contents([...sections.map(s => [s.id, s.toc || s.h2]), ...(cited ? [["sources", "Sources"]] : [])]);
  const html = `${top}
${feature}
${runs.map((run, i) => typeof run === "string" ? run : grid((i ? "" : toc) + (i < runs.length - 1 ? "" : contactBox(aside)), run.join("\n"))).join("\n")}
${more ? `<section class="cta-band land" aria-labelledby="more-h"><h2 class="title" id="more-h">More guides</h2>${pages.ledger(more)}</section>\n` : ""}${closing(band)}`;
  return { ...entry, html };
}
export const closing = band => `<section class="cta-band land" aria-labelledby="next-h"><h2 class="title" id="next-h">${band.h2}</h2><div><p class="lead">${band.text}</p>${buttons(band.links)}</div></section>`;
