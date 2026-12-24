// The catalogue in the browser. A plain script: the app (index.html) uses its two functions on /properties; a category's own
// page, which carries no app, runs the end of it.
// The island beside the list lights the parish being read. Without this, every parish with a home stays lit.
let reading;
function lightIsland() {
  reading?.disconnect();
  const guide = document.querySelector(".guide"), lit = guide.querySelectorAll(".on");
  reading = new IntersectionObserver(seen => { for (const {isIntersecting, target} of seen) if (isIntersecting) {
    lit.forEach(p => p.classList.toggle("now", p.classList.contains(`p-${target.dataset.parish}`)));
    guide.classList.toggle("elsewhere", !guide.querySelector(".now")); // homes with no parish, or abroad: none is lit
  } }, {rootMargin: "-30% 0px -65%"});
  document.querySelectorAll("#grid [data-parish]").forEach(group => reading.observe(group));
}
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
  $("#count").textContent = to("#count").textContent;
  if ($("#show-all")) $("#show-all").hidden = to("#show-all").hidden;
  document.querySelectorAll(".op-buttons a").forEach(a => {
    const now = to(`.op-buttons [data-op="${a.dataset.op}"]`), current = now.getAttribute("aria-current");
    a.lastElementChild.textContent = now.lastElementChild.textContent;
    current ? a.setAttribute("aria-current", current) : a.removeAttribute("aria-current");
  });
  if ($("#c-max")) {
    $("#c-beds").value = to("#c-beds").value;
    $("#c-max").innerHTML = to("#c-max").innerHTML;
    $("#c-max").closest("label").hidden = to("#c-max").closest("label").hidden;
  }
  if (below) $("#catalog").scrollIntoView();
  lightIsland();
}

if (/^\/properties\/./.test(location.pathname)) {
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
