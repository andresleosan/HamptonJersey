// The stamp duty calculator of /guides/buying-property-in-jersey. The server draws it with an example and this script works out
// the rest in the page: nothing is sent or kept. The bands are those of pages.js, which these pages do not carry: it comes, with
// the lib.js it needs, at the first press or key.
const pounds = n => `£${Math.round(n).toLocaleString("en-GB")}`;
const KINDS = { main: ["I will live in it", p => `on a ${p} home you will live in`], first: ["It is my first home, to live in", p => `on a first home of ${p}`],
  other: ["It will not be my main home", p => `on a ${p} home that will not be your main one`] };
const START = { price: 500000, kind: "main" };

// What the calculator answers. pages: site/pages.js, on the server and in the browser.
const answer = ({ dutyBands, dutyRelief, homeDuty }, { price, kind }) => {
  const relief = dutyRelief(price, kind), sum = pounds(homeDuty(price, kind)), row = (part, rate, duty) => `<li><span>${part}</span> <span>${rate}</span> <b>${duty}</b></li>`;
  return `<p class="duty-sum num" role="status"><b style="--n:${sum.length}">${sum}</b> <span class="lead">${price ? KINDS[kind][1](pounds(price)) : "Type the price of the home."}</span></p>
<ul class="duty-bands num">${dutyBands(price, kind).map(b => row(b.from ? `${pounds(b.from)} to ${pounds(b.to)}` : `Up to ${pounds(b.to)}`, `at ${b.rate}%`, pounds(b.duty))).join("")}${
  relief ? row("First-time buyer relief", "", `−${pounds(relief)}`) : ""}</ul>${kind !== "first" || !price ? "" :
  `<p class="hint">${price >= 700000 ? "First-time buyers pay the main home rate from £700,000 up." : 'If you qualify: see <a href="#first-time">who can claim</a>.'}</p>`}`;
};
export const dutyCalculator = pages => `<div class="duty sea" id="calculator"><h3 class="voice">Stamp duty calculator</h3>
<div class="duty-ask"><label class="duty-price"><span>Price of the home</span><input id="duty-price" type="text" inputmode="numeric" maxlength="11" autocomplete="off" value="${START.price.toLocaleString("en-GB")}"></label>
<fieldset class="pick"><legend class="sr">Who is buying</legend>${Object.entries(KINDS).map(([k, [text]]) =>
  `<label><input type="radio" name="duty-kind" value="${k}"${k === START.kind ? " checked" : ""}><span>${text}</span></label>`).join("")}</fieldset></div>
<div class="duty-answer">${answer(pages, START)}</div>
<p class="hint">An estimate at 2026 rates, which your lawyer will confirm. It leaves out fixed charges and any duty on a mortgage. Nothing you type leaves this page.</p>
<script type="module" data-shell src="/duty.js"></script></div>`;

if (typeof document !== "undefined") {
  const box = document.querySelector(".duty"), field = box.querySelector("#duty-price"), out = box.querySelector(".duty-answer");
  const script = src => new Promise((ok, no) => document.head.append(Object.assign(document.createElement("script"), { src, async: false, onload: ok, onerror: no })));
  let ready, shown = JSON.stringify(START);
  const load = () => ready ??= Promise.all(["/lib.js", "/pages.js"].map(script));
  const digits = () => field.value.replace(/\.\d{0,2}$/, "").replace(/\D/g, ""); // 500000.00 is not fifty million
  const write = async () => {
    try { await load(); } catch { out.innerHTML = '<p class="notice">The calculator could not load. The bands and examples are below.</p>'; return; }
    const asked = { price: Number(digits()), kind: box.querySelector("input:checked").value };
    if (JSON.stringify(asked) === shown) return;
    shown = JSON.stringify(asked);
    out.innerHTML = answer(globalThis, asked);
  };
  // 1250000 → 1,250,000 as it is typed, unless someone is correcting a figure in the middle.
  const commas = () => { const n = digits(); field.value = n && Number(n).toLocaleString("en-GB"); };
  box.addEventListener("focusin", () => load().catch(() => {}), { once: true });
  field.addEventListener("input", () => { if (field.selectionStart === field.value.length && !field.value.includes(".")) commas(); write(); });
  field.addEventListener("change", commas);
  box.addEventListener("change", write);
  // Going back, the browser puts both answers back without saying so.
  if (digits() !== String(START.price) || box.querySelector("input:checked").value !== START.kind) write();
}
