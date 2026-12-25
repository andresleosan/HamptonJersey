// REG-15: «Email me new homes». Only an email and criteria; nothing is written to browser storage or URLs. The page
// says it is not available while the switch or the form's settings are off (the website then shows no link to it).
const CALL = '<a class="num" href="tel:+441534727582">01534 727582</a>';
// wrap: the block that the page /alerts (server/content/forms.js) keeps for the form.
export async function renderAlerts(wrap, { esc, tsKey, tsReady }) {
  // Without its anti-spam check nothing can be sent: it is said before anybody writes a word.
  if (!tsKey) { wrap.closest("article")?.querySelectorAll(".lead, .copy").forEach(e => e.remove());
    wrap.innerHTML = `<p class="notice" role="status">We can’t take your details online right now. Please call us on ${CALL}, or try again later.</p>`; return; }
  const ask = () => fetch("/api/saved-searches/availability", { cache: "no-store", signal: AbortSignal.timeout(20000) }).then(r => { if (r.status === 404) return {}; if (!r.ok) throw Error(); return r.json(); }); // 404: switched off
  let a = await ask(); // without an answer, form-page.js says so and offers another try
  if (!a.available) { wrap.closest("article")?.querySelectorAll(".lead, .copy").forEach(e => e.remove()); // they promise what is not there yet
    wrap.innerHTML = '<p class="notice" role="status">We are not sending these emails at the moment. Please <a href="/register">register your search</a> instead, or call us on ' + CALL + ".</p>"; return; }
  const boxes = (name, list) => `<div class="opts tiles">${list.map(([v, l]) => `<label><input type="checkbox" name="${name}" value="${esc(v)}"><span>${esc(l).replace(/^St /, "St&nbsp;")}</span></label>`).join("")}</div>`;
  const o = a.options, WORD = { rent: "To rent", buy: "To buy" }; // the panel says "To Let" and "To Buy"
  const PRICE = { rent: "Maximum rent per month", buy: "Maximum price" };
  wrap.innerHTML = `<form class="form alerts-form" method="post" novalidate>
  <fieldset class="field"><legend>What are you looking for?</legend><div class="opts pair">${o.operation.map(([v, l]) =>
    `<label><input type="radio" name="operation" value="${esc(v)}" required><span>${esc(WORD[v] || l)}</span></label>`).join("")}</div></fieldset>
  <div class="row-2"><div class="field"><label for="s-budget"><span data-price>${PRICE.buy}</span> <i>(optional)</i></label><div class="money"><input id="s-budget" name="budget_max" inputmode="numeric" autocomplete="off"></div></div>
  <div class="field"><label for="s-beds">Minimum bedrooms <i>(optional)</i></label><select id="s-beds" name="bedrooms_min"><option value="">Any</option>
    ${[1, 2, 3, 4, 5].map(n => `<option value="${n}">${n}+</option>`).join("")}</select></div></div>
  <fieldset class="field"><legend>Parishes <i>(optional)</i></legend><p class="hint">Choose as many as you like, or none for anywhere in Jersey.</p>${boxes("parishes", o.parishes.map(p => [p, p]))}</fieldset>
  <fieldset class="field"><legend>Type of home <i>(optional)</i></legend><p class="hint">Choose as many as you like.</p>${boxes("property_types", o.property_types)}</fieldset>
  <div class="field"><label for="s-email">Email</label><input id="s-email" name="email" type="email" autocomplete="email" maxlength="254" required></div>
  <div class="consent"><label class="check"><input type="checkbox" name="consent" required><span>Email me homes that match this search. I can stop at any time from any alert.</span></label></div>
  <div class="ts"></div>
  <div class="send"><p class="hint">Read our <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> (opens in a new tab).</p>
  <p class="form-status" role="alert"></p><button class="btn" type="submit">Email me new homes</button></div></form>`;
  const form = wrap.querySelector("form"), status = form.querySelector(".form-status"), button = form.querySelector("button");
  const errors = formErrors(form), check = antiSpam(form.querySelector(".ts"), { tsKey, tsReady }, html => { status.innerHTML = html; });
  form.addEventListener("change", e => { if (e.target.name === "operation") form.querySelector("[data-price]").textContent = PRICE[e.target.value] ?? PRICE.buy; });
  // From a page of homes to rent, or for sale, that is answered (pages.js, savedSearchLink).
  form.querySelector({ __proto__: null, "#rent": "[name=operation][value=rent]", "#sale": "[name=operation][value=buy]" }[location.hash] ?? "nothing")?.click();
  const amount = text => text.replace(/[£,\s]/g, "");
  form.elements.budget_max.addEventListener("change", e => { const n = amount(e.target.value); if (/^[1-9]\d*$/.test(n)) e.target.value = Number(n).toLocaleString("en-GB"); });
  // The form waits behind the thanks, for whoever sees that the address was wrong.
  const sent = email => {
    const kept = [...wrap.childNodes];
    thanks(wrap, { title: "Check your email", lead: `We sent a link to <b>${esc(email)}</b>. Open it within 7 days to start your alerts.`,
      next: '<a class="btn ghost" href="/properties">See our properties</a>' });
    wrap.querySelector(".btns").insertAdjacentHTML("beforebegin", '<p>Not there? Look in your spam folder, or <button class="linkbtn" type="button">use another address</button>.</p>');
    wrap.querySelector(".linkbtn").addEventListener("click", () => { wrap.replaceChildren(...kept); form.elements.email.focus(); });
  };
  form.addEventListener("submit", async e => {
    e.preventDefault(); if (button.disabled) return;
    const d = new FormData(form), price = amount(d.get("budget_max"));
    status.textContent = "";
    if (errors.show({ ...(!d.get("operation") && { operation: "Choose To rent or To buy" }), ...(price && !/^[1-9]\d*$/.test(price) && { budget_max: "Enter an amount in pounds, like 1,500" }),
      ...(emailSlip(d.get("email")) && { email: emailSlip(d.get("email")) }),
      ...(!d.has("consent") && { consent: "Tick the box to receive property alerts by email" }) })) return;
    const token = check.token();
    if (!token) return;
    const done = sending(button), sorry = (text, then = "try again") => { status.textContent = text; status.insertAdjacentHTML("beforeend", ` Your answers are still here: ${then}, or call ${CALL}.`); };
    try {
      const r = await postForm("/api/saved-searches", { email: d.get("email"), operation: d.get("operation"), budget_max: price ? Number(price) : null,
          bedrooms_min: d.get("bedrooms_min") ? Number(d.get("bedrooms_min")) : null, parishes: d.getAll("parishes"), property_types: d.getAll("property_types"),
          consent: true, privacy_version: a.privacy_version, turnstile: token });
      const out = await r.json().catch(() => ({}));
      done(); check.reset();
      if (r.ok) { sent(d.get("email").trim()); return; }
      if (r.status === 409) { // the privacy notice changed: the next try carries the new one
        a = await ask().catch(() => a);
        status.innerHTML = 'Our <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> has just changed. Please read it and send your answers again: they are still here.';
        return;
      }
      if (!errors.show(out.fields ?? {})) sorry((out.fields && Object.values(out.fields).join(" ")) || (r.status < 500 && out.error) || "We could not send it.");
    } catch { done(); check.reset(); sorry("We could not confirm that your search arrived. If our email reaches you, it did.", "if it does not come, try again"); }
  });
}
