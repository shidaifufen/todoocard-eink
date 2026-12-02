import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {adaptive,adaptiveTone} from '../shared/adaptive-tone.js';
import {tuneImage,vivid} from '../shared/tone.js';
import {imageTone,withoutGeneration,load,cards} from '../lib/store.js';
import {fetchArtwork} from '../lib/content.js';

function image(width,height,pixel) {
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([...pixel(x,y),255],(y*width+x)*4);
  return {data,width,height};
}
function apply(input,tone) {
  const output={...input,data:input.data.slice()};
  const applied=tuneImage({getImageData:()=>output,putImageData(){}},0,0,input.width,input.height,tone);
  return {output,applied};
}
const mean=data=>data.reduce((sum,n,i)=>sum+(i%4!==3?n:0),0)/(data.length/4*3);

test('Adaptive analyzes a dark photo, lifts shadows and leaves the original pixels untouched',()=>{
  const dark=image(128,96,(x,y)=>[15+x*.7,12+y*.7,9+x*.45]),before=dark.data.slice();
  const tone=adaptiveTone(dark);
  assert.ok(tone.shadows>=20);assert.ok(tone.brightness>100);
  assert.ok(mean(apply(dark,adaptive).output.data)>mean(dark.data));
  assert.deepEqual(dark.data,before);
});

test('Bright photos get a conservative exposure instead of the fixed vivid boost',()=>{
  const bright=image(128,96,(x,y)=>[175+x*.6,172+y*.7,165+x*.65]);
  const tone=adaptiveTone(bright);
  assert.ok(tone.brightness<=100);assert.equal(tone.shadows,0);
  const clipped=data=>data.reduce((n,v,i)=>n+(i%4!==3&&v===255?1:0),0);
  assert.ok(clipped(apply(bright,adaptive).output.data)<clipped(apply(bright,vivid).output.data));
});

test('Flat white-backed graphics get clean-color snapping without gray-to-color saturation',()=>{
  const graphic=image(96,96,(x,y)=>x<80&&y<80?[250,250,250]:[12,12,12]);
  const tone=adaptiveTone(graphic);assert.equal(tone.reason,'图文净底');assert.equal(tone.snap,72);
  assert.equal(tone.saturation,100);assert.equal(tone.shadows,0);
});

test('Grayscale, transparent, low-range and tiny images produce bounded finite controls',()=>{
  for(const input of [image(128,128,(x)=>[x*2,x*2,x*2]),image(1,1,()=>[3,3,3]),
    image(64,64,(x,y)=>[110+x%5,120+y%5,125]),{width:1,height:1,data:new Uint8ClampedArray(4)}]) {
    const tone=adaptiveTone(input);
    for(const key of ['brightness','contrast','saturation','shadows','snap'])assert.ok(Number.isFinite(tone[key]));
    assert.ok(tone.brightness>=90&&tone.brightness<=113);assert.ok(tone.contrast<=132);
  }
  assert.equal(adaptiveTone(image(16,16,x=>[x*16,x*16,x*16])).saturation,100);
});

test('Re-rendering adaptive settings starts from the original and never compounds slider values',()=>{
  const source=image(64,64,(x,y)=>[x*3,y*2,65]);
  const first=apply(source,adaptive),second=apply(source,first.applied);
  assert.deepEqual(first.output.data,second.output.data);
  const manual=apply(source,{...first.applied,adaptive:false,brightness:98});
  assert.equal(manual.applied.brightness,98);assert.notDeepEqual(first.output.data,manual.output.data);
});

test('Pastel art gains chroma without washing it to white, while already vivid art is restrained',()=>{
  const pale=image(96,96,(x)=>x<32?[196,219,232]:x<64?[228,194,219]:[239,213,174]);
  const strong=image(96,96,(x)=>x<32?[20,80,230]:x<64?[230,30,100]:[20,200,80]);
  const pastel=adaptiveTone(pale),vibrant=adaptiveTone(strong);
  assert.equal(pastel.reason,'浅色插画增色');assert.ok(pastel.saturation>=150);assert.ok(pastel.brightness<=100);
  assert.ok(vibrant.saturation<pastel.saturation);
  const chroma=data=>{let s=0;for(let i=0;i<data.length;i+=4)s+=Math.max(...data.slice(i,i+3))-Math.min(...data.slice(i,i+3));return s/(data.length/4);};
  const output=apply(pale,adaptive).output;
  assert.ok(chroma(output.data)>chroma(pale.data)*1.2);
  assert.ok(output.data.some((v,i)=>i%4!==3&&v<180));
});

test('A white paper background stays neutral and current user-selected fixed presets stay fixed',()=>{
  const original=image(64,64,(x)=>x<55?[255,255,255]:[5,5,5]);const output=apply(original,adaptive).output;
  for(let y=0;y<64;y++)assert.deepEqual([...output.data.slice(y*64*4,y*64*4+3)],[255,255,255]);
  const manual={brightness:101,contrast:108,saturation:117,shadows:0,snap:12};assert.equal(apply(original,manual).applied,manual);
});

