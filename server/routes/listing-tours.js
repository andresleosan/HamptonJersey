import {json,fail,readJson} from '../http.js';
import {ON_MARKET} from '../listing.js';
import {readLive} from './public.js';
import {validateTour,assets,tourUrl,tourKey,PART,MiB} from '../../shared/listing-tour.js';

const prefix = (id,rev) => 'listing-tours/'+id+'/'+rev+'/';
const manifest = 'manifest.json';
const path = '([A-Za-z0-9_-]{1,80})/([a-f0-9]{32})';
const staff = '^/admin/listing-tours/'+path+'/';
const media = '(depth[.]bin|(?:fotos|views)-[0-9]{3}[.]jpg)';
const missing = () => fail(404,'Tour not available.');
async function eligible(env,id) {
  const [l] = await readLive(env,id);
  if (!l?.pub.image || !ON_MARKET.includes(l.row.availability)) missing();
  return l;
}

export async function checkTourChange(env,l,changes) {
  const url=changes.tour_url;
  if (!tourKey(url) || url===l.tour_url) return;
  const [id,rev]=tourKey(url).split('/');
  if (id!==l.id || !ON_MARKET.includes(changes.availability ?? l.availability) ||
      !await env.MEDIA.head(prefix(id,rev)+manifest)) fail(400,'Choose a completed tour for this available property.');
  await eligible(env,id);
}

async function upload({env,request,params:[id,rev,name]}) {
  await eligible(env,id);
  const dir=prefix(id,rev);
  if (await env.MEDIA.head(dir+manifest)) fail(409,'This tour is already complete.');
  const bytes=Number(request.headers.get('content-length'));
  if (!Number.isInteger(bytes) || bytes<1 || bytes>PART) fail(413,'Invalid file size.');
  const data=new Uint8Array(await request.arrayBuffer());
  if (data.length!==bytes || (name.endsWith('.jpg') && (data[0]!==255 || data[1]!==216 || data[2]!==255)) ||
      (name==='part-0' && (data[0]!==80 || data[1]!==75 || data[2]!==3 || data[3]!==4))) fail(400,'Invalid file: '+name);
  if (!await env.MEDIA.put(dir+name,data,{onlyIf:{etagDoesNotMatch:'*'}})) fail(409,'Duplicate file.');
  return json({ok:true});
}

async function finish({env,request,params:[id,rev]}) {
  await eligible(env,id);
  const dir=prefix(id,rev), body=await readJson(request,2*MiB);
  let info;
  try { info=validateTour(body); } catch { fail(400,'Invalid tour data.'); }
  const listing=await env.MEDIA.list({prefix:dir});
  const expected=assets(info);
  if (listing.truncated || listing.objects.length!==expected.size ||
      listing.objects.reduce((sum,o)=>sum+o.size,0)>768*MiB) fail(400,'Incomplete or oversized tour.');
  for (const {key,size} of listing.objects) {
    const name=key.slice(dir.length);
    if (!expected.has(name) || !size || size>PART || (expected.get(name) && expected.get(name)!==size))
      fail(400,'Unexpected file or size: '+name);
  }
  if (!await env.MEDIA.put(dir+manifest,JSON.stringify(info),{onlyIf:{etagDoesNotMatch:'*'}})) fail(409,'Already completed.');
  return json({url:tourUrl(id,rev)});
}

async function serve({env,admin,params:[id,rev,name]}) {
  const l=await eligible(env,id);
  if (!admin && l.pub.tourUrl!==tourUrl(id,rev)) missing();
  const dir=prefix(id,rev);
  const object=await env.MEDIA.get(dir+manifest);
  if (!object) missing();
  const info=await object.json();
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
  if (name===manifest) return json({...info,title:l.pub.title},200,headers);
  if (name==='model.sog') {
    // Stream one R2 part at a time so even the largest model fits the Worker memory limit.
    let index=0, reader;
    const stream=new ReadableStream({
      async pull(controller) {
        while (true) {
          if (!reader) {
            if (index*PART>=info.modelSize) return controller.close();
            const part=await env.MEDIA.get(dir+'part-'+index++);
            if (!part) return controller.error(Error('Missing model part'));
            reader=part.body.getReader();
          }
          const {done,value}=await reader.read();
          if (!done) return controller.enqueue(value);
          reader=null;
        }
      },
      cancel() { return reader?.cancel(); }
    });
    return new Response(stream,{headers:{...headers,'Content-Type':'application/octet-stream'}});
  }
  if (!assets(info).has(name)) missing();
  const file=await env.MEDIA.get(dir+name);
  if (!file) missing();
  return new Response(file.body,{headers:{...headers,'Content-Type':name.endsWith('.jpg')?'image/jpeg':'application/octet-stream'}});
}

const read='(manifest[.]json|model[.]sog|depth[.]bin|(?:fotos|views)-[0-9]{3}[.]jpg)$';
async function catalogue({env}) {
  const live=await readLive(env);
  return json(live.filter(({row,pub})=>pub.image && ON_MARKET.includes(row.availability))
    .map(({pub})=>({id:pub.id,title:pub.title,place:pub.place,hasTour:!!pub.tourUrl})));
}

export default [
  ['GET',/^\/admin\/listing-tours$/,catalogue,true],
  ['PUT',new RegExp(staff+media+'$'),upload,true],
  ['PUT',new RegExp(staff+'(part-(?:[0-9]|[12][0-9]|3[01]))$'),upload,true],
  ['POST',new RegExp(staff+'complete$'),finish,true],
  ['GET',new RegExp(staff+read),serve,true],
  ['GET',new RegExp('^/listing-tours/'+path+'/'+read),serve,false],
];
