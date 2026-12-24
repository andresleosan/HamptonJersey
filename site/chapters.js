// The bar of a page in chapters (server/content/layout.js): it marks the part being read and keeps its name in sight. Without this
// script the bar leads to every part all the same.
const bar = document.querySelector(".parts"), list = bar.querySelector("ul"), still = matchMedia("(prefers-reduced-motion: reduce)");
const links = new Map([...list.querySelectorAll("a")].map(a => [document.getElementById(a.hash.slice(1)), a]));
// The part that crosses a line a quarter of the way down the screen.
const reading = new IntersectionObserver(seen => {
  for (const { target, isIntersecting } of seen) {
    const a = links.get(target);
    if (!isIntersecting) { a.removeAttribute("aria-current"); continue; }
    a.setAttribute("aria-current", "true");
    list.scrollTo({ left: a.offsetLeft - (list.clientWidth - a.offsetWidth) / 2, behavior: still.matches ? "instant" : "smooth" });
  }
}, { rootMargin: "-25% 0px -74.9% 0px" });
for (const part of links.keys()) reading.observe(part);
// With the title in sight again, the list starts from its first name.
new IntersectionObserver(seen => { if (seen.at(-1).isIntersecting) list.scrollTo({ left: 0, behavior: "instant" }); }).observe(document.querySelector("h1"));
// Back at the top, the list starts again; and its button waits while the one the page opens with is in sight.
const first = document.querySelector("main .btn");
if (first && !bar.contains(first)) new IntersectionObserver(seen => {
  const there = seen.at(-1).isIntersecting;
  bar.classList.toggle("quiet", there); if (there) list.scrollTo({ left: 0, behavior: "instant" });
}).observe(first);
