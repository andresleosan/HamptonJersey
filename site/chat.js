// MSG-02 (spec 2026-11-06): the website's chat, answered by a person from the panel. index.html imports this module
// on the first click of "Message us", or at once when this browser has a chat to come back to. Messages and anything
// from the API reach the page only through textContent; the templates below hold fixed text only.

const STORE = "hampton-chat"; // index.html checks the same key
const KEEP_DAYS = 30, MAX = 1000;

// While waiting for an answer: every 5 s the first minute, 15 s up to 5 minutes, 30 s up to 2 hours, then not until
// the visitor writes or opens the chat again.
export function pollDelay(ms) {
  return ms < 60e3 ? 5000 : ms < 5 * 60e3 ? 15000 : ms < 2 * 3600e3 ? 30000 : null;
}

// The polling period runs from the later of the chat's last message and the moment the visitor last opened it here: a
// visitor who opens an old chat to wait for an answer is polled again (0 = not opened on this page).
export const nextPoll = (nowMs, lastAt, openedAt) => pollDelay(nowMs - Math.max(lastAt, openedAt));

// C5: this browser keeps the key, the time of the chat's last message and the last message seen: nothing personal. The
// server says when the key has ended (7 days after the chat's last message, which a reply also moves); the browser only
// drops a key older than the chat itself can be (30 days).
export function readStore(raw, nowMs) {
  try {
    const s = JSON.parse(raw);
    return typeof s?.key === "string" && typeof s.at === "number" && nowMs - s.at < KEEP_DAYS * 864e5
      ? { key: s.key, at: s.at, seen: Number.isInteger(s.seen) ? s.seen : 0 } : null;
  } catch { return null; }
}
// What this browser keeps now; ok: false when storage cannot be read (storage off: the chat lasts this page).
const peek = () => { try { return {ok: true, s: readStore(localStorage.getItem(STORE), Date.now())}; } catch { return {ok: false}; } };
// persisted: this page's chat is the one in storage, so what other tabs do to storage applies to it too.
let persisted = false;
const save = s => { try { localStorage.setItem(STORE, JSON.stringify(s)); persisted = true; } catch { persisted = false; } };
const forget = () => { persisted = false; try { localStorage.removeItem(STORE); } catch { /* nothing kept */ } };

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const when = iso => {
  const d = new Date(iso), t = d.toLocaleTimeString("en-GB", {hour: "2-digit", minute: "2-digit"});
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString("en-GB", {day: "numeric", month: "short"})}, ${t}`;
};

let o = null; // init's options: {btn, chatOn, tsKey, tsReady, listing}
let dlg, body, store = null, chat = null, shown = new Set(), timer = null, openedAt = 0;
// What is written and not sent yet: the box is drawn again when a chat ends or another one takes its place, and it goes along.
let draft = "";
const keepDraft = () => { draft = body?.querySelector("textarea")?.value || draft; };
const CALL = '<a class="num" href="tel:+441534727582">01534 727582</a>', LOST = "We couldn’t reach our server.";

// A response for a chat this page has since ended or replaced is dropped (status -1): it must not bring it back.
async function call(method, path, payload) {
  const key = store?.key, headers = {};
  if (store) headers.authorization = `Bearer ${store.key}`;
  if (payload) headers["content-type"] = "application/json";
  let r;
  try { r = await fetch(`/api${path}`, {method, headers, body: payload && JSON.stringify(payload), credentials: "omit", signal: AbortSignal.timeout(20000)}); }
  catch { throw Object.assign(new Error(LOST), {status: 0}); }
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  if (store?.key !== key) throw Object.assign(new Error("This chat has changed."), {status: -1});
  if (!r.ok) throw Object.assign(new Error(r.status < 500 && data?.error || "We could not send it."), {status: r.status, data});
  return data;
}

// The button says when the team has replied and the chat is closed.
export { badge as refresh };
function badge() {
  const n = chat ? chat.messages.filter(m => m.role === "team" && m.id > (store?.seen ?? 0)).length : 0;
  o.btn.textContent = n && !dlg?.open ? `Message us · ${n} new ${n === 1 ? "reply" : "replies"}` : "Message us";
  n && !dlg?.open ? o.btn.dataset.new = n : delete o.btn.dataset.new; // the bar of a listing has only an icon and this number
  o.btn.hidden = !(o.chatOn || store) || !!o.hidden?.();
}

function remember(c) {
  if (adopt()) return; // another tab ended this chat or started another meanwhile: this answer is not for the page
  chat = c;
  const last = c.messages.at(-1);
  store = {...store, at: last ? Date.parse(last.at) : Date.now()};
  if (dlg?.open) store.seen = last?.id ?? 0;
  save(store);
}

// The chat has ended (7 days, or deleted elsewhere): forget it here; a new one can start if the website offers it.
function ended(message, { showWhenDisabled = false } = {}) {
  forget(); store = null; chat = null; shown = new Set(); clearTimeout(timer);
  if (dlg?.open && o.chatOn) startForm(message);
  else if (dlg?.open && showWhenDisabled) {
    const note = el("p", "chat-note", message); note.setAttribute("role", "status"); note.tabIndex = -1;
    body.replaceChildren(note); badge(); note.focus();
  } else if (dlg?.open) { dlg.close(); badge(); }
  else badge();
}

// C5 across tabs: follow the chat this browser keeps now, never the old one. Another tab's "End chat" or "Delete chat"
// ends it here too; a chat another tab started replaces this one (or fills a page without one), its history rebuilt from
// scratch. Unreadable storage, or a chat that could not be stored, keeps the one this page holds. True when it changed.
function adopt() {
  const now = peek(), next = now.ok && (persisted || !store) ? now.s : store;
  if (next?.key === store?.key) { if (next) store = next; return false; }
  clearTimeout(timer);
  store = next; chat = null; shown = new Set(); persisted = !!next;
  keepDraft(); if (body) body.innerHTML = "";
  if (dlg?.open && store) conversation();
  else if (dlg?.open) o.chatOn ? startForm() : dlg.close();
  badge();
  if (store) refreshChat();
  return true;
}

async function refreshChat() {
  try { remember(await call("GET", "/chat")); render(); schedule(); }
  catch (e) { failed(e); }
}

// A read that failed: an ended chat ends here; a dropped answer (status -1) is another chat's. Anything else (no network,
// a server error) says so in the open chat and tries again on the polling schedule, also while nothing has loaded yet.
function failed(e) {
  if (e.status === 401) return ended(e.message);
  if (e.status === -1) return;
  const note = body?.querySelector(".chat-load");
  if (note) note.textContent = `${LOST} Trying again…`;
  schedule();
}

function schedule() {
  clearTimeout(timer);
  if (!store) return;
  const wait = nextPoll(Date.now(), store.at, openedAt);
  if (wait == null) return;
  timer = setTimeout(async () => {
    if (document.hidden) return; // visibilitychange (set in init) starts it again
    try { remember(await call("GET", "/chat")); render(); schedule(); }
    catch (e) { failed(e); }
  }, wait);
}

function shell() {
  dlg = el("dialog", "chat land");
  dlg.setAttribute("aria-labelledby", "chat-h");
  // Ending and deleting are kept apart from the conversation, each with what it does.
  dlg.innerHTML = `<div class="chat-top sea"><h2 class="title" id="chat-h">Message us</h2>
      <details class="chat-options" hidden><summary class="linkbtn">Options</summary><div class="land">
        <button type="button" class="linkbtn" data-end>End chat</button><p class="hint">This removes the chat from this device. We keep a copy, so we can still reply by email or phone.</p>
        <button type="button" class="linkbtn" data-delete>Delete chat</button><p class="hint">Your messages and our replies are deleted for good.</p>
        <p class="sure" hidden><button type="button" class="linkbtn" data-sure>Yes, delete it</button> <button type="button" class="linkbtn" data-keep>Keep it</button></p></div></details>
      <button type="button" class="linkbtn chat-close">Close</button></div>
    <div class="chat-body"></div>`;
  body = dlg.querySelector(".chat-body");
  const options = dlg.querySelector(".chat-options");
  dlg.querySelector(".chat-close").addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => { options.open = false; badge(); o.btn.setAttribute("aria-expanded", "false"); });
  // Beside the page (from 600 px) it is not modal, and Escape is ours to hear.
  dlg.addEventListener("keydown", e => { if (e.key !== "Escape") return; e.preventDefault(); if (options.open) { options.open = false; options.firstElementChild.focus(); } else dlg.close(); });
  // Ending can be undone: we still have the chat. Deleting cannot, so that one is asked again.
  dlg.querySelector("[data-end]").addEventListener("click", () => {
    const before = store, undo = Object.assign(el("button", "linkbtn", "Undo"), {type: "button"});
    options.open = false;
    ended("The chat has been removed from this device. We keep a copy, so we can still reply by email or phone.", {showWhenDisabled: true});
    undo.addEventListener("click", () => { store = before; save(store); conversation(); refreshChat(); });
    body.querySelector(".chat-note").append(" ", undo);
  });
  const del = dlg.querySelector("[data-delete]"), sure = dlg.querySelector(".sure"), ask = on => { del.setAttribute("aria-expanded", on); sure.hidden = !on; };
  options.addEventListener("toggle", () => ask(false));
  del.addEventListener("click", () => { ask(true); sure.firstElementChild.focus(); });
  dlg.querySelector("[data-keep]").addEventListener("click", () => { ask(false); del.focus(); });
  dlg.querySelector("[data-sure]").addEventListener("click", async () => {
    clearTimeout(timer); options.open = false;
    try { await call("DELETE", "/chat"); ended("Your chat was deleted."); }
    catch (err) { if (err.status === 401) return ended(err.message); body.querySelector(".form-status").textContent = "We could not delete it. Please try again."; schedule(); }
  });
  document.body.append(dlg);
}

function startForm(note) {
  clearTimeout(timer); keepDraft();
  dlg.querySelector(".chat-options").hidden = true;
  const field = (name, label, control, hint = "") => `<div class="field"><label for="chat-${name}">${label}</label>${control.replace(" ", ` id="chat-${name}" name="${name}" `)}${hint}</div>`;
  body.innerHTML = `<form class="chat-start" method="post" novalidate>
    <p class="chat-note" tabindex="-1"></p>
    <p>Leave a message and one of us will reply here, or contact you directly. Please don’t send documents, or financial or health details.</p>
    ${field("name", "Name", '<input autocomplete="name" autocapitalize="words" maxlength="100" required>')}
    <fieldset class="reach"><legend>How can we reach you?</legend><p class="hint" id="chat-reach">Email or phone: one is enough.</p>
    ${field("email", "Email", '<input type="email" autocomplete="email" inputmode="email" maxlength="254" aria-describedby="chat-reach">')}
    ${field("phone", "Phone", '<input type="tel" autocomplete="tel" maxlength="30" aria-describedby="chat-reach">')}</fieldset>
    ${field("text", "Your message", `<textarea rows="4" maxlength="${MAX}" required aria-describedby="chat-left"></textarea>`, '<small class="hint" id="chat-left" hidden></small>')}
    <label class="check"><input type="checkbox" name="privacy" required><span>I have read the
      <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> (opens in a new tab).</span></label>
    <div class="ts"></div>
    <p class="form-status" role="alert"></p>
    <button class="btn" type="submit">Send</button></form>`;
  const form = body.querySelector("form"), status = form.querySelector(".form-status"), btn = form.querySelector("button[type=submit]"), f = form.elements;
  form.querySelector(".chat-note").textContent = note ?? "";
  form.querySelector(".chat-note").hidden = !note;
  f.text.value = draft; draft = "";
  counter(f.text, form.querySelector("#chat-left"));
  let check, errors;
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const email = f.email.value.trim(), phone = f.phone.value.trim(), slips = {name: f.name.value.trim() ? "" : "Enter your name",
      reach: email || phone ? "" : "Enter your email or your phone number", email: email && emailSlip(email), phone: phone && phoneSlip(phone),
      text: f.text.value.trim() ? "" : "Write your message", privacy: f.privacy.checked ? "" : "Tick the box once you have read the privacy notice"};
    status.textContent = "";
    if (btn.disabled || errors.show(Object.fromEntries(Object.entries(slips).filter(([, text]) => text)))) return;
    const token = check.token();
    if (!token) return;
    const done = sending(btn);
    try {
      store = null;
      const r = await call("POST", "/chat", {name: f.name.value, email: f.email.value, phone: f.phone.value, text: f.text.value,
        privacy: f.privacy.checked, listing_id: o.listing(), turnstile: token});
      done(); check.remove(); f.text.value = "";
      store = {key: r.key, at: Date.now(), seen: 0};
      save(store); // first, so remember() finds this chat in storage
      remember(r.chat);
      conversation();
      schedule();
    } catch (err) {
      done(); check.reset();
      if (errors.show(err.data?.fields ?? {})) return;
      status.innerHTML = `<span></span> Your message is still here: try again, or call ${CALL}.`;
      status.firstElementChild.textContent = err.status === 0 ? "We could not confirm that your message arrived." : err.message;
    }
  });
  // After its listener: whatever fails here, the form is never sent by the browser itself, with its answers in an address.
  errors = formErrors(form, name => name === "reach" ? [f.email, f.phone] : [...f].filter(c => c.name === name));
  form.addEventListener("input", e => { if (["email", "phone"].includes(e.target.name)) errors.clear("reach"); });
  check = antiSpam(form.querySelector(".ts"), o, html => { status.innerHTML = html; });
  // Why the chat starts again (deleted, ended) is read first; otherwise straight to Name.
  (note ? form.querySelector(".chat-note") : f.name).focus();
}

// How much room is left, once there is little.
const counter = (area, out) => area.addEventListener("input", () => { const left = MAX - area.value.length;
  out.hidden = left > 100; out.textContent = out.hidden ? "" : `${left} characters left`; });

function conversation() {
  shown = new Set(); keepDraft();
  dlg.querySelector(".chat-options").hidden = false;
  body.innerHTML = `<p class="hint chat-load" role="status"></p><p class="hint chat-about" hidden></p>
    <ol class="chat-log" aria-live="polite" aria-label="Conversation"></ol>
    <p class="hint">We’ll reply here. If you close this page, you can come back on this device for 7 days, and we may also
      contact you by email or phone.</p>
    <form class="chat-say" method="post" novalidate><div class="field"><label for="chat-text">Your message</label>
      <textarea id="chat-text" name="text" rows="2" maxlength="${MAX}" aria-describedby="chat-left"></textarea>
      <small class="hint" id="chat-left" hidden></small></div>
      <p class="form-status" role="alert"></p>
      <button class="btn" type="submit">Send</button></form>`;
  const form = body.querySelector("form"), status = form.querySelector(".form-status"), area = form.elements.text;
  area.value = draft; draft = "";
  counter(area, form.querySelector("#chat-left"));
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]"), text = area.value.trim();
    if (btn.disabled) return;
    if (!text) { status.textContent = "Write a message first."; return area.focus(); }
    status.textContent = "";
    const done = sending(btn), clear = () => { area.value = ""; area.dispatchEvent(new Event("input")); }, last = chat?.messages.at(-1)?.id ?? 0;
    try {
      const result = await call("POST", "/chat/messages", {text: area.value});
      if (result?.accepted === true && (result.chat_state === "ended" || result.chat_state === "unknown")) {
        clear();
        if (adopt()) return; // Another tab replaced or ended this chat while the send was pending.
        if (result.chat_state === "ended")
          return ended("We have your message. This chat has ended, so we will reply by email or phone.", { showWhenDisabled: true });
        store = { ...store, at: Date.now() }; save(store);
        status.textContent = "We have your message. The chat is slow to load; trying again…";
        schedule(); return;
      }
      clear(); remember(result); render(); schedule();
    } catch (err) {
      if (err.status === 401) return ended(err.message);
      if (err.status === -1) return;
      // Without an answer it may have arrived all the same: the conversation says.
      if (!err.status || err.status >= 500) {
        try { remember(await call("GET", "/chat")); render(); schedule(); } catch { /* still out of reach */ }
        if (chat?.messages.some(m => m.id > last && m.role === "visitor" && m.text.trim() === text)) return clear();
      }
      status.innerHTML = `<span></span> Your message is still here: try again, or call ${CALL}.`;
      status.firstElementChild.textContent = err.message;
    } finally { done(); }
  });
  render();
  area.focus();
}

// Only messages not on the page yet are added, so the live region announces just those.
function render() {
  const log = body?.querySelector(".chat-log");
  if (!log || !chat) return badge();
  body.querySelector(".chat-load").textContent = "";
  const about = body.querySelector(".chat-about");
  about.hidden = !chat.listing;
  if (chat.listing) about.textContent = `About ${chat.listing.title}`;
  for (const m of chat.messages) {
    if (shown.has(m.id)) continue;
    shown.add(m.id);
    const li = el("li", `from-${m.role}`), who = el("p", "who");
    who.append(el("b", null, m.role === "team" ? m.from : "You"), ` · ${when(m.at)}`);
    li.append(who, el("p", "text", m.text));
    log.append(li);
  }
  log.lastElementChild?.scrollIntoView({block: "nearest"});
  badge();
}

export async function toggle() {
  if (dlg?.open) return dlg.close();
  if (!dlg) shell();
  matchMedia("(min-width: 600px)").matches ? dlg.show() : dlg.showModal(); // a box in the corner leaves the page to be read; on a phone it is the whole screen
  o.btn.setAttribute("aria-expanded", "true");
  openedAt = Date.now();
  if (adopt()) return; // the box was rebuilt for the chat this browser keeps now
  if (!store) { const name = body.querySelector(".chat-start [name=name]"); return name ? name.focus() : startForm(); } // closed half way: as it was left
  if (!body.querySelector(".chat-log")) conversation();
  await refreshChat();
}

// From index.html once the config is known. With a stored chat, one look for new replies (the button says so).
export async function init(opts) {
  o = opts;
  if (!globalThis.antiSpam) await import("/fields.js"); // a page open since before this one shared it
  addEventListener("visibilitychange", () => { if (!document.hidden) schedule(); });
  // Another tab of this site changed the stored chat (End chat, Delete chat, a new chat).
  addEventListener("storage", e => { if (e.key === STORE || e.key === null) adopt(); });
  store = peek().s ?? null;
  persisted = !!store;
  if (!store) { forget(); return badge(); }
  badge();
  try { remember(await call("GET", "/chat")); badge(); schedule(); }
  catch (e) { e.status === 401 ? ended() : failed(e); }
}