test('Detail-aware snapping cleans flat fields but preserves color transitions without directional streaks',()=>{
  const source=image(12,8,(x)=>x<6?[220,32,28]:[20,45,219]);
  const tone={brightness:100,contrast:100,saturation:100,shadows:0,snap:60,protectDetails:true};
  const output=apply(source,tone).output.data;
  const pixel=(x,y)=>[...output.slice((y*12+x)*4,(y*12+x)*4+3)];
  assert.deepEqual(pixel(2,4),[255,0,0]);
  assert.deepEqual(pixel(5,4),[220,32,28]);
  assert.deepEqual(pixel(6,4),[20,45,219]);
  assert.deepEqual(pixel(5,1),pixel(5,6));
});

test('Photo and online defaults independently select adaptive for scheduled and newly opened images',()=>{
  const state={photoAdaptive:true,sceneAdaptive:false,photoPreset:'natural',scenePreset:'vivid',presets:{}};
  assert.ok(imageTone(state).adaptive);assert.equal(imageTone(state,true).brightness,107);
  state.sceneAdaptive=true;assert.ok(imageTone(state,true).adaptive);
});

test('Removing generation migrates old plans and credentials without deleting albums or send history',()=>{
  const before={kind:'ai',ai:{key:'old-private'},artwork:{ai:{path:'old'},bing:{path:'wallpaper'}},
    cardOrder:['ai','photo'],hiddenCards:['ai'],photos:[{path:'photo'}],
    plans:[{id:'only',enabled:true,kinds:['ai']},{id:'mixed',enabled:true,kinds:['ai','photo']}],
    history:[{kind:'ai',title:'旧图',path:'saved-image'}]};
  const after=withoutGeneration(before);
  assert.equal(after.ai,undefined);assert.equal(after.artwork.ai,undefined);assert.equal(after.kind,'summary');
  assert.deepEqual(after.cardOrder,['photo']);assert.deepEqual(after.hiddenCards,[]);
  assert.equal(after.plans[0].enabled,false);assert.deepEqual(after.plans[1].kinds,['photo']);
  assert.deepEqual(after.photos,before.photos);assert.equal(after.history[0].path,'saved-image');
  assert.equal(after.history[0].kind,'photo');assert.equal(before.ai.key,'old-private');
  let saved;
  globalThis.wx={getStorageSync:()=>before,setStorageSync:(key,value)=>saved=value};
  load();assert.equal(saved.ai,undefined);assert.ok(!cards.some(c=>c.id==='ai'));
});

test('The shipped small-program client has no generation calls, AI configuration UI or hidden entry methods',async()=>{
  await assert.rejects(fetchArtwork('ai'),/不支持/);
  const [content,ui,page]=await Promise.all(['../lib/content.js','../pages/workshop/index.wxml','../pages/workshop/index.js'].map(p=>readFile(new URL(p,import.meta.url),'utf8')));
  assert.ok(!/images\/generations|chat\/completions|api\.openai|api\.deepseek/.test(content));
  assert.ok(!/AI 生图|aiInput|poemAnalysis|artworkInput/.test(ui+page));
});

let page;globalThis.Page=value=>page=value;await import('../pages/workshop/index.js');
test('A manual slider exits adaptive and historical re-edit freezes the applied parameters',()=>{
  let patch;
  page.toneChange.call({data:{nav:'cards'},setData:p=>patch=p,redraw(){}},{detail:{value:112},currentTarget:{dataset:{id:'brightness'}}});
  assert.equal(patch['tone.adaptive'],false);assert.equal(patch['tone.brightness'],112);
  const result=page.historySource.call({data:{tone:adaptive},imageCard:()=>({path:'original'})},'photo',{
    appliedTone:{...adaptive,brightness:108,contrast:116},scheduled:true,
  });
  assert.equal(result.tone.brightness,108);assert.equal(result.tone.adaptive,false);assert.equal(result.photo.path,'original');
});


test('Panel vibrance keeps grayscale, white and deep shadows stable while separating pastel channels',async()=>{
  const fixtures=JSON.parse(await readFile(new URL('../../android/app/src/test/resources/panel-vibrance.json',import.meta.url),'utf8'));
  const tone={brightness:100,contrast:100,saturation:100,shadows:0,snap:0,panelVibrance:true};
  const browser=await import('../../web/online/tone.js');
  for(const row of fixtures) {
    const source=image(1,1,()=>row.rgb),result=apply(source,tone).output.data;
    assert.deepEqual([...result.slice(0,3)],row.expected);
    const view={...source,data:source.data.slice()};browser.tuneImage({getImageData:()=>view,putImageData(){}},0,0,1,1,tone);
    assert.deepEqual([...view.data.slice(0,3)],row.expected);
    assert.equal(Math.max(...row.expected),Math.max(...row.rgb));
    assert.ok(Math.max(...row.expected)-Math.min(...row.expected)>=Math.max(...row.rgb)-Math.min(...row.rgb));
  }
  const pastel=image(32,32,x=>x<16?[208,172,213]:[176,211,223]);
  assert.equal(adaptiveTone(pastel).panelVibrance,true);
  assert.equal(adaptiveTone(image(32,32,x=>[x*7,x*7,x*7])).panelVibrance,false);
});
