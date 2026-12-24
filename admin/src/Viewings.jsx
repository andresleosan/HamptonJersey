import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { fmtDate, fmtDay, firstSentence, VIEWING_STATUS, OUTCOME, INTEREST_REASON } from "./format.js";
import { setUnsaved } from "./unsaved.js";
import { KINDS, OUTCOMES, jerseyToday, jerseyNow, plusDays } from "../../server/viewings.js";
import { stageOf, reminderDue, REMINDER_CHANNELS } from "../../server/viewing-cycle.js";
import SlotPicker from "./SlotPicker.jsx";
import Interest from "./Interest.jsx";
import ViewingGroups from "./ViewingGroups.jsx";
import ViewingCoordination from "./ViewingCoordination.jsx";
import { useHouseRules, HouseRulesFacts, NoticeConfirm, noticeShort } from "./HouseRules.jsx";
import { CalendarFact, CalendarReviewed, REVIEWABLE } from "./Calendar.jsx";
import { heardLabel } from "../../site/requirements.js";
import { bookingMode, searchGate, fillEmpty } from "./quick-actions.js";

// Spec §5: a viewing from the request to its outcome, and the team's own bookings (C14).
const TABS = { requests: "Requests", upcoming: "Upcoming", outcome: "Needs outcome", past: "Past" };
const EMPTY = {
  requests: "No requests waiting. Requests from the website appear here until they are confirmed or cancelled.",
  upcoming: "No confirmed viewings coming up. Confirm a request, or use New viewing for a booking by phone.",
  outcome: "Nothing to close. Confirmed viewings appear here once their time has passed, to record how they went.",
  past: "No past viewings yet. Completed, no-show and cancelled viewings appear here.",
};
const listingOf = v => v.listing_title || v.listing_ref || "General enquiry / valuation";
const tel = p => p.replace(/[^\d+]/g, "");
const Msg = ({ m }) => m && <p role={m.ok ? "status" : "alert"} className={m.ok ? "ok" : "err"}>{m.text}</p>;
// SAP-09: why New viewing for a search cannot book this house yet (quick-actions.js bookingMode).
const WAIT = { checking: "Checking who advertises this property…",
  unknown: "Could not check who advertises this property, so it cannot be booked from here.",
  blocked: "Another agency advertises this property, and agreeing a time with everyone is switched off here. Agree the time with the agency first.",
  inactive: "This search is not active. Reopen it to arrange a viewing.",
  mismatch: "This property does not fit this search: one is to buy and the other to rent. Choose another property." };
// VIS-08: the two stages that are dates beside the status (stageOf), named only once the server reports the cycle on.
const STAGE = { reminded: ["Reminded", "positive"], feedback: ["Feedback received", "positive"] };
const CHANNEL = { phone: "Phone", email: "Email", whatsapp: "WhatsApp", in_person: "In person" };
// VIS-04: the team's next step after each decision, shown once the server reports the follow-up on (follow_up). The
// first two leave a task in the Inbox; Not interested asks nothing, and no decision closes a search or rejects a match.
const NEXT = { proceed: "Take their offer or application", more_info: "Send them what they asked for",
  not_interested: "None. This does not close their search or reject a match." };
const Badge = ({ v, cycle }) => {
  const k = cycle ? stageOf(v) : v.status, [t, tone] = STAGE[k] ?? VIEWING_STATUS[k] ?? [k, "neutral"];
  return <span className={`badge ${tone}`}>{t}</span>;
};
// A refusal once the list has been reloaded: a stale save's "Reload to see them" has been done already.
const refusal = e => e.data?.fields?.notice_confirmed ?? (/Reload to see/.test(e.message)
  ? `${firstSentence(e.message)} This is the latest version; your change was not saved.` : e.message);
const stillThere = (d, id) => !!d?.viewings.some(x => x.id === id);
// VIS-02 (R9): a viewing that counts, or can once it is closed: still active, or gone well in the last 30 days.
const couldCount = v => ["requested", "confirmed"].includes(v.status)
  || (v.status === "completed" && ["proceed", "more_info"].includes(v.outcome) && v.date >= plusDays(jerseyToday(), -30));

