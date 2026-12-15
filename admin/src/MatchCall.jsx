import { useEffect, useState } from "react";
import { api } from "./api.js";
import { fmtDate } from "./format.js";
import { REJECT_REASONS, OPTIONS } from "../../server/applicants.js";
import { Modal, useFieldErrors } from "./Sales.jsx";

// AGE-19 (docs/roadmap/work/AGE-19/decisiones.md): where an accepted match stands after the team calls the agency, the
// agency's contact to call, and Deal agreed with its sale or tenancy. match.call and match.contacts come from the server
// only while AGE19_MATCH_STATUS_READY is on. Nothing here sends anything.
export const CALL = { contact_agency: "Need to contact the agency", awaiting_viewing: "Waiting for viewing arrangement",
  not_interested: "Not interested", not_available: "Property not available anymore", deal_agreed: "Deal agreed" };
const GONE = [["sold", "Sold"], ["let", "Let"], ["under_offer", "Under offer"], ["withdrawn", "Withdrawn"], ["other", "Other"]];
const REASON = Object.fromEntries([...REJECT_REASONS, ...GONE]);
const number = v => (String(v ?? "").trim() === "" ? null : Number(String(v).replace(/[£,\s]/g, "")));
const tel = n => `tel:${n.replace(/[^\d+]/g, "")}`;

function Contacts({ list }) {
  if (!list?.length) return <p className="muted">No contact for this advertiser yet. Add one in Advertisers to call from here.</p>;
  return <ul className="call-contacts">{list.map(a => <li key={a.id}><strong>{a.name}</strong>
    {a.contacts.length ? a.contacts.map((c, i) => <span key={i}>{" · "}{c.name && `${c.name}: `}
      {c.phones.map((p, j) => <span key={j}>{j ? ", " : ""}<a href={tel(p.number)}>{p.number}</a>{p.label && <span className="muted"> ({p.label})</span>}</span>)}
      {c.email && <>{c.phones.length ? ", " : ""}<a href={`mailto:${c.email}`}>{c.email}</a></>}</span>)
      : <span className="muted"> · no email or phone yet</span>}</li>)}</ul>;
}

// onChanged(text): the match was saved; the list reloads (a closed match moves to Rejected).
export default function MatchCall({ match, disabled, busy, onChanged, tenantName }) {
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
    <Contacts list={match.contacts} />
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
    {dealing && <DealDialog match={match} tenantName={tenantName} onClose={() => setDealing(false)}
      onDone={text => { setDealing(false); onChanged(text); }} />}
  </section>;
}

