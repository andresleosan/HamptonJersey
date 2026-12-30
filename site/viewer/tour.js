import * as T from './vendor/three.module.js'
import {icon} from './icons.js'
const $=id=>document.getElementById(id),all=s=>[...document.querySelectorAll(s)]
const root=$('tour'),screen=$('screen'),scene=$('scene'),spots=$('spots'),dialog=$('dialog')
const PI=Math.PI,cos=Math.cos,sin=Math.sin,clamp=(x,a,b)=>Math.min(b,Math.max(a,x)),vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const reduced=matchMedia('(prefers-reduced-motion:reduce)')
let levels,info,outlines
const query=new URLSearchParams(location.search)
const key=query.get('tour')
const base='/api/'+(query.has('preview')?'admin/':'')+'listing-tours/'+key+'/'
// Phones and tablets default to photos. ?3d forces it.
const light=!query.has('3d')&&(query.has('ligero')||matchMedia('(hover:none) and (pointer:coarse)').matches||(navigator.deviceMemory||8)<8)
let W,H,renderer,rows,lookup,depth,curr,photo,cam,markers=[],activeMode='walk',level=0,yaw=0,pitch=-.27,fov=69,phase,loading=0,token=0,dirty=true
let magnification=1,panX=0,panY=0,modelCam,mapFloor=0
let dx=0,dy=0,noticeTimer,visited=[]
const cache=new Map(),depthW=176,depthH=88
function status(msg='',ms=0){
 clearTimeout(noticeTimer);$('notice').textContent=msg;$('notice').hidden=!msg
 if(ms)noticeTimer=setTimeout(()=>status(),ms)
}
function hideGuide(){$('guide').hidden=true}
function controls(){
 mapFloor=level;drawMap();dirty=true
 if(location.hash&&location.hash.slice(1).split(',')[0]!==String(curr.id)){
  try{history.replaceState(null,'','#'+curr.id)}catch{}
 }
 for(const id of ['walk','model','plan'])$(id).setAttribute('aria-pressed',activeMode===id)
 root.classList.toggle('overview',activeMode==='plan')
 $('floor').querySelector('span').textContent=levels[level]
 $('floor').setAttribute('aria-label','Choose floor · '+levels[level])
 all('[data-level]').forEach(b=>b.setAttribute('aria-current',+b.dataset.level===level))
 $('thumb').src=base+'views-'+String(curr.id).padStart(3,'0')+'.jpg';$('room').textContent=activeMode!=='plan'?curr.name:levels[level]
 $('browse').setAttribute('aria-label','Explore rooms · '+$('room').textContent)
 for(let el of [$('prev'),$('next')]){el.title=(el.id==='prev'?'Previous':'Next')+(activeMode!=='plan'?' stop':' floor');el.setAttribute('aria-label',el.title)}
 screen.dataset.photo=curr.id;screen.dataset.mode=activeMode;screen.dataset.level=level
}
function resize(){
 W=scene.clientWidth||1;H=scene.clientHeight||1;renderer.setPixelRatio(Math.min(2,devicePixelRatio,2400/Math.max(W,H)))
 renderer.setSize(W,H,false);cam.aspect=W/H;dirty=true
}
async function get(url){
 const r=await fetch(url)
 if(!r.ok)throw new Error(url+' '+r.status)
 return r
}
function texture(id){
 if(cache.has(id))return cache.get(id)
 const url=base+'fotos-'+String(id).padStart(3,'0')+'.jpg'
 const task=(async()=>{
  const blob=await (await get(url)).blob()
  const max=renderer.capabilities.maxTextureSize
  const width=Math.min(max,matchMedia('(pointer:coarse)').matches?4096:6144)
  const img=await createImageBitmap(blob,{resizeWidth:width,resizeHeight:width/2,resizeQuality:'high'})
  const t=new T.Texture(img);t.colorSpace=T.SRGBColorSpace;t.flipY=false;t.wrapS=T.RepeatWrapping;t.needsUpdate=true
  return t
 })().catch(e=>{cache.delete(id);throw e})
 cache.set(id,task);return task
}
function prune(id){
 if(phase||loading)return
 for(const [key,promise] of cache)if(key!==id&&key!==curr?.id&&cache.size>2){
  cache.delete(key);promise.then(t=>{t.dispose();t.image.close()}).catch(()=>{})
 }
}
function sphere(row,t){
 const [x1,y1,z1,x2,y2,z2,x3,y3,z3]=row.matrix,geo=new T.PlaneGeometry(2,2,depthW,depthH)
 const pos=geo.attributes.position,uv=geo.attributes.uv
 for(let j=0;j<pos.count;j++){
  const a=(uv.getX(j)-.5)*2*PI,b=(uv.getY(j)-.5)*PI
  const x=sin(a)*cos(b),y=-sin(b),z=cos(a)*cos(b)
  const wx=x*x1+y*x2+z*x3,wy=x*y1+y*y2+z*y3,wz=x*z1+y*z2+z*z3
  const u=Math.floor((Math.atan2(wy,wx)/(2*PI)+.5)*depthW)%depthW
  const v=clamp(Math.floor((.5-Math.asin(clamp(wz,-1,1))/PI)*depthH),0,depthH-1)
  const d=depth?Math.max(.064,(depth[((row.id-1)*depthH+v)*depthW+u]/255)**2):.24
  pos.setXYZ(j,d*wx,d*wy,d*wz);uv.setY(j,1-uv.getY(j))
 }
 const mat=new T.MeshBasicMaterial({map:t,side:T.DoubleSide,transparent:true,depthWrite:false,depthTest:false})
 mat.forceSinglePass=true
 const mesh=new T.Mesh(geo,mat);mesh.frustumCulled=false
 const group=new T.Scene();group.add(mesh)
 return {group,mesh,free(){mat.dispose();geo.dispose()}}
}
function addMarker(row,position){
 const el=document.createElement('button')
 el.className='spot';el.innerHTML='<b></b>';el.dataset.id=row.id;el.setAttribute('aria-label','Walk to '+row.name+' · '+row.id)
 el.hidden=true
 if(activeMode!=='plan'&&!navigator.connection?.saveData){
  let timer
  el.onpointerenter=e=>{if(e.pointerType==='mouse')timer=setTimeout(()=>{if(!phase&&!loading&&el.isConnected){texture(row.id).then(()=>prune(row.id)).catch(()=>{})}},150)}
  el.onpointerleave=()=>clearTimeout(timer)
 }
 el.onclick=e=>{
  if(e.detail&&moved)return
  const destination=e.detail?nearestFloorMarker(e.clientX,e.clientY)?.row.id:row.id
  go(destination??row.id,'step')
 }
 spots.append(el)
 markers.push({el,row,position})
}

