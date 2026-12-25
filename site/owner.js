// PUB-10: this module writes no personal data to browser storage or URLs. Retry keeps one request ID in memory.
// The form is one for two places: /valuations, where the server draws it (server/content/services.js) with the valuation
// already chosen, and the old /#/owners, which e-mails and printed QR codes still carry.
const CALL='<a class="num" href="tel:+441534727582">01534 727582</a>';
const KEPT='Your answers are still here',ASK='Ask for a free valuation',SEND='Send these details';
const field=(name,label,control,hint='')=>`<div class="field"><label for="owner-${name}">${label}</label>${control.replace(' ',` id="owner-${name}" name="${name}"${hint?` aria-describedby="h-${name}"`:''} `)}${hint?`<small class="hint" id="h-${name}">${hint}</small>`:''}</div>`;
// The home first, then the person. The button waits for the script: without it the form cannot be sent, and nothing typed may end in
// an address.
export const ownerForm=(valuation=false)=>`<form class="form owner-form" method="post" novalidate>
 ${field('address','Property address','<textarea rows="2" autocomplete="street-address" maxlength="400" minlength="5" required></textarea>','More than one? Put all the addresses here.')}
 <fieldset class="field"><legend>What would you like to do?</legend><p class="hint">Selling a business? When we contact you, tell us first what you want kept private.</p><div class="opts pair"><label><input type="radio" name="operation" value="sale" required><span>Sell</span></label><label><input type="radio" name="operation" value="rent" required><span>Let</span></label></div></fieldset>
 <div class="row-2">${field('name','Full name','<input autocomplete="name" autocapitalize="words" maxlength="120" required>')}
 ${field('email','Email','<input type="email" autocomplete="email" maxlength="254" required>')}
 ${field('phone','Phone','<input type="tel" autocomplete="tel" maxlength="40" required>','Outside the UK and the Channel Islands? Start with your country code, like +33.')}</div>
 <div class="consent"><label class="check"><input type="checkbox" name="valuation_requested"${valuation?' checked':''}><span>Include a free valuation</span></label></div>
 <div class="ts"></div>
 <div class="send"><p class="hint">Read our <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> (opens in a new tab).</p><p class="form-status" role="alert"></p><button class="btn" type="submit" disabled>${valuation?ASK:SEND}</button></div></form>`;

// /#/owners, drawn over the home page by index.html.
export function renderOwner(root,{tsKey,tsReady,TEAM=[]}) {
 let active=true; const alive=()=>active&&location.hash==='#/owners';
 const stop=()=>{active=false;removeEventListener('hashchange',stop)};addEventListener('hashchange',stop,{once:true});
 root.innerHTML=`<div class="with-form sea"><header class="page-head"><h1>Sell or let your property</h1><p class="lead">Tell us about your property and one of us will contact you. If you would rather talk, call ${CALL}.</p></header>
  ${TEAM.length?`<section class="asked" aria-labelledby="people-h"><h2 id="people-h">You speak to one of us</h2><div class="faces">${TEAM.map(t=>`<div class="agent-mini">${portrait(t,true)}<p><b>${esc(t.name)}</b><br>${esc(t.role)}</p></div>`).join('')}</div></section>`:''}
  <section class="ask land">${ownerForm()}</section></div>`;
 return mountOwner(root.querySelector('.ask'),{tsKey,tsReady,alive});
}

