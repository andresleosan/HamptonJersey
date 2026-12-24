// /sell opens with the owner's home. Without this script choosing a parish still lights it and the button leads to the form. Here its
// name is written as large as it fits, and both answers go with whoever presses a link to the valuation: in this tab
// (sessionStorage "hampton-home": {parish, name}), never in an address, and the form takes them from there. Nothing is sent.
const box = document.querySelector(".your-home"), field = box.querySelector("#home-name"), place = box.querySelector("#home-parish");
const again = document.querySelector(".and-yours span"), still = again?.textContent;
const pen = document.createElement("canvas").getContext("2d");
// How large some words can be, in the letter they are painted with, as fitLine in pages.js works it out for the words of the server: --w,
// the width of their ink in em with a letter-spacing of -.035, and --lsb, the white before the first.
const fit = (el, text) => {
  pen.font = `430 100px ${getComputedStyle(field).fontFamily}`;
  const ink = pen.measureText(text), lsb = -ink.actualBoundingBoxLeft / 100;
  el.style.setProperty("--w", (ink.actualBoundingBoxRight / 100 - lsb - (text.length - 1) * .035).toFixed(2)); el.style.setProperty("--lsb", lsb.toFixed(3));
};
const answers = () => ({ parish: box.querySelector("[type=radio]:checked")?.value ?? "", name: field.value.trim() });
const write = () => {
  const { parish, name } = answers();
  place.textContent = parish ? `${parish.replace(" ", "\u00a0")}, Jersey` : "Jersey";
  fit(field, field.value || field.placeholder);
  if (again) fit(again, again.textContent = name ? `And ${name}?` : still);
};
box.addEventListener("input", write);
// On the island itself, not only on the names.
const island = box.querySelector(".island"), named = e => { const parish = [...e.target.classList].find(c => c.startsWith("p-")); return parish && box.querySelector(`[data-p="${parish.slice(2)}"]`); };
island.addEventListener("click", e => { const choice = named(e); if (choice) { choice.checked = true; write(); } });
for (const [type, on] of [["pointerover", true], ["pointerout", false]]) island.addEventListener(type, e => named(e)?.parentElement.classList.toggle("over", on));
document.addEventListener("click", e => {
  if (!e.target.closest('a[href^="/valuations"]')) return;
  const home = answers();
  try { home.parish || home.name ? sessionStorage.setItem("hampton-home", JSON.stringify(home)) : sessionStorage.removeItem("hampton-home"); } catch { /* storage off: the form starts empty */ }
});
// Going back, the browser puts both answers back without saying so.
document.fonts.ready.then(write); addEventListener("pageshow", write);
