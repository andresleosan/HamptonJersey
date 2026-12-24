// PUB-10: no personal data is written to browser storage or URLs. Retry keeps one request ID in memory.
// The form is one for two places: /valuations, where the server draws it (server/content/services.js) with the valuation
// already chosen, and the old /#/owners, which e-mails and printed QR codes still carry.
const CALL='<a class="num" href="tel:+441534727582">01534 727582</a>';
const field=(name,label,control,hint='')=>`<div class="field"><label for="owner-${name}">${label}</label>${control.replace(' ',` id="owner-${name}" name="${name}"${hint?` aria-describedby="h-${name}"`:''} `)}${hint?`<small class="hint" id="h-${name}">${hint}</small>`:''}</div>`;
// The home first, then the person. The button waits for the script: without it the form cannot be sent, and nothing typed may end in
// an address.
export const ownerForm=(valuation=false)=>`<form class="form owner-form" method="post" novalidate>
 ${field('address','Property address','<textarea rows="2" autocomplete="street-address" maxlength="400" minlength="5" required></textarea>')}
 <fieldset class="field"><legend>What would you like to do?</legend><div class="opts pair"><label><input type="radio" name="operation" value="sale" required><span>Sell</span></label><label><input type="radio" name="operation" value="rent" required><span>Let</span></label></div></fieldset>
 ${field('name','Full name','<input autocomplete="name" autocapitalize="words" maxlength="120" required>')}
 ${field('phone','Phone','<input type="tel" autocomplete="tel" maxlength="40" required>','If it is not a UK or Channel Islands number, start with + and the country code.')}
 ${field('email','Email','<input type="email" autocomplete="email" maxlength="254" required>')}
 <div class="consent"><label class="check"><input type="checkbox" name="valuation_requested"${valuation?' checked':''}><span>I would like a valuation</span></label></div>
 <div class="ts"></div>
 <div class="send"><p class="hint">Read our <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> (opens in a new tab).</p><p class="form-status" role="alert"></p><button class="btn" type="submit" disabled>Send request</button></div></form>`;

// null: we could not ask.
const readAvailability=()=>fetch('/api/owner-requests/availability',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json();}).catch(()=>null);
const closed=a=>`<p class="notice" role="status">${a?'Online requests are not available yet. Please contact the office.':'We cannot check availability right now. Please contact the office.'} Call ${CALL}.</p>`;

// /#/owners, drawn over the home page by index.html.
export async function renderOwner(root,{tsKey,tsReady}) {
 let active=true; const alive=()=>active&&location.hash==='#/owners';
 const stop=()=>{active=false;removeEventListener('hashchange',stop)};addEventListener('hashchange',stop,{once:true});
 root.innerHTML=`<div class="with-form sea"><header class="page-head"><h1>Sell or let your property</h1><p class="lead">Tell us about your property and the team will contact you. If you would rather talk, call ${CALL}.</p></header>
  <section class="ask land"><p class="hint" role="status">Checking availability…</p></section></div>`;
 const box=root.querySelector('.ask'),availability=await readAvailability();
 if(!alive())return;
 if(!availability?.available){box.innerHTML=closed(availability);return;}
 box.innerHTML=ownerForm();
 mount(box,availability,{tsKey,tsReady,alive});
}

// /valuations: box is the block the server drew, with its form.
export async function mountOwner(box,{tsKey,tsReady}) {
 const availability=await readAvailability();
 if(!availability?.available){box.querySelector('form').outerHTML=closed(availability);return;}
 mount(box,availability,{tsKey,tsReady,alive:()=>true});
}

function mount(box,availability,{tsKey,tsReady,alive}) {
 const form=box.querySelector('form'),status=form.querySelector('.form-status'),button=form.querySelector('button');
 const errors=formErrors(form),check=antiSpam(form.querySelector('.ts'),{tsKey,tsReady},html=>{if(alive())status.innerHTML=html;});
 const read=()=>{const data=new FormData(form);return {...Object.fromEntries(['name','phone','email','address','operation'].map(k=>[k,data.get(k)])),valuation_requested:data.has('valuation_requested')};};
 let requestId=crypto.randomUUID(),pending=false,frozen=null; // frozen: what may already have arrived, when no answer came back
 button.disabled=!tsKey;
 // New details are a new request: the team sees both.
 status.addEventListener('click',e=>{if(e.target.closest('[data-new]')){requestId=crypto.randomUUID();frozen=null;form.requestSubmit(button);}});
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(pending)return;
  const sent=read();status.textContent='';
  if(errors.show({...(sent.address.trim().length<5&&{address:'Enter the property address'}),...(!sent.operation&&{operation:'Choose to sell or let'}),...(!sent.name.trim()&&{name:'Enter your name'}),
   ...(!sent.phone.trim()&&{phone:'Enter a valid telephone number'}),...((!sent.email.trim()||!form.elements.email.validity.valid)&&{email:'Enter a valid email address'})}))return;
  const token=check.token();if(!token)return;
  const payload={request_id:requestId,...sent,privacy_version:availability.privacy_version,token};
  const withoutToken=JSON.stringify({...payload,token:undefined});
  if(frozen&&frozen!==withoutToken){status.innerHTML=`We may already have your request. Call ${CALL} and we will check, or <button class="linkbtn" type="button" data-new>send these new details</button>`;return;}
  pending=true;const done=sending(button);let after=()=>{};
  try {
   const r=await fetch('/api/owner-requests',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),cache:'no-store'});
   const out=await r.json().catch(()=>({}));if(!alive())return;
   if(r.ok){
    thanks(box,{title:`Thank you, ${sent.name.trim()}.`,lead:`We have your request and will contact you. If you would rather talk now, call ${CALL}.`,who:'team',
     facts:{Property:sent.address.trim(),'You want to':(sent.operation==='sale'?'Sell':'Let')+(sent.valuation_requested?', starting with a free valuation':'')},
     next:sent.valuation_requested?'<a class="btn ghost" href="/valuations#ready">What to have ready for a valuation</a>':'<a class="btn ghost" href="/properties">See our properties</a>'});
    box.removeAttribute('aria-labelledby');return;}
   if(r.status>=500||r.status===409)frozen=withoutToken;
   after=()=>{
    // A late response belongs to the values actually submitted.
    const now=read(),late=Object.entries(out.fields&&typeof out.fields==='object'?out.fields:{}).filter(([k,text])=>typeof text==='string'&&text.trim()&&now[k]===sent[k]);
    const marked=r.status===400&&errors.show(Object.fromEntries(late));
    if(marked)status.textContent='Your details are still here.';
    else if(r.status===400&&out.fields)status.textContent='Please check your details and try again.';
    else{status.textContent=out.error||'Could not send your request. Please try again.';status.insertAdjacentHTML('beforeend',` Your details are still here. You can also call ${CALL}.`);}
   };
  }catch{if(alive()){frozen=withoutToken;after=()=>{status.innerHTML=`We could not confirm whether your request was sent. Your details are still here: please retry with the same ones, or call ${CALL}.`;};}}
  finally{pending=false;if(form.isConnected)done();check.reset();after();}
 });
}