// listing: the #/viewings?listing=<id> filter (the listing editor's "Active interest" link). applicant: SAP-09's Book
// viewing from that search (#/viewings?applicant=<id>), which opens New viewing with its contact.
export default function Viewings({ listing, requestedId, applicant }) {
  const forSearch = /^[1-9]\d{0,15}$/.test(applicant ?? "") ? applicant : null;
  const [tab, setTab] = useState("requests"), [data, setData] = useState(null), [loadErr, setLoadErr] = useState(null);
  const [sel, setSel] = useState(null), [msg, setMsg] = useState(null), [creating, setCreating] = useState(!!forSearch);
  const [interest, setInterest] = useState(null), [interestErr, setInterestErr] = useState(null);
  const [focusTo, setFocusTo] = useState(null), [counts, setCounts] = useState({});
  // notes: the open viewing's notes; step: its open outcome or reschedule form; form: New viewing; interest: the open
  // form of the interest card.
  const [dirty, setDirty] = useState({ notes: false, step: false, form: false, interest: false });
  const seq = useRef(0), iseq = useRef(0), headRef = useRef(null), listRef = useRef(null), detailRef = useRef(null), newBtn = useRef(null);
  // A viewing that a refused action moved out of this tab while its notes were still unsaved: it stays open (as last
  // read) so the notes can be saved, instead of being dropped with it.
  const pinned = useRef(null);
  const linked = requestedId != null;
  const initialLinked = useRef(linked);
  const filter = listing ? `&listing_id=${encodeURIComponent(listing)}` : "";

  // VIS-02: the listing's interest card (and its title), read again with every list load: any change to a viewing can
  // change who counts.
  const loadInterest = () => {
    const n = ++iseq.current;
    return api(`/admin/listings/${encodeURIComponent(listing)}/interest`).then(d => {
      if (n === iseq.current) { setInterest(d); setInterestErr(null); }
    }, e => { if (n === iseq.current) setInterestErr(e.message); });
  };
  // Resolves to the list read (undefined when it failed or a newer read superseded it), once the card is read too.
  const load = (t = tab, followLinked = true) => {
    const n = ++seq.current;
    if (linked && (!/^[1-9]\d*$/.test(requestedId) || !Number.isSafeInteger(Number(requestedId)))) {
      setData(null); setLoadErr("Invalid viewing ID"); return Promise.resolve();
    }
    const list = Promise.all([api(`/admin/viewings?tab=${t}${filter}`),
      linked ? api(`/admin/viewings/${encodeURIComponent(requestedId)}`).catch(error => {
        if(error.status===404&&!initialLinked.current)return null;
        throw error;
      }) : Promise.resolve(null)]).then(([d, exact]) => {
      if (n !== seq.current) return;
      if (exact && initialLinked.current && exact.tab !== t) {
        if (!followLinked) { setLoadErr("This viewing changed while opening. Try again."); return; }
        setTab(exact.tab); return load(exact.tab, false);
      }
      if (exact && exact.tab === t && !d.viewings.some(v => v.id === exact.viewing.id))
        d = { ...d, viewings: [exact.viewing, ...d.viewings] };
      const selectLinked = initialLinked.current && exact;
      initialLinked.current = false;
      setData(d); setCounts(d.counts); setLoadErr(null);
      setSel(id => selectLinked ? exact.viewing.id : (stillThere(d, id) || id === pinned.current?.id ? id : d.viewings[0]?.id ?? null));
      if (selectLinked) setFocusTo({ to: "detail" });
      return d;
    }, e => { if (n === seq.current) setLoadErr(e.message); });
    return listing ? Promise.all([list, loadInterest()]).then(([d]) => d) : list;
  };
  useEffect(() => { load(); }, []);
  const onDirty = useCallback((k, b) => setDirty(d => (d[k] === b ? d : { ...d, [k]: b })), []);
  useEffect(() => { setUnsaved(dirty.notes || dirty.step || dirty.form || dirty.interest); }, [dirty]);
  useEffect(() => () => setUnsaved(false), []);
  // Typed notes, a chosen outcome or new time go with the open viewing: switching to another one asks first (the New
  // viewing form stays open).
  const leaveDetail = () => !(dirty.notes || dirty.step)
    || confirm(`You have ${dirty.step ? "unsaved changes to this viewing" : "unsaved notes"}. Leave without saving them?`);
  // focusTo: {to: "detail" | "list" | "heading"}, a new object each time, once the list it applies to is shown.
  useEffect(() => {
    if (!focusTo) return;
    (focusTo.to === "detail" ? detailRef.current : focusTo.to === "list"
      ? listRef.current?.querySelector("[aria-current=true]") ?? headRef.current : headRef.current)?.focus();
  }, [focusTo]);

  const show = t => {
    if (t === tab || !leaveDetail()) return;
    pinned.current = null; setTab(t); setData(null); setSel(null); setMsg(null); setLoadErr(null); load(t);
  };
  const pick = id => { if (id !== sel && leaveDetail()) { pinned.current = null; setSel(id); } };

  // One change to viewing v (an action, notes or the delete), then the list again. The focus follows the viewing when it
  // is still in this tab, else the next one in the list. Resolves to the error text, or null.
  // A refusal that leaves v out of the reloaded tab (someone else confirmed or cancelled it meanwhile) keeps v open when
  // it has unsaved notes (the detail says why); otherwise the message shows above the list, which takes the focus.
  const send = async (v, call, { done, notes, refocus = true }) => {
    const list = data.viewings, i = list.findIndex(x => x.id === v.id), next = (list[i + 1] ?? list[i - 1])?.id ?? null;
    setMsg(null);
    try { await call(); }
    catch (e) {
      const text = refusal(e);
      if (notes !== undefined) pinned.current = v;
      const d = await load();
      if (d && !stillThere(d, v.id)) {
        if (notes !== undefined) { setSel(v.id); setFocusTo({ to: "detail" }); }
        else { pinned.current = null; setMsg({ text }); setFocusTo({ to: "list" }); }
      } else pinned.current = null;
      return e.data?.code ? { text, code: e.data.code } : text; // VIS-12: a calendar refusal keeps its code
    }
    pinned.current = null;
    // The typed notes, saved after the action (the action itself would drop them).
    let m = { ok: true, text: done };
    if (notes !== undefined) await api(`/admin/viewings/${v.id}`, { method: "PUT", body: { notes } })
      .catch(e => { m = { text: `${done} The notes weren't saved: ${e.message}` }; });
    const d = await load();
    if (d) {
      const stays = stillThere(d, v.id);
      setSel(stays ? v.id : stillThere(d, next) ? next : d.viewings[0]?.id ?? null);
      if (refocus || !stays) setFocusTo({ to: stays ? "detail" : "list" });
    }
    setMsg(m);
    return null;
  };
  const put = (v, body) => () => api(`/admin/viewings/${v.id}`, { method: "PUT", body });
  const act = (v, action, extra, opts) => send(v, put(v, { action, updated_at: v.updated_at, ...extra }), opts);
  const saveNotes = (v, notes) => send(v, put(v, { notes }), { done: "Notes saved.", refocus: false });
  const remove = v => confirm(`Delete the viewing of ${v.name}? This can't be undone.`)
    && send(v, () => api(`/admin/viewings/${v.id}`, { method: "DELETE" }), { done: "Viewing deleted." });
  // VIS-02 (R9): a person the team took out of the count, back in from one of their viewings.
  const recount = v => send(v, () => api(`/admin/viewings/${v.id}/interest`, { method: "PUT", body: { action: "restore" } }),
    { done: `${v.name} counts again.` });

  const booked = async (id, text) => {
    setCreating(false);
    // Unsaved notes on the open viewing stay unless the person lets them go; the booking is in Upcoming either way.
    // Kept: the open viewing stays (a reload keeps it selected) and the list and counters take in the booking.
    if (!leaveDetail()) {
      await load();
      setMsg({ ok: true, text: `${text} It's in Upcoming.` });
      requestAnimationFrame(() => newBtn.current?.focus());
      return;
    }
    pinned.current = null; setTab("upcoming"); setData(null); setSel(id); setLoadErr(null);
    const d = await load("upcoming");
    if (d && stillThere(d, id)) { setSel(id); setFocusTo({ to: "detail" }); } else setFocusTo({ to: "heading" });
    setMsg({ ok: true, text });
  };
  const closeForm = () => { setCreating(false); setFocusTo(null); requestAnimationFrame(() => newBtn.current?.focus()); };
  const v = data?.viewings.find(x => x.id === sel) ?? (data && pinned.current?.id === sel ? pinned.current : null);
  const groups = !data ? [] : tab !== "upcoming" ? [[null, data.viewings]]
    : Object.entries(data.viewings.reduce((a, x) => ((a[x.date] ||= []).push(x), a), {}));
  const cycle = !!data?.cycle, clock = jerseyNow(); // VIS-08

  return <section aria-labelledby="t-views">
    <div className="head"><h1 id="t-views" ref={headRef} tabIndex={-1}>Viewings</h1>
      {!creating && <button type="button" ref={newBtn} className="btn" onClick={() => { setCreating(true); setMsg(null); }}>New viewing</button>}</div>
    {linked && <p className="view-filter"><a href="#/viewings">Show all viewings</a></p>}
    {listing && <p className="view-filter">Only the viewings of <a href={`#/p/${encodeURIComponent(listing)}`}>{interest ? `${interest.title} (${listing})` : listing}</a>.{" "}
      <a href="#/viewings">Show all viewings</a></p>}
    {/* The card's changes read the list again too; the list's last message is about something else by then. */}
    {listing && <Interest data={interest} error={interestErr} reload={() => { setMsg(null); return load(); }} onDirty={onDirty} />}
    {creating && <NewViewing listing={listing} applicant={forSearch} coordination={data ? !!data.coordination : undefined}
      onBooked={booked} onClose={closeForm} onDirty={onDirty} />}
    {/* VIS-14: houses with several open requests, once the server reports it on. */}
    {data?.groups && tab === "requests" && <ViewingGroups listing={listing} onChanged={() => load()} />}
    <div className="seg" role="group" aria-label="Viewings">{Object.entries(TABS).map(([k, t]) =>
      <button key={k} type="button" aria-pressed={tab === k} onClick={() => show(k)}>{t}<span className="count">{counts[k] ?? ""}</span></button>)}</div>
    <Msg m={msg} />
    {loadErr && <p role="alert" className="err">{loadErr} <button type="button" className="linkish" onClick={() => load()}>Try again</button></p>}
    {!data ? !loadErr && <p>Loading viewings…</p>
      : !data.viewings.length && !v ? <p className="empty card">{listing ? `No viewings of this listing in ${TABS[tab]}.` : EMPTY[tab]}</p>
      : <div className="inbox">
        <div ref={listRef} className="inbox-list">{groups.map(([date, rows]) => <div key={date ?? "all"}>
          {date && <h2 className="day-head" id={`d-${date}`}>{fmtDay(date, true)}</h2>}
          <ul {...(date ? { "aria-labelledby": `d-${date}` } : { "aria-label": `${TABS[tab]} viewings` })}>{rows.map(x => <li key={x.id}>
            <button type="button" aria-current={x.id === sel ? "true" : undefined} onClick={() => pick(x.id)}>
              <span className="who">{x.name}</span>
              <span className="muted num">{tab === "upcoming" ? `${x.time}-${x.end_time}` : `${fmtDay(x.date)} · ${x.time}`}</span>
              <span className="what">{listingOf(x)}</span>
              {tab === "past" ? <Badge v={x} cycle={cycle} /> : <span className="muted">{x.negotiator_name ?? "No negotiator"}</span>}
              {cycle && tab === "upcoming" && (x.reminded_at ? <span><Badge v={x} cycle /></span>
                : reminderDue(x, clock) && <span><span className="badge attention">Reminder due</span></span>)}
            </button></li>)}</ul>
        </div>)}</div>
        {v && <Detail key={v.id} v={v} gone={!stillThere(data, v.id) ? TABS[tab] : null} ended={tab === "outcome"} filtered={listing === v.listing_id} headRef={detailRef}
          count={listing === v.listing_id ? interest?.active_interest ?? null : undefined} cycle={cycle} due={cycle && reminderDue(v, clock)}
          followUp={!!data.follow_up} coordination={!!data.coordination} send={send}
          act={act} saveNotes={saveNotes} remove={remove} recount={recount} onDirty={onDirty} />}
      </div>}
  </section>;
}

