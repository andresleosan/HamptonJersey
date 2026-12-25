// The one template of the content pages. Each page file gives its facts and its words; this turns them into the entry PAGES
// holds. Everything here is our own markup: nothing comes from a visitor or from D1. The pieces are DESIGN.md's.
import { SOURCES } from "./sources.js";
import team from "../team.cjs";
import lib from "../../site/lib.js";
import pages from "../../site/pages.js";

export const PHONE = "01534 727582", TEL = "tel:+441534727582";
// OWNERS: the form for owners, for a valuation, a sale or a letting. The other two, from a page about one of them, answer that (site/owner.js).
export const OWNERS = "/valuations#request", OWNERS_SELL = "/valuations#sell", OWNERS_LET = "/valuations#let", REGISTER = "/register";
export const FORM_SCRIPT = '<script type="module" data-shell src="/form-page.js"></script>';
const CHAPTERS_SCRIPT = '<script type="module" data-shell src="/chapters.js"></script>';
export const FOR_SALE = "/properties/for-sale", TO_RENT = "/properties/to-rent", BUSINESSES = "/properties/commercial";

export const longDate = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const link = (href, text) => `<a href="${href}">${text}</a>`;
// A source, where the text leans on it: straight to the document, by its short name. The whole list closes the page.
export const src = (key, text) => { const url = SOURCES[key][1]; return link(url, text + (url.endsWith(".pdf") ? "&nbsp;<small>PDF</small>" : "")); };

// head: column names. rows: the first cell names the row. num: right-aligned columns, by index. A table of words stacks on a
// phone, and one of figures only at 200 % zoom (site/content.css): each cell says its column, and the roles keep it a table.
// name: a class of its own, "pays" for who pays what.
export const table = (id, caption, head, rows, num = [], name = "") => {
  const cls = i => num.includes(i) ? ' class="num"' : "", role = r => ` role="${r}"`;
  return `<div class="table"><table${num.length ? "" : ` class="stack${name && " " + name}"`} role="table"><caption id="${id}">${caption}</caption>
<thead${role("rowgroup")}><tr${role("row")}>${head.map((h, i) => `<th scope="col"${role("columnheader")}${cls(i)}>${h}</th>`).join("")}</tr></thead>
<tbody${role("rowgroup")}>${rows.map(r => `<tr${role("row")}>${r.map((c, i) => !i ? `<th scope="row"${role("rowheader")}>${c}</th>`
    : `<td${role("cell")}${cls(i)} data-label="${head[i]}">${c}</td>`).join("")}</tr>`).join("\n")}</tbody></table></div>`;
};
export const steps = items => `<ol class="steps">${items.map(x => `<li><span>${x}</span></li>`).join("")}</ol>`;
// A rate in a column of rates: always with its decimal, so that points stand under points.
export const percent = n => `${n.toFixed(1)}%`;
// An amount as a bar with its figure at the end. most: the largest of its table.
export const bar = (n, most, text) => `<div class="bar" style="--w:${(n / most).toFixed(3)}">${text}</div>`;
// yes, part or no: a square before the words that say it.
export const mark = (kind, text) => `<span class="mark ${kind}">${text}</span>`;
export const list = items => `<ul>${items.map(x => `<li>${x}</li>`).join("")}</ul>`;

export const crumbsNav = pages.crumbs;
const day = iso => `<time datetime="${iso}">${longDate(iso)}</time>`;
export const byline = (date, text = "Last reviewed") => `<p class="byline"><span>Hampton Estates.</span> <span>${text} ${day(date)}.</span></p>`;
export const buttons = (links, more = "") => `<div class="btns">${links.map(([href, text], i) => `<a class="btn${i ? " ghost" : ""}" href="${href}">${text}</a>`).join("")}${more}</div>`;
// "Buying property in Jersey: the steps and the costs": a title breaks first after its colon, and never inside our name.
export const phrases = title => (title.includes(": ") ? title.split(/(?<=:) /).map(t => `<span class="phrase">${t}</span>`).join(" ") : title)
  .replace("Hampton Estates", '<span class="ours">$&</span>');