function setMarkers(){
 spots.replaceChildren()
 markers=[]
 if(activeMode==='plan')return
 const origin=vec(...curr.eye)
 for(const id of curr.visible){
  const destination=lookup.get(id)
  addMarker(destination,vec(...(curr.targets?.[id]??destination.floorAnchor)).sub(origin))
 }
}

function nearestFloorMarker(clientX,clientY){
 const view=scene.getBoundingClientRect()
 let nearest,score=Infinity
 for(const marker of markers){
  if(marker.el.hidden)continue
  const dx=clientX-view.left-marker.x,dy=clientY-view.top-marker.y
  if(Math.abs(dx)>marker.hitWidth/2||Math.abs(dy)>marker.hitHeight/2)continue
  const distance=dx*dx+dy*dy
  if(distance<score){nearest=marker;score=distance}
 }
 return nearest
}

function placeMarkers(camera){
 if(phase||loading||spots.hidden)return
 const panels=['rooms','navigation','zoom','tools','map']
 const origin=scene.getBoundingClientRect()
 const obstructions=panels.filter(id=>$(id).getClientRects().length>0)
  .map(id=>$(id).getBoundingClientRect())
 const inCamera=vec(),projected=vec(),offsetX=vec(),offsetY=vec()

 for(const marker of markers){
  const {el,position,row}=marker
  const radius=(curr.level===3 ? .029:.020)*(curr.ringScales?.[row.id]??1)
  if(inCamera.copy(position).applyMatrix4(camera.matrixWorldInverse).z>=-.034){
   el.hidden=true
   continue
  }
  projected.copy(position).project(camera)
  const x=(projected.x+1)*W/2;let y=(1-projected.y)*H/2
  for(const r of obstructions){if(r.top-origin.top>H*.58&&x+origin.left>r.left-15&&x+origin.left<r.right+15&&y>r.top-origin.top-33&&y<H-5&&y<r.bottom-origin.top+18)y=r.top-origin.top-35}
  const covered=obstructions.some(r=>x+origin.left>=r.left&&x+origin.left<=r.right&&y+origin.top>=r.top&&y+origin.top<=r.bottom)
  el.hidden=x<5||x>W-5||y<5||y>H-5||covered
  if(el.hidden)continue
  // Project two horizontal radius vectors. The axes of their ellipse follow the floor.
  offsetX.copy(position);offsetX.x+=radius;offsetX.project(camera)
  offsetY.copy(position);offsetY.y+=radius;offsetY.project(camera)
  const xx=(offsetX.x-projected.x)*W/2,xy=(offsetY.x-projected.x)*W/2
  const yx=(projected.y-offsetX.y)*H/2,yy=(projected.y-offsetY.y)*H/2
  const u=xx*xx+xy*xy,v=yx*yx+yy*yy,cross=xx*yx+xy*yy
  const total=u+v,delta=Math.hypot(u-v,2*cross)
  const width=clamp(2*Math.sqrt((total+delta)/2),13,Math.min(W*.19,92))
  const height=clamp(2*Math.sqrt(Math.max(0,(total-delta)/2)),4,width)
  const angle=.5*Math.atan2(2*cross,u-v)
  Object.assign(marker,{x,y,hitWidth:Math.max(30,width),hitHeight:Math.max(25,width*.56)})
  Object.assign(el.style,{left:x+'px',top:y+'px',width:marker.hitWidth+'px',height:marker.hitHeight+'px'})
  el.style.setProperty('--w',width+'px')
  el.style.setProperty('--h',height+'px')
  el.style.setProperty('--angle',angle+'rad')
 }
}
const LEAVE=240,LAND=360
async function go(id,kind='room',opts={}){
 const next=lookup.get(id)
 if(!next||phase||loading>0)return
 const turn=++token;loading=id;dx=dy=0;hidePanels();hideGuide()

 const timeout=setTimeout(()=>{if(turn===token)status('Opening '+next.name+'…')},280)
 try{
  const t=await texture(id)
  const travel=curr&&kind!=='open'&&curr.id!==id&&curr.eye.some((x,k)=>Math.abs(x-next.eye[k])>.001)

  if(turn!==token)return
  const dest=sphere(next,t)
  clearTimeout(timeout);status();loading=0
  const step=kind==='step'&&curr&&activeMode!=='plan'&&id!==curr.id
  const yawEnd=opts.yaw??(step?yaw:next.yaw)
  const pitchEnd=opts.pitch??(step?clamp(pitch,-.5,.12):next.pitch)
  const route=travel&&(kind==="step"||kind==="back")&&ready&&!reduced.matches?pathTo(curr,next):null
  // From a photo: order the splats for this spot first, then photo -> 3D walk -> photo.
  const overPhoto=!!route&&activeMode!=='model'
  if(overPhoto){
   loading=id
   try{await preparePosition(turn)}catch(e){console.error(e)}
   if(turn!==token){dest.free();return}
   loading=0
  }
  const duration=route?Math.min(7400,830+route.getLength()*4450)+(overPhoto?LEAVE+LAND:0):kind==='open'||!photo||reduced.matches?0:310
  const shift=step?vec(...next.eye).sub(vec(...curr.eye)).clampLength(0,.195):vec()
  if(kind!=='back'&&curr&&curr.id!==id)visited.push({id:curr.id,yaw,pitch})
  if(visited.length>100)visited.shift()
  activeMode=activeMode==='model'?'model':'walk';$('map').classList.remove('large');spots.hidden=true;root.classList.remove('overview')
  phase={route,overPhoto,next,dest,oldYaw:yaw,oldPitch:pitch,from:route||step?yaw:yawEnd,to:route||step?yaw+Math.atan2(sin(yawEnd-yaw),cos(yawEnd-yaw)):yawEnd,a:route||step?pitch:pitchEnd,b:pitchEnd,shift,start:performance.now(),duration,step}
  if(!step)fov=69
  if(step&&pitch<-.65)phase.b=-.412
  if(!duration){
   if(activeMode==='model'&&ready&&next.id!==curr?.id){
    root.classList.add('adjusting')
    screen.dataset.ordered=''
    status('Preparing 3D view…',2200)
    setTimeout(()=>{if(root.classList.contains('adjusting')&&curr?.id===next.id)root.classList.remove('adjusting')},4800)
   }
   endMove();renderWalk(performance.now())
  }
  dirty=true
 }catch(e){
  if(turn===token){loading=0;status('Unable to open this view. Try again.',3500);console.error(e)}
 }finally{clearTimeout(timeout)}
}
function endMove(){
 const s=phase;curr=s.next;level=curr.level;yaw=s.to;pitch=s.b
 if(photo)photo.free()
 photo=s.dest;photo.mesh.position.set(0,0,0);photo.mesh.material.opacity=1
 photo.mesh.material.opacity=1;phase=null;prune(curr.id);setMarkers();controls();spots.hidden=false;dirty=true
}
function renderWalk(time){
 let t=0,s=phase
 if(s){
  const p=s.overPhoto?clamp((time-s.start-LEAVE)/(s.duration-LEAVE-LAND),0,1):clamp((time-s.start)/s.duration,0,1);t=p*p*(3-2*p)
  yaw=s.from+(s.to-s.from)*t;pitch=s.a+(s.b-s.a)*t
  if(p>=1&&time>=s.start+s.duration){endMove();s=null}
 }
 cam.fov=clamp(fov+(W<H&&location.hash.split(',')[6]!=='exact'?11:0),34,100)
 cam.updateProjectionMatrix()
 cam.lookAt(cos(pitch)*cos(yaw),cos(pitch)*sin(yaw),sin(pitch));cam.updateMatrixWorld()
 renderer.clear()
 const blend=!!s?.route
 if(warming||blend||activeMode==='model'){
  if(mesh){
   const pos=blend?s.route.getPointAt(t):vec(...curr.eye)
   gsCam.position.copy(pos);gsCam.quaternion.copy(cam.quaternion);gsCam.fov=cam.fov;gsCam.aspect=cam.aspect;gsCam.updateProjectionMatrix()
   drawSoft();renderer.clearDepth()
   if(warming&&spark.activeSplats>0&&++goodFrames>=3){
    ready=true;warming=false;finishLoad();$('gs').textContent='3D ready'
    setTimeout(()=>{$('gs').hidden=true},2400)
   }
   if(blend||activeMode==='model'){
    if(!s){
     if(!spark.sorting&&!spark.sortDirty&&spark.sortedCenter.distanceTo(gsCam.position)<.001){
      if(root.classList.contains('adjusting')){root.classList.remove('adjusting');status()}
      screen.dataset.ordered=String(curr.id)
     }else screen.dataset.ordered=''
     placeMarkers(cam)
    }else{
     screen.dataset.ordered=''
     if(s.overPhoto){
      const out=1-clamp((time-s.start)/LEAVE,0,1),into=clamp((time-s.start-s.duration+LAND)/LAND,0,1)
      if(out>0&&photo){photo.mesh.material.opacity=out;renderer.render(photo.group,cam)}
      if(into>0){s.dest.mesh.material.opacity=into;renderer.render(s.dest.group,cam)}
     }
    }
    return
   }
  }
 }
 if(photo)renderer.render(photo.group,cam)
 if(s){s.dest.mesh.material.opacity=t;renderer.render(s.dest.group,cam)}
 else placeMarkers(cam)
}
let mesh,spark,ready=false,warming=false,failed=false,gsPromise,finishLoad,goodFrames=0
let soft,softScene,softCam
function drawSoft(){
 const z=renderer.getDrawingBufferSize(new T.Vector2())
 if(!soft){
  soft=new T.WebGLRenderTarget(z.x,z.y,{type:T.HalfFloatType,format:T.RGBAFormat,depthBuffer:true,minFilter:T.NearestFilter,magFilter:T.NearestFilter,colorSpace:T.SRGBColorSpace})
  softScene=new T.Scene();softCam=new T.OrthographicCamera(-1,1,1,-1,0,1)
  softScene.add(new T.Mesh(new T.PlaneGeometry(2,2),new T.RawShaderMaterial({glslVersion:T.GLSL3,depthTest:false,depthWrite:false,uniforms:{t:{value:soft.texture}},vertexShader:'in vec3 position;void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:'precision highp float;uniform sampler2D t;out vec4 o;void main(){float n=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))-.5;o=vec4(texelFetch(t,ivec2(gl_FragCoord.xy),0).rgb+n/255.,1.);}'})))
  softScene.children[0].frustumCulled=false
 }
 if(soft.width!==z.x||soft.height!==z.y)soft.setSize(z.x,z.y)
 renderer.setRenderTarget(soft);renderer.clear();renderer.render(world,gsCam);renderer.setRenderTarget(null)
 renderer.render(softScene,softCam)
}
const world=new T.Scene(),gsCam=new T.PerspectiveCamera(69,1,.001,30)
function ensureGS(){
 if(gsPromise)return gsPromise
 gsPromise=(async()=>{
  try{
   const {SparkRenderer,SplatMesh}=await import('./vendor/spark.module.js')
   spark=new SparkRenderer({renderer,enableLod:false,blurAmount:.15});Object.defineProperty(spark.uniforms.encodeLinear,'value',{get:()=>false,set(){}})
   world.add(spark)
   const url=new URL(base+'model.sog',document.baseURI)
   $('gs').hidden=false
   const candidate=new SplatMesh({url:url.href,fileName:url.pathname,raycast:false,splatEncoding:{rgbMin:-.05,rgbMax:1.3,sh1Max:.4,sh2Max:.4,sh3Max:.5},onProgress:e=>{
    if(e.loaded)$('gs').textContent='Loading 3D · '+Math.min(100,Math.round(100*e.loaded/info.modelSize))+'%'
   }})
   await candidate.initialized
   if(!candidate.numSplats)throw Error('Unexpected model')
   mesh=candidate;world.add(mesh);screen.dataset.splats=mesh.numSplats
   $('gs').textContent='Preparing 3D…'
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('GPU timeout')),45000)
    finishLoad=()=>{clearTimeout(timer);resolve()}
    warming=true;dirty=true
   })
  }catch(e){
   failed=true;warming=false;console.error(e);$('gs').textContent='3D unavailable · Photos only';$('model').disabled=true
  }
 })()
 return gsPromise
}
function pathTo(start,dest){
 const canon=i=>i
 const end=canon(dest.id),queue=[[canon(start.id)]],seen=new Set(queue[0])
 while(queue.length){
  const route=queue.shift(),id=route.at(-1)
  if(id===end){
   if(route.length<2)return null
   const pts=route.flatMap((n,i)=>[vec(...lookup.get(n).eye),...(lookup.get(n).waypoints?.[route[i+1]]||[]).map(a=>vec(...a))])
   return new T.CatmullRomCurve3(pts,false,'catmullrom',.17)
  }
  for(const [n] of lookup.get(id).links)if(!seen.has(n)){seen.add(n);queue.push([...route,n])}
 }
 return null
}