// gone: the tab v has just left (see send); only its notes can still be saved. count: the listing's interest when the
// screen reads it already (filtered by v's listing; null while it loads), else undefined and read here.
// cycle: VIS-08 is on (reminders, feedback and the notice asked again on Confirm); due: a reminder is due.
// followUp: VIS-04 is on (a decision to proceed or to ask for more leaves a task in the Inbox).
// coordination: VIS-17 is on (a time agreed with several people); send: the list's reload after one of its changes.
function Detail({ v, gone, ended, filtered, headRef, count, cycle, due, followUp, coordination, send, act, saveNotes, remove, recount, onDirty }) {
  const [agreeing, setAgreeing] = useState(false); // VIS-17: a proposal is open, so Confirm would skip the others
  const [notes, setNotes] = useState(v.notes ?? ""), [open, setOpen] = useState(null); // open: "complete" | "reschedule" | "remind" | "feedback"
  const [err, setErr] = useState(null), [interest, setInterest] = useState(null), [refresh, setRefresh] = useState(0);
  const [agreed, setAgreed] = useState(false), [calendar, setCalendar] = useState(null), [reviewed, setReviewed] = useState(false);
  const attempt = useRef(null); // VIS-12: the slot of the confirm or move under way
  const busy = useRef(false), notesRef = useRef(null), opener = useRef(null);
  const house = useHouseRules(v.listing_id, refresh); // VIS-10: read again after a refused change
  const notesDirty = notes.trim() !== (v.notes ?? "");
  useEffect(() => { onDirty("notes", notesDirty); }, [notesDirty]);
  useEffect(() => () => onDirty("notes", false), []);
  // C10's count for the listing: read with the listing, and again after each change to this viewing or its place in
  // the count (VIS-02).
  const own = count === undefined;
  useEffect(() => {
    if (!v.listing_id || !own) return;
    let live = true;
    api(`/admin/listings/${v.listing_id}/interest`).then(d => live && setInterest(d.active_interest), () => {});
    return () => { live = false; };
  }, [v.listing_id, v.updated_at, v.status, v.interest_removed_at, own]);

  // Presses while a request is under way are ignored (the buttons stay enabled, so they keep the focus).
  const run = async (fn, after) => {
    if (busy.current) return;
    busy.current = true; setErr(null);
    const e = await fn();
    busy.current = false;
    setCalendar(e?.code ? { code: e.code, slot: attempt.current } : null); setReviewed(false);
    if (e) { setErr(e.text ?? e); setRefresh(x => x + 1); } else after?.();
  };
  const withNotes = done => ({ done, notes: notesDirty ? notes : undefined });
  // VIS-08: a request sooner than a tenanted house's notice is confirmed only once staff say access is agreed (VIS-10).
  const short = cycle && v.status === "requested" && noticeShort(house, v);
  // VIS-12: staff's own check of the negotiator's Google Calendar, after a refusal that asks for it. It names the slot it
  // was asked for (M7): another negotiator, day or time is not covered and is checked again.
  const checked = () => (reviewed && REVIEWABLE.includes(calendar?.code) ? { calendar_reviewed: calendar.slot } : {});
  const slotOf = x => ({ negotiator_id: x.negotiator_id, date: x.date, time: x.time });
  const forgetCheck = () => { setCalendar(null); setReviewed(false); };
  const confirmIt = () => (short && !agreed ? setErr("Confirm that access is agreed with the tenant, or reschedule to a later time")
    : (attempt.current = slotOf(v), run(() => act(v, "confirm", { ...(short ? { notice_confirmed: true } : {}), ...checked() }, withNotes("Confirmed. It's in Upcoming now.")))));
  const remind = channel => run(() => act(v, "remind", { channel }, withNotes("Marked as reminded.")), () => setOpen(null));
  const tasked = o => followUp && ["proceed", "more_info"].includes(o); // VIS-04: this answer leaves a task
  const feedback = body => run(() => act(v, "feedback", body,
    withNotes(tasked(body.outcome) ? "Feedback saved. A follow-up task is in the Inbox." : "Feedback saved.")), () => setOpen(null));
  const noShow = () => run(() => act(v, "no_show", {}, withNotes("Marked as a no-show. It's in Past now.")));
  const cancel = () => confirm(`Cancel the viewing with ${v.name} on ${fmtDay(v.date, true)} at ${v.time}? Its time becomes free again.`)
    && run(() => act(v, "cancel", {}, withNotes("Viewing cancelled. Its time is free again.")));
  const complete = body => run(() => act(v, "complete", body,
    withNotes(tasked(body.outcome) ? "Outcome saved. It's in Past now, with a follow-up task in the Inbox."
      : body.outcome ? "Outcome saved. It's in Past now." : "Marked completed. It's in Past, waiting for their answer.")));
  const reschedule = slot => (attempt.current = slotOf(slot), run(() => act(v, "reschedule", { ...slot, ...checked() },
    withNotes(`Moved to ${fmtDay(slot.date, true)} at ${slot.time}.`)), () => setOpen(null)));
  const toggle = (k, e) => { opener.current = e.currentTarget; setOpen(o => (o === k ? null : k)); setErr(null); };
  const close = () => { setOpen(null); setErr(null); opener.current?.focus(); };

  const subject = encodeURIComponent(`Your viewing: ${listingOf(v)}`);
  const n = own ? interest : count;
  const active = !gone && (v.status === "requested" || v.status === "confirmed");
  const awaiting = cycle && !gone && v.status === "completed" && !v.outcome; // held, the client's answer still to come
  return <article className="card inbox-detail" aria-labelledby="v-name">
    <div className="head"><div>
      <h2 id="v-name" ref={headRef} tabIndex={-1}>{v.name} <Badge v={v} cycle={cycle} /></h2>
      <p className="muted">Added {fmtDate(v.created_at)}</p></div>
      <div className="inline">
        {active && v.status === "requested" && !agreeing && <button type="button" className="btn" onClick={confirmIt}>Confirm</button>}
        {active && v.status === "confirmed" && ended && <>
          <button type="button" className="btn" aria-expanded={open === "complete"} onClick={e => toggle("complete", e)}>Mark completed</button>
          <button type="button" className="btn ghost" onClick={noShow}>No-show</button></>}
        {cycle && active && v.status === "confirmed" && !ended && !v.reminded_at
          && <button type="button" className="btn" aria-expanded={open === "remind"} onClick={e => toggle("remind", e)}>Mark reminded</button>}
        {awaiting && <button type="button" className="btn" aria-expanded={open === "feedback"} onClick={e => toggle("feedback", e)}>Record feedback</button>}
        {active && <button type="button" className="btn ghost" aria-expanded={open === "reschedule"} onClick={e => toggle("reschedule", e)}>Reschedule</button>}
      </div></div>
    {err && <p role="alert" className="err">{err}</p>}
    {active && REVIEWABLE.includes(calendar?.code) && <CalendarReviewed checked={reviewed} onChange={setReviewed} />}
    {gone && <p className="warn" role="note">This viewing has changed and is no longer in {gone}. Your notes aren't saved yet:
      save them below, then choose another viewing.</p>}
    {/* VIS-02 (R9): out of the count until the team counts them again, whatever happens to the viewing meanwhile. Said
        above the outcome form, on a viewing that can still count. */}
    {v.interest_removed_at && couldCount(v) && <div className="warn uncounted" role="note">
      <p>Not counted in this listing's interest:</p><p className="meta">{[INTEREST_REASON[v.interest_reason], v.interest_note,
        fmtDate(v.interest_removed_at)].filter(Boolean).map((fact, i) => <span key={i}>{fact}</span>)}</p>
      {!gone && v.listing_id && <button type="button" className="btn ghost sm" onClick={() => run(() => recount(v))}>Count again</button>}</div>}
    {active && short && <NoticeConfirm house={house} checked={agreed} onChange={b => { setAgreed(b); setErr(null); }} />}
    {active && due && <p className="warn" role="note">This viewing is in less than 24 hours and {v.name} has not been reminded yet.</p>}
    {active && open === "complete" && <OutcomeForm waiting={cycle} followUp={followUp} onSave={complete} onClose={close} onDirty={onDirty} />}
    {active && open === "remind" && <RemindForm v={v} onSave={remind} onClose={close} onDirty={onDirty} />}
    {awaiting && open === "feedback" && <OutcomeForm feedback followUp={followUp} onSave={feedback} onClose={close} onDirty={onDirty} />}
    {active && open === "reschedule" && <RescheduleForm v={v} house={house} refresh={refresh} onSave={reschedule} onClose={close} onDirty={onDirty} onSlot={forgetCheck} />}
    {coordination && active && <ViewingCoordination v={v} house={house} onOpen={setAgreeing}
      saved={text => run(() => send(v, async () => {}, withNotes(text)))} />}
    <dl className="kv">
      <div><dt>Listing</dt><dd>{v.listing_id ? <a href={`#/p/${v.listing_id}`}>{listingOf(v)}</a>
        : v.listing_ref ? <>{listingOf(v)} <span className="muted">({v.listing_ref}, listing deleted)</span></> : listingOf(v)}</dd></div>
      <div><dt>When</dt><dd className="num">{fmtDay(v.date, true)} · {v.time}-{v.end_time}</dd></div>
      <div><dt>Negotiator</dt><dd>{v.negotiator_name ?? "No negotiator"}</dd></div>
      <div><dt>Viewing</dt><dd>{v.kind}</dd></div>
      {v.heard && <div><dt>How they heard about us</dt><dd>{heardLabel(v.heard)}</dd></div>}
      <CalendarFact v={v} />
      <HouseRulesFacts house={house} />
      {v.email && <div><dt>Email</dt><dd><a href={`mailto:${v.email}?subject=${subject}`}>{v.email}</a></dd></div>}
      {v.phone && <div><dt>Phone</dt><dd><a href={`tel:${tel(v.phone)}`}>{v.phone}</a></dd></div>}
      {v.listing_id && n != null && <div><dt>Interest in this listing</dt><dd>{filtered ? `${n} ${n === 1 ? "person" : "people"} interested`
        : <a href={`#/viewings?listing=${v.listing_id}`}>{n} {n === 1 ? "person" : "people"} interested</a>}</dd></div>}
      {cycle && (v.status === "confirmed" || v.reminded_at) && <div><dt>Reminder</dt><dd>{v.reminded_at
        ? [CHANNEL[v.reminded_channel], fmtDate(v.reminded_at), v.reminded_by].filter(Boolean).join(" · ") : "Not reminded yet"}</dd></div>}
      {v.status === "completed" && <div><dt>Outcome</dt><dd>{OUTCOME[v.outcome] ?? (cycle ? "Waiting for their answer" : "Not recorded")}
        {v.outcome_note && <span className="muted"> · {v.outcome_note}</span>}</dd></div>}
      {cycle && v.feedback_at && <div><dt>Feedback received</dt><dd>{fmtDate(v.feedback_at)} · recorded by {v.feedback_by}</dd></div>}
      {followUp && v.status === "completed" && NEXT[v.outcome] && <div><dt>Next step</dt><dd>{NEXT[v.outcome]}</dd></div>}
    </dl>
    <div className="inline">{v.email && <a className="btn ghost sm" href={`mailto:${v.email}?subject=${subject}`}>Reply by email</a>}
      {v.phone && <a className="btn ghost sm" href={`tel:${tel(v.phone)}`}>Call</a>}</div>
    <div className="field"><label htmlFor="v-notes">Internal notes (only staff see these)</label>
      <textarea id="v-notes" ref={notesRef} value={notes} maxLength={4000} onChange={e => setNotes(e.target.value)} placeholder="e.g. Called on Tuesday, prefers Saturday morning" />
      <div className="inline"><button type="button" className="btn sm" disabled={!notesDirty}
        onClick={() => run(() => saveNotes(v, notes), () => notesRef.current?.focus())}>Save notes</button></div></div>
    {!gone && <details className="more"><summary>More</summary><div className="inline">
      {active && v.status === "confirmed" && !ended && <>
        <button type="button" className="btn ghost sm" aria-expanded={open === "complete"} onClick={e => toggle("complete", e)}>Mark completed</button>
        <button type="button" className="btn ghost sm" onClick={noShow}>No-show</button></>}
      {active && <button type="button" className="btn ghost sm danger" onClick={cancel}>Cancel viewing</button>}
      <button type="button" className="btn ghost sm danger" onClick={() => run(() => remove(v) || null)}>Delete viewing</button>
    </div></details>}
  </article>;
}