// toc: [id, name] of each part. The current one is marked by the browser itself where it knows how. On a phone it is one line
// that opens; on a wide screen, always open, beside the text (site/content.css).
export const contents = toc => `<nav class="toc" aria-labelledby="toc-h"><h2 id="toc-h">On this page</h2><details><summary>On this page${pages.icono("down")}</summary><ul>${
  toc.map(([id, t]) => `<li><a href="#${id}">${t}</a></li>`).join("")}</ul></details></nav>`;
// Beside the text on a wide screen. A phone has the number in its header and at the end of the page.
export const contactBox = more => `<aside class="contact-box" aria-labelledby="ask-h"><h2 id="ask-h">Ask us</h2>
<address><a class="phone-lg num" href="${TEL}">${PHONE}</a><p>42 Bath Street, St Helier</p></address>${more ? `
<a class="btn ghost" href="${more[0]}">${more[1]}</a>` : ""}</aside>`;
// What a guide comes down to: [the part that explains it, the figure, what it means].
export const inOneMinute = rows => ({ id: "in-one-minute", h2: "In one minute", body: `<ul class="minute">${rows.map(([id, figure, text]) =>
  `<li><a href="#${id}"><b class="num">${figure}</b> <span>${lib.unbroken(text)}</span></a></li>`).join("")}</ul>` });
// A page that shows something of today's listings, drawn in place of its marks when the page is served. Without any, or without
// D1, the page says the same without it. draws: [[mark, PUB => HTML], …].
export const withToday = (entry, ...draws) => ({ ...entry, today: PUB => draws.reduce((html, [mark, draw]) => html.replace(mark, () => draw(PUB)), entry.html) });
// One under offer, after the ones that can still be had.
export const offered = (PUB, op) => pages.freeFirst(PUB.filter(p => pages.inCategory(p, op) && !lib.isSold(p)));
// A home of ours beside what we say, with its name, its parish and its price. Not the one that opens the front page: that photo is its own.
export const homesNow = (PUB, op) => offered(PUB, op).filter(p => !pages.isTrade(p) && p !== pages.leadHome(PUB) && pages.fillsPage(p));
// Its name as it is painted: "Coffee Shop Opportunity, King Street".
export const nameOf = p => pages.titled(p.title);
export const homePhoto = (p, f = pages.coverOf(p)) => `<a class="shown" href="/p/${p.id}"><div class="ph">${pages.foto(f, "wide", { alt: "" })}</div>
<p><b>${nameOf(p)}</b> <span>${lib.esc(pages.placeOf(p))}</span> <span class="num">${pages.withStatus(p)}</span></p></a>`;
// Over them, why they are here. kind: "selling" or "letting".
export const showing = (kind, homes) => !homes.length ? "" : `<section class="showing" aria-labelledby="showing-${homes[0].id}"><h2 id="showing-${homes[0].id}">${homes.length > 1 ? "Homes" : "A home"} we are ${kind} now</h2>${homes.map(p => homePhoto(p)).join("")}</section>`;
// A garden of one of the homes we sell, by the name staff gave the photo; of several, the largest file. Nothing without one: a cover is
// already on the front page and on /sell, and one photo is not the face of the agency on every page (there is a test).
export const gardenNow = PUB => { const gardens = homesNow(PUB, "sale").flatMap(p => p.photos.filter(f => /garden|jard[ií]n/i.test(f.caption || "") && f.width > f.height && f.width >= 1000).map(f => [p, f]));
  return gardens.length ? homePhoto(...gardens.reduce((best, g) => g[1].width > best[1].width ? g : best)) : ""; };
// One of us where the page opens: the first screen waits for it.
export const portraitFirst = t => pages.portrait(t).replace('loading="lazy"', 'fetchpriority="high"');
// One of us, with a line of what we already say of them and one phone.
export const face = (name, say) => { const t = team.find(x => x.name === name); return `<article class="face">${pages.portrait(t, false, "")}<div><h3>${name}</h3><p class="role">${t.role}</p><p>${say}</p>
<p class="num"><a href="tel:+44${(t.phone || t.office).replace(/\D/g, "").slice(1)}">${t.phone || t.office}</a></p></div></article>`; };
// The cut: what stays, on the sea, and what is read.
export const grid = (side, body, cls = "copy") => `<div class="split page-grid land"><div class="side sea"><div class="stay">${side}</div></div>
<div class="body ${cls}">
${body}
</div></div>`;

