// /valuations, for whoever comes from /sell: over the form, the home they named there, as large as it fits, and its parish lit. It runs
// before the form is drawn, so nothing moves. What /sell left in this tab (sessionStorage "hampton-home") is deleted as it is read:
// from here on it lives in this page alone, and site/owner.js takes the address from data-home.
(() => {
  const band = document.currentScript.previousElementSibling;
  let home = {};
  try { const left = sessionStorage.getItem("hampton-home"); sessionStorage.removeItem("hampton-home"); home = JSON.parse(left) ?? {}; } catch { /* storage off, or not ours: the form starts empty */ }
  const [name, parish] = [home.name, home.parish].map(v => typeof v === "string" ? v.trim().slice(0, 60) : "");
  if (!name && !parish) return;
  const line = band.querySelector("b"), where = parish.replace(" ", "\u00a0");
  band.dataset.home = [name, parish].filter(Boolean).join(", ");
  line.textContent = name || where;
  band.querySelector(".voice").textContent = name ? `Your home in ${where || "Jersey"}` : "Your home in";
  band.getElementsByClassName(`p-${parish.toLowerCase().replace(/ /g, "-")}`)[0]?.classList.add("on");
  band.hidden = false;
  // As fit() in site/cover.js: the width of its ink and the white before it, in em.
  const pen = document.createElement("canvas").getContext("2d"), fit = () => {
    if (!pen) return;
    pen.font = `430 100px ${getComputedStyle(line).fontFamily}`;
    const text = line.textContent, ink = pen.measureText(text), lsb = -ink.actualBoundingBoxLeft / 100;
    line.style.setProperty("--w", (ink.actualBoundingBoxRight / 100 - lsb - (text.length - 1) * .035).toFixed(2)); line.style.setProperty("--lsb", lsb.toFixed(3));
  };
  fit(); document.fonts?.ready.then(fit);
})();
