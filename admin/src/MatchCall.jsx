import { lazy, Suspense, useEffect, useState } from "react";
import { api } from "./api.js";
import { fmtDate } from "./format.js";
import { REJECT_REASONS, OPTIONS } from "../../server/applicants.js";
import { Modal, useFieldErrors } from "./Sales.jsx";
// Rentals' New tenancy, loaded when a let's deal reaches it: the card itself does not carry the Rentals dialogs.
const NewTenancy = lazy(() => import("./RentalDialogs.jsx").then(m => ({ default: m.NewTenancy })));

// AGE-19 (docs/roadmap/work/AGE-19/decisiones.md): where an accepted match stands after the team calls the agency, the
// agency's contact to call, and Deal agreed with its sale or tenancy. match.call and match.contacts come from the server
// only while AGE19_MATCH_STATUS_READY is on. Nothing here sends anything.
export const CALL = { contact_agency: "Need to contact the agency", awaiting_viewing: "Waiting for viewing arrangement",
  not_interested: "Not interested", not_available: "Property not available anymore", deal_agreed: "Deal agreed" };
const GONE = [["sold", "Sold"], ["let", "Let"], ["under_offer", "Under offer"], ["withdrawn", "Withdrawn"], ["other", "Other"]];
export const REASON = Object.fromEntries([...REJECT_REASONS, ...GONE]);
const number = v => (String(v ?? "").trim() === "" ? null : Number(String(v).replace(/[£,\s]/g, "")));
const tel = n => `tel:${n.replace(/[^\d+]/g, "")}`;

// own (AGE-18): a Hampton home, on its website or with its photos, has no agency to ask. AGE-21: its owner is an individual
// or organisation of Advertisers linked to it (where OFE-02 finds the seller), marked as such, or added from here.
export function Contacts({ list, own, listingId }) {
  const add = own && !list?.some(a => a.kind !== "agency") && <p className="muted">No owner on record for this Hampton home.{" "}
    <a href={`#/advertisers/owner/${listingId}`} aria-label={`Add the owner of ${listingId}`}>Add the owner</a> to call them from here.</p>;
  if (!list?.length) return add || <p className="muted">No contact found for whoever advertises this home. Add them in Advertisers to call from here.</p>;
  return <>{add}<ul className="call-contacts">{list.map(a => <li key={a.id}><strong>{a.name}</strong>{own && a.kind !== "agency" && <span className="muted"> (owner)</span>}
    {a.contacts.length ? a.contacts.map((c, i) => <span key={i}>{" · "}{c.name && c.name !== a.name && `${c.name}: `}
      {c.phones.map((p, j) => <span key={j}>{j ? ", " : ""}<a href={tel(p.number)}>{p.number}</a>{p.label && <span className="muted"> ({p.label})</span>}</span>)}
      {c.email && <>{c.phones.length ? ", " : ""}<a href={`mailto:${c.email}`}>{c.email}</a></>}</span>)
      : <span className="muted"> · no email or phone yet</span>}</li>)}</ul></>;
}

// onChanged(text): the match was saved; the list reloads (a closed match moves to Rejected).
export default function MatchCall({ match, disabled, busy, onChanged, tenant }) {
  const c = match.call, title = match.listing.title, by = c.changed_by ? ` · ${c.changed_by}, ${fmtDate(c.changed_at)}` : "";
  const [to, setTo] = useState(c.status), [reason, setReason] = useState(""), [note, setNote] = useState("");
  const [err, setErr] = useState(null), [saving, setSaving] = useState(false), [dealing, setDealing] = useState(false);
  useEffect(() => { setTo(c.status); setReason(""); setNote(""); }, [c.status]);
  if (match.status === "rejected") return <p className="match-call muted">After the call: {CALL[c.status]}{c.reason && ` · ${REASON[c.reason]}`}{by}
    {c.status === "not_available" && ". If it is available after all, record that in the property's Availability."}</p>;
  const reasons = to === "not_interested" ? REJECT_REASONS : to === "not_available" ? GONE : null;
  const save = async e => {
    e.preventDefault();
    if (busy || saving || disabled) return;
    if (to === "deal_agreed") { setDealing(true); return; }
    setSaving(true); setErr(null);
    try {
      await api(`/admin/matches/${match.id}/call`, { method: "PUT", body: { status: to, from: c.status, ...(reasons && { reason }),
        ...(note.trim() && { note: note.trim() }) } });
      onChanged(`${title}: ${CALL[to]}${reasons ? ` · ${REASON[reason]}` : ""}.${["not_interested", "not_available"].includes(to) ? " The match is closed and now under Rejected." : ""}`);
    } catch (x) { setErr(x.message); }
    setSaving(false);
  };
  return <section className="match-call" aria-labelledby={`call-${match.id}`}>
    <h4 id={`call-${match.id}`}>Agency call</h4>
    <Contacts list={match.contacts} own={match.own} listingId={match.listing.id} />
    {c.status === "deal_agreed" ? <p><span className="badge positive">Deal agreed</span>
      {` · Recorded in ${match.listing.operation === "rent" ? "Rentals" : "Sales"}`}{by}</p>
    : <form className="call-form" noValidate onSubmit={save}>
      <label>Where it stands<select value={to} disabled={!!disabled} title={disabled || undefined} onChange={e => { setTo(e.target.value); setReason(""); setErr(null); }}>
        {Object.entries(CALL).map(([k, t]) => <option key={k} value={k}>{k === "deal_agreed" ? `${t}…` : t}</option>)}</select></label>
      {reasons && <fieldset className="choices-set"><legend>{to === "not_available" ? "Why is it not available?" : "Why is it not going ahead?"}</legend>
        <div className="choices">{reasons.map(([k, t]) => <label key={k} className="check">
          <input type="radio" name={`call-reason-${match.id}`} value={k} checked={reason === k} onChange={() => setReason(k)} />{t}</label>)}</div></fieldset>}
      {to === "not_interested" && reason === "other" && <label>In a few words<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></label>}
      <button className="btn sm" disabled={!!disabled || (to === c.status && to !== "deal_agreed")} title={disabled || undefined}>
        {to === "deal_agreed" ? "Record the deal" : saving ? "Saving…" : "Save"}<span className="sr"> for {title}</span></button>
      {err && <p role="alert" className="err">{err}</p>}
    </form>}
    <p className="muted">{c.changed_by ? `Last changed${by}` : "Accepted, not called yet."}</p>
    {dealing && <DealDialog match={match} tenant={tenant} onClose={() => setDealing(false)}
      onDone={text => { setDealing(false); onChanged(text); }} />}
  </section>;
}

