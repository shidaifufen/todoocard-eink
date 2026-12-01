import test from 'node:test';
import assert from 'node:assert/strict';
import {imageEditorTools,selectedEditorTool} from '../lib/image-editor.js';
let definition;globalThis.Page=p=>definition=p;
await import('../pages/workshop/index.js');
const event=id=>({currentTarget:{dataset:{id}}});
function context(data={}) {
  const ctx={data:{...structuredClone(definition.data),...data},state:{},redraws:[],
    setData(patch,callback){for(const [path,value]of Object.entries(patch)){
      const parts=path.split('.');let target=this.data;
      for(const part of parts.slice(0,-1))target=target[part]??={};
      target[parts.at(-1)]=value;
    }callback?.();},redraw(live){this.redraws.push(live);},};
  for(const name of ['updateImageEditor','selectEditorTool','togglePhoto','toneChange','toneChanging','changeCrop','cropChanging'])
    ctx[name]=definition[name].bind(ctx);
  return ctx;
}
test('photo, wallpaper, music and posters expose only applicable tools',()=>{
  assert.deepEqual(imageEditorTools({imageKind:true,kind:'photo'}).map(t=>t.id),['crop','tone','caption','presets']);
  assert.deepEqual(imageEditorTools({imageKind:true,kind:'bing'}).map(t=>t.id),['crop','tone','presets']);
  assert.deepEqual(imageEditorTools({kind:'online',scene:'music'}).map(t=>t.id),['tone','layout','lyrics','presets']);
  assert.deepEqual(imageEditorTools({kind:'scene:movie',scene:'movie'}).map(t=>t.id),['tone','presets']);
  assert.equal(selectedEditorTool({imageKind:true,kind:'photo',editorTool:'lyrics'}).editorTool,'tone');
});
test('changing tools and reopening retains the original image, crop, color and lyric selection',()=>{
  globalThis.wx={pageScrollTo(){}};
  const ctx=context({kind:'online',scene:'music',photoControls:false,tone:{brightness:112,contrast:118},
    crop:{zoom:170,x:23,y:-16},sceneItem:{id:'song'},lyricStart:12,lyricEnd:19});
  ctx.togglePhoto();const before=structuredClone(ctx.data);
  ctx.selectEditorTool(event('lyrics'));ctx.selectEditorTool(event('layout'));ctx.togglePhoto();ctx.togglePhoto();
  for(const key of ['tone','crop','sceneItem','lyricStart','lyricEnd'])assert.deepEqual(ctx.data[key],before[key]);
  assert.equal(ctx.data.editorTool,'layout');assert.equal(ctx.redraws.length,0);
  ctx.selectEditorTool(event('invalid'));assert.equal(ctx.data.editorTool,'layout');
});
test('dragging sliders updates the current parameters and requests throttled live rendering',()=>{
  const ctx=context({nav:'cards',tone:{adaptive:true},crop:{zoom:100,x:0,y:0}});
  ctx.toneChanging({...event('brightness'),detail:{value:119}});
  assert.equal(ctx.data.tone.brightness,119);assert.equal(ctx.data.tone.adaptive,false);assert.equal(ctx.redraws.at(-1),true);
  ctx.cropChanging({...event('zoom'),detail:{value:150}});
  assert.equal(ctx.data.crop.zoom,150);assert.equal(ctx.redraws.at(-1),true);
  ctx.toneChange({...event('contrast'),detail:{value:121}});
  assert.equal(ctx.data.tone.contrast,121);assert.equal(ctx.redraws.at(-1),false);
});
test('interacting with the tone or lyric tab cannot accidentally move the photo',()=>{
  let called=false;
  definition.touchPhotoStart.call({data:{photoControls:true,editorTool:'tone',imageKind:true},imageCard(){called=true;}},{touches:[{x:4,y:10}]});
  assert.equal(called,false);
});
test('live preview coalesces fast changes while an earlier frame is still rendering',async()=>{
  let release,draws=0;
  const first=new Promise(resolve=>release=resolve);
  const ctx={data:{nav:'cards',busy:false,kind:'photo'},canvas:{},setData(){},
    queueRender(fn){return fn();},draw(){draws++;return draws===1?first:Promise.resolve();},redraw:definition.redraw};
  ctx.redraw(true);ctx.redraw(true);ctx.redraw(true);
  await new Promise(resolve=>setTimeout(resolve,90));assert.equal(draws,1);
  ctx.redraw(true);await new Promise(resolve=>setTimeout(resolve,90));assert.equal(draws,1);
  release();await new Promise(resolve=>setTimeout(resolve,90));assert.equal(draws,2);
});