// ---------- a page in chapters: a bar that stays at the top and, under it, one part after another on land ----------
// The sea that stays: the way home, the parts of the page and the one thing to do. On one line where they all fit; under that, the name
// of the part being read, which opens the list. site/chapters.js says which part it is. On a phone the button says its first word.
const partsBar = (toc, [href, text]) => `<nav class="parts sea" aria-label="On this page"><a class="home" href="/" aria-label="Hampton Estates, home"><svg viewBox="0 0 664 666" fill="currentColor" aria-hidden="true" focusable="false"><use href="#logo" width="2153" height="666"/></svg></a>
<details><summary><span class="reading">On this page</span>${pages.icono("down")}</summary><ul>${toc.map(([id, t]) => `<li><a href="#${id}">${t}</a></li>`).join("")}</ul></details>
<a class="btn" href="${href}"><span>${text.replace(" your search", '<span class="rest">$&</span>')}</span></a></nav>`;
// The four moulds. Two parts in a row do not use the same one; what each section brings says which it is:
//   (nothing)  ask     the question in the first third, the answer in the other two; steps, tables and lists go in its body
//   figures    figure  [["3 months", "what it means"], …]: large, under the question, all of one size. The answer does not say them again
//   items      list    [[name, text], …] or [name, …]: in columns across the page, under the answer
//   say        say     a sentence of ours in italics across the page, on the sea, and beside the answer a photo (its HTML)
export const chapter = ({ id, h2, answer, body = "", figures, items, say, photo = "" }) => {
  const kind = figures ? " figure" : items ? " list" : say ? ` voiced sea${photo ? " with-photo" : ""}` : "";
  return `<section class="chapter${kind}" id="${id}">
${say ? `<p class="voice">${say}</p>\n` : ""}<h2 class="heading">${phrases(h2)}</h2>
<div class="copy">${answer ? `<p class="answer">${answer}</p>\n` : ""}${body && `<div class="more">${body}</div>`}</div>${
  figures ? `\n<ul class="figures" style="--most:${Math.max(...figures.map(([n]) => parseFloat(pages.fitLine(n).slice(4))))}">${figures.map(([n, text]) => `<li><b class="num flush" style="${pages.fitLine(n)}">${n}</b> <span>${lib.unbroken(text.replace(/\.$/, ""))}</span></li>`).join("")}</ul>` : ""}${
  items ? `\n<ul class="columns${items.length % 3 ? " even" : ""}" style="--n:${items.length % 3 ? 2 : 3}">${items.map(x => typeof x === "string" ? `<li><b>${x}</b></li>` : `<li><b>${x[0]}</b><p>${x[1]}</p></li>`).join("")}</ul>` : ""}${
  photo && `\n${photo}`}
</section>`;
};

