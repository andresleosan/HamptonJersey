// The one template of the content pages (design plan, section 3). Each page file gives its facts and its words; this
// turns them into the entry PAGES holds. Everything here is our own markup: nothing comes from a visitor or from D1.
import { SOURCES } from "./sources.js";

export const PHONE = "01534 727582", TEL = "tel:+441534727582";
// OWNERS: the form for owners, for a valuation, a sale or a letting.
export const OWNERS = "/valuations#request", REGISTER = "/register";
export const FORM_SCRIPT = '<script type="module" data-shell src="/form-page.js"></script>';
export const FOR_SALE = "/properties/for-sale", TO_RENT = "/properties/to-rent", BUSINESSES = "/properties/commercial";

export const longDate = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const link = (href, text) => `<a href="${href}">${text}</a>`;
export const src = (key, text) => link(`#src-${key}`, text);

// head: column names. rows: the first cell names the row. num: right-aligned columns, by index.
export const table = (id, caption, head, rows, num = []) => {
  const cls = i => num.includes(i) ? ' class="num"' : "";
  return `<div class="table-scroll" role="region" aria-labelledby="${id}" tabindex="0"><table><caption id="${id}">${caption}</caption>
<thead><tr>${head.map((h, i) => `<th scope="col"${cls(i)}>${h}</th>`).join("")}</tr></thead>
<tbody>${rows.map(r => `<tr>${r.map((c, i) => i ? `<td${cls(i)}>${c}</td>` : `<th scope="row">${c}</th>`).join("")}</tr>`).join("\n")}</tbody></table></div>`;
};
export const steps = items => `<ol class="steps">${items.map(x => `<li><span>${x}</span></li>`).join("")}</ol>`;
export const list = items => `<ul>${items.map(x => `<li>${x}</li>`).join("")}</ul>`;

export const crumbsNav = crumbs => `<nav class="wrap crumbs" aria-label="Breadcrumb"><ol>${crumbs.map(([name, path], i) =>
    i < crumbs.length - 1 ? `<li><a href="${path}">${name}</a></li>` : `<li aria-current="page">${name}</li>`).join("")}</ol></nav>`;
export const byline = (day, text = "Last reviewed") => `<p class="byline"><span>Published by Hampton Estates. ${text} <time datetime="${day}">${longDate(day)}</time>.</span></p>`;
const cta = links => `<div class="cta">${links.map(([href, text], i) => `<a class="btn${i ? " ghost" : ""}" href="${href}">${text}</a>`).join("")}</div>`;

// lead, actions   under the H1
// form            a block with a form: beside the heading on a wide screen, right under it on a phone
// feature         a full-width block between the heading and the text
// opening         in place of the heading, a block with its own h1 and breadcrumbs; the byline closes the sources
// sections        { id, h2, toc (short name), answer (what to read if you read one paragraph), body }
// sources         keys of SOURCES; note: the line that closes them
// aside           [href, text] of the button in the contact box
// band            { h2, text, links } closing the page
export function page({ lead, actions, form, feature = "", opening, sections, sources = [], note, aside, band, ...entry }) {
  const { crumbs, h1, updated } = entry;
  const toc = [...sections.map(s => [s.id, s.toc || s.h2]), ...(sources.length ? [["sources", "Sources"]] : [])];
  const html = `${opening ? `<article>
${opening}` : `${crumbsNav(crumbs)}
<article>
<header class="wrap page-head${form ? " with-form" : ""}">
${form ? "<div>" : ""}<h1>${h1}</h1>
<p class="lead">${lead}</p>
${actions ? cta(actions) : ""}
${byline(updated, sources.length ? "Sources checked" : undefined)}
${form ? `</div>\n${form}\n` : ""}</header>`}
${feature}
<div class="wrap page-grid">
<nav class="toc" aria-labelledby="toc-h"><h2 id="toc-h">On this page</h2><ul>${toc.map(([id, t]) => `<li><a href="#${id}">${t}</a></li>`).join("")}</ul></nav>
<div class="copy">
${sections.map(s => `<section id="${s.id}">
<h2>${s.h2}</h2>
${s.answer ? `<p class="answer">${s.answer}</p>` : ""}
${s.body || ""}
</section>`).join("\n")}
${sources.length ? `<section class="sources" id="sources">
<h2>Sources</h2>
<ol>${sources.map(k => `<li id="src-${k}"><a href="${SOURCES[k][1]}">${SOURCES[k][0]}</a>. <span class="checked">Checked ${longDate(updated)}.</span></li>`).join("\n")}</ol>
<p>${note}</p>
${opening ? byline(updated, "Sources checked") : ""}</section>` : ""}
</div>
<aside class="contact-box" aria-labelledby="ask-h"><h2 id="ask-h">Ask Hampton Estates</h2>
<address><a class="phone-lg num" href="${TEL}">${PHONE}</a>
<p>42 Bath Street, St Helier<br>Jersey JE2 4ST</p>
<p>Viewings Monday to Saturday</p></address>
<a class="btn" href="${aside[0]}">${aside[1]}</a></aside>
</div>
</article>
<section class="cta-band" aria-labelledby="next-h"><div class="wrap">
<div><h2 id="next-h">${band.h2}</h2><p>${band.text}</p></div>
${cta(band.links)}
</div></section>`;
  return { ...entry, html };
}