// C9: the team's outcome of a completed viewing, with an optional reason.
// The open step's choice counts as unsaved, as notes do: once made, until saved or closed.
const useStepDirty = (onDirty, dirty) => {
  useEffect(() => { onDirty("step", dirty); }, [dirty]);
  useEffect(() => () => onDirty("step", false), []);
};

// VIS-08: waiting adds "No answer yet" (the viewing is completed and the answer recorded later); feedback is that later
// step, the same three answers for a viewing already completed.
function OutcomeForm({ onSave, onClose, onDirty, waiting = false, feedback = false, followUp = false }) {
  const [outcome, setOutcome] = useState(null), [note, setNote] = useState(""), [err, setErr] = useState(null);
  const head = useRef(null), first = useRef(null);
  useEffect(() => { head.current?.focus(); }, []);
  useStepDirty(onDirty, !!outcome || !!note.trim());
  const submit = e => {
    e.preventDefault();
    if (!outcome) { setErr("Choose an outcome"); first.current?.focus(); return; }
    onSave({ outcome: outcome === "waiting" ? null : outcome, outcome_note: note.trim() || null });
  };
  return <form className="view-form" onSubmit={submit} aria-labelledby="h-outcome">
    <h3 id="h-outcome" ref={head} tabIndex={-1}>{feedback ? "Record feedback" : "Mark completed"}</h3>
    <fieldset className="choices-set" aria-describedby={err ? "e-outcome" : undefined}><legend>{feedback ? "What did they say?" : "How did it go?"}</legend>
      <div className="choices">{[...OUTCOMES, ...(waiting ? ["waiting"] : [])].map((k, i) => <label key={k} className="check">
        <input type="radio" name="outcome" ref={i ? undefined : first} value={k} checked={outcome === k} onChange={() => { setOutcome(k); setErr(null); }} />
        {OUTCOME[k] ?? "No answer yet"}</label>)}</div>
      {err && <small id="e-outcome" className="err">{err}</small>}</fieldset>
    {followUp && <p className="muted">Proceed and Need more information leave a follow-up task in the Inbox.</p>}
    <label>Reason (optional)<textarea className="short" maxLength={500} value={note} onChange={e => setNote(e.target.value)}
      placeholder="e.g. Wants a second viewing with their partner" /></label>
    <div className="inline"><button className="btn">{feedback ? "Save feedback" : "Save outcome"}</button><button type="button" className="btn ghost" onClick={onClose}>Close</button></div>
  </form>;
}

