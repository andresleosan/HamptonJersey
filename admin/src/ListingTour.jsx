import {useRef,useState,useEffect} from 'react';
import {api} from './api.js';
import {tourKey} from '../../shared/listing-tour.js';

export default function ListingTour({id,value,saved,available,busy,onChange,onUploading}) {
  const zip=useRef(),folder=useRef(),active=useRef(null);
  const [progress,setProgress]=useState(null),[error,setError]=useState(''),[summary,setSummary]=useState('');
  const key=tourKey(value), disabled=busy || !!progress;
  useEffect(()=>{
    if (new URLSearchParams(location.hash.split('?')[1]).get('section')==='tour') {
      document.getElementById('h-tour')?.focus({preventScroll:true});
      document.getElementById('s-tour')?.scrollIntoView({block:'start'});
    }
    return ()=>{active.current=null;};
  },[]);
  async function upload(files) {
    if (!files.length || disabled || active.current || !available) return;
    const rev=crypto.randomUUID().replaceAll('-',''), path='/admin/listing-tours/'+id+'/'+rev+'/';
    active.current=rev;
    onUploading(true); setError(''); setSummary(''); setProgress(['Checking package…',0]);
    try {
      const {importTour}=await import('./tour-package.js');
      const info=await importTour(files,(name,file)=>{
        if(active.current!==rev) throw Error('Import cancelled.');
        return api(path+name,{method:'PUT',form:file});
      },(label,percent)=>setProgress([label,percent]));
      if(active.current!==rev) return;
      const {url}=await api(path+'complete',{method:'POST',body:info});
      if(active.current!==rev) return;
      onChange(url);
      setSummary({url,text:info.rows.length+' views · '+Math.ceil(info.modelSize/1000000)+' MB model'});
    } catch(e) { setError(e.message || 'Could not read this tour.'); }
    finally { active.current=null; setProgress(null); onUploading(false); }
  }
  function choose(event) {
    const files=Array.from(event.target.files);
    event.target.value='';
    upload(files);
  }
  return <div className="listing-tour">
    <h3>3D tour</h3>
    {available ? <div style={{padding:'1rem',border:'1px dashed currentColor',borderRadius:10}}
      onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();upload(Array.from(e.dataTransfer.files));}}>
      <input hidden ref={zip} type="file" accept=".zip" onChange={choose}/>
      <input hidden ref={folder} type="file" webkitdirectory="" multiple onChange={choose}/>
      <p>Drop a tour ZIP here or choose the exported folder. The current tour stays live until you save.</p>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        <button type="button" className="btn sm" disabled={disabled} onClick={()=>zip.current.click()}>{value?'Replace with ZIP':'Upload ZIP'}</button>
        <button type="button" className="btn ghost sm" disabled={disabled} onClick={()=>folder.current.click()}>Choose folder</button>
        {key && <a className="btn ghost sm" target="_blank" rel="noopener noreferrer" href={'/viewer/?tour='+key+'&preview'}>Preview tour ↗</a>}
      </div>
      {progress && <p role="status">{progress[0]} · {progress[1]}% <progress max="100" value={progress[1]}/></p>}
      {error && <p role="alert" className="err">{error}</p>}
      {key && <p role="status">{summary.url===value ? summary.text : 'Hampton 3D tour'} · {saved===value?'Saved':'Preview and save to publish.'}</p>}
    </div> : <p className="muted">ZIP imports require a published, on-market property with a public photo.</p>}
    {key && <button type="button" className="btn ghost sm" disabled={disabled} onClick={()=>{setSummary('');onChange('');}}>Remove from listing</button>}
    {!value && tourKey(saved) && <p role="status">Save to remove this tour, or discard changes to keep it.</p>}
  </div>;
}