function drawMap(){
 if(!curr)return
 const big=activeMode==='plan'
 $('map').classList.toggle('large',big)
 if(big)$('map').classList.remove('fold')
 const [view,path,lines]=outlines[mapFloor], [x,y,w,h]=view.split(' ').map(Number)
 const container=$('drawing')
 container.style.aspectRatio=w+'/'+h
 container.style.setProperty('--ratio',w/h)
 container.innerHTML='<svg viewBox="'+view+'" aria-hidden="true"><path d="'+path+'" fill="#555553"/><path d="'+lines+'" fill="none"/></svg>'
 $('maplevels').replaceChildren()
 levels.forEach((name,k)=>{
  const b=document.createElement('button');b.textContent=String(k+1);b.title=name;b.setAttribute('aria-label','Map · '+name);b.setAttribute('aria-pressed',k===mapFloor)
  b.onclick=()=>{mapFloor=k;if(big){level=k;controls()}else{drawMap();dirty=true}}
  $('maplevels').append(b)
 })
 for(const row of rows){
  if(row.level!==mapFloor)continue
  const b=document.createElement('button'),current=row.id===curr.id
  b.title=row.name+' · '+row.id;b.setAttribute('aria-label','Go to '+b.title);b.setAttribute('aria-current',current)
  b.style.left=(row.map[0]-x)/w*100+'%';b.style.top=(row.map[1]-y)/h*100+'%'
  b.onclick=()=>{if(current)switchMode('walk',curr.level);else go(row.id,'map')}
  container.append(b)
 }
}
$('maptoggle').onclick=()=>switchMode(activeMode==='plan'?'walk':'plan',activeMode==='plan'?curr.level:mapFloor)
$('minimize').onclick=()=>{if(activeMode==='plan'){switchMode('walk',curr.level);return}
 const fold=$('map').classList.toggle('fold');dirty=true;$('minimize').textContent=fold?'+':'−';$('minimize').setAttribute('aria-label',fold?'Show map':'Hide map')}