// Deal agreed: a sale (Sales: the offer at the agreed price, accepted) or a let (Rentals: the managed property, chosen or
// added as Rentals adds one, then New tenancy itself, with its checks, saving the deal).
function DealDialog({ match, tenant, onClose, onDone }) {
  const l = match.listing;
  return <Modal title={`Deal agreed · ${l.title}`} onClose={onClose}>
    {l.operation === "rent" ? <LetDeal match={match} tenant={tenant} onClose={onClose} onDone={onDone} />
      : <SaleDeal match={match} onClose={onClose} onDone={onDone} />}</Modal>;
}

function SaleDeal({ match, onClose, onDone }) {
  const l = match.listing, fe = useFieldErrors("deal");
  const [f, setF] = useState({ price: l.sale_price ?? "", fee: "", shared_agency: "", shared_fee: "" });
  const [err, setErr] = useState(null), [busy, setBusy] = useState(false);
  const field = (k, label, extra = {}) => <label>{label}<input value={f[k]} onChange={e => setF(x => ({ ...x, [k]: e.target.value }))}
    autoComplete="off" {...fe.invalid(k)} {...extra} />{fe.error(k)}</label>;
  const submit = async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr(null); fe.setErrors({});
    try {
      await api(`/admin/matches/${match.id}/deal`, { method: "POST", body: { from: match.call.status, price: number(f.price), fee: number(f.fee),
        shared_agency: f.shared_agency.trim() || null, shared_fee: number(f.shared_fee) } });
      onDone(`Deal agreed: the sale of ${l.title} is in Sales, the buyer at Agreed.`);
    } catch (x) { fe.setErrors(x.data?.fields || {}); setErr(x.message); setBusy(false); }
  };
  return <form className="fields-group" noValidate onSubmit={submit}>
    <p className="muted">Records the sale as Sales does when an offer is accepted: the sale with its milestones, the property under offer and the buyer at Agreed.</p>
    {field("price", "Agreed price (£)", { inputMode: "numeric" })}
    {field("fee", "Hampton's fee (£, optional)", { inputMode: "numeric" })}
    {field("shared_agency", "Other agency (optional)", { maxLength: 120 })}
    {field("shared_fee", "Other agency's share of the fee (£, optional)", { inputMode: "numeric" })}
    {err && <p role="alert" className="err">{err}</p>}
    <div className="inline"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save the deal"}</button>
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button></div>
  </form>;
}

