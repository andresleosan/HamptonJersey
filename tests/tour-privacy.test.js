const {test} = require('node:test');
const assert = require('node:assert/strict');
const {tourProvider, privateEmbedUrl, listingVideoUrl} = require('../site/tour-privacy.js');

test('only approved HTTPS providers can be embedded; Vimeo retains parameters and forces dnt', () => {
  assert.equal(tourProvider('https://my.matterport.com/show/?m=abc'), 'Matterport');
  assert.equal(tourProvider('https://www.youtube-nocookie.com/embed/abc'), 'YouTube');
  const url = new URL(privateEmbedUrl('https://player.vimeo.com/video/123?h=abc&dnt=0'));
  assert.equal(url.searchParams.get('h'), 'abc');
  assert.equal(url.searchParams.get('dnt'), '1');
  for (const value of ['http://player.vimeo.com/video/123', 'https://player.vimeo.com.evil.test/video/123', 'javascript:alert(1)', 'https://user:pass@player.vimeo.com/video/123']) {
    assert.equal(privateEmbedUrl(value), null);
    assert.equal(tourProvider(value), null);
  }
});

test('website video rejects unsupported hosts, paths, parameters and duplicate keys', () => {
  assert.equal(listingVideoUrl('https://player.vimeo.com/video/123?dnt=0'), 'https://player.vimeo.com/video/123?dnt=1');
  assert.equal(listingVideoUrl('https://www.youtube-nocookie.com/embed/fixture?start=12'),
    'https://www.youtube-nocookie.com/embed/fixture?start=12');
  for (const value of ['https://my.matterport.com/show/?m=abc', 'https://player.vimeo.com/account',
    'https://player.vimeo.com:8443/video/123', 'https://player.vimeo.com/video/123?dnt=0&dnt=1',
    'https://www.youtube-nocookie.com/embed/abc?tracking=1', 'https://player.vimeo.com.evil.test/video/123'])
    assert.equal(listingVideoUrl(value),null);
});

test('gate waits for a click, can unload, and offers retry or unload on timeout', () => {
  const {JSDOM} = require('jsdom');
  const {mountTourGate} = require('../site/tour-privacy.js');
  const dom = new JSDOM('<div id="stage"></div>');
  const old = {document:global.document, requestAnimationFrame:global.requestAnimationFrame,
    setTimeout:global.setTimeout, clearTimeout:global.clearTimeout};
  let timeout, loads = 0;
  try {
    global.document = dom.window.document;
    global.requestAnimationFrame = fn => fn();
    global.setTimeout = fn => {timeout=fn; return 1;}; global.clearTimeout = () => {};
    const stage = dom.window.document.querySelector('#stage');
    const cleanup = mountTourGate(stage,{url:'https://player.vimeo.com/video/123?h=abc',title:'Fixture',onLoaded:()=>loads++});
    assert.equal(stage.querySelector('iframe'),null);
    Object.defineProperty(dom.window.navigator, 'onLine', {value:false, configurable:true});
    stage.querySelector('button').click();
    assert.equal(stage.querySelector('iframe'),null); assert.equal(loads,0);
    assert.match(stage.querySelector('[role=alert]').textContent, /offline/);
    Object.defineProperty(dom.window.navigator, 'onLine', {value:true, configurable:true});
    [...stage.querySelectorAll('[role=alert] button')].find(b=>b.textContent === 'Try again').click();
    assert.equal(loads,1); assert.equal(new URL(stage.querySelector('iframe').src).searchParams.get('dnt'),'1');
    timeout(); assert.equal(stage.querySelector('[role=alert]') !== null,true);
    [...stage.querySelectorAll('[role=alert] button')].find(b=>b.textContent === 'Close the 3D tour').click();
    assert.equal(stage.querySelector('iframe'),null); assert.match(stage.textContent,/Start the 3D tour/);
    cleanup(); assert.equal(stage.children.length,0);
    // A provider we do not know is only linked to, and it says so.
    mountTourGate(stage,{url:'https://tours.example/1',title:'Fixture'});
    assert.deepEqual([stage.querySelector('button'),stage.querySelector('a').textContent],[null,'Open the 3D tour in a new tab']);
  } finally { Object.assign(global,old); dom.window.close(); }
});

test('independent video waits for a deliberate click and uses video-specific controls', () => {
  const {JSDOM}=require('jsdom');
  const {mountTourGate}=require('../site/tour-privacy.js');
  const dom=new JSDOM('<div id="stage"></div>');
  const old={document:global.document,requestAnimationFrame:global.requestAnimationFrame,
    setTimeout:global.setTimeout,clearTimeout:global.clearTimeout};
  try {
    global.document=dom.window.document;global.requestAnimationFrame=fn=>fn();
    global.setTimeout=()=>1;global.clearTimeout=()=>{};
    const stage=dom.window.document.querySelector('#stage');
    const dispose=mountTourGate(stage,{url:'https://player.vimeo.com/video/123',title:'Fixture',kind:'video'});
    assert.equal(stage.querySelector('iframe'),null);
    assert.match(stage.textContent,/connects to Vimeo, which receives your IP address.*Play the video/);
    stage.querySelector('button').click();
    assert.equal(stage.querySelector('iframe').title,'Video: Fixture');
    assert.match(stage.textContent,/Close the video/);
    dispose();assert.equal(stage.querySelector('iframe'),null);
  } finally {Object.assign(global,old);dom.window.close();}
});

test('a Hampton package loads only its fixed same-origin viewer and detaches on tab change',()=>{
  const {JSDOM}=require('jsdom');
  const dom=new JSDOM('<div id="stage"></div>',{url:'http://127.0.0.1:8334/'});
  const stage=dom.window.document.getElementById('stage');
  const previous=global.document;
  global.document=dom.window.document;
  try {
    const path='/viewer/?tour=HE-R001/'+'a'.repeat(32);
    const dispose=require('../site/tour-privacy.js').mountTourGate(stage,{url:'https://www.hamptonestatesjersey.com'+path,title:'Flat'});
    assert.equal(stage.querySelector('iframe').getAttribute('src'),path);
    dispose();
    assert.equal(stage.childElementCount,0);
  } finally {global.document=previous;dom.window.close();}
});