// box: the block with the form. The form is there to be filled in from the first moment and nothing that fails takes it away: whether
// requests are open is asked now and, without an answer, again on sending.
export async function mountOwner(box,{tsKey,tsReady,alive=()=>true}) {
 const form=box.querySelector('form'),status=form.querySelector('.form-status'),button=form.querySelector('button'),address=form.elements.address,given=address.value?'':box.querySelector('.your-place')?.dataset.home??''; // from /sell (arrival.js)
 const errors=formErrors(form),say=html=>{if(alive())status.innerHTML=html;},check=antiSpam(form.querySelector('.ts'),{tsKey,tsReady},say);
 const read=()=>{const data=new FormData(form);return {...Object.fromEntries(['name','phone','email','address','operation'].map(k=>[k,data.get(k)??''])),valuation_requested:data.has('valuation_requested')};};
 let requestId=crypto.randomUUID(),pending=false,availability=null; // availability null: we could not ask
 let frozen=null; // what may already have arrived, when no answer came back
 const ask=async()=>{availability=await fetch('/api/owner-requests/availability',{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error();return r.json();}).catch(()=>null);};
 const closed=()=>`Please call us on ${CALL} and we will take the details of your property.`;
 // Nothing can be sent: said in place of the form or, once something is written, over its button.
 const shut=html=>{
  if([given,''].includes(address.value)&&!['name','phone','email'].some(n=>form.elements[n].value)){box.querySelector('.before')?.remove();form.outerHTML=`<p class="notice" role="status">${html}</p>`;}
  else say(`${html} What you have written is still here, so you can read it to us.`);
 };
 button.disabled=!tsKey;
 // From a page about selling, or about letting, that is answered: layout.js. A home named on /sell is for sale.
 const from={__proto__:null,'#sell':'sale','#let':'rent'}[location.hash]??(given&&'sale');if(from&&!form.elements.operation.value)form.elements.operation.value=from;
 if(given){address.value=given;const hint=form.querySelector('#h-address');if(hint)hint.textContent='Carried over from the last page. Please complete the address.';}
 form.elements.valuation_requested.addEventListener('change',e=>{button.textContent=e.target.checked?ASK:SEND;});
 // New details are a new request: the team sees both.
 status.addEventListener('click',e=>{if(e.target.closest('[data-new]')){requestId=crypto.randomUUID();frozen=null;form.requestSubmit(button);}});
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(pending)return;
  const sent=read(),slips={address:sent.address.trim().length<5?'Enter the property address':sent.address.trim()===given&&!given.includes(',')?'Complete the address: name or number, street and parish':'',
   operation:sent.operation?'':'Choose Sell or Let',name:sent.name.trim()?'':'Enter your name',phone:phoneSlip(sent.phone),email:emailSlip(sent.email)};
  status.textContent='';
  if(errors.show(Object.fromEntries(Object.entries(slips).filter(([,text])=>text))))return;
  const token=check.token();if(!token)return;
  pending=true;const done=sending(button);let r=null,out={},payload,said=''; // said: what happened, in words
  if(!availability?.available)await ask();
  if(availability?.available){
   payload={request_id:requestId,...sent,privacy_version:frozen?.privacy_version??availability.privacy_version,token};
   const same=JSON.stringify({...payload,token:undefined});
   if(frozen&&frozen.same!==same)said=`We may already have your request. Call ${CALL} and we will check, or <button class="linkbtn" type="button" data-new>send these new details</button>`;
   else{
    try{r=await postForm('/api/owner-requests',payload);out=await r.json().catch(()=>({}));}catch{/* no answer in time, or no network */}
    if(!r||r.status>=500)frozen={same,privacy_version:payload.privacy_version};
    if(!r)said=`We could not confirm that your request arrived. ${KEPT}: send them again, and it will count as one request, or call ${CALL}.`;
   }
  }else said=availability?`${closed()} ${KEPT}.`:`We could not send it. ${KEPT}: try again, or call ${CALL}.`;
  pending=false;done();if(!alive())return;
  if(r?.ok){
   thanks(box,{title:'Thank you. We\u00a0have your request.',lead:'One of us will contact you.',reach:[sent.phone.trim(),sent.email.trim()],
    who:document.querySelector('.with-form .agent-mini')?[]:'team', // not twice on one page
    facts:{Property:sent.address.trim(),'You want to':(sent.operation==='sale'?'Sell':'Let')+(sent.valuation_requested?', starting with a free valuation':'')},
    next:sent.valuation_requested?'<a class="btn ghost" href="/valuations#ready">What to have ready for a valuation</a>':'<a class="btn ghost" href="/properties">See our properties</a>'});
   box.removeAttribute('aria-labelledby');return;}
  check.reset();
  if(r?.status===400){
   // A late response belongs to the values actually submitted.
   const now=read(),fields=out.fields&&typeof out.fields==='object'?Object.entries(out.fields):[];
   if(errors.show(Object.fromEntries(fields.filter(([k,text])=>typeof text==='string'&&text.trim()&&now[k]===sent[k]))))return;
   if(fields.length)said='Please check your answers and send them again.';
  }else if(r?.status===409){
   await ask();if(!alive())return;
   if(!frozen&&availability?.available&&availability.privacy_version!==payload.privacy_version)said=`Our <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> has just changed. Please read it and send your request again. ${KEPT}.`;
   else{frozen={same:'',privacy_version:payload.privacy_version};said=`We may already have your request. Call ${CALL} and we will check, or <button class="linkbtn" type="button" data-new>send these details as a new one</button>`;}
  }
  if(said)return say(said);
  say(`${r.status<500&&out.error?'<span></span>':'We could not send it.'} ${KEPT}: try again, or call ${CALL}.`);
  if(status.querySelector('span'))status.querySelector('span').textContent=out.error;
 });
 if(!tsKey)return shut(`We can’t take your details online right now. ${closed()}`); // without its anti-spam check nothing can be sent
 await ask();
 if(alive()&&availability&&!availability.available&&!pending)shut(closed());
}
