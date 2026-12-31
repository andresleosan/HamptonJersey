import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { firebaseSignOut } from "./firebase.js";
import Login from "./Login.jsx";
import AccessReauth from "./AccessReauth.jsx";
import Triage from "./Triage.jsx";
import AgencyProposal from "./AgencyProposal.jsx";
import MatchChecks from "./MatchChecks.jsx";
import Inbox from "./Inbox.jsx";
import BrowserAlerts from "./BrowserAlerts.jsx";
import Applicants from "./Applicants.jsx";
import NewApplicant from "./NewApplicant.jsx";
import ApplicantDetail from "./ApplicantDetail.jsx";
import Review from "./Review.jsx";
import Shortlisted from "./Shortlisted.jsx";
import Queue from "./Queue.jsx";
import Listings from "./Listings.jsx";
import ListingEditor from "./ListingEditor.jsx";
import Viewings from "./Viewings.jsx";
import Sales from "./Sales.jsx";
import SaleDetail from "./SaleDetail.jsx";
import Rentals, { Landlord, NewRental } from "./Rentals.jsx";
import RentalDetail from "./RentalDetail.jsx";
import RentImport from "./RentImport.jsx";
import Statement from "./Statement.jsx";
import RentalAccounting from "./RentalAccounting.jsx";
import OwnerReport from "./OwnerReport.jsx";
import OwnerRequests from "./OwnerRequests.jsx";
import BackupRun from "./BackupRun.jsx";
import Insights from "./Insights.jsx";
import WeeklyInsights from "./WeeklyInsights.jsx";
import Availability from "./Availability.jsx";
import Users from "./Users.jsx";
import Advertisers from "./Advertisers.jsx";
import Channels from "./Channels.jsx";
import { createAdvertiserSession } from "./advertiserSession.js";
import Tours from "./Tours.jsx";
import Automations from "./Automations.jsx";
import Messages from "./Messages.jsx";
import LegalTerms from "./LegalTerms.jsx";
import PrivacyRequests from "./PrivacyRequests.jsx";
import { confirmLeave } from "./unsaved.js";
import { fmtDate } from "./format.js";
import { usePoll } from "./poll.js";
const Email = lazy(() => import("./Email.jsx"));
const Work = lazy(() => import("./Work.jsx"));
const DemandCampaigns = lazy(() => import("./DemandCampaigns.jsx"));