// VIS-08: the team's own reminder of a confirmed viewing, recorded with how the client was told. Nothing is sent from
// here: AUT-17's email reminder, once it exists, marks the viewing by itself.
function RemindForm({ v, onSave, onClose, onDirty }) {
  const [channel, setChannel] = useState(null), [err, setErr] = useState(null);
  const head = useRef(null), first = useRef(null);
  useEffect(() => { head.current?.focus(); }, []);
  useStepDirty(onDirty, !!channel);
  const submit = e => {
    e.preventDefault();
    if (!channel) { setErr("Choose how you reminded them"); first.current?.focus(); return; }
    onSave(channel);
  };
  return <form className="view-form" onSubmit={submit} aria-labelledby="h-remind">
    <h3 id="h-remind" ref={head} tabIndex={-1}>Mark reminded</h3>
    <p className="muted">Record that you reminded {v.name} of {fmtDay(v.date, true)} at {v.time}. Nothing is sent from here.</p>
    <fieldset className="choices-set" aria-describedby={err ? "e-remind" : undefined}><legend>How did you remind them?</legend>
      <div className="choices">{REMINDER_CHANNELS.map((k, i) => <label key={k} className="check">
        <input type="radio" name="channel" ref={i ? undefined : first} value={k} checked={channel === k} onChange={() => { setChannel(k); setErr(null); }} />
        {CHANNEL[k]}</label>)}</div>
      {err && <small id="e-remind" className="err">{err}</small>}</fieldset>
    <div className="inline"><button className="btn">Save reminder</button><button type="button" className="btn ghost" onClick={onClose}>Close</button></div>
  </form>;
}