// Deal agreed: a sale (Sales: the offer at the agreed price, accepted) or a let (Rentals: the property, its landlord and the
// tenancy). Fields come back keyed as the server checks them: price, fee…, landlord.*, rental.*, tenancy.*.
function DealDialog({ match, tenantName, onClose, onDone }) {
  const l = match.listing, sale = l.operation !== "rent", fe = useFieldErrors("deal");
  const [f, setF] = useState({ price: l.sale_price ?? "", fee: "", shared_agency: match.contacts?.[0]?.name ?? "", shared_fee: "",
    landlord: "", rental: "new", name: "", email: "", phone: "", address: l.title ?? "", parish: OPTIONS.parishes.some(([v]) => v === l.parish) ? l.parish : "",
    service: "", fee_percent: "", tenant_name: tenantName ?? "", kind: "", regime: "", start_on: "", end_on: "",
    rent: l.rent_period === "month" && l.rent ? l.rent : "", due_day: "", deposit: "", collect_from: "" });
  const [landlords, setLandlords] = useState(null), [rentals, setRentals] = useState([]), [err, setErr] = useState(null), [busy, setBusy] = useState(false);
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  useEffect(() => { if (!sale) api("/admin/landlords").then(d => setLandlords(d.landlords.filter(x => !x.archived_at)), x => setErr(x.message)); }, [sale]);
  useEffect(() => { setRentals([]); setF(x => ({ ...x, rental: "new" }));
    if (!sale && f.landlord && f.landlord !== "new") api(`/admin/landlords/${f.landlord}`).then(d => setRentals(d.rentals.filter(r => !r.archived_at)), () => {}); }, [f.landlord]);
  const field = (k, label, extra = {}) => <label>{label}<input value={f[k]} onChange={set(k)} autoComplete="off" {...fe.invalid(k)} {...extra} />{fe.error(k)}</label>;
  const named = (k, key, label, extra) => <label>{label}<input value={f[k]} onChange={set(k)} autoComplete="off" {...fe.invalid(key)} {...extra} />{fe.error(key)}</label>;
  const radios = (k, key, legend, options) => <fieldset className="choices-set"><legend>{legend}</legend><div className="choices">
    {options.map(([v, t], i) => <label key={v} className="check"><input type="radio" name={`deal-${k}`} value={v} checked={f[k] === v} onChange={set(k)}
      {...(i ? {} : fe.invalid(key))} />{t}</label>)}</div>{fe.error(key)}</fieldset>;
  const submit = async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr(null); fe.setErrors({});
    const body = sale ? { price: number(f.price), fee: number(f.fee), shared_agency: f.shared_agency.trim() || null, shared_fee: number(f.shared_fee) }
      : { ...(f.rental !== "new" ? { rental_id: Number(f.rental) } : { new_rental: { ...(f.landlord && f.landlord !== "new" ? { landlord_id: Number(f.landlord) }
          : { new_landlord: { name: f.name.trim(), email: f.email.trim() || null, phone: f.phone.trim() || null } }),
          address: f.address.trim(), parish: f.parish || null, service: f.service || null, fee_percent: f.service === "full" ? number(f.fee_percent) : null } }),
        tenancy: { tenant_name: f.tenant_name.trim(), kind: f.kind || null, regime: f.regime || null, start_on: f.start_on || null,
          end_on: f.kind === "fixed" ? f.end_on || null : null, rent: number(f.rent), due_day: number(f.due_day), deposit: number(f.deposit),
          ...(f.collect_from && { collect_from: f.collect_from }) } };
    try {
      await api(`/admin/matches/${match.id}/deal`, { method: "POST", body: { from: match.call.status, ...body } });
      onDone(sale ? `Deal agreed: the sale of ${l.title} is in Sales, the buyer at Agreed.`
        : `Deal agreed: the tenancy of ${l.title} is in Rentals, the property Let agreed and the search at Agreed.`);
    } catch (x) {
      fe.setErrors(x.data?.fields || {});
      if (x.data?.rental_id) setF(v => ({ ...v, rental: String(x.data.rental_id) })); // the property was added: save again on it
      setErr(x.data?.rental_id ? `${x.message} The property was added; correct the tenancy and save again.` : x.message);
      setBusy(false);
    }
  };
  return <Modal title={`Deal agreed · ${l.title}`} onClose={onClose}>
    <form className="fields-group" noValidate onSubmit={submit}>
      {sale ? <>
        <p className="muted">Records the sale as Sales does when an offer is accepted: the sale with its milestones, the property under offer and the buyer at Agreed.</p>
        {field("price", "Agreed price (£)", { inputMode: "numeric" })}
        {field("fee", "Hampton's fee (£, optional)", { inputMode: "numeric" })}
        {field("shared_agency", "Other agency (optional)", { maxLength: 120 })}
        {field("shared_fee", "Other agency's share of the fee (£, optional)", { inputMode: "numeric" })}
      </> : <>
        <p className="muted">Records the tenancy in Rentals: the property is marked Let agreed and the search moves to Agreed.</p>
        <label>Landlord<select value={f.landlord} onChange={set("landlord")} {...fe.invalid("rental.landlord_id")}>
          <option value="">{landlords ? "Choose a landlord" : "Loading landlords…"}</option>
          {landlords?.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="new">A new landlord</option></select>{fe.error("rental.landlord_id")}</label>
        {f.landlord === "new" && <div className="grid2">{named("name", "landlord.name", "Landlord's name", { maxLength: 120 })}
          {named("email", "landlord.email", "Landlord's email (optional)", { type: "email" })}{named("phone", "landlord.phone", "Landlord's phone (optional)")}</div>}
        {rentals.length > 0 && <label>Property<select value={f.rental} onChange={set("rental")} {...fe.invalid("rental.rental_id")}>
          <option value="new">A new property for this landlord</option>{rentals.map(r => <option key={r.id} value={r.id}>{r.address}</option>)}</select>
          {fe.error("rental.rental_id")}</label>}
        {f.rental === "new" && <>
          <div className="grid2">{named("address", "rental.address", "Address", { maxLength: 200 })}
            <label>Parish<select value={f.parish} onChange={set("parish")} {...fe.invalid("rental.parish")}><option value="">Choose a parish</option>
              {OPTIONS.parishes.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>{fe.error("rental.parish")}</label></div>
          {radios("service", "rental.service", "Service", [["full", "Full management"], ["let_only", "Let only"]])}
          {f.service === "full" && named("fee_percent", "rental.fee_percent", "Management fee (%)", { inputMode: "decimal" })}
        </>}
        {named("tenant_name", "tenancy.tenant_name", "Tenant's name", { maxLength: 120 })}
        {radios("kind", "tenancy.kind", "Tenancy", [["fixed", "Fixed term"], ["periodic", "Periodic"]])}
        {radios("regime", "tenancy.regime", "Law", [["2025", "2025 law"], ["2011", "2011 law"]])}
        <div className="grid2">{named("start_on", "tenancy.start_on", "Move-in date", { type: "date" })}
          {f.kind === "fixed" && named("end_on", "tenancy.end_on", "End of the fixed term", { type: "date" })}</div>
        <div className="grid2">{named("rent", "tenancy.rent", "Rent (£ a month)", { inputMode: "numeric" })}
          {named("deposit", "tenancy.deposit", "Deposit (£, optional)", { inputMode: "numeric" })}</div>
        <div className="grid2">{named("due_day", "tenancy.due_day", "Rent due day (optional)", { inputMode: "numeric" })}
          {f.service === "full" && named("collect_from", "tenancy.collect_from", "Collect rent from (optional)", { type: "date" })}</div>
      </>}
      {err && <p role="alert" className="err">{err}</p>}
      <div className="inline"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save the deal"}</button>
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button></div>
    </form>
  </Modal>;
}