// lead, actions   under the H1
// form            a block with a form, beside the heading on a wide screen and right under it on a phone
// opening         in place of the whole heading, breadcrumbs included: its own <h1>
// feature         a full-width block between the heading and the text
// sections        { id, h2, toc (short name), answer (what to read if you read one paragraph), body }
//                 or { id, h2, full }: its own markup, the whole width of the page
// sources         keys of SOURCES; note: the line that closes them
// signed          who publishes it and when the sources were checked: "end" after them, "top" under the H1 (the guides, which say
//                 over the list when they first came out); without
//                 it, only the date, over the list. A category of properties is always "end"
// index: false    no list of contents, nor a bar, on a page too short for one; side: what stays beside its text instead
// aside           [href, text] of the link in the contact box
// more            other pages to read next: [path, title, text]
// chapters: true  the page in chapters: the bar in place of the column beside the text, with aside as its button; each section in one of
//                 the four moulds, see chapter(). feature then comes under the bar, and first: [id, name] is its place in it
// band            closing() of the page
export function page({ lead, actions, form, opening, feature = "", sections, sources = [], note, signed, index = true, side = "", aside, more, band, chapters, first, ...entry }) {
  const { crumbs, h1, updated, published } = entry;
  signed ??= entry.op && "end";
  const heading = `<h1>${phrases(h1)}</h1>\n<p class="lead">${lead}</p>${signed === "top" ? "\n" + byline(updated, "Sources checked") : ""}${actions ? "\n" + buttons(actions) : ""}`;
  const top = opening || (form ? `<div class="with-form sea"><header class="page-head">${crumbsNav(crumbs)}\n${heading}</header>\n${form}</div>`
    : `<div class="sea">${crumbsNav(crumbs)}\n<header class="page-head">${heading}</header></div>`);
  const checked = `${signed === "end" ? "" : `<p class="checked">Checked ${day(updated)}.${published && published !== updated ? ` <span>First published ${day(published)}.</span>` : ""}</p>\n`}<ol>${sources.map(k => `<li id="src-${k}"><a href="${SOURCES[k][1]}">${SOURCES[k][0].replace(" (PDF)", "&nbsp;(PDF)")}</a></li>`).join("\n")}</ol>
<p>${note}</p>${signed === "end" ? "\n" + byline(updated, "Sources checked") : ""}`;
  if (chapters) {
    const toc = [...(first ? [first] : []), ...sections.filter(s => s.id).map(s => [s.id, s.toc || s.h2])];
    const html = `${top}
<div class="chapters land">${index ? partsBar(toc, aside) : ""}
${feature}
${sections.map(s => s.full || chapter(s)).join("\n")}
${sources.length ? `<section class="chapter sources" id="sources"><h2 class="heading">Sources</h2>\n<div class="copy">${checked}</div></section>` : ""}
${more ? `<section class="chapter" aria-labelledby="more-h"><h2 class="heading" id="more-h">More guides</h2><div class="copy">${pages.ledger(more)}</div></section>` : ""}</div>
${closing(band)}${index ? "\n" + CHAPTERS_SCRIPT : ""}`;
    return { ...entry, html };
  }
  const cited = sources.length && `<section class="sources" id="sources">\n<h2>Sources</h2>\n${checked}\n</section>`;
  // The text in one piece, or in several with a full-width part between two of them.
  const runs = [[]];
  for (const s of sections) s.full ? runs.push(s.full, []) : runs.at(-1).push(`<section id="${s.id}">
<h2>${phrases(s.h2)}</h2>
${s.answer ? `<p class="answer">${s.answer}</p>\n` : ""}${s.body || ""}
</section>`);
  if (cited) runs.at(-1).push(cited);
  const beside = !index ? side : contents(sections.map(s => [s.id, s.toc || s.h2]));
  const html = `${top}
${feature}
${runs.map((run, i) => typeof run === "string" ? run : grid((i ? "" : beside) + (i < runs.length - 1 ? "" : contactBox(aside)), run.join("\n"))).join("\n")}
${more ? `<section class="cta-band land" aria-labelledby="more-h"><h2 class="title" id="more-h">More guides</h2>${pages.ledger(more)}</section>\n` : ""}${closing(band)}`;
  return { ...entry, html };
}
// The end of a page, on the sea, with the footer right under it: what we say, a few words and one thing to do. The phone is a step
// away, in the footer. who: whom you will talk to, from the team, at the size of a person. big: something larger under the words.
// id: the address of this part, where the page has one for it.
export const closing = ({ id, h2, text, links, who = [], big = "" }) => `<section class="closing sea${who.length ? " with-who" : ""}"${id ? ` id="${id}"` : ""} aria-labelledby="next-h"><h2 class="voice" id="next-h">${phrases(h2)}</h2>
${big}<div class="closing-say"><p class="lead">${text}</p>${buttons(links)}</div>${!who.length ? "" : `
<div class="who">${who.map(name => team.find(t => t.name === name)).map(t => `<div class="face">${pages.portrait(t, false, "")}<p><b>${t.name}</b><br>${t.role}</p></div>`).join("")}</div>`}</section>`;
