// The viewing form: on a listing, for that home, and on /contact, for any home or a general enquiry. Real times from
// /api/availability, a request to /api/viewings. A classic script, after lib.js, pages.js and fields.js: index.html loads it, and
// form-page.js on /contact.
{
  const TEL = "01534 727582", CALL = `<a class="num" href="tel:+441534727582">${TEL}</a>`;
  const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); });
  const dayPart = (d, o) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", {timeZone: "UTC", ...o});
  const choice = (name, value, inside, attrs = "") => `<label><input type="radio" name="${name}" value="${esc(value)}"${attrs}><span>${inside}</span></label>`;
  const words = (title, text) => `<span class="words"><b>${title}</b><small>${text}</small></span>`;

  // Agents, days and times are filled in once the availability arrives.
  const formHtml = (home, chosen, PUB) => `<form class="form tour" novalidate>
    ${home ? `<input type="hidden" name="prop" value="${esc(home.id)}"><p class="viewing-home"><b>${esc(home.title)}</b> <span class="num">${esc(priceText(home))}</span></p>`
      : `<div class="field"><label for="v-prop">Property</label><select id="v-prop" name="prop"><option value="">General enquiry or valuation</option>${PUB.filter(canBook).map(p =>
        `<option value="${esc(p.id)}"${p.id === chosen ? " selected" : ""}>${esc(p.title)}, ${esc(priceText(p))}</option>`).join("")}</select>
        <small class="hint">Only have a question? Call ${CALL}: there is no need to book a time.</small></div>`}
    <p class="hint" data-viewing-summary role="status"></p>
    <div class="agents"><p class="hint" role="status">Loading available times…</p></div>
    <fieldset class="field"><legend>Viewing type</legend><div class="opts cards">
      ${choice("kind", "In person", icono("house") + words("In person", "At the property with your agent"), " checked")}
      ${choice("kind", "Live video call", icono("video") + words("Live video call", "Ideal if you are not in Jersey"))}</div></fieldset>
    <div class="when form"></div>
    <div class="row-2"><div class="field"><label for="v-name">Full name</label><input id="v-name" name="name" autocomplete="name" autocapitalize="words" maxlength="120" required></div>
      <div class="field"><label for="v-email">Email</label><input id="v-email" name="email" type="email" autocomplete="email" maxlength="254" required placeholder="name@example.com"></div>
      <div class="field"><label for="v-phone">Phone <i>(optional)</i></label><input id="v-phone" name="phone" type="tel" autocomplete="tel" maxlength="40" placeholder="07797 123456"></div></div>
    <div class="ts"></div>
    <div class="send"><p class="hint">We will contact you to confirm the viewing. Read our <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> (opens in a new tab).</p>
      <div class="form-status" role="status"></div><button class="btn" type="submit" disabled>Request viewing</button></div>
  </form>`;

  // pre: {prop: the listing it is for, or chosen: the one picked in the list; agent: a negotiator's name}. site: what the page knows.
  globalThis.bookViewing = (slot, pre, {PUB, TEAM, tsKey, tsReady}) => {
    const home = PUB.find(p => p.id === pre.prop);
    slot.innerHTML = formHtml(home, pre.chosen, PUB);
    const $ = s => form.querySelector(s), form = slot.querySelector("form"), el = form.elements;
    const agents = $(".agents"), when = $(".when"), summary = $("[data-viewing-summary]"), status = $(".form-status"), btn = $("button[type=submit]");
    const v = n => $(`[name=${n}]:checked`)?.value, here = () => slot.contains(form);
    const teamOf = n => TEAM.find(t => t.name === n.name); // photo, role and office from team.json when the names match
    const errors = formErrors(form);
    // Nothing can be booked: only the reason and the phone stay in sight. What was typed is kept, for another property.
    const close = html => { form.dataset.closed = ""; btn.disabled = true; status.innerHTML = html; };
    // The service itself does not answer: nothing of the form is left, only how to book without it.
    const down = () => { close(`<h3 class="heading">Book by phone</h3><p>Online booking is unavailable right now. Please call <a class="phone-lg num" href="tel:+441534727582">${TEL}</a></p>${whoAnswers(TEAM)}${
      tsKey ? '<button class="linkbtn" type="button" data-retry>Try online again</button>' : ""}`); form.dataset.closed = "all"; };
    let A = null, availabilityRequest = 0, summaryTimer; // availabilityRequest: replies for a property no longer chosen are ignored
    const updateSummary = (x, request, query) => {
      summary.textContent = Number.isSafeInteger(x?.confirmed_viewings_this_week) && x.confirmed_viewings_this_week >= 2
        ? `${x.confirmed_viewings_this_week} confirmed viewings this week` : "";
      clearTimeout(summaryTimer);
      if (!query) return;
      summaryTimer = setTimeout(async () => {
        if (request !== availabilityRequest || !here()) return;
        summary.textContent = "";
        if (document.hidden) return updateSummary(null, request, query);
        const next = await getJSON("/api/availability" + query).catch(() => null);
        if (request === availabilityRequest && here()) updateSummary(next, request, query);
      }, 60000);
    };
    // The check comes from another company: it loads as the visitor gets near it, not with the page.
    let started;
    const check = () => started ??= antiSpam($(".ts"), {tsKey, tsReady}, html => { if (here()) status.innerHTML = html; });
    if (tsKey) new IntersectionObserver((seen, near) => { if (seen.some(e => e.isIntersecting)) { near.disconnect(); check(); } }, {rootMargin: "600px"}).observe($(".ts"));

    const negotiator = () => A.negotiators.find(n => n.id === +v("negotiator"));
    // Days stay; a day with no free time for the chosen agent is disabled. Times are that agent's on the chosen day.
    const paint = want => {
      if (!A) return;
      const n = negotiator(), pick = pickSlot(A.days, n.id, want), day = A.days.find(d => d.date === pick.date);
      let any = false;
      for (const r of form.querySelectorAll("[name=date]")) {
        const free = freeTimes(A.days.find(d => d.date === r.value), n.id).length > 0;
        any ||= free; r.disabled = !free; r.checked = r.value === pick.date;
        r.setAttribute("aria-label", dayPart(r.value, {weekday: "long", day: "numeric", month: "long"}) + (free ? "" : ", no free times"));
      }
      $(".times").innerHTML = day ? `<div class="opts times num">${day.slots[n.id].map(s => choice("time", s.time, s.time,
          `${s.booked ? " disabled" : ""}${s.time === pick.time ? " checked" : ""} aria-label="${s.time}${s.booked ? ", booked" : ""}"`)).join("")}</div>`
        : any ? '<p class="hint">Choose a day to see the free times.</p>'
        : `<p class="notice" role="status">No free times with ${esc(n.name)} in the next two weeks. Choose another agent or call ${CALL}.</p>`;
      btn.disabled = !any;
    };
    const show = (keepId, want) => {
      const chosen = A.negotiators.find(n => n.id === keepId) || A.negotiators.find(n => n.name === pre.agent) || A.negotiators[0];
      agents.innerHTML = `<fieldset class="field"><legend>Your agent</legend><div class="opts cards">${A.negotiators.map(n => { const t = teamOf(n);
        return choice("negotiator", n.id, (t ? portrait(t, true) : "") + words(esc(n.name), esc(t?.role || n.role || "")), ` data-name="${esc(n.name)}"${n === chosen ? " checked" : ""}`); }).join("")}</div></fieldset>`;
      when.innerHTML = `<fieldset class="field"><legend>Day <i>(Monday to Saturday)</i></legend><div class="opts days">${A.days.map(({date: d}) =>
        choice("date", d, `<small>${dayPart(d, {weekday: "short"})}</small><b class="num">${dayPart(d, {day: "numeric"})}</b><small>${dayPart(d, {month: "short"})}</small>`)).join("")}</div></fieldset>
        <fieldset class="field"><legend>Time</legend><div class="times"></div></fieldset>`;
      paint(want);
    };
    // want: the day and time to keep (see pickSlot). The agent stays the one chosen, while they are still offered.
    const load = (want, gone) => {
      const request = ++availabilityRequest, keepId = A && +v("negotiator");
      A = null; delete form.dataset.closed; btn.disabled = true; status.textContent = "";
      clearTimeout(summaryTimer); summary.textContent = "";
      agents.innerHTML = '<p class="hint" role="status">Loading available times…</p>'; when.innerHTML = "";
      const query = el.prop.value ? `?listing_id=${encodeURIComponent(el.prop.value)}` : "";
      return getJSON("/api/availability" + query).then(x => {
        if (request !== availabilityRequest || !here()) return;
        updateSummary(x, request, query);
        if (x.property_viewings_enabled === false) return close(`Viewings are currently disabled for this property. Please contact the office on ${CALL}.`);
        A = parseAvailability(x);
        if (!A?.negotiators.length || !A.days.length) throw new Error("no availability");
        show(keepId, want);
      }).catch(() => {
        if (request !== availabilityRequest || !here()) return;
        clearTimeout(summaryTimer); summary.textContent = "";
        A = null; gone ? close(`${esc(gone)} Or call ${CALL}.`) : down();
      });
    };
    if (tsKey) load(); else down();
    status.addEventListener("click", e => { if (e.target.closest("[data-retry]")) { load(); agents.scrollIntoView({block: "center"}); } });
    form.addEventListener("change", e => {
      if (e.target.name === "prop") { errors.show({}); load(); }
      if (e.target.name === "negotiator") paint({date: v("date"), time: v("time")});
      if (e.target.name === "date") { errors.clear("time"); paint({date: e.target.value, time: v("time")}); }
    });

    form.addEventListener("submit", async e => {
      e.preventDefault();
      if (!A || btn.disabled) return;
      const n = negotiator(), t = teamOf(n), date = v("date"), time = v("time");
      status.textContent = "";
      if (errors.show({...(!date ? {date: "Choose a day"} : !time && {time: "Choose a time"}), ...(!el.name.value.trim() && {name: "Enter your name"}),
        ...((!el.email.value.trim() || !el.email.validity.valid) && {email: "Enter a valid email address"})})) return;
      const token = check().token();
      if (!token) return;
      const done = sending(btn);
      try {
        const r = await fetch("/api/viewings", {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({
          listing_id: el.prop.value || null, negotiator_id: n.id, kind: v("kind"), date, time,
          name: el.name.value, email: el.email.value, phone: el.phone.value || null, turnstile: token})});
        const data = await r.json().catch(() => ({})), fields = data.fields ?? {};
        // 400: the time or the agent is no longer offered (hours or exceptions changed, agent made inactive).
        const gone = r.status === 400 && (fields.time || fields.negotiator_id || fields.listing_id);
        if (r.status === 409 || gone) {
          // Taken or gone since the form opened: fresh times, the same day if it still has one free, and the time taken is not chosen again.
          // A 400 is refused before the anti-spam check, so its token is still good.
          if (r.status === 409) check().reset();
          done(); await load({date, time: gone ? time : null}, fields.listing_id);
          if (A) { errors.show({[v("date") ? "time" : "date"]: gone || data.error || "That time was just booked. Please choose another."}); status.textContent = "Your details are still here."; }
          return;
        }
        if (!r.ok) {
          done(); check().reset();
          if (errors.show(fields)) { status.textContent = "Your details are still here."; return; }
          status.innerHTML = `${esc(Object.values(fields).join(". ") || data.error || "Something went wrong.").replace(/\.?$/, ".")} Your details are still here. Please try again, or call ${CALL}.`;
          return;
        }
      } catch {
        done(); check().reset();
        status.innerHTML = `We couldn’t reach our server. Your details are still here. Please try again, or call ${CALL}.`;
        return;
      }
      const prop = PUB.find(p => p.id === el.prop.value), again = {...(home ? {prop: home.id} : {chosen: el.prop.value}), agent: n.name};
      thanks(slot, {title: `Thank you, ${el.name.value.trim()}.`, lead: `${esc(n.name)} will contact you to confirm the ${prop ? "viewing" : "appointment"}.`,
        facts: {Property: prop ? prop.title : "General enquiry or valuation", When: `${dayPart(date, {weekday: "long", day: "numeric", month: "long"})}, ${time}`, Type: v("kind")},
        who: [t || n], call: true, next: '<button class="btn ghost" type="button" data-again>Book another viewing</button>'}, "h3");
      slot.querySelector("[data-again]").addEventListener("click", () => { bookViewing(slot, again, {PUB, TEAM, tsKey, tsReady});
        const next = slot.querySelector("form"); next.tabIndex = -1; next.focus(); });
    });
  };
}
