// What the website's forms share: their errors, the button while a request travels, the anti-spam check and the thanks. It leaves five functions
// in the page, because classic scripts (booking.js) and modules (owner.js, apply.js, alerts.js, chat.js) use the same ones.
// index.html and form-page.js load it before any form.
{
  const CALL = '<a class="num" href="tel:+441534727582">01534 727582</a>';

  // show({field: what to say}): each message goes under its field and is tied to it, two or more in a list at the top of the form too, and
  // the first one gets the focus: true if there was any. Nothing typed is touched. A message leaves when its field is answered.
  // find: the controls of a field, where they are not the ones with its name.
  globalThis.formErrors = (form, find = name => [...form.elements].filter(c => c.name === name)) => {
    const doc = form.ownerDocument, said = new Map(), list = doc.createElement("div");
    list.className = "form-errors"; list.setAttribute("role", "alert"); form.prepend(list);
    const make = (tag, text, props) => Object.assign(doc.createElement(tag), {textContent: text}, props);
    const set = (name, text) => {
      const controls = find(name), id = `e-${name}`;
      said.delete(name); form.querySelector(`#${id}`)?.remove();
      for (const c of controls) {
        const ids = (c.getAttribute("aria-describedby") ?? "").split(" ").filter(x => x && x !== id);
        if (text) { c.setAttribute("aria-invalid", "true"); ids.unshift(id); } else c.removeAttribute("aria-invalid");
        if (ids.length) c.setAttribute("aria-describedby", ids.join(" ")); else c.removeAttribute("aria-describedby");
      }
      if (!text || !controls.length) return;
      said.set(name, String(text));
      const message = make("small", text, {id, className: "field-err"}), box = controls[0].closest(".check");
      box ? box.after(message) : controls[0].closest(".field").append(message);
    };
    // Only what can be seen now: the registration keeps its other steps hidden.
    const draw = () => {
      const rows = [...said].map(([name, text]) => { const all = find(name).filter(c => !c.disabled && !c.closest("[hidden]"));
        return {name, text, control: all.find(c => c.checked) || all[0]}; })
        .filter(r => r.control).sort((a, b) => a.control.compareDocumentPosition(b.control) & 4 ? -1 : 1);
      list.replaceChildren();
      if (rows.length < 2) return rows[0]?.control; // one alone is said under its field, where the focus goes
      const ul = doc.createElement("ul");
      for (const {name, text, control} of rows) {
        control.id ||= `i-${name}`;
        const li = doc.createElement("li"), a = make("a", text, {href: `#${control.id}`});
        a.addEventListener("click", e => { e.preventDefault(); control.focus(); });
        li.append(a); ul.append(li);
      }
      list.append(make("p", "Please check these answers"), ul);
      return rows[0].control;
    };
    const clear = name => { if (said.has(name)) { set(name); draw(); } };
    form.addEventListener("input", e => clear(e.target.name));
    // names: whose old messages go; all of them unless told.
    return {clear, show(errors, names = [...said.keys()]) {
      names.forEach(name => set(name));
      Object.entries(errors).forEach(([name, text]) => set(name, text));
      const first = draw(); first?.focus();
      return !!first;
    }};
  };

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[c]);
  // Who answers: a small portrait, the name and what they do. people: from data/team.json. call: with the office's number.
  globalThis.whoAnswers = (people, call = false) => `<div class="who-answers">${people.map(t => `<div class="agent-mini">${/^\/assets\/team\/[\w-]+\.jpg$/.test(t.photo) ?
    `<div class="ink portrait small"><img src="${t.photo}" alt="" width="400" height="500"></div>` : ""}<p><b>${esc(t.name)}</b>${t.role ? `<br>${esc(t.role)}` : ""}${call ? `<br>${CALL}` : ""}</p></div>`).join("")}</div>`;
  // The one ending of every form, in place of it: thanks, what comes next, what was asked for and who answers. title and facts are plain
  // text; lead and next, our own HTML. who: the people, or "team", everyone in the office, who appear once their file comes. call: with
  // the telephone under them.
  globalThis.thanks = (box, {title, lead, facts = {}, who = [], call = false, next = ""}, tag = "h2") => {
    const rows = Object.entries(facts);
    box.innerHTML = `<div class="confirm" role="status" tabindex="-1"><${tag} class="heading">${esc(title)}</${tag}><p class="lead">${lead}</p>${
      rows.length ? `<dl class="facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}${next && `<div class="btns">${next}</div>`}${
      who.length && who !== "team" ? whoAnswers(who, call) : ""}</div>`;
    const said = box.firstElementChild;
    said.focus();
    if (who === "team") fetch("/data/team.json").then(r => r.json()).then(team => { if (Array.isArray(team)) said.insertAdjacentHTML("beforeend", whoAnswers(team)); }).catch(() => {});
  };

  // While the request travels the button says so and cannot be pressed again. The function returned puts it back, and the keyboard on it.
  globalThis.sending = (btn, words = "Sending…") => {
    const text = btn.textContent, doc = btn.ownerDocument;
    btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.textContent = words;
    return () => { btn.disabled = false; btn.removeAttribute("aria-busy"); btn.textContent = text;
      if (!doc.activeElement || doc.activeElement === doc.body) btn.focus({preventScroll: true}); };
  };

  // The anti-spam check (Turnstile) inside box: the small one where the usual 300 px do not fit. say(html) writes in the form what to do
  // when it cannot be had (no key, a content blocker, the network), so that nobody is left at a check they cannot complete, and
  // clears it if the check comes after all. token(): its answer; without one it says so and returns "".
  globalThis.antiSpam = (box, {tsKey, tsReady}, say) => {
    let id = null, off = false;
    const fail = () => { off = box.hidden = true; say(`We can’t take your details online right now. Please call ${CALL}, or try again later.`); };
    if (tsKey) {
      tsReady.then(() => {
        if (!box.isConnected) return;
        if (off) { off = box.hidden = false; say(""); }
        id = window.turnstile.render(box, {sitekey: tsKey, theme: "light", size: box.clientWidth < 300 ? "compact" : "normal"});
      });
      setTimeout(() => { if (id === null && box.isConnected) fail(); }, 6000);
    } else fail();
    return {
      token() {
        const token = box.closest("form").querySelector('[name="cf-turnstile-response"]')?.value || (id !== null && window.turnstile.getResponse?.(id)) || "";
        if (!token) off ? fail() : say("Please complete the security check above, then try again.");
        return token;
      },
      reset() { if (id !== null) window.turnstile.reset(id); },
      remove() { if (id !== null) window.turnstile.remove(id); },
    };
  };
}
