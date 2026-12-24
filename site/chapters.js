// The bar of a page in chapters (server/content/layout.js): it says which part is being read. Where the names do not fit on one line
// they are a list that opens. Without this script the bar leads to every part all the same.
const bar = document.querySelector(".parts"), page = bar.parentElement, list = bar.querySelector("details"), says = bar.querySelector(".reading"), title = says.textContent;
const links = new Map([...list.querySelectorAll("a")].map(a => [a.hash.slice(1), a]));
// The parts of the list and, after them, the sources and the other guides.
const parts = [...page.querySelectorAll("section")].filter(s => links.has(s.id) || s.parentElement === page && s.querySelector(":scope > h2"));
let stuck = false;
const read = () => {
  // The last one that has reached a quarter of the way down the screen; before the bar holds on to the top, none.
  const at = stuck ? parts.filter(s => s.getBoundingClientRect().top < innerHeight * .25 + 1).at(-1) : null, now = links.get(at?.id);
  for (const a of links.values()) a === now ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current");
  says.textContent = now?.textContent ?? at?.querySelector("h2").textContent ?? title;
};
const reading = new IntersectionObserver(read, { rootMargin: "-25% 0px -74.9% 0px" });
for (const part of parts) reading.observe(part);
new IntersectionObserver(seen => { stuck = seen.at(-1).isIntersecting; bar.classList.toggle("stuck", stuck); read(); }, { rootMargin: "0px 0px -100% 0px" }).observe(page);
// Its button waits while the first of the page, or the one the page ends with, is in sight.
const first = document.querySelector("main .btn"), others = [bar.contains(first) ? null : first, document.querySelector(".closing .btn")].filter(Boolean), inSight = new Set();
const buttons = new IntersectionObserver(seen => {
  for (const { target, isIntersecting } of seen) isIntersecting ? inSight.add(target) : inSight.delete(target);
  bar.classList.toggle("quiet", inSight.size > 0);
});
for (const btn of others) buttons.observe(btn);
// The list closes when a part is chosen, on a press outside it and with Escape. Opened low on the screen, it goes up to be seen.
addEventListener("click", e => { if (list.open && (e.target.closest(".parts a") || !list.contains(e.target))) list.open = false; });
addEventListener("keydown", e => { if (e.key === "Escape" && list.open) { list.open = false; list.querySelector("summary").focus(); } });
list.addEventListener("toggle", () => { if (list.open && list.querySelector("ul").getBoundingClientRect().bottom > innerHeight) page.scrollIntoView(); });
