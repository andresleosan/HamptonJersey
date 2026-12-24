// REG-15: «Save this search». Only an email and criteria; nothing is written to browser storage or URLs. The page
// says it is not available while the switch or the form's settings are off (the website then shows no link to it).
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// wrap: the block that the page /alerts (server/content/forms.js) keeps for the form.
export async function renderAlerts(wrap, { tsKey, tsReady }) {
  let a;
  try { const r = await fetch("/api/saved-searches/availability", { cache: "no-store" }); if (!r.ok) throw Error(); a = await r.json(); }
  catch { a = { available: false }; }
  if (!a.available) { wrap.innerHTML = '<p role="status">Property alerts are not available yet. Please <a href="/register">register your search</a> instead.</p>'; return; }
  const boxes = (name, list) => `<div class="opts tiles">${list.map(([v, l]) => `<label><input type="checkbox" name="${name}" value="${esc(v)}"><span>${esc(l)}</span></label>`).join("")}</div>`;
  const o = a.options;
  wrap.innerHTML = `<form class="alerts-form tour apply" novalidate>
  <label class="field"><span>What are you looking for? (required)</span><select name="operation" required><option value="">Choose one</option>
   ${o.operation.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select></label>
  <label class="field"><span>Maximum price in £ (a month to let), optional</span><input name="budget_max" type="number" inputmode="numeric" min="1" step="1"></label>
  <label class="field"><span>Minimum bedrooms, optional</span><select name="bedrooms_min"><option value="">Any</option>
   ${[1, 2, 3, 4, 5].map(n => `<option value="${n}">${n}+</option>`).join("")}</select></label>
  <fieldset class="field"><legend>Parishes, optional (none means anywhere)</legend>${boxes("parishes", o.parishes.map(p => [p, p]))}</fieldset>
  <fieldset class="field"><legend>Type of home, optional</legend>${boxes("property_types", o.property_types)}</fieldset>
  <label class="field"><span>Email (required)</span><input name="email" type="email" autocomplete="email" maxlength="254" required></label>
  <div class="consent"><label><input type="checkbox" name="consent" required> Email me homes that match this search. I can stop at any time from any alert.</label></div>
  <p>See our <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice (opens in a new tab)</a>.</p>
  <div class="ts"></div><p class="form-status" role="alert"></p><button class="btn" type="submit">Save this search</button></form>`;
  const form = wrap.querySelector("form"), status = form.querySelector("[role=alert]"), button = form.querySelector("button");
  let widget = null, pending = false;
  if (tsKey && tsReady) tsReady.then(() => { if (form.querySelector(".ts")) widget = turnstile.render(form.querySelector(".ts"), { sitekey: tsKey }); });
  // Script blocked (content blocker, network): don't leave the visitor at a check they can't complete.
  setTimeout(() => { if (widget === null && form.isConnected) status.textContent = "Our anti-spam check didn't load. Please try again later, or call us on 01534 727582."; }, 6000);
  form.addEventListener("submit", async e => {
    e.preventDefault(); if (pending) return;
    const d = new FormData(form), num = k => d.get(k) ? Number(d.get(k)) : null;
    if (!d.get("operation")) { status.textContent = "Choose To Let or To Buy."; return; }
    if (!form.elements.email.checkValidity() || !d.get("email")) { status.textContent = "Enter a valid email address."; return; }
    if (!d.has("consent")) { status.textContent = "Tick the box to receive property alerts by email."; return; }
    const token = widget === null ? "" : turnstile.getResponse(widget);
    if (!token) { status.textContent = "Please complete the verification."; return; }
    pending = true; button.disabled = true; status.textContent = "Saving…";
    try {
      const r = await fetch("/api/saved-searches", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ email: d.get("email"), operation: d.get("operation"), budget_max: num("budget_max"),
          bedrooms_min: num("bedrooms_min"), parishes: d.getAll("parishes"), property_types: d.getAll("property_types"),
          consent: true, privacy_version: a.privacy_version, turnstile: token }) });
      const out = await r.json().catch(() => ({}));
      if (r.ok) { wrap.innerHTML = '<h2 tabindex="-1">Check your email</h2><p role="status">We sent you a link. Open it within 7 days to start your alerts.</p>'; wrap.firstElementChild.focus(); return; }
      status.textContent = out.fields ? Object.values(out.fields).join(" ") : out.error || "Could not save your search. Please try again.";
    } catch { status.textContent = "Could not save your search. Please try again."; }
    finally { pending = false; button.disabled = false; if (widget !== null) turnstile.reset(widget); }
  });
}
