// The forms outside the website's app (/valuations, /register, /alerts and the viewing form of /contact). The server draws those pages
// without the app, so this module brings what a form needs of it: the anti-spam key and its script, loaded only when a form asks for it.
import "./fields.js";
let tsLoad;
const tsReady = { then: (...f) => (tsLoad ??= new Promise(ok => {
  window.onTurnstile = ok;
  document.head.append(Object.assign(document.createElement("script"), { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstile" }));
})).then(...f) };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const classic = src => new Promise((ok, no) => document.head.append(Object.assign(document.createElement("script"), { src, async: false, onload: ok, onerror: no })));
const data = url => fetch(url).then(r => r.ok ? r.json() : []).catch(() => []);
// The viewing form is the app's, with its classic scripts. Without the listings or the team it still takes a general enquiry.
const booking = async () => {
  const [listings, team] = await Promise.all([data("/api/listings"), data("/data/team.json"), ...["/lib.js", "/pages.js", "/booking.js"].map(classic)]);
  return (box, o) => bookViewing(box, {}, { ...o, PUB: publicProps(listings), TEAM: publicTeam(team) });
};
const FORMS = {
  owner: () => import("./owner.js").then(m => m.mountOwner),
  apply: () => import("./apply.js").then(m => m.renderApply),
  alerts: () => import("./alerts.js").then(m => m.renderAlerts),
  booking,
};
const box = document.querySelector("[data-form]");
const load = async () => {
  const [mount, c] = await Promise.all([FORMS[box.dataset.form](), fetch("/api/config", { signal: AbortSignal.timeout(20000) }).then(r => { if (!r.ok) throw Error(); return r.json(); })]);
  await mount(box, { esc, tsKey: typeof c?.turnstileSiteKey === "string" ? c.turnstileSiteKey : null, tsReady });
};
// Said over the button of a form that is already there, with whatever has been written in it, or where the form would be.
const start = () => load().catch(() => {
  const say = '<p>We couldn’t load the form. Try again, or call us on <a class="num" href="tel:+441534727582">01534 727582</a>.</p><button class="linkbtn" type="button">Try again</button>', status = box.querySelector(".form-status");
  status ? status.innerHTML = say : box.insertAdjacentHTML("afterbegin", `<div class="notice" role="alert">${say}</div>`);
  const note = status ?? box.firstElementChild;
  note.querySelector("button").addEventListener("click", () => { status ? status.textContent = "" : note.remove(); start(); });
});
// The page is read from the top, and the form may be further down: it wakes up as the visitor gets near it.
new IntersectionObserver((seen, near) => { if (seen.some(e => e.isIntersecting)) { near.disconnect(); start(); } }, { rootMargin: "600px" }).observe(box);
