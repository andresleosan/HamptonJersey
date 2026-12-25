// The catalogue in the browser. A plain script: the app (index.html) uses its two functions on /properties; a category's own
// page, which carries no app, runs the end of it.
// The island beside the list, and the one in the bar of a phone, light the parish being read; the bar also says it. Without this,
// every parish with a home stays lit.
let reading;
function lightIsland() {
  reading?.disconnect();
  const maps = document.querySelectorAll(".guide, .strip"), says = document.querySelector(".strip .reading"), groups = [...document.querySelectorAll("#grid [data-parish]")];
  // The line where a parish is being read: a third down or, in the small cards of a phone with many homes, where two would fit, higher.
  const line = innerWidth < 900 && document.querySelector("#grid.many") ? .18 : .35;
  reading = new IntersectionObserver(() => {
    // The last one that has reached it; before any has, the first. A jump over several of them lands right too.
    const at = groups.filter(group => group.getBoundingClientRect().top < innerHeight * line).at(-1) || groups[0];
    for (const map of maps) {
      map.querySelectorAll(".on").forEach(p => p.classList.toggle("now", p.classList.contains(`p-${at.dataset.parish}`)));
      map.classList.toggle("elsewhere", !map.querySelector(".now")); // homes with no parish, or abroad: none is lit
    }
    if (says) says.textContent = at.querySelector("h2").textContent;
  }, {rootMargin: `-${Math.round((line - .05) * 100)}% 0px -${Math.round((1 - line) * 100)}%`});
  for (const el of [document.querySelector("#catalog > .side"), ...groups]) reading.observe(el); // the filters: back at the top at one jump
}
// The bar's list closes when a parish is chosen, on a press outside it and with Escape.
addEventListener("click", e => {
  const strip = document.querySelector(".strip[open]"), to = strip && document.getElementById(e.target.closest(".strip a")?.hash.slice(1));
  if (!strip || !to && strip.contains(e.target)) return;
  strip.open = false;
  if (!to) return;
  e.preventDefault(); to.scrollIntoView(); to.tabIndex = -1; to.focus({preventScroll: true});
});
addEventListener("keydown", e => { const strip = e.key === "Escape" && document.querySelector(".strip[open]"); if (strip) { strip.open = false; strip.querySelector("summary").focus(); } });
// next: the catalogue as pages.js draws it for the new choice. The homes that stay keep their place in memory, photo and all;
// the filters stay too, with the visitor's focus. From far down the list, back to its start.
function redrawCatalog(next) {
  const $ = s => document.querySelector(s), to = s => next.querySelector(s), below = $("#grid").getBoundingClientRect().top < 0;
  $("#app").dataset.ready = ""; // on a category's own page too: no photo waits any more (catalog.css)
  const had = new Map([...document.querySelectorAll("#grid .card")].map(a => [a.getAttribute("href"), a]));
  for (const a of next.querySelectorAll("#grid .card")) {
    const kept = had.get(a.getAttribute("href")); if (!kept) continue;
    const img = kept.querySelector("img"); if (img.srcset) img.sizes = a.querySelector("img").sizes;
    a.replaceWith(kept);
  }
  $("#grid").replaceWith(to("#grid"));
  $(".guide").replaceWith(to(".guide"));
  $(".ask-us .btns").replaceWith(to(".ask-us .btns")); // they carry the kind to the register
  $("#count").textContent = to("#count").textContent; $("#count").className = to("#count").className;
  if ($("#show-all")) $("#show-all").hidden = to("#show-all").hidden;
  document.querySelectorAll(".op-buttons a").forEach(a => {
    const now = to(`.op-buttons [data-op="${a.dataset.op}"]`), current = now.getAttribute("aria-current");
    a.lastElementChild.textContent = now.lastElementChild.textContent;
    current ? a.setAttribute("aria-current", current) : a.removeAttribute("aria-current");
  });
  if ($("#c-max")) {
    // Not while the visitor is in them: the control would go from under the finger.
    const narrow = $(".narrow"); narrow.hidden = to(".narrow").hidden && !narrow.contains(document.activeElement);
    $("#c-beds").innerHTML = to("#c-beds").innerHTML;
    $("#c-beds").closest("label").hidden = to("#c-beds").closest("label").hidden;
    $("#c-max").innerHTML = to("#c-max").innerHTML;
    $("#c-max").closest("label").hidden = to("#c-max").closest("label").hidden;
  }
  if (below) $("#catalog").scrollIntoView();
  lightIsland();
}

if (/^\/properties\/./.test(location.pathname) && document.querySelector("#catalog")) { // without the database the page is a notice
  lightIsland();
  const own = location.pathname, op = document.querySelector(".op-buttons [aria-current]").dataset.op;
  const beds = document.querySelector("#c-beds"), max = document.querySelector("#c-max");
  let last;
  // The server draws the choice at the catalogue's address, which stays in the bar: a home opened from here comes back to it.
  document.querySelector(".narrow")?.addEventListener("change", async () => {
    const mine = last = {}, to = +beds.value || +max.value ? `/properties?op=${op}&beds=${beds.value}&max=${max.value}` : own;
    try {
      const answer = await fetch(to); if (!answer.ok) throw new Error(answer.status);
      const next = new DOMParser().parseFromString(await answer.text(), "text/html");
      if (mine !== last) return;
      redrawCatalog(next); history.replaceState(null, "", to);
    } catch { location.assign(to); }
  });
}