// Spark sorts a large scene asynchronously. A direct jump can finish loading
// its photo while the GPU still has the previous room's ordering.
async function preparePosition(key){
 const target=vec(...curr.eye)
 const until=performance.now()+12000
 while(spark.sorting||spark.sortDirty){
  if(key!==token||performance.now()>until)return false
  await new Promise(resolve=>requestAnimationFrame(resolve))
 }
 if(key!==token)return false
 if(spark.sortedCenter.distanceTo(target)>.0005){
  const view=gsCam.clone()
  view.position.copy(target);view.quaternion.copy(cam.quaternion)
  view.aspect=cam.aspect;view.fov=cam.fov
  view.updateProjectionMatrix();view.updateMatrixWorld(true)
  await spark.update({scene:world,camera:view})
 }
 return key===token&&!spark.sorting&&spark.sortedCenter.distanceTo(target)<.001
}
async function switchMode(mode,l=level){
 if(phase||loading>0||!curr)return
 hideGuide();hidePanels();dx=dy=0
 if(mode==='model'&&!ready){
  const key=++token;status('Preparing trained Gaussian model…');await ensureGS()
  if(key!==token)return
  status();if(!ready)return
 }
 const key=++token
 if(mode==='model'&&activeMode!=='model'){
  try{
   if(!await preparePosition(key)){
    if(key===token)status('3D is still loading. Try again.',2800)
    return
   }
  }catch(error){
   if(key===token)status('Could not prepare the 3D view.',2800)
   console.error(error);return
  }
 }
 if(mode!=='plan'&&l!==curr.level&&activeMode!=='plan'){return}
 if(mode!=='model'){root.classList.remove('adjusting');screen.dataset.ordered=''}
 activeMode=mode;level=mode==='plan'?l:curr.level
 spots.hidden=mode==='plan';controls()
 if(mode!=='plan')setMarkers()
 dirty=true
}

