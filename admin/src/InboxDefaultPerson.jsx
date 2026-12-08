import {useEffect,useState} from 'react';
import {api} from './api.js';

// NOT-12: the Inbox's default person, one setting for the whole team. Approve gives a new applicant's search to them and
// open notices with nobody show as theirs. Any panel user changes it; none is valid. Saved on the revision read, so a
// change made by someone else meanwhile asks for a reload instead of being overwritten.
export default function InboxDefaultPerson({users,paused,blocked,onDirty,onSaved}) {
  const [saved,setSaved]=useState(null),[email,setEmail]=useState(''),[busy,setBusy]=useState(false);
  const [error,setError]=useState(null),[message,setMessage]=useState(null),[conflict,setConflict]=useState(false);
  const dirty=Boolean(saved)&&email!==(saved.email??'');
  useEffect(()=>{onDirty(dirty||busy);},[dirty,busy,onDirty]);
  useEffect(()=>()=>onDirty(false),[onDirty]);
  const load=async announce=>{
    try {
      const row=await api('/admin/inbox-default-person');
      setSaved(row);setEmail(row.email??'');setError(null);setConflict(false);setMessage(announce?'Latest default person loaded.':null);
    }catch(e){setError(e.message);}
  };
  useEffect(()=>{if(!paused)load(false);},[paused]);
  const save=async e=>{
    e.preventDefault();if(busy||!saved||blocked||paused)return;setBusy(true);setError(null);setMessage(null);
    try {
      const row=await api('/admin/inbox-default-person',{method:'PUT',body:{email:email||null,revision:saved.revision}});
      setSaved(row);setEmail(row.email??'');setConflict(false);setMessage(row.email?'Default person saved.':'Default person removed.');await onSaved();
    }catch(err){setError(err.message);if(err.status===409)setConflict(true);}
    finally{setBusy(false);}
  };
  // Someone chosen before who is no longer a panel user stays listed, and counts as nobody until replaced.
  const gone=email&&!users.some(u=>u.email===email);
  return <form className="task-preferences" onSubmit={save}>
    <p className="muted">Approve on a new applicant's notice gives their search to this person, and open notices with nobody assigned show as theirs. Anyone can still claim or reassign a notice.</p>
    {!saved&&!error&&<p role="status">Loading the default person…</p>}
    <fieldset disabled={!saved||busy||paused}><legend>One person for the whole team</legend>
      <label>Default person<select value={email} onChange={e=>{setEmail(e.target.value);setMessage(null);}}>
        <option value="">No default person</option>
        {gone&&<option value={email}>{email}{users.length?' (no longer has access)':''}</option>}
        {users.map(u=><option key={u.email} value={u.email}>{u.name||u.email}</option>)}
      </select></label>
      <div className="inline task-actions"><button className="btn" disabled={!dirty||conflict||blocked}>Save default person</button>
        {dirty&&<button type="button" className="btn ghost" onClick={()=>{setEmail(saved.email??'');setMessage(null);}}>Discard default person change</button>}</div>
    </fieldset>
    {blocked&&<p className="muted">Save or discard task changes before saving the default person.</p>}
    {error&&<p role="alert" className="err">{error}</p>}
    {message&&<p role="status" className="ok">{message}</p>}
    {(conflict||!saved)&&<p><button type="button" className="btn ghost" disabled={busy||paused} onClick={()=>load(true)}>Reload default person</button></p>}
  </form>;
}
