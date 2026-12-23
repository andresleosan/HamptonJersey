// The phone menu: on every page, also those that carry none of the website's other scripts (data-shell in index.html).
{
  const btn = document.querySelector(".menu-btn"), nav = document.querySelector("#main-nav");
  const isOpen = () => nav.classList.contains("open");
  const set = open => { btn.setAttribute("aria-expanded", open); nav.classList.toggle("open", open); };
  btn.addEventListener("click", () => { set(!isOpen()); if (isOpen()) nav.querySelector("a").focus(); });
  addEventListener("keydown", e => { if (e.key === "Escape" && isOpen()) { set(false); btn.focus(); } });
  // A link in the header, a click outside it, Back and a wider window close it.
  addEventListener("click", e => { if (isOpen() && (e.target.closest("a") || !e.target.closest("header.top"))) set(false); });
  addEventListener("popstate", () => set(false));
  matchMedia("(min-width:1241px)").addEventListener("change", () => set(false));
  // The link to this page, or to the section it is in (/guides/…). index.html calls it again when it changes page itself.
  globalThis.markNav = () => { for (const a of nav.querySelectorAll('a:not([href*="#"])')) {
    const path = a.getAttribute("href"), here = location.pathname.replace(/\/$/, "");
    if (here === path || here.startsWith(path + "/")) a.setAttribute("aria-current", here === path ? "page" : "true"); else a.removeAttribute("aria-current");
  } };
  markNav();
}