function frame(t){
 if(dirty||phase||warming||activeMode==="model"||Math.abs(dx)+Math.abs(dy)>.0003){
  if(!phase&&!pointers.size&&activeMode!=='plan'){yaw+=dx;pitch=clamp(pitch+dy,-1.47,1.44);dx*=.88;dy*=.88}
  dirty=false
  if(activeMode!=='plan'||phase)renderWalk(t);else if(warming)renderWalk(t)
 }
 requestAnimationFrame(frame)
}
function shiftStop(d){
 if(!curr||phase)return
 if(activeMode==='plan')return
 const stops=info.stops
 let id=stops[(stops.indexOf(curr.id)+d+stops.length)%stops.length]
 go(id,curr.links.some(a=>a[0]===id)?'step':'room')
}
function forward(back=false){
 if(!curr||phase)return
 if(activeMode==='plan'){shiftStop(back?-1:1);return}
 if(back&&visited.length){
  const a=visited.pop();go(a.id,'back',a);return
 }
 const candidates=markers.map(({row,position})=>{
  const horizontal=Math.hypot(position.x,position.y)
  return {id:row.id,position,alignment:(cos(yaw)*position.x+sin(yaw)*position.y)/horizontal}
 }).filter(({alignment})=>Number.isFinite(alignment))
 candidates.sort((a,b)=>b.alignment-a.alignment)
 const best=candidates.find(candidate=>candidate.alignment>.72)
 if(best){go(best.id,'step');return}
 candidates.sort((a,b)=>b.alignment-a.alignment)
 if(!candidates.length)return
 const {x,y,z}=candidates[0].position
 yaw=Math.atan2(y,x)
 pitch=clamp(Math.atan2(z,Math.hypot(x,y))+.11,-1.3,1.2)
 dirty=true
}
function zoom(d){
 if(phase)return
 hideGuide();if(activeMode!=='plan')fov=clamp(fov+d,34,88)
 else magnification=clamp(magnification*Math.exp(-d/62),.67,4)
 dirty=true
}
const pointers=new Map()
let moved=false,pinch=0,dist=()=>{const [a,b]=[...pointers.values()];return Math.hypot(a.x-b.x,a.y-b.y)}
scene.onpointerdown=e=>{
 if(phase||e.button!==0)return
 if(e.target===screen)scene.focus({preventScroll:true})
 if(!pointers.size)moved=false
 dx=dy=0;hideGuide();hidePanels()
 pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,ox:e.clientX,oy:e.clientY})
 if(pointers.size===2){moved=true;pinch=dist()}
 ;(e.target.closest('.spot')||scene).setPointerCapture(e.pointerId)
}
scene.onpointermove=e=>{
 const p=pointers.get(e.pointerId);if(!p||phase)return
 const x=e.clientX-p.x,y=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY
 if(pointers.size===2){const d=dist();zoom((pinch-d)*.17);pinch=d;return}
 if(Math.hypot(p.ox-p.x,p.oy-p.y)>4&&!moved){moved=true;scene.setPointerCapture(e.pointerId)}
 if(!moved)return
 if(activeMode!=='plan'){
  const k=cam.fov*.016/Math.max(370,H)
  yaw+=x*k;pitch=clamp(pitch+y*k,-1.47,1.44)
  if(!reduced.matches){dx=clamp(x*k*.29,-.025,.025);dy=clamp(y*k*.29,-.02,.02)}
 }else if(activeMode==='plan'||e.shiftKey){
  const k=2*modelCam.top/H;panX=clamp(panX-x*k,-1,1);panY=clamp(panY+y*k,-.8,.8)
 }
 dirty=true
}
window.addEventListener('pointerup',e=>{
 if(!pointers.has(e.pointerId))return
 pointers.delete(e.pointerId)
 if(moved||e.target!==scene&&e.target!==screen||phase||!curr||activeMode==='plan')return
 const nearest=nearestFloorMarker(e.clientX,e.clientY)
 if(nearest)go(nearest.row.id,'step')
})
window.addEventListener('pointercancel',e=>pointers.delete(e.pointerId))
scene.addEventListener('wheel',e=>{if(self!==top&&!document.fullscreenElement&&!scene.matches(':focus-within')&&!e.ctrlKey)return;e.preventDefault();zoom(clamp(e.deltaY*.047,-10,10))},{passive:false})
function hidePanels(){
 root.classList.remove('open');$('drawer').hidden=true;$('levels').hidden=true
 $('floor').setAttribute('aria-expanded','false');$('browse').setAttribute('aria-expanded','false')
}
function gallery(l){
 const gallery=$('gallery');gallery.replaceChildren()
 all('[data-which]').forEach(b=>b.setAttribute('aria-selected',+b.dataset.which===l))
 for(const row of rows.filter(r=>r.level===l)){
  const b=document.createElement('button'),img=new Image(),small=document.createElement('small')
  img.alt='';img.src=base+'views-'+String(row.id).padStart(3,'0')+'.jpg';small.textContent=String(row.id).padStart(2,'0')
  b.dataset.view=row.id;b.append(img,document.createTextNode(row.name),small)
  b.setAttribute('aria-current',curr.id===row.id);b.onclick=()=>go(row.id);gallery.append(b)
 }
 gallery.scrollLeft=0;gallery.querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest',inline:'center'})
}
$('gallery').addEventListener('wheel',e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();$('gallery').scrollLeft+=e.deltaY}},{passive:false})
$('browse').onclick=()=>{
 if(!curr||phase||loading)return
 hidePanels();hideGuide();$('drawer').hidden=false;root.classList.add('open');$('browse').setAttribute('aria-expanded','true');gallery(level);$('close').focus({preventScroll:true})
}
$('close').onclick=()=>{hidePanels();$('browse').focus()}
all('[data-which]').forEach(b=>b.onclick=()=>gallery(+b.dataset.which))
$('floor').onclick=()=>{
 const open=$('levels').hidden;hidePanels();hideGuide()
 $('levels').hidden=!open;$('floor').setAttribute('aria-expanded',String(open))
}
all('[data-level]').forEach(b=>b.onclick=()=>switchMode(activeMode,+b.dataset.level))
for(const mode of ['walk','plan','model'])$(mode).onclick=()=>switchMode(mode)
$('next').onclick=()=>shiftStop(1);$('prev').onclick=()=>shiftStop(-1)
$('plus').onclick=()=>zoom(-8);$('minus').onclick=()=>zoom(8)
$('full').hidden=!document.fullscreenEnabled
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await root.requestFullscreen()}catch{status('Open the tour in a new tab for full screen.',3000)}}
document.onfullscreenchange=()=>{const f=document.fullscreenElement;icon($('full'),f?'exit':'full',f?'Exit full screen':'Full screen');resize()}
function modal(share){
 if(!curr)return
 hidePanels();hideGuide();$('title').textContent=share?'Share this view':'How to explore'
 $('instructions').hidden=share;$('sharing').hidden=!share
 if(share){
  const url=new URL(location.href)
  url.hash=[curr.id,yaw.toFixed(4),pitch.toFixed(4),activeMode,level,fov.toFixed(1)].join(',')
  $('sharing').querySelector('input').value=url.href
  $('sharetext').textContent=['127.0.0.1','localhost'].includes(location.hostname)?'Private preview. This link works only on this computer.':info.title+' · '+(activeMode!=='plan'?curr.name:levels[level])
  $('copy').textContent='Copy link'
 }
 dialog.showModal()
}
$('share').onclick=()=>modal(true);$('help').onclick=()=>modal(false);$('dismiss').onclick=()=>dialog.close()
$('copy').onclick=async()=>{
 const input=$('sharing').querySelector('input');input.select()
 try{await navigator.clipboard.writeText(input.value);$('copy').textContent='Copied'}
 catch{$('copy').textContent='Select & copy the link'}
}
document.addEventListener('keydown',e=>{
 if(phase&&e.key==='Escape'){endMove();return}
 if(dialog.open||phase||!curr||e.ctrlKey||e.metaKey||e.altKey)return
 if(e.key.toLowerCase()==='m')return switchMode('model')
 if(e.key.toLowerCase()==='p')return switchMode('walk',curr.level)
 if(e.key==='Escape'){hidePanels();return}
 if(!$('drawer').hidden)return
 const k=e.key.toLowerCase()
 if(!['w','s','arrowleft','arrowright','arrowup','arrowdown','+','-','='].includes(k))return
 e.preventDefault();hideGuide();dx=dy=0
 if(k==='w'||k==='s')forward(k==='s')
 else if(k==='+'||k==='='||k==='-')zoom(k==='-'?6:-6)
 else{
  const h=(k==='arrowleft')-(k==='arrowright'),v=(k==='arrowup')-(k==='arrowdown')
  if(activeMode!=='plan'){yaw+=h*.13;pitch=clamp(pitch+v*.095,-1.45,1.45)}

  else{panX=clamp(panX-h*.06,-1,1);panY=clamp(panY+v*.06,-.8,.8)}
  dirty=true
 }
})
async function openLink(){
 const [id,a,b,requested,l,z]=location.hash.slice(1).split(',')
 const mode=requested&&!(light&&requested==='model')?requested:'walk'
 if(!curr&&mode==='model')root.classList.add('starting')
 const start=lookup.has(+id)?+id:info.start
 await go(start,'open',{yaw:Number.isFinite(+a)?+a:undefined,pitch:Number.isFinite(+b)?clamp(+b,-1.47,1.44):undefined})
 if(!curr){root.classList.remove('starting');return}
 if(Number.isFinite(+z))fov=clamp(+z,34,88)
 try{
  if(['model','plan','walk'].includes(mode))await switchMode(mode,levels[+l]?+l:curr.level)
 }finally{root.classList.remove('starting')}
}
async function init(){
 renderer=new T.WebGLRenderer({canvas:screen,antialias:true,alpha:false,powerPreference:'high-performance'})
 renderer.autoClear=false;renderer.setClearColor(0x201f1c)
 cam=new T.PerspectiveCamera(69,1,.0005,4);cam.up.set(0,0,1)
 modelCam=new T.OrthographicCamera(-1,1,1,-1,.01,9);modelCam.up.set(0,0,1)
 resize();new ResizeObserver(resize).observe(scene)
 if(!/^[\w-]{1,80}\/[a-f0-9]{32}$/.test(key))throw Error('Invalid tour')
 info=await (await get(base+'manifest.json')).json()
 rows=info.rows; outlines=info.outlines
 levels=outlines.map((_,i)=>outlines.length===1?'Floor plan':'Floor '+(i+1))
 document.querySelector('h1').textContent=info.title
 document.title=info.title+' · Hampton Estates 3D tour'
 $('size').textContent='3D download: '+Math.ceil(info.modelSize/1000000)+' MB.'
 if(query.has('preview'))$('share').hidden=true
 get(base+'depth.bin').then(r=>r.arrayBuffer()).then(b=>{if(b.byteLength===rows.length*depthH*depthW)depth=new Uint8Array(b)}).catch(()=>{})
 lookup=new Map(rows.map(r=>[r.id,r]))
 requestAnimationFrame(frame);await openLink()
 if(!light&&!reduced.matches)ensureGS()
 else if(!gsPromise)$('gs').hidden=true
 if(light)$('model').hidden=true
 window.addEventListener('hashchange',openLink)
}
init().catch(e=>{status(screen.getContext('webgl2')?'Could not load the tour. Reload to retry.':'This tour requires WebGL 2.');console.error(e)})