// First the managed property (one of the landlord's, or a new one with a new or existing landlord, added as Rentals adds
// them), then New tenancy on it: its fields, P22's collect date and ADM-20's checks are Rentals' own.
function LetDeal({ match, tenant, onClose, onDone }) {
  const l = match.listing, ll = useFieldErrors("deal-landlord"), rr = useFieldErrors("deal-property");
  const [f, setF] = useState({ landlord: "", rental: "new", name: "", email: "", phone: "", address: l.title ?? "",
    parish: OPTIONS.parishes.some(([v]) => v === l.parish) ? l.parish : "", service: "", fee_percent: "" });
  const [landlords, setLandlords] = useState(null), [rentals, setRentals] = useState([]), [chosen, setChosen] = useState(null);
  const [err, setErr] = useState(null), [busy, setBusy] = useState(false);
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  useEffect(() => { api("/admin/landlords").then(d => setLandlords(d.landlords.filter(x => !x.archived_at)), x => setErr(x.message)); }, []);
  useEffect(() => { setRentals([]); setF(x => ({ ...x, rental: "new" }));
    if (f.landlord && f.landlord !== "new") api(`/admin/landlords/${f.landlord}`).then(d => setRentals(d.rentals.filter(r => !r.archived_at)), () => {}); }, [f.landlord]);
  const input = (fe, k, label, extra = {}) => <label>{label}<input value={f[k]} onChange={set(k)} autoComplete="off" {...fe.invalid(k)} {...extra} />{fe.error(k)}</label>;
  const next = async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr(null); ll.setErrors({}); rr.setErrors({});
    let landlord = f.landlord, rental = f.rental, step = "landlord";
    try {
      if (rental === "new") {
        // The new landlord is saved first and then chosen, so trying again after a refused property doesn't add them twice.
        if (landlord === "new") {
          const d = await api("/admin/landlords", { method: "POST", body: { name: f.name.trim(), email: f.email.trim() || null, phone: f.phone.trim() || null } });
          landlord = String(d.landlord.id);
          setLandlords(ls => [...(ls ?? []), d.landlord]); setF(x => ({ ...x, landlord }));
        }
        step = "property";
        const d = await api("/admin/rentals", { method: "POST", body: { landlord_id: landlord ? Number(landlord) : null, address: f.address.trim() || null,
          parish: f.parish || null, service: f.service || null, fee_percent: f.service === "full" ? number(f.fee_percent) : null, has_gas: null } });
        rental = String(d.rental.id);
      }
      const d = await api(`/admin/rentals/${rental}`);
      setChosen({ rental: d.rental, law: d.law ?? null });
    } catch (x) {
      (step === "landlord" ? ll : rr).setErrors(x.data?.fields || {});
      setErr(x.message);
    }
    setBusy(false);
  };
  if (chosen) return <Suspense fallback={<p className="muted" role="status">Loading the tenancy form…</p>}><NewTenancy rental={chosen.rental} law={chosen.law} button="Save the deal" onClose={onClose} onDirty={() => {}}
    initial={{ ...tenant, rent: l.rent_period === "month" && l.rent ? l.rent : null }}
    lead={<p className="muted">Property: {chosen.rental.address}, {chosen.rental.parish}{chosen.rental.landlord_name && ` · Landlord: ${chosen.rental.landlord_name}`}.
      Saving records the tenancy in Rentals, marks the listing Let agreed and moves the search to Agreed.</p>}
    send={body => api(`/admin/matches/${match.id}/deal`, { method: "POST", body: { from: match.call.status, rental_id: chosen.rental.id, tenancy: body } })}
    onDone={() => onDone(`Deal agreed: the tenancy of ${l.title} is in Rentals, the property Let agreed and the search at Agreed.`)} /></Suspense>;
  return <form className="fields-group" noValidate onSubmit={next}>
    <p className="muted">First the property Hampton will manage: one of the landlord's, or a new one.</p>
    <label>Landlord<select value={f.landlord} onChange={set("landlord")} {...rr.invalid("landlord_id")}>
      <option value="">{landlords ? "Choose a landlord" : "Loading landlords…"}</option>
      {landlords?.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="new">A new landlord</option></select>{rr.error("landlord_id")}</label>
    {f.landlord === "new" && <div className="grid2">{input(ll, "name", "Landlord's name", { maxLength: 120 })}
      {input(ll, "email", "Landlord's email (optional)", { type: "email" })}{input(ll, "phone", "Landlord's phone (optional)")}</div>}
    {rentals.length > 0 && <label>Property<select value={f.rental} onChange={set("rental")}>
      <option value="new">A new property for this landlord</option>{rentals.map(r => <option key={r.id} value={r.id}>{r.address}</option>)}</select></label>}
    {f.rental === "new" && <>
      <div className="grid2">{input(rr, "address", "Address", { maxLength: 200 })}
        <label>Parish<select value={f.parish} onChange={set("parish")} {...rr.invalid("parish")}><option value="">Choose a parish</option>
          {OPTIONS.parishes.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>{rr.error("parish")}</label></div>
      <fieldset className="choices-set"><legend>Service</legend><div className="choices">
        {[["full", "Full management"], ["let_only", "Let only"]].map(([v, t], i) => <label key={v} className="check"><input type="radio" name="deal-service"
          value={v} checked={f.service === v} onChange={set("service")} {...(i ? {} : rr.invalid("service"))} />{t}</label>)}</div>{rr.error("service")}</fieldset>
      {f.service === "full" && input(rr, "fee_percent", "Management fee (%)", { inputMode: "decimal" })}
    </>}
    {err && <p role="alert" className="err">{err}</p>}
    <div className="inline"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Next: the tenancy"}</button>
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button></div>
  </form>;
}
