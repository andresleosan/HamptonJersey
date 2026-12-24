// The forms on their own pages (/valuations, /register, /alerts). The server draws those pages without the website's app,
// so this module brings what a form needs of it: the anti-spam key and its script, loaded only when a form asks for it.
let tsLoad;
const tsReady = { then: (...f) => (tsLoad ??= new Promise(ok => {
  window.onTurnstile = ok;
  document.head.append(Object.assign(document.createElement("script"), { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstile" }));
})).then(...f) };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const FORMS = {
  owner: () => import("./owner.js").then(m => m.mountOwner),
  apply: () => import("./apply.js").then(m => m.renderApply),
  alerts: () => import("./alerts.js").then(m => m.renderAlerts),
};
const box = document.querySelector("[data-form]");
const load = async () => {
  const [mount, c] = await Promise.all([FORMS[box.dataset.form](), fetch("/api/config").then(r => r.ok ? r.json() : null).catch(() => null)]);
  await mount(box, { esc, tsKey: typeof c?.turnstileSiteKey === "string" ? c.turnstileSiteKey : null, tsReady });
};
const failed = () => box.insertAdjacentHTML("afterbegin", '<p role="alert">We couldn\'t load the form. Please reload the page, or call us on 01534 727582.</p>');
// The page is read from the top, and the form may be further down: it wakes up as the visitor gets near it.
new IntersectionObserver((seen, near) => { if (seen.some(e => e.isIntersecting)) { near.disconnect(); load().catch(failed); } }, { rootMargin: "600px" }).observe(box);
