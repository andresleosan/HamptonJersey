import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {makeEnv,seedListing,seedMedia,adminCookie,call,T0,ORIGIN} from './helpers.mjs';
import {handleApi} from '../../server/api.js';
import {assets,validateTour,tourUrl} from '../../shared/listing-tour.js';
import {importTour} from '../../admin/src/tour-package.js';
import {zipSync,strToU8} from 'fflate';

const row={id:1,name:'Living room',level:0,eye:[1,2,3],floorAnchor:[1,2,0],matrix:[1,0,0,0,1,0,0,0,1],map:[0,0],pitch:0,yaw:0,links:[],visible:[]};
const id='HE-R001', rev='a'.repeat(32), base='/listing-tours/'+id+'/'+rev+'/', staff='/admin'+base;
const info={rows:[row],modelSize:4};
test('validates positions and references and never evaluates the exported JS',async()=>{
  assert.throws(()=>validateTour({...info,rows:[{...row,visible:[2]}]}));
  assert.throws(()=>validateTour({...info,rows:[{...row,matrix:[1]}]}));
  const sog=zipSync({'meta.json':strToU8('{"count":1}'),'means_l.webp':new Uint8Array(1)});
  const jpg=Uint8Array.of(255,216,255);
  const files={'tour.json':strToU8(JSON.stringify([row])),'fotos/001.jpg':jpg,'views/001.jpg':jpg,'depth.bin':new Uint8Array(176*88),
    'tour.js':strToU8('throw Error("never"); const outlines=[["0 0 1 1","<script>",""]]'),'new.sog':sog};
  const folder=Object.entries(files).map(([name,data])=>Object.assign(new File([data],name),{webkitRelativePath:'new/'+name}));
  for (const input of [[new File([zipSync(files)],'home.zip')],folder]) {
    const sent=[];
    const result=await importTour(input,async name=>sent.push(name),()=>{});
    assert.equal(result.outlines[0][1],'');
    assert.deepEqual(sent.sort(),[...assets(result).keys()].sort());
  }
  await assert.rejects(importTour(folder.filter(f=>!f.name.endsWith('.sog')),()=>{},()=>{}),/sog/);
});
test('real R2 emulator: private staging, publication, access rules and removal',async t=>{
  const mf=new Miniflare(await convertV4MiniflareOptions({name:"tour-test",modules:true,script:'export default {}',r2Buckets:["MEDIA"]}));
  t.after(()=>mf.dispose());
  const env=makeEnv(),cookie=await adminCookie();
  env.MEDIA=await mf.getR2Bucket('MEDIA');
  seedListing(env);seedMedia(env);
  const complete=()=>call(env,'POST',staff+'complete',{cookie,body:info});
  const put=async(name,data)=>{
    const req=new Request(ORIGIN+'/api'+staff+name,{method:'PUT',body:data,headers:{cookie,origin:ORIGIN,'content-length':String(data.length)}});
    return (await handleApi(req,env,(staff+name).slice(1).split('/'),()=>{})).status;
  };
  assert.equal((await call(env,'POST',staff+'complete',{body:info})).status,401);
  assert.equal((await complete()).status,400);
  assert.equal(await put('tour.js',[1]),404);
  assert.equal(await put('views-001.jpg',Uint8Array.of(1,2,3)),400);
  for(const [name,n] of assets(info)) {
    const data=name==='part-0'?Uint8Array.of(80,75,3,4):n?new Uint8Array(n):Uint8Array.of(255,216,255);
    assert.equal(await put(name,data),200,name);
    assert.equal(await put(name,data),409);
  }
  const done=await complete();
  assert.equal(done.data.url,tourUrl(id,rev));
  const read=(url=base+'manifest.json')=>call(env,'GET',url);
  assert.equal((await read()).status,404);
  assert.equal((await call(env,'GET',staff+'manifest.json',{cookie})).status,200);
  const save=(tour_url,updated_at=T0)=>call(env,'PUT','/admin/listings/'+id,{cookie,body:{tour_url,updated_at}});
  assert.equal((await save(tourUrl('HE-R002',rev))).status,400);
  assert.equal((await save(tourUrl(id,'b'.repeat(32)))).status,400);
  const saved=await save(done.data.url);
  assert.equal(saved.status,200,JSON.stringify(saved.data));
  assert.equal((await read()).data.title,'Le Bernage');
  assert.equal((await read(base+'model.sog')).text,'PK\x03\x04');
  assert.equal((await read(base+'views-001.jpg')).headers.get('content-type'),'image/jpeg');
  for(const state of ["availability='sold'","availability='let'","published=0","archived_at='2026-01-01',published=0"]) {
    env.DB.raw.exec('UPDATE listings SET '+state);
    assert.equal((await read()).status,404);
    assert.equal((await complete()).status,404);
    env.DB.raw.exec("UPDATE listings SET published=1,archived_at=NULL,availability='for_sale'");
  }
  assert.equal((await save(null,saved.data.listing.updated_at)).status,200);
  assert.equal((await read()).status,404);
});

test('the picker only returns available homes visible in the catalogue',async()=>{
  const env=makeEnv(),cookie=await adminCookie();
  for(const [i,over] of [{},{availability:'sold'},{availability:'under_offer'},{published:0},{availability:'withdrawn'},
      {availability:'let_agreed'},{operation:'rent',availability:'to_let'},{}].entries()){
    const id='HE-R00'+(i+1);
    seedListing(env,{id,...over});
    if(i<7) seedMedia(env,{id:'M'+i,listing_id:id});
  }
  const path='/admin/listing-tours';
  assert.equal((await call(env,'GET',path)).status,401);
  assert.deepEqual((await call(env,'GET',path,{cookie})).data.map(l=>l.id),['HE-R001','HE-R007']);
});
