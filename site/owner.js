import {heardOptions} from './requirements.js';
// PUB-10: no personal data is written to browser storage or URLs. Retry keeps one request ID in memory.
// The form is one for two places: /valuations, where the server draws it (server/content/services.js) with the valuation
// already chosen, and the old /#/owners, which e-mails and printed QR codes still carry.
const TEL='01534 727582', CALL=`<a class="num" href="tel:+441534727582">${TEL}</a>`;
const field=(name,label,note,control,hint='')=>`<div class="field"><label for="owner-${name}">${label} <i>(${note})</i></label>${control.replace(' ',` id="owner-${name}" name="${name}"${hint?` aria-describedby="owner-hint-${name}"`:''} `)}${hint?`<small class="hint" id="owner-hint-${name}">${hint}</small>`:''}</div>`;
// The button waits for the script: without it the form cannot be sent, and nothing typed may end in an address.
export const ownerForm=(valuation=false)=>`<form class="owner-form tour apply" method="post">
 ${field('name','Name','required','<input autocomplete="name" maxlength="120" required>')}
 ${field('phone','Telephone','required','<input type="tel" autocomplete="tel" maxlength="40" required>','For example 07797 123456. If it is not a UK or Channel Islands number, start with + and the country code.')}
 ${field('email','Email','required','<input type="email" autocomplete="email" maxlength="254" required>')}
 ${field('address','Property address','required','<textarea rows="2" maxlength="400" minlength="5" required></textarea>')}
 ${field('operation','What would you like to do?','required','<select required><option value="">Choose one</option><option value="sale">Sell</option><option value="rent">Let</option></select>')}
 <div class="consent"><label><input type="checkbox" name="valuation_requested"${valuation?' checked':''}> I would like a valuation</label></div>
 ${field('heard','How did you hear about us?','optional',`<select >${heardOptions}</select>`)}
 <p class="hint">See our <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice (opens in a new tab)</a>.</p>
 <div class="ts"></div><p class="form-status" role="alert"></p><button class="btn" type="submit" disabled>Send request</button></form>`;

// null: we could not ask.
const readAvailability=()=>fetch('/api/owner-requests/availability',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json();}).catch(()=>null);
const closedText=a=>a?'Online requests are not available yet. Please contact the office.':'We cannot check availability right now. Please contact the office.';

// /#/owners, drawn over the home page by index.html.
export async function renderOwner(root,{tsKey,tsReady}) {
 let active=true; const alive=()=>active&&location.hash==='#/owners';
 const stop=()=>{active=false;removeEventListener('hashchange',stop)};addEventListener('hashchange',stop,{once:true});
 root.innerHTML='<section class="block"><div class="wrap"><h1>Sell or let your property</h1><p role="status">Checking availability…</p></div></section>';
 const availability=await readAvailability();
 if(!alive())return;
 const box=root.querySelector('.wrap');
 if(!availability?.available){box.querySelector('[role=status]').innerHTML=`${closedText(availability)} Call ${CALL}.`;return;}
 box.innerHTML=`<h1>Sell or let your property</h1><p>Tell us about your property and the team will contact you.</p>${ownerForm()}`;
 mount(box,'h1',availability,{tsKey,tsReady,alive});
}

// /valuations: box is the block the server drew, with its form.
export async function mountOwner(box,{tsKey,tsReady}) {
 const availability=await readAvailability();
 if(!availability?.available){box.querySelector('form').outerHTML=`<p role="status">${closedText(availability)} Call ${CALL}.</p>`;return;}
 mount(box,'h2',availability,{tsKey,tsReady,alive:()=>true});
}