function RescheduleForm({ v, house, refresh, onSave, onClose, onDirty, onSlot }) {
  const [slot, setSlot] = useState({ negotiator_id: v.negotiator_id, date: v.date >= jerseyToday() ? v.date : null, time: null });
  const [err, setErr] = useState(null), [agreed, setAgreed] = useState(false);
  const short = noticeShort(house, slot); // VIS-10: sooner than a tenanted house's notice
  const head = useRef(null);
  useEffect(() => { head.current?.focus(); }, []);
  useStepDirty(onDirty, !!slot.time);
  const submit = e => {
    e.preventDefault();
    if (!slot.time) return setErr("Choose a day and a time");
    if (short && !agreed) return setErr("Confirm that access is agreed with the tenant, or choose a later time");
    onSave({ negotiator_id: slot.negotiator_id, date: slot.date, time: slot.time, ...(short ? { notice_confirmed: true } : {}) });
  };
  return <form className="view-form" onSubmit={submit} aria-labelledby="h-resched">
    <h3 id="h-resched" ref={head} tabIndex={-1}>Reschedule</h3>
    <p className="muted">Now {fmtDay(v.date, true)} at {v.time}{v.negotiator_name ? ` with ${v.negotiator_name}` : ""}. Choose the new time.</p>
    <SlotPicker value={slot} onChange={s => { setSlot(s); setErr(null); setAgreed(false); onSlot(); }} own={v} listingId={v.listing_id}
      refresh={refresh} errors={err ? { time: err } : {}} />
    {short && <NoticeConfirm house={house} checked={agreed} onChange={b => { setAgreed(b); setErr(null); }} />}
    <div className="inline"><button className="btn">Save new time</button><button type="button" className="btn ghost" onClick={onClose}>Close</button></div>
  </form>;
}

