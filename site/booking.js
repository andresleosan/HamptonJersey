// The viewing form: on a listing, for that home, and on /contact, for any home or a general enquiry. Real times from
// /api/availability, a request to /api/viewings. A classic script, after lib.js, pages.js and fields.js: index.html loads it, and
// form-page.js on /contact.
{
  const TEL = "01534 727582", CALL = `<a class="num" href="tel:+441534727582">${TEL}</a>`, KEPT = "Your answers are still here";
  const getJSON = (url, wait = 20000) => fetch(url, {signal: AbortSignal.timeout(wait)}).then(r => { if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); });
  const dayPart = (d, o) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", {timeZone: "UTC", ...o});
  const tie = typeof nb === "function" ? nb : String; // a cached older lib.js has none
  const plain = typeof named === "function" ? named : String; // and an older pages.js
  const state = p => typeof statusOf === "function" && statusOf(p) ? ` (${statusOf(p).toLowerCase()})` : "";
  const longDay = d => dayPart(d, {weekday: "long", day: "numeric", month: "long"});
  // "26 and 28 December are bank holidays." The month is said once when it is the same for all.
  const holidaysLine = days => { const months = new Set(days.map(d => d.slice(0, 7))).size;
    const named = days.map((d, i) => dayPart(d, {day: "numeric", ...((months > 1 || i === days.length - 1) && {month: "long"})}).replace(" ", "\u00a0"));
    return !days.length ? "" : days.length === 1 ? `${named[0]} is a bank holiday.` : `${named.slice(0, -1).join(", ")} and ${named.at(-1)} are bank holidays.`; };
  const choice = (name, value, inside, attrs = "") => `<label><input type="radio" name="${name}" value="${esc(value)}"${attrs}><span>${inside}</span></label>`;
  const words = (title, text) => `<span class="words"><b>${title}</b><small>${text}</small></span>`;

  // The times are Jersey's. The moment one of them is, and how the visitor's own clock says it: "" when it says the same.
  const clock = (at, timeZone) => at.toLocaleTimeString("en-GB", {timeZone, hour: "2-digit", minute: "2-digit"});
  globalThis.jerseyMoment = (date, time) => { const at = new Date(`${date}T${time}:00Z`); return clock(at, "Europe/Jersey") === time ? at : new Date(at - 36e5); }; // summer
  const yours = (date, time) => { const at = jerseyMoment(date, time), t = clock(at), day = at.toLocaleDateString("en-CA");
    return day !== date ? `${t} on ${dayPart(day, {weekday: "long"})}` : t === time ? "" : t; };

  // What changes with a home chosen and without one: a general enquiry is not a viewing.
  const SAY = {
    kind: ["In person or by video?", "How would you like to talk?"], where: ["At the property with your agent", "We will agree where with you"],
    note: ["We will contact you to confirm the viewing.", "We will contact you to confirm the appointment."], send: ["Request a viewing", "Request an appointment"]};

  // Agents, days and times are filled in once the availability arrives.
  const formHtml = (home, chosen, PUB) => { const say = k => `<span data-say="${k}">${SAY[k][home || chosen ? 0 : 1]}</span>`;
    return `<form class="form tour" method="post" novalidate>
    ${home ? `<input type="hidden" name="prop" value="${esc(home.id)}"><p class="viewing-home"><b>${typeof titled === "function" ? titled(home.title) : esc(home.title)}</b> <span class="num">${esc(priceText(home))}</span></p>`
      : `<div class="field"><label for="v-prop">Property</label><select id="v-prop" name="prop"><option value="">General enquiry or valuation</option>${PUB.filter(canBook).map(p =>
        `<option value="${esc(p.id)}"${p.id === chosen ? " selected" : ""}>${esc(plain(p.title))}, ${esc(priceText(p))}${state(p)}</option>`).join("")}</select>
        <small class="hint">Only have a question? Call ${CALL}: there is no need to book a time.</small></div>`}
    <p class="hint" data-viewing-summary role="status"></p>
    <p class="next-free" role="status"></p>
    <div class="agents"><p class="hint" role="status">Loading free times…</p></div>
    <fieldset class="field"><legend>${say("kind")}</legend><div class="opts cards">
      ${choice("kind", "In person", icono("house") + words("In person", say("where")), " checked")}
      ${choice("kind", "Live video call", icono("video") + words("Live video call", "Ideal if you are not in Jersey"))}</div></fieldset>
    <div class="when form"></div>
    <div class="row-2"><div class="field"><label for="v-name">Full name</label><input id="v-name" name="name" autocomplete="name" autocapitalize="words" maxlength="120" required></div>
      <div class="field"><label for="v-email">Email</label><input id="v-email" name="email" type="email" autocomplete="email" maxlength="254" required></div>
      <div class="field"><label for="v-phone">Phone <i>(optional)</i></label><input id="v-phone" name="phone" type="tel" autocomplete="tel" maxlength="40"></div></div>
    <div class="ts"></div>
    <div class="send"><p class="hint">${say("note")} Read our <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> (opens in a new tab).</p>
      <div class="form-status" role="status"></div><button class="btn" type="submit" disabled>${SAY.send[home || chosen ? 0 : 1]}</button></div>
  </form>`; };

  // pre: {prop: the listing it is for, or chosen: the one picked in the list; agent: a negotiator's name}. site: what the page knows.
  globalThis.bookViewing = (slot, pre, {PUB, TEAM, tsKey, tsReady}) => {
    const home = PUB.find(p => p.id === pre.prop);
    slot.innerHTML = formHtml(home, pre.chosen, PUB);
    const over = text => { const h = document.getElementById("viewing-h"); if (h) h.textContent = text; }; // the title beside it, on /contact
    over("Book a viewing");
    const $ = s => form.querySelector(s), form = slot.querySelector("form"), el = form.elements;
    const agents = $(".agents"), when = $(".when"), summary = $("[data-viewing-summary]"), first = $(".next-free"), status = $(".form-status"), btn = $("button[type=submit]");
    const v = n => $(`[name=${n}]:checked`)?.value, here = () => form.isConnected;
    const teamOf = n => TEAM.find(t => t.name === n.name); // photo, role and office from team.json when the names match
    const errors = formErrors(form);
    // Nothing can be booked: only the reason and the phone stay in sight. What was typed is kept, for another property.
    const close = html => { form.dataset.closed = ""; btn.disabled = true; status.innerHTML = html; };
    const RETRY = '<button class="linkbtn" type="button" data-retry>Try again</button>';
    // The free times do not come. If they never have and nothing is typed, only how to book without the form is left; otherwise it is
    // said where they would be, and the rest stays as it was.
    const down = () => {
      if (kept.id || ["name", "email", "phone"].some(n => el[n].value)) { agents.innerHTML = `<div class="notice" role="alert"><p>We can’t see the free times right now. ${KEPT}: try again, or call ${CALL}.</p>${RETRY}</div>`; return; }
      close(`<h3 class="heading">Book by phone</h3><p>Online booking is unavailable right now. Please call <a class="phone-lg num" href="tel:+441534727582">${TEL}</a></p>${whoAnswers(TEAM)}${tsKey ? RETRY : ""}`);
      form.dataset.closed = "all"; };
    // kept: the agent, the day and the time chosen, while others are asked for. unsure: a time asked for that got no answer.
    let A = null, kept = {}, unsure = "", availabilityRequest = 0, summaryTimer; // availabilityRequest: replies for a property no longer chosen are ignored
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
    const chosen = () => A ? {id: +v("negotiator"), date: v("date"), time: v("time")} : kept;
    // The first free time with the agent chosen or, when there is none, with another one. Never a bank holiday, which can still be chosen below.
    const nextFree = n => { for (const x of [n, ...A.negotiators.filter(o => o !== n)]) for (const d of A.days.filter(d => !d.holiday)) { const [time] = freeTimes(d, x.id); if (time) return {x, date: d.date, time}; } };
    const paintNext = n => { const f = nextFree(n);
      first.innerHTML = f ? `Next free ${el.prop.value ? "viewing" : "time"}: <button class="linkbtn num" type="button" data-next="${f.x.id}" data-date="${f.date}" data-time="${f.time}">${longDay(f.date)}, ${f.time}</button>${f.x === n ? "" : ` with ${esc(f.x.name)}`}` : "";
      document.querySelectorAll("[data-next-free]").forEach(e => { e.innerHTML = f ? `Next free viewing: <span>${longDay(f.date)}, ${f.time}</span>` : ""; }); };
    // Days stay; a day with no free time for the chosen agent is disabled. Times are that agent's on the chosen day. want: the day and
    // the time to keep; why: with whom or for what they are not free, when they are not.
    const paint = (want, why) => {
      if (!A) return;
      const n = negotiator(), pick = pickSlot(A.days, n.id, want), day = A.days.find(d => d.date === pick.date);
      let any = false, none = false; const holidays = [];
      for (const r of form.querySelectorAll("[name=date]")) {
        const d = A.days.find(d => d.date === r.value), free = freeTimes(d, n.id).length > 0;
        any ||= free; none ||= !free; r.disabled = !free; r.checked = r.value === pick.date;
        r.setAttribute("aria-label", longDay(r.value) + (d.holiday ? ", bank holiday" : "") + (free ? "" : ", no free times"));
        if (d.holiday && free) holidays.push(d.date);
      }
      $("[data-dashed]").textContent = any && none ? `Dashed days have no free times with ${tie(n.name)}.` : "";
      $("[data-holidays]").textContent = holidaysLine(holidays); // they can be chosen, and are not the first offered (nextFree)
      $(".times").innerHTML = day ? day.slots[n.id].map(s => choice("time", s.time, s.time,
        ` required${s.booked ? " disabled" : ""}${s.time === pick.time ? " checked" : ""} aria-label="${s.time}${s.booked ? ", booked" : ""}"`)).join("") : "";
      why ??= `with ${n.name}`;
      any ? tell(want?.date && !day ? `${longDay(want.date)} is not free ${why}. Please choose another day.` : want?.time && !pick.time ? `${want.time} is not free ${why}. Please choose another time.` : "")
        : $("[data-times]").innerHTML = `No free times ${esc(why)} in the next two weeks. Choose another agent or call ${CALL}.`;
      btn.disabled = !any || btn.hasAttribute("aria-busy");
      paintNext(n);
    };
    // The line over the times: what was lost or, without a loss, how many are free; and what one of them is on the visitor's clock.
    const tell = lost => {
      const date = v("date"), free = date ? freeTimes(A.days.find(d => d.date === date), +v("negotiator")) : [], time = v("time"), at = time ?? free[0], own = at && yours(date, at);
      $("[data-times]").textContent = [lost || (!date ? "Choose a day to see the free times." : time ? "" : `${free.length} free ${free.length === 1 ? "time" : "times"} on ${longDay(date)}.`),
        own ? `${at} in Jersey is ${own} where you are.` : ""].filter(Boolean).join(" ");
    };
    const show = (want, why) => {
      const agent = A.negotiators.find(n => n.id === want.id) || A.negotiators.find(n => n.name === pre.agent) || A.negotiators[0], away = yours(A.days[0].date, "12:00");
      agents.innerHTML = `<fieldset class="field"><legend>Your agent</legend><div class="opts cards">${A.negotiators.map(n => { const t = teamOf(n);
        return choice("negotiator", n.id, (t ? portrait(t, true) : "") + words(esc(n.name), esc(t?.role || n.role || "")), ` data-name="${esc(n.name)}"${n === agent ? " checked" : ""}`); }).join("")}</div></fieldset>`;
      when.innerHTML = `<fieldset class="field"><legend>Day<span class="sr"> (required)</span></legend><div class="opts days">${A.days.map(({date: d}) =>
        choice("date", d, `<small>${dayPart(d, {weekday: "short"})}</small><b class="num">${dayPart(d, {day: "numeric"})}</b><small>${dayPart(d, {month: "short"})}</small>`, " required")).join("")}</div><p class="hint" data-dashed></p><p class="hint" data-holidays></p></fieldset>
        <fieldset class="field"><legend>Time${away ? " in Jersey" : ""}<span class="sr"> (required)</span></legend><p class="hint" data-times role="status"></p><div class="opts times num"></div></fieldset>`;
      paint(want, why);
    };
    const say = () => { const i = el.prop.value ? 0 : 1; form.querySelectorAll("[data-say]").forEach(e => { e.textContent = SAY[e.dataset.say][i]; }); if (!btn.hasAttribute("aria-busy")) btn.textContent = SAY.send[i]; };
    // The agent, the day and the time stay the ones chosen, while they are still offered.
    const load = (want, why, gone) => {
      const request = ++availabilityRequest;
      kept = {...chosen(), ...want};
      A = null; delete form.dataset.closed; btn.disabled = true; status.textContent = "";
      clearTimeout(summaryTimer); summary.textContent = first.textContent = "";
      agents.innerHTML = '<p class="hint" role="status">Loading free times…</p>'; when.innerHTML = "";
      const query = el.prop.value ? `?listing_id=${encodeURIComponent(el.prop.value)}` : "";
      return getJSON("/api/availability" + query).then(x => {
        if (request !== availabilityRequest || !here()) return;
        updateSummary(x, request, query);
        if (x.property_viewings_enabled === false) return close(`Viewings of this property cannot be booked online. Please call us on ${CALL}.`);
        A = parseAvailability(x);
        if (!A?.negotiators.length || !A.days.length) throw new Error("no availability");
        show(kept, why);
      }).catch(() => {
        if (request !== availabilityRequest || !here()) return;
        clearTimeout(summaryTimer); summary.textContent = "";
        A = null; gone ? close(`${esc(gone)} Or call ${CALL}.`) : down();
      });
    };
    if (tsKey) load(); else down();
    // Back to a tab open since another day: if the first day offered is no longer ahead, they are asked for again.
    const back = () => { if (!here()) return document.removeEventListener("visibilitychange", back);
      if (!document.hidden && A?.days[0].date <= jerseyToday() && !btn.hasAttribute("aria-busy")) load(); };
    document.addEventListener("visibilitychange", back);
    form.addEventListener("click", e => {
      if (e.target.closest("[data-retry]")) { load(); agents.scrollIntoView({block: "center"}); }
      const next = e.target.closest("[data-next]"); if (!next) return;
      const {next: id, date, time} = next.dataset;
      $(`[name=negotiator][value="${id}"]`).checked = true; errors.clear("date"); errors.clear("time"); paint({date, time});
      const at = $(`[name=time]:checked`); at.focus({preventScroll: true}); at.scrollIntoView({block: "center"});
    });
    form.addEventListener("change", e => {
      if (e.target.name === "prop") { errors.show({}); say(); load({}, el.prop.value ? "for this property" : undefined); }
      if (e.target.name === "negotiator") paint({date: v("date"), time: v("time")});
      if (e.target.name === "date") { errors.clear("time"); paint({date: e.target.value, time: v("time")}, `on ${dayPart(e.target.value, {weekday: "long"})}`); }
      if (e.target.name === "time") tell();
    });

    form.addEventListener("submit", async e => {
      e.preventDefault();
      if (!A || btn.disabled) return;
      const n = negotiator(), t = teamOf(n), date = v("date"), time = v("time"), slips = {date: date ? "" : "Choose a day", time: !date || time ? "" : "Choose a time",
        name: el.name.value.trim() ? "" : "Enter your name", email: emailSlip(el.email.value), phone: el.phone.value.trim() && phoneSlip(el.phone.value)};
      status.textContent = "";
      if (errors.show(Object.fromEntries(Object.entries(slips).filter(([, text]) => text)))) return;
      const token = check().token();
      if (!token) return;
      const done = sending(btn), sent = {listing_id: el.prop.value || null, negotiator_id: n.id, kind: v("kind"), date, time, name: el.name.value, email: el.email.value, phone: el.phone.value || null};
      const slotAsked = [n.id, date, time].join(" "), theDay = `${time} on ${longDay(date)}`;
      const maybeYours = `${theDay} is now taken, perhaps by your own request. Please call ${CALL} before you choose another time. ${KEPT}.`;
      let r = null, data = {};
      try { r = await postForm("/api/viewings", {...sent, turnstile: token}); data = await r.json().catch(() => ({})); } catch { /* no answer in time, or no network */ }
      if (!here()) return;
      if (r?.ok) {
        const prop = PUB.find(p => p.id === sent.listing_id), own = yours(date, time), again = {...(home ? {prop: home.id} : {chosen: el.prop.value}), agent: n.name};
        done(); over(prop ? "Your viewing" : "Your appointment");
        thanks(slot, {title: "Thank you. We\u00a0have your request.", lead: `${esc(n.name)} will contact you to confirm the ${prop ? "viewing" : "appointment"}.`,
          facts: {[prop ? "Property" : "About"]: prop ? plain(prop.title) : "General enquiry or valuation",
            When: `${longDay(date)}, ${time}${own || sent.kind !== "In person" ? " in Jersey" : ""}${own ? ` (${own} where you are)` : ""}`, How: sent.kind},
          reach: [sent.email.trim(), sent.phone?.trim()].filter(Boolean),
          who: [t || n], next: `<button class="btn ghost" type="button" data-again>Book another ${prop ? "viewing" : "time"}</button>`}, "h3");
        slot.querySelector("[data-again]").addEventListener("click", () => { bookViewing(slot, again, {PUB, TEAM, tsKey, tsReady});
          const next = slot.querySelector("form"); next.tabIndex = -1; next.focus(); });
        return;
      }
      const fields = data.fields ?? {};
      // 400: the day (a form open since yesterday), the time or the agent is no longer offered (hours or exceptions changed, agent made inactive).
      const past = fields.date && "That day can no longer be booked online. Please choose another.";
      const gone = r?.status === 400 && (past || fields.time || fields.negotiator_id || fields.listing_id);
      if (r?.status === 409 || gone) {
        // Taken or gone since the form opened: fresh times, the same day if it still has one free, and the time taken is not chosen again.
        // A 400 is refused before the anti-spam check, so its token is still good.
        if (!gone) check().reset();
        done(); await load({date: past ? null : date, time: gone && !past ? time : null}, undefined, fields.listing_id);
        if (!A) return;
        if (!gone && unsure === slotAsked) { status.innerHTML = maybeYours; return; }
        errors.show({[v("date") ? "time" : "date"]: gone || "That time has just been taken. Please choose another: the rest of your answers are still here."});
        return;
      }
      if (!r || r.status >= 500) {
        // It may have arrived. A time is given once, so whether this one is still free tells.
        unsure = slotAsked;
        const now = parseAvailability(await getJSON(`/api/availability${sent.listing_id ? `?listing_id=${encodeURIComponent(sent.listing_id)}` : ""}`, 8000).catch(() => null));
        if (!here()) return;
        done(); check().reset();
        const day = now?.days.find(d => d.date === date), free = freeTimes(day, n.id).includes(time);
        if (day && A && sent.listing_id === (el.prop.value || null)) { A = now; show({...chosen(), ...(!free && {time: null})}); }
        status.innerHTML = !day ? `We could not confirm that your request arrived. ${KEPT}: try again, or call ${CALL}.`
          : free ? `Your request did not reach us. ${KEPT}: try again, or call ${CALL}.` : maybeYours;
        return;
      }
      done(); check().reset();
      if (errors.show(fields)) return;
      status.innerHTML = `${esc(Object.values(fields).join(". ") || data.error || "We could not send it.").replace(/\.?$/, ".")} ${KEPT}: try again, or call ${CALL}.`;
    });
  };
}
