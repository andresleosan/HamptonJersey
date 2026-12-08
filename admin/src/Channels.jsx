import { useEffect, useState } from "react";
import { api } from "./api.js";
import { fmtDate } from "./format.js";
import { STATES, agenciesShown, channelName, failure, reading, stateOf } from "./channel-reading.js";
import "./channels.css";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// BUS-26: every agency of the source directory with its channels: when each was last read in full, what that read gave
// and, when it was not read, why. It took the place of Advertisers in the menu: each agency's contacts and photo
// permissions stay in that directory (AGE-04) and open from its row; the whole directory, from the heading.
export default function Channels() {
  const [agencies, setAgencies] = useState(null), [error, setError] = useState(null), [q, setQ] = useState(""), [state, setState] = useState("");
  const load = () => { setError(null); api("/admin/market/channels").then(d => setAgencies(d.agencies), setError); };
  useEffect(load, []);
  const all = agencies?.flatMap(a => a.channels) ?? [], shown = agenciesShown(agencies ?? [], q, state);
  const inState = key => all.filter(c => stateOf(c) === key).length;
  return <section className="channels-page" aria-labelledby="t-channels">
    <div className="head"><h1 id="t-channels">Channels</h1><a className="btn ghost sm" href="#/advertisers">Advertisers directory</a></div>
    <p className="muted">The agencies of the source directory and when each of their channels was last read in full. Their contacts and
      photo permissions are kept in the advertisers directory.</p>
    {error ? (error.status === 404 ? <p>Channels are not available yet.</p>
      : <div role="alert"><p className="err">Couldn't load the channels. Please try again.</p>
        <button type="button" className="btn ghost sm" onClick={load}>Try again</button></div>)
      : !agencies ? <p role="status">Loading channels…</p>
      : !agencies.length ? <div className="empty card"><p>No agency in the source directory yet. The directory is accepted
        in <a href="#/automations">Automations</a>.</p></div>
      : <>
        <p className="channels-summary">{plural(agencies.length, "agency", "agencies")} with {plural(all.length, "channel")}: {inState("read")} read in full.</p>
        <div className="filters">
          <label>Search<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Agency or site" /></label>
          <label>Reading<select value={state} onChange={e => setState(e.target.value)}>
            <option value="">All channels</option>
            {STATES.filter(([key]) => inState(key)).map(([key, name]) => <option key={key} value={key}>{name} ({inState(key)})</option>)}
          </select></label>
        </div>
        <p className="muted" aria-live="polite">{plural(shown.reduce((n, a) => n + a.channels.length, 0), "channel")} of {plural(shown.length, "agency", "agencies")}</p>
        {shown.length ? <table className="list channels">
          <caption className="sr">Channels by agency</caption>
          <thead><tr><th scope="col">Agency</th><th scope="col">Channel</th><th scope="col">Reading</th><th scope="col">Last full read</th></tr></thead>
          {shown.map(a => <tbody key={a.source_ref}>{a.channels.map((c, i) => <tr key={c.channel_id}>
            {i === 0 && <th scope="rowgroup" rowSpan={a.channels.length}>{a.name}<br />
              {a.advertiser ? <a href={`#/advertisers/${a.advertiser.id}`} aria-label={`Contacts and permissions of ${a.advertiser.name}`}>
                Contacts and permissions{a.advertiser.name !== a.name && ` of ${a.advertiser.name}`}</a>
                : <a href="#/advertisers" aria-label={`Add contacts of ${a.name} in the advertisers directory`}>Add contacts</a>}</th>}
            <td>{channelName(c)}</td>
            <td>{reading(c)}{failure(c) && <small>Last attempt on {fmtDate(c.last_attempt.at)} failed: {failure(c)}.</small>}</td>
            <td data-label="Last full read">{stateOf(c) === "covered" ? "—" : c.last_full_pass_at
              ? <time dateTime={c.last_full_pass_at}>{fmtDate(c.last_full_pass_at)}</time> : "Never"}</td>
          </tr>)}</tbody>)}
        </table> : <div className="empty card"><p>No channels match these filters.</p>
          <button type="button" className="btn ghost sm" onClick={() => { setQ(""); setState(""); }}>Clear filters</button></div>}
      </>}
  </section>;
}
