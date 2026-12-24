// REG-15: «Save this search». Only an email and criteria; nothing is written to browser storage or URLs. The page
// says it is not available while the switch or the form's settings are off (the website then shows no link to it).
const CALL = '<a class="num" href="tel:+441534727582">01534 727582</a>';
// wrap: the block that the page /alerts (server/content/forms.js) keeps for the form.
export async function renderAlerts(wrap, { esc, tsKey, tsReady }) {
  let a;
  try { const r = await fetch("/api/saved-searches/availability", { cache: "no-store" }); if (!r.ok) throw Error(); a = await r.json(); }
  catch { a = { available: false }; }
  if (!a.available) { wrap.closest("article")?.querySelectorAll(".lead, .copy").forEach(e => e.remove()); // they promise what is not there yet
    wrap.innerHTML = '<p class="notice" role="status">Property alerts are not available yet. Please <a href="/register">register your search</a> instead.</p>'; return; }
  const boxes = (name, list) => `<div class="opts tiles">${list.map(([v, l]) => `<label><input type="checkbox" name="${name}" value="${esc(v)}"><span>${esc(l)}</span></label>`).join("")}</div>`;
  const o = a.options, WORD = { rent: "To rent", buy: "To buy" }; // the panel says "To Let" and "To Buy"
  wrap.innerHTML = `<form class="form alerts-form" novalidate>
  <fieldset class="field"><legend>What are you looking for?</legend><div class="opts pair">${o.operation.map(([v, l]) =>
    `<label><input type="radio" name="operation" value="${esc(v)}" required><span>${esc(WORD[v] || l)}</span></label>`).join("")}</div></fieldset>
  <div class="row-2"><div class="field"><label for="s-budget">Maximum price <i>(optional)</i></label><div class="money"><input id="s-budget" name="budget_max" inputmode="numeric" autocomplete="off" aria-describedby="h-budget_max"></div>
    <small class="hint" id="h-budget_max">If you want to rent, the price a month.</small></div>
  <div class="field"><label for="s-beds">Minimum bedrooms <i>(optional)</i></label><select id="s-beds" name="bedrooms_min"><option value="">Any</option>
    ${[1, 2, 3, 4, 5].map(n => `<option value="${n}">${n}+</option>`).join("")}</select></div></div>
  <fieldset class="field"><legend>Parishes <i>(optional)</i></legend>${boxes("parishes", o.parishes.map(p => [p, p]))}<small class="hint">Leave them all blank for anywhere in Jersey.</small></fieldset>
  <fieldset class="field"><legend>Type of home <i>(optional)</i></legend>${boxes("property_types", o.property_types)}</fieldset>
  <div class="field"><label for="s-email">Email</label><input id="s-email" name="email" type="email" autocomplete="email" maxlength="254" required></div>
  <div class="consent"><label class="check"><input type="checkbox" name="consent" required><span>Email me homes that match this search. I can stop at any time from any alert.</span></label></div>
  <div class="ts"></div>
  <div class="send"><p class="hint">Read our <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> (opens in a new tab).</p>
  <p class="form-status" role="alert"></p><button class="btn" type="submit">Save this search</button></div></form>`;
  const form = wrap.querySelector("form"), status = form.querySelector(".form-status"), button = form.querySelector("button");
  const errors = formErrors(form), check = antiSpam(form.querySelector(".ts"), { tsKey, tsReady }, html => { status.innerHTML = html; });
  button.disabled = !tsKey;
  const amount = text => text.replace(/[£,\s]/g, "");
  form.elements.budget_max.addEventListener("change", e => { const n = amount(e.target.value); if (/^[1-9]\d*$/.test(n)) e.target.value = Number(n).toLocaleString("en-GB"); });
  form.addEventListener("submit", async e => {
    e.preventDefault(); if (button.disabled) return;
    const d = new FormData(form), price = amount(d.get("budget_max"));
    status.textContent = "";
    if (errors.show({ ...(!d.get("operation") && { operation: "Choose to rent or to buy" }), ...(price && !/^[1-9]\d*$/.test(price) && { budget_max: "Enter an amount in pounds, like 1,500" }),
      ...((!d.get("email") || !form.elements.email.validity.valid) && { email: "Enter a valid email address" }),
      ...(!d.has("consent") && { consent: "Tick the box to receive property alerts by email" }) })) return;
    const token = check.token();
    if (!token) return;
    const done = sending(button, "Saving…"), sorry = text => { status.textContent = text; status.insertAdjacentHTML("beforeend", ` Your answers are still here. You can also call ${CALL}.`); };
    try {
      const r = await fetch("/api/saved-searches", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ email: d.get("email"), operation: d.get("operation"), budget_max: price ? Number(price) : null,
          bedrooms_min: d.get("bedrooms_min") ? Number(d.get("bedrooms_min")) : null, parishes: d.getAll("parishes"), property_types: d.getAll("property_types"),
          consent: true, privacy_version: a.privacy_version, turnstile: token }) });
      const out = await r.json().catch(() => ({}));
      if (r.ok) { thanks(wrap, { title: "Check your email", lead: "We sent you a link. Open it within 7 days to start your alerts.", next: '<a class="btn ghost" href="/properties">See our properties</a>' }); return; }
      done(); check.reset();
      if (!errors.show(out.fields ?? {})) sorry((out.fields && Object.values(out.fields).join(" ")) || out.error || "Could not save your search. Please try again.");
    } catch { done(); check.reset(); sorry("We couldn’t reach our server. Please try again."); }
  });
}
