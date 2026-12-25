// The stamp duty calculator that opens /guides/buying-property-in-jersey. The server draws it with an example, or with the price in
// the address (?price=, from a listing), and this script works out the rest in the page: nothing is sent or kept. The bands are
// those of pages.js, which these pages do not carry: it comes, with the lib.js it needs, at the first press or key.
const pounds = n => `£${Math.round(n).toLocaleString("en-GB")}`;
const KINDS = { main: ["I will live in it", p => `on a ${p} home you will live in`], first: ["I have never owned a home, and will live in it", p => `on a first home of ${p}`],
  other: ["It will not be my main home", p => `on a ${p} home that will not be your main one`] };
const EXAMPLE = 500000, NO_PRICE = "Type the price of the home.";
const digits = text => text.replace(/\.\d{0,2}$/, "").replace(/\D/g, ""); // 500000.00 is not fifty million
// The price in an address, or 0 if it is not one that fits in the field.
export const dutyPrice = text => { const n = digits(String(text ?? "").slice(0, 20)); return n.length <= 9 ? Number(n) : 0; };

// What the calculator answers. pages: site/pages.js, on the server and in the browser.
const answer = ({ dutyBands, dutyRelief, homeDuty }, { price, kind }) => {
  if (!price) return `<p class="heading">${NO_PRICE}</p>`;
  const relief = dutyRelief(price, kind), sum = pounds(homeDuty(price, kind)), row = (part, rate, duty) => `<li><span>${part}</span> <span>${rate}</span> <b>${duty}</b></li>`;
  return `<p class="duty-sum num"><b style="--n:${sum.length}">${sum}</b> <span class="lead">${KINDS[kind][1](pounds(price))}</span></p>
<ul class="duty-bands num">${dutyBands(price, kind).map(b => row(b.from ? `${pounds(b.from)} to ${pounds(b.to)}` : `Up to ${pounds(b.to)}`, `at ${b.rate.toFixed(1)}%`, pounds(b.duty))).join("")}${
  relief ? row("First-time buyer relief", "", `−${pounds(relief)}`) : ""}</ul>${kind !== "first" ? "" :
  `<p class="hint">${price >= 700000 ? "First-time buyers pay the main home rate from £700,000 up." : 'Only if neither you nor your spouse or civil partner has ever owned a home: see <a href="#first-time">who can claim</a>.'}</p>`}`;
};
export const dutyCalculator = (pages, price = EXAMPLE) => `<div class="duty" id="calculator"><h2 class="title">Stamp duty calculator</h2>
<div class="duty-ask"><label class="duty-price"><span>Price of the home</span><input id="duty-price" type="text" inputmode="numeric" maxlength="11" autocomplete="off" value="${price.toLocaleString("en-GB")}"></label>
<fieldset class="pick"><legend class="sr">Who is buying</legend>${Object.entries(KINDS).map(([k, [text]]) =>
  `<label><input type="radio" name="duty-kind" value="${k}"${k === "main" ? " checked" : ""}><span>${text}</span></label>`).join("")}</fieldset></div>
<div class="duty-answer">${answer(pages, { price, kind: "main" })}</div><p class="sr" role="status"></p>
<p class="hint">An estimate at 2026 rates, which your lawyer will confirm. It leaves out fixed charges and any duty on a mortgage. Nothing you type leaves this page.</p>
<script type="module" data-shell src="/duty.js"></script></div>`;

if (typeof document !== "undefined") {
  const box = document.querySelector(".duty"), field = box.querySelector("#duty-price"), out = box.querySelector(".duty-answer"), say = box.querySelector("[role=status]");
  const script = src => new Promise((ok, no) => document.head.append(Object.assign(document.createElement("script"), { src, async: false, onload: ok, onerror: no })));
  const asked = () => ({ price: Number(digits(field.value)), kind: box.querySelector("input:checked").value });
  let ready, wait, shown = JSON.stringify({ price: Number(digits(field.defaultValue)), kind: "main" });
  const load = () => ready ??= Promise.all(["/lib.js", "/pages.js"].map(script));
  const write = async () => {
    try { await load(); } catch { out.innerHTML = '<p class="notice">The calculator could not load. The bands and examples are below.</p>'; return; }
    const now = asked();
    if (JSON.stringify(now) === shown) return;
    shown = JSON.stringify(now);
    out.style.minHeight = now.price ? "" : `${out.offsetHeight}px`; // emptied to type another price, nothing below moves
    out.innerHTML = answer(globalThis, now);
    // Said once, when the typing stops, from a place that is never replaced.
    clearTimeout(wait);
    wait = setTimeout(() => { say.textContent = now.price ? `${pounds(globalThis.homeDuty(now.price, now.kind))} ${KINDS[now.kind][1](pounds(now.price))}` : NO_PRICE; }, 700);
  };
  // 1250000 → 1,250,000 as it is typed, unless someone is correcting a figure in the middle.
  const commas = () => { const n = digits(field.value); field.value = n && Number(n).toLocaleString("en-GB"); };
  box.addEventListener("focusin", () => load().catch(() => {}), { once: true });
  field.addEventListener("input", () => { if (field.selectionStart === field.value.length && !field.value.includes(".")) commas(); write(); });
  field.addEventListener("change", commas);
  box.addEventListener("change", write);
  // Going back, the browser puts both answers back without saying so.
  if (JSON.stringify(asked()) !== shown) write();
}