// C14: a booking taken by phone or in the office, confirmed at once. Email or phone is enough.
// SAP-09, applicant: the search it is for, whose contact fills the form. Then a house another agency advertises is not
// booked: its time is proposed to everyone (VIS-17, coordination: whether it is on) and confirmed only once they accept.
function NewViewing({ listing, applicant, coordination, onBooked, onClose, onDirty }) {
  const [f, setF] = useState({ listing_id: listing ?? "", kind: KINDS[0], name: "", email: "", phone: "", notes: "" });
  const [slot, setSlot] = useState({ negotiator_id: null, date: null, time: null }), [listings, setListings] = useState(null);
  const [errors, setErrors] = useState({}), [msg, setMsg] = useState(null), [busy, setBusy] = useState(false), [refresh, setRefresh] = useState(0);
  const head = useRef(null), form = useRef(null), focusErr = useRef(false);
  // VIS-10: the chosen property's house rules; a time sooner than its notice needs staff to say access is agreed.
  const house = useHouseRules(f.listing_id, refresh), [agreed, setAgreed] = useState(false), short = noticeShort(house, slot);
  const [calendar, setCalendar] = useState(null), [reviewed, setReviewed] = useState(false); // VIS-12, after a refusal
  // SAP-09: person: the search's contact as its record has it (undefined while read, null when it failed); origin: who
  // advertises the chosen house ({ id, value }: value undefined while read, null when it failed); staff: the attending
  // negotiator must accept the proposed time too.
  const [person, setPerson] = useState(), [origin, setOrigin] = useState({ id: null }), [check, setCheck] = useState(0);
  const [staff, setStaff] = useState(false);
  useEffect(() => { head.current?.focus(); api("/admin/listings?slim=1").then(d => setListings(d.listings), e => setMsg({ text: e.message })); }, []);
  useEffect(() => {
    if (!applicant) return;
    let live = true;
    api(`/admin/applicants/${applicant}`).then(d => {
      if (!live) return;
      const p = { name: d.contact.name ?? "", email: d.contact.email ?? "", phone: d.contact.phone ?? "" };
      setPerson({ ...p, operation: d.applicant.operation,
        active: !d.applicant.archived_at && ["active", "needs_review"].includes(d.applicant.search_state) });
      setF(x => fillEmpty(x, p));
    }, e => { if (live) { setPerson(null); setMsg({ text: e.message }); } });
    return () => { live = false; };
  }, [applicant]);
  useEffect(() => {
    if (!applicant || !f.listing_id) return;
    let live = true, id = f.listing_id;
    setOrigin({ id });
    api(`/admin/listings/${encodeURIComponent(id)}/provenance`).then(d => live && setOrigin({ id, value: d.provenance, operation: d.operation }),
      () => live && setOrigin({ id, value: null }));
    return () => { live = false; };
  }, [applicant, f.listing_id, check]);
  const provenance = origin.id === f.listing_id ? origin.value : undefined;
  const gate = applicant ? searchGate(person, origin.id === f.listing_id && f.listing_id ? origin.operation : undefined) : null;
  const mode = gate ?? (applicant ? bookingMode({ listingId: f.listing_id, provenance, coordination }) : "book");
  const typed = k => f[k].trim() !== (person?.[k] ?? "");
  const dirty = !!(typed("name") || typed("email") || typed("phone") || f.notes.trim() || slot.time);
  useEffect(() => { onDirty("form", dirty); }, [dirty]);
  useEffect(() => () => onDirty("form", false), []);
  // After a refused submit, the first highlighted field takes the focus.
  useEffect(() => { if (focusErr.current) { focusErr.current = false; form.current?.querySelector("[aria-invalid=true]")?.focus(); } }, [errors]);

  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const invalid = k => ({ "aria-invalid": errors[k] ? true : undefined, "aria-describedby": errors[k] ? `e-nv-${k}` : undefined });
  const error = k => errors[k] && <small id={`e-nv-${k}`} className="err">{errors[k]}</small>;
  const submit = async e => {
    e.preventDefault();
    if (busy) return;
    if (mode !== "book" && mode !== "propose") return setMsg({ text: WAIT[mode] });
    const local = {};
    if (mode === "book" && !f.name.trim()) local.name = "Enter their name";
    if (mode === "book" && !f.email.trim() && !f.phone.trim()) local.email = "Enter an email address or a phone number";
    if (!slot.time) local.time = "Choose a negotiator, a day and a time";
    if (short && !agreed) local.notice_confirmed = "Confirm that access is agreed with the tenant, or choose a later time";
    if (Object.keys(local).length) { focusErr.current = true; setErrors(local); setMsg({ text: "Please check the highlighted fields." }); return; }
    setBusy(true); setMsg(null);
    const checked = reviewed && REVIEWABLE.includes(calendar?.code) ? { calendar_reviewed: calendar.slot } : {};
    try {
      // The held request opens with its proposal (VIS-17), where each answer is recorded.
      if (mode === "propose") {
        const { id } = await api(`/admin/applicants/${applicant}/viewing-proposals`, { method: "POST", body: { listing_id: f.listing_id,
          kind: f.kind, negotiator_id: slot.negotiator_id, date: slot.date, time: slot.time, staff, ...(short ? { notice_confirmed: true } : {}),
          ...checked } });
        onDirty("form", false); setUnsaved(false);
        location.hash = `#/viewings?viewing=${id}`;
        return;
      }
      const { id } = await api("/admin/viewings", { method: "POST", body: { listing_id: f.listing_id || null, kind: f.kind,
        negotiator_id: slot.negotiator_id, date: slot.date, time: slot.time, name: f.name, email: f.email.trim() || null,
        phone: f.phone.trim() || null, notes: f.notes.trim() || null, ...(short ? { notice_confirmed: true } : {}), ...checked } });
      onBooked(id, `Viewing booked for ${fmtDay(slot.date, true)} at ${slot.time}.`);
    } catch (err) {
      focusErr.current = true; setErrors(err.data?.fields || {}); setMsg({ text: err.message, viewing: err.data?.viewing_id });
      setCalendar(err.data?.code ? { code: err.data.code, slot: { negotiator_id: slot.negotiator_id, date: slot.date, time: slot.time } } : null);
      setReviewed(false);
      // A property can be disabled or its hours changed after these times were read.
      if (err.status === 409 || err.data?.fields?.listing_id || err.data?.fields?.time || err.data?.fields?.notice_confirmed) setRefresh(x => x + 1);
    } finally { setBusy(false); }
  };
  const state = l => (l.archived_at ? " · archived" : l.published ? "" : " · draft");

  return <form ref={form} className="card view-new" onSubmit={submit} aria-labelledby="h-new" noValidate>
    <h2 id="h-new" ref={head} tabIndex={-1}>New viewing</h2>
    {applicant && <p>For the search of {person ? <a href={`#/applicants/${applicant}`}>{person.name}</a>
      : <a href={`#/applicants/${applicant}`}>this applicant</a>}{person === undefined && <span className="muted"> · loading their details…</span>}</p>}
    {mode !== "propose" && <p className="muted">For a booking by phone or in the office. It is confirmed straight away.</p>}
    <div className="grid2">
      <label>Property<select value={f.listing_id} onChange={e => {
        setF(x => ({ ...x, listing_id: e.target.value })); setSlot(s => ({ ...s, date: null, time: null }));
        setErrors(({ listing_id, negotiator_id, date, time, ...x }) => x); setMsg(null);
      }} {...invalid("listing_id")}>
        <option value="">General enquiry / valuation</option>
        {listings?.map(l => <option key={l.id} value={l.id}>{l.title} ({l.id}){state(l)}</option>)}
        {!listings && f.listing_id && <option value={f.listing_id}>{f.listing_id}</option>}
      </select>{error("listing_id")}</label>
      <label>Viewing type<select value={f.kind} onChange={set("kind")} {...invalid("kind")}>
        {KINDS.map(k => <option key={k}>{k}</option>)}</select>{error("kind")}</label>
    </div>
    {mode === "checking" && <p role="status" className="muted">{WAIT.checking}</p>}
    {mode === "unknown" && <p role="alert" className="err">{WAIT.unknown}{" "}
      <button type="button" className="linkish" onClick={() => setCheck(n => n + 1)}>Try again</button></p>}
    {["blocked", "inactive", "mismatch"].includes(mode) && <p className="warn" role="note">{WAIT[mode]}</p>}
    {mode === "propose" && <p className="warn" role="note">Advertised by {provenance.labels?.join(", ") || "another agency"}. This time is held
      as a request, not booked: it is confirmed only once the client and the agency accept. Record their answers on the viewing.
      Nothing is sent from here.</p>}
    <HouseRulesFacts house={house} own />
    <SlotPicker value={slot} onChange={s => { setSlot(s); setAgreed(false); setCalendar(null); setReviewed(false); setErrors(({ negotiator_id, date, time, notice_confirmed, ...x }) => x); }}
      listingId={f.listing_id} refresh={refresh} errors={errors} />
    {short ? <NoticeConfirm house={house} checked={agreed} error={errors.notice_confirmed} id="e-nv-notice_confirmed"
      onChange={b => { setAgreed(b); setErrors(({ notice_confirmed, ...x }) => x); }} /> : error("notice_confirmed")}
    {mode === "propose" ? <>
      <p>Client: <strong>{person?.name}</strong>{[person?.email, person?.phone].filter(Boolean).map(x => ` · ${x}`)}
        <span className="muted"> (from their record)</span></p>
      <fieldset className="choices-set"><legend>Who must accept</legend>
        <div className="choices">
          <label className="check"><input type="checkbox" checked disabled /> Client and the advertising agency (always)</label>
          <label className="check"><input type="checkbox" checked={staff} onChange={e => setStaff(e.target.checked)} /> Negotiator (attending)</label>
        </div></fieldset>
    </> : <>
      <div className="grid2">
        <label>Name<input value={f.name} maxLength={120} autoComplete="off" onChange={set("name")} {...invalid("name")} />{error("name")}</label>
        <label>Email<input type="email" value={f.email} maxLength={254} autoComplete="off" onChange={set("email")} {...invalid("email")} />{error("email")}</label>
        <label>Phone<input type="tel" value={f.phone} maxLength={40} autoComplete="off" onChange={set("phone")} {...invalid("phone")} />{error("phone")}</label>
      </div>
      <p className="muted">An email address or a phone number is enough.</p>
      <label>Internal notes (optional)<textarea className="short" value={f.notes} maxLength={4000} onChange={set("notes")} /></label>
    </>}
    {REVIEWABLE.includes(calendar?.code) && <CalendarReviewed checked={reviewed} onChange={setReviewed} />}
    <div className="inline"><button className="btn">{mode === "propose" ? (busy ? "Proposing…" : "Propose this time") : busy ? "Booking…" : "Book viewing"}</button>
      <button type="button" className="btn ghost" onClick={onClose}>Close</button></div>
    <Msg m={msg} />
    {msg?.viewing && <p><a href={`#/viewings?viewing=${msg.viewing}`}>Open the viewing already held</a></p>}
  </form>;
}