function useHash(pending, onBlocked, confirmed) {
  const [hash, setHash] = useState(location.hash);
  const accepted = useRef(location.hash);
  useEffect(() => {
    const f = () => {
      // A hash entered directly or reached with Back skips the click guard. Keep unsaved drafts on linked notices.
      const clicked = confirmed.current === location.hash;
      confirmed.current = null;
      const linked = [accepted.current, location.hash].some(h => h.startsWith("#/inbox/"));
      if (pending.current || (linked && !clicked && !confirmLeave())) {
        history.replaceState(null, '', location.pathname + location.search + accepted.current);
        if (pending.current) onBlocked(true);
        return;
      }
      accepted.current = location.hash; setHash(location.hash);
    };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, [pending, onBlocked, confirmed]);
  return hash;
}

// R17, regrouped on 11-dic-2026 (Luis): the sections in menus by area, with Inbox and Insights at hand. A menu opens on its
// button; Escape or a click elsewhere closes it; Escape and choosing a page give the focus back to its button, which is
// marked while one of its pages is open and carries the sum its caller gives (badge). A long menu (Settings) is split
// into titled groups. Each item: [hash key, label, ...badges as [count, screen-reader word, title?]].
const Count = ([n, sr, title]) => n > 0 && <span key={sr} className="count" title={title}>{n}<span className="sr"> {sr}</span></span>;
function NavMenu({ id, label, current, groups, badge, className = "" }) {
  const [open, setOpen] = useState(false), box = useRef(null), button = useRef(null);
  const keys = groups.flatMap(g => g.items.map(([k]) => k));
  useEffect(() => {
    if (!open) return;
    const away = e => { if (!box.current.contains(e.target)) setOpen(false); };
    const key = e => { if (e.key === "Escape") { setOpen(false); button.current.focus(); } };
    addEventListener("pointerdown", away);
    addEventListener("keydown", key);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", key); };
  }, [open]);
  useEffect(() => setOpen(false), [current]); // another page, however it was reached, closes it
  return <div className={`navmenu ${className}`.trim()} ref={box} onBlur={e => { if (e.relatedTarget && !box.current.contains(e.relatedTarget)) setOpen(false); }}>
    <button ref={button} type="button" aria-expanded={open} aria-controls={id}
      aria-current={keys.includes(current) ? "true" : undefined} onClick={() => setOpen(o => !o)}>{label}{badge && Count(badge)}</button>
    <div id={id} className="menu" hidden={!open}>{groups.map(g => <div key={g.title ?? id} role={g.title ? "group" : undefined} aria-label={g.title}>
      {g.title && <span className="menu-head" aria-hidden="true">{g.title}</span>}
      {g.items.map(([k, t, ...badges]) => <a key={k} href={`#/${k}`} aria-current={current === k ? "page" : undefined}
        onClick={() => { setOpen(false); button.current.focus(); }}>{t}{badges.map(Count)}</a>)}</div>)}</div>
  </div>;
}
// ADM-17: Legal terms joins Settings when the counts say its switch is on (legal); PRE-12's Privacy requests the same (privacy).
// AUT-01: stalled, how many automations have stopped, is counted on Settings and on Automations.
const settingsGroups = ({ stalled, legal, privacy }) => [
  { title: "Team", items: [["users", "Users"]] },
  { title: "Automation", items: [["automations", "Automations", [stalled, "stopped"]]] },
  { title: "Properties", items: [["availability", "Availability"], ["tours", "3D tours"]] },
  { title: "Legal & privacy", items: [...(legal ? [["legal", "Legal terms"]] : []),
    ...(privacy !== undefined ? [["privacy", "Privacy requests", [privacy, "open"]]] : [])] },
].filter(g => g.items.length);

export default function App() {
  const [advertiserSession] = useState(createAdvertiserSession);
  const [me, setMe] = useState(undefined); // undefined = checking, null = signed out
  const [expired, setExpired] = useState(false);
  const [reauth, setReauth] = useState(false); // PRE-06: Access's security sign-in expired
  const blocked = expired || reauth;
  const [counts, setCounts] = useState({});
  const [taskPending, setTaskPending] = useState(false), [pendingNavigation, setPendingNavigation] = useState(false);
  const pendingRef = useRef(false); pendingRef.current = taskPending;
  const confirmedLink = useRef(null);
  const hash = useHash(pendingRef, setPendingNavigation, confirmedLink);
  useEffect(() => {
    api("/me").then(d => setMe(d.email), () => setMe(null));
    const f = () => setExpired(true), g = () => setReauth(true);
    addEventListener("hs:signed-out", f);
    addEventListener("hs:access-reauth", g);
    return () => { removeEventListener("hs:signed-out", f); removeEventListener("hs:access-reauth", g); };
  }, []);

  const [path, query] = hash.replace(/^#\/?/, "").split("?");
  const [section, arg, sub] = path.split("/");
  const notice = /^inbox\/notice\/[1-9]\d*$/.test(path) && Number.isSafeInteger(Number(sub)) ? Number(sub) : null;
  const inboxCategory = /^inbox\/(new_applicant|matched|viewing)$/.test(path) ? arg : "";
  // BUS-26: Channels took the place of Advertisers in the menu; the directory is reached from it and by its address.
  const current = (section === "p" && arg) || section === "queue" ? "listings" : section === "advertisers" ? "channels" : ["work", "triage", "channels", "email", "messages", "applicants", "review", "shortlisted", "listings", "viewings", "sales", "rentals", "insights", "availability", "users", "tours", "automations", "legal"].includes(section) || (section === "privacy" && "privacy" in counts) ? section : "";
  // The Inbox counter in the navigation: every 30 s while signed in and the tab is visible. On the Inbox itself,
  // the page's own poll brings the counts (onCounts).
  const loadCounts = useCallback(() => api("/admin/notifications/counts").then(setCounts, () => {}), []);
  usePoll(loadCounts, me && !blocked && current !== "" ? 30000 : null);

  // The sticky bar's height (it wraps on phones) for `scroll-padding-top`: a focused field never lands under it.
  const bar = useRef(null);
  useEffect(() => {
    if (!bar.current) return;
    const element=bar.current;
    const measure=()=>{
      // At high zoom a wrapped bar can occupy the viewport. Let it scroll away then.
      element.style.position=element.getBoundingClientRect().height>window.innerHeight/2?'static':'';
      const sticky=getComputedStyle(element).position==='sticky';
      document.documentElement.style.setProperty('--bar-h',`${sticky?element.offsetHeight:0}px`);
    };
    const ro = new ResizeObserver(measure);ro.observe(element);window.addEventListener('resize',measure);measure();
    return () => {ro.disconnect();window.removeEventListener('resize',measure);};
  }, [me]);

  const signedIn = email => { setMe(email); setExpired(false); };
  if (me === undefined) return <p className="center">Loading…</p>;
  if (me === null) return <main className="center"><Login onSignedIn={signedIn} /></main>;

  const page = section === "work" ? <Suspense fallback={<p role="status">Loading Work…</p>}><Work key={arg} task={arg} /></Suspense>
    : section === "owners" && /^[0-9a-f-]{36}$/i.test(arg ?? "") ? <OwnerRequests key={arg} id={arg} />
    : section === "backups" && /^[0-9a-f-]{36}$/.test(arg ?? "") ? <BackupRun key={arg} id={arg} paused={blocked} /> : section === "p" && arg ? <ListingEditor key={arg} id={decodeURIComponent(arg)} guide={new URLSearchParams(query).get("guide") === "1"} onChange={loadCounts} />
    : section === "applicants" && arg === "new"
      ? <NewApplicant key={query ?? ""} contactId={new URLSearchParams(query).get("contact")} chatId={new URLSearchParams(query).get("chat")} />
    : section === "applicants" && /^\d+$/.test(arg) ? <ApplicantDetail key={arg} id={arg} tab={sub} onChange={loadCounts} />
    : section === "applicants" ? <Applicants key={arg} initialFilter={arg} /> : section === "review" ? <Review /> : section === "shortlisted" ? <Shortlisted />
    : section === "listings" && arg && sub === "report"
      ? <OwnerReport key={arg} id={decodeURIComponent(arg)} days={new URLSearchParams(query).get("days")} />
    : section === "listings" ? <Listings key={arg} toConfirm={arg === "to_confirm"} onChange={loadCounts} /> : section === "queue" ? <Queue onChange={loadCounts} /> : section === "viewings"
      ? <Viewings key={query ?? ""} listing={new URLSearchParams(query).get("listing")} requestedId={new URLSearchParams(query).get("viewing")}
        applicant={new URLSearchParams(query).get("applicant")} />
    : section === "sales" && /^\d+$/.test(arg) ? <SaleDetail key={arg} id={arg} requestedMilestone={new URLSearchParams(query).get('milestone')} onChange={loadCounts} />
    : section === "sales" ? <Sales key={query ?? ""} buyer={new URLSearchParams(query).get("applicant")} requestedOffer={new URLSearchParams(query).get('offer')} onChange={loadCounts} />
    : section === "rentals" && arg === "new"
      ? <NewRental key={query ?? ""} landlordId={new URLSearchParams(query).get("landlord")} onChange={loadCounts} />
    : section === "rentals" && arg === "import" ? <RentImport onChange={loadCounts} />
    : section === "rentals" && arg === "statements"
      ? <Statement landlord={new URLSearchParams(query).get("landlord")} month={new URLSearchParams(query).get("month")} />
    : section === "rentals" && arg === "accounting" ? <RentalAccounting />
    : section === "rentals" && arg === "landlords" && /^\d+$/.test(sub) ? <Landlord key={sub} id={sub} />
    : section === "rentals" && /^\d+$/.test(arg) ? <RentalDetail key={arg} id={arg} selection={query??''} onChange={loadCounts} />
    : section === "rentals" ? <Rentals tasks={arg === "tasks"} requestedPayment={new URLSearchParams(query).get('payment')} unmatched={new URLSearchParams(query).get('payments')==='unmatched'} onChange={loadCounts} />
    : section === "insights" && arg === "demand" ? <Suspense fallback={<p role="status">Loading demand review…</p>}><DemandCampaigns /></Suspense>
    : section === "insights" && arg === "weekly" ? <WeeklyInsights key={sub} weekStart={sub ?? ""} paused={blocked} />
    : section === "insights" ? <Insights /> : section === "availability" ? <Availability /> : section === "users" ? <Users me={me} />
    : section === "channels" ? <Channels />
    : section === "advertisers" ? <Advertisers session={advertiserSession} openId={/^\d+$/.test(arg ?? "") ? arg : null}
      ownerOf={arg === "owner" && /^[\w.-]{1,100}$/.test(sub ?? "") ? sub : null} />
    : section === "messages" ? <Messages key={query ?? ""} chat={new URLSearchParams(query).get("chat")}
      channel={new URLSearchParams(query).get("channel")} facebook={counts.facebook} paused={blocked} onChange={loadCounts} />
    : section === "email" ? <Suspense fallback={<p>Loading email…</p>}><Email key={query??""} query={query} privacy={"privacy" in counts} /></Suspense>
    : section === "legal" ? <LegalTerms onChange={loadCounts} />
    : section === "privacy" && "privacy" in counts ? <PrivacyRequests key={`${arg ?? ""}?${query ?? ""}`} id={/^[0-9a-f-]{36}$/.test(arg ?? "") ? arg : null}
      email={/^[1-9]\d{0,14}$/.test(new URLSearchParams(query).get("email") ?? "") ? new URLSearchParams(query).get("email") : null} />
    : section === "tours" ? <Tours /> : section === "automations" ? <Automations stalled={counts.stalled} outbound={counts.outbound} onChange={loadCounts} />
    : section === "triage" && arg === "agency" ? <AgencyProposal key={path} notice={path.split("/").length===3?sub:"invalid"} />
    : section === "triage" && arg === "matches" ? <MatchChecks key={path} notice={path.split("/").length>3?"invalid":sub} paused={blocked} />
    : section === "triage" ? <Triage key={arg ?? ""} section={arg} paused={blocked} />
    : section === "inbox" && path !== "inbox" && !notice && !inboxCategory
      ? <p className="err" role="alert">Invalid notice link. <a href="#/">Open the Inbox</a></p>
    : <Inbox key={notice ?? inboxCategory} notice={notice} initialCategory={inboxCategory} paused={blocked}
        onCounts={setCounts} me={me} onPending={setTaskPending} />;
  const leave = e => {
    if (taskPending) { e?.preventDefault(); setPendingNavigation(true); return false; }
    if (!confirmLeave(e)) return false;
    const link = e?.target.closest("a[href^='#']");
    if (link && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) confirmedLink.current = link.hash;
    return true;
  };
  const logout = async () => {
    if (!leave()) return;
    await api("/session", { method: "DELETE" }).catch(() => {});
    await firebaseSignOut().catch(() => {});
    setMe(null);
  };
  const waiting = (counts.chats ?? 0) + (counts.facebook ?? 0); // MSG-01: Facebook only switched on
  return <>
    <header ref={bar} className="bar" inert={blocked} onClick={e => { if (e.target.closest("a")) leave(e); }}>
      <a href="#/" className="brand">Hampton Estates{" "}<span className="staff">Staff</span></a>
      <nav aria-label="Sections">
        <a href="#/" aria-current={current === "" ? "page" : undefined}>Inbox{counts.action > 0
          && <span className="count">{counts.action}<span className="sr"> need action</span></span>}</a>
        <NavMenu id="messages-menu" label="Messages" current={current} badge={[waiting, "waiting"]}
          groups={[{ items: [["messages", "Messages", [waiting, "waiting"]], ["email", "Email"]] }]} />
        <NavMenu id="clients-menu" label="Clients" current={current}
          badge={[(counts.expiring ?? 0) + (counts.retention_review ?? 0), "need attention"]}
          groups={[{ items: [["applicants", "Applicants", [counts.expiring, "expiring", `${counts.expiring} expiring`],
            [counts.retention_review, "retention review", `${counts.retention_review} contacts need retention review`]],
            ["triage", "Priorities and follow-ups"], ["review", "Review"], ["shortlisted", "Shortlisted"], ["viewings", "Viewings"]] }]} />
        <NavMenu id="properties-menu" label="Properties" current={current} badge={[counts.to_confirm, "to confirm"]}
          groups={[{ items: [["listings", "Listings", [counts.to_confirm, "to confirm"]], ["channels", "Channels"]] }]} />
        <NavMenu id="deals-menu" label="Sales & rentals" current={current} badge={[(counts.sales ?? 0) + (counts.rentals ?? 0), "to do"]}
          groups={[{ items: [["sales", "Sales", [counts.sales, "overdue or waiting"]], ["rentals", "Rentals", [counts.rentals, "to do"]]] }]} />
        <a href="#/work" aria-current={current === "work" ? "page" : undefined}>Work</a>
        <a href="#/insights" aria-current={current === "insights" ? "page" : undefined}>Insights</a>
        <NavMenu id="settings-menu" className="settings" label="Settings" current={current} badge={[counts.stalled, "stopped"]}
          groups={settingsGroups(counts)} />
      </nav>
      <a href="/" className="home">View website</a>
      <span className="who">{me}</span>
      <button type="button" className="btn ghost sm" title={`Signed in as ${me}`} onClick={logout}>Sign out</button>
    </header>
    {/* Every link in the page, like those in the header, asks first when there are unsaved changes. */}
    <main className="page" inert={blocked} onClickCapture={e => { if (e.target.closest("a[href^='#']")) leave(e); }}>
      {taskPending && pendingNavigation && <p role="alert" className="warn">Confirm the pending task result before leaving. Wait for the reply, or use the task's retry button if the result is uncertain.</p>}
      {counts.outbound && <Paused outbound={counts.outbound} onResumed={loadCounts} />}
      {page}
      <BrowserAlerts paused={blocked} onOpen={()=>{if(leave()){window.focus();location.hash='#/';}}}/></main>
    {/* Session expired mid-task: sign in again on top of the page so nothing typed is lost. */}
    {expired && <div className="modal" role="dialog" aria-modal="true" aria-label="Session expired">
      <Login title="Your session has expired" note="Sign in again; what you were editing is still here." onSignedIn={signedIn} home={false} />
    </div>}
    {reauth && !expired && <AccessReauth onDone={() => setReauth(false)} />}
  </>;
}

// The bar and its button go away after Resume sending: the focus goes to the page's heading, focusable only then if it
// is not already.
function focusHeading() {
  const h = document.querySelector("main h1, main h2");
  if (!h) return;
  if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  h.focus();
}

// AUT-13 (H11): Hermes, or someone on the Automations screen, can pause sending; only a person in the panel resumes it.
function Paused({ outbound, onResumed }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(null);
  const resume = async () => {
    if (!confirm("Resume sending to clients and agencies?")) return;
    setBusy(true); setErr(null);
    try { await api("/admin/outbound/resume", { method: "POST" }); await onResumed(); focusHeading(); }
    catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };
  return <>
    <div className="warn paused" role="status">
      <p>Sending to clients and agencies is paused (asked by {outbound.by === "hermes" ? "Hermes" : outbound.by} on {fmtDate(outbound.at)}).
        The daily team email summary is paused too.
        Nothing is sent until someone resumes it here.</p>
      <button type="button" className="btn ghost sm" onClick={resume} disabled={busy}>Resume sending</button></div>
    {err && <p role="alert" className="err">{err}</p>}</>;
}