function mount(box,heading,availability,{tsKey,tsReady,alive}) {
 const form=box.querySelector('form'),status=form.querySelector('[role=alert]'),button=form.querySelector('button');
 const fieldNames=['name','phone','email','address','operation','valuation_requested'];
 const hintOf=name=>form.querySelector(`#owner-hint-${name}`)?.id;
 const clearFieldError=name=>{const field=form.elements.namedItem(name),message=form.querySelector(`#owner-error-${name}`),hint=hintOf(name);if(!field)return;field.removeAttribute('aria-invalid');if(hint)field.setAttribute('aria-describedby',hint);else field.removeAttribute('aria-describedby');message?.remove();};
 const clearFieldErrors=()=>fieldNames.forEach(clearFieldError);
 const showFieldErrors=(errors,submitted)=>{
  clearFieldErrors();let first=null;
  if(!errors||typeof errors!=='object'||Array.isArray(errors))return false;
  for(const name of fieldNames){const field=form.elements.namedItem(name),text=errors[name];if(!field||typeof text!=='string'||!text.trim())continue;
   const current=field.type==='checkbox'?field.checked:field.value;
   if(current!==submitted[name])continue; // A late response belongs to the value actually submitted.
   const message=document.createElement('span');message.id=`owner-error-${name}`;message.className='field-err';message.textContent=text;
   field.setAttribute('aria-invalid','true');field.setAttribute('aria-describedby',[message.id,hintOf(name)].filter(Boolean).join(' '));field.closest('.field,label').append(message);first??=field;
  }
  first?.focus();return !!first;
 };
 form.addEventListener('input',e=>{if(fieldNames.includes(e.target.name))clearFieldError(e.target.name);});
 form.addEventListener('change',e=>{if(fieldNames.includes(e.target.name))clearFieldError(e.target.name);});
 let requestId=crypto.randomUUID(),widget=null,pending=false,frozen=null;
 const noCheck=()=>{status.textContent=`Our anti-spam check didn't load. Please call us on ${TEL}, or try again later.`;};
 if(tsKey&&tsReady){
  tsReady.then(()=>{if(alive()&&form.querySelector('.ts')){widget=turnstile.render(form.querySelector('.ts'),{sitekey:tsKey});if(form.dataset.late){delete form.dataset.late;status.textContent='';}}});
  // Script blocked (content blocker, network): don't leave the visitor at a check they can't complete.
  setTimeout(()=>{if(widget===null&&alive()&&form.isConnected){form.dataset.late='1';noCheck();}},6000);
 }else noCheck();
 button.disabled=!tsKey;
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(pending||!form.reportValidity())return;
  const data=new FormData(form),token=widget===null?'':turnstile.getResponse(widget);
  const payload={request_id:requestId,name:data.get('name'),phone:data.get('phone'),email:data.get('email'),address:data.get('address'),operation:data.get('operation'),valuation_requested:data.has('valuation_requested'),privacy_version:availability.privacy_version,...(data.get('heard')&&{heard:data.get('heard')}),token};
  const withoutToken=JSON.stringify({...payload,token:undefined});
  if(frozen&&frozen!==withoutToken){status.textContent='A previous request may have been sent. Restore those details and retry, or contact the office.';return;}
  if(!token){status.textContent='Please complete the verification.';return;}
  pending=true;button.disabled=true;status.textContent='Sending…';
  try {
   const r=await fetch('/api/owner-requests',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),cache:'no-store'});
   const out=await r.json().catch(()=>({}));if(!alive())return;
   if(r.ok){box.innerHTML=`<${heading} tabindex="-1">Request received</${heading}><p role="status">Thank you. Hampton Estates will contact you.</p>`;box.firstElementChild.focus();return;}
   const highlighted=r.status===400&&showFieldErrors(out.fields,payload);
   if(r.status>=500)frozen=withoutToken; else if(r.status===409)frozen=withoutToken;
   status.textContent=r.status===400&&!highlighted?'Please check your details and try again.':out.error||'Could not send your request. Please try again.';
  }catch{if(alive()){frozen=withoutToken;status.textContent='We could not confirm whether your request was sent. Please retry with the same details.';}}
  finally{pending=false;button.disabled=false;if(widget!==null)turnstile.reset(widget);}
 });
}
