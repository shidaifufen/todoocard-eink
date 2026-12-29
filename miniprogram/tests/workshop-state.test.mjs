import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {deviceView,savedDeviceView,friendlyFailure} from '../pages/workshop/device.js';
import {planRows,historyRows,freshPlan} from '../pages/workshop/plans.js';
let page;
globalThis.Page=value=>page=value;
await import('../pages/workshop/index.js');

const device={id:'card-one',name:'TodooCard'};

test('connection status persists across pages and only applies to the selected device',()=>{
  const saved={device,lastConnection:{deviceId:'card-one',phase:'verified',battery:64,at:Date.now()}};
  const view=savedDeviceView(saved,true);
  assert.equal(view.label,'上次验证通过');
  assert.equal(view.battery,64);
  assert.equal(view.ready,true);
  const priorFailure=savedDeviceView({device,lastConnection:{deviceId:'card-one',phase:'failed',detail:'未收到回执',at:Date.now()}},true);
  assert.equal(priorFailure.label,'上次连接失败');
  assert.match(priorFailure.detail,/上次记录/);
  assert.equal(savedDeviceView({device:{id:'card-two',name:'Other'},lastConnection:saved.lastConnection}).phase,'selected');
  assert.equal(deviceView(null,'idle').action,'去连接');
});

test('connection progress and error remain visibly distinguished',()=>{
  assert.equal(deviceView(device,'verifying').active,true);
  assert.equal(deviceView(device,'verifying').tone,'working');
  assert.equal(deviceView(device,'verified').label,'连接验证通过');
  assert.equal(deviceView(device,'failed',{detail:'配对认证失败'}).error,true);
  globalThis.wx={getDeviceInfo:()=>({platform:'ios'})};
  const advice=friendlyFailure('createBLEConnection:fail errorCode:10003 Peer removed pairing information');
  assert.match(advice,/设置 → 蓝牙/);
  assert.match(advice,/忽略此设备/);
});

test('battery pairing can succeed while iPhone image transport discovery remains pending',()=>{
  const link=deviceView(device,'transportMissing',{battery:72});
  assert.equal(link.tone,'waiting');
  assert.equal(link.error,true);
  assert.equal(link.ready,false);
  assert.equal(link.action,'重试服务');
  assert.match(link.label,/传图通道未响应/);
  assert.match(link.detail,/72%/);
});

test('bottom tabs remain legible during a push and navigation stays guarded',async()=>{
  const wxml=await readFile(new URL('../pages/workshop/index.wxml',import.meta.url),'utf8');
  const source=await readFile(new URL('../pages/workshop/index.js',import.meta.url),'utf8');
  const tabs=wxml.match(/<button wx:for="\{\{tabs\}\}"[\s\S]*?<\/button>/)?.[0] || '';
  assert.ok(tabs);
  assert.match(tabs,/aria-disabled="\{\{busy\}\}"/);
  assert.doesNotMatch(tabs,/\sdisabled="\{\{busy\}\}"/);
  assert.match(source,/goTo\(id\)\s*\{\s*if \(this\.data\.busy\) return wx\.showToast/);
  const styles=await readFile(new URL('../pages/workshop/base.wxss',import.meta.url),'utf8');
  assert.match(styles,/\.theme-dark button\.nav-item:not\(\.current\) \{color:#d8e6e1;\}/);
});

test('history separates confirmed, uncertain and failed pushes with actionable details',()=>{
  const rows=historyRows([
    {confirmed:true,detail:'收到设备回执'},
    {confirmed:false,outcome:'uncertain',detail:'数据已写入，等待显影超时'},
    {confirmed:false,outcome:'failed',detail:'连接失败'},
  ]);
  assert.deepEqual(rows.map(row=>row.outcomeText),['已显影','待确认','失败']);
  assert.match(rows[2].detail,/连接失败/);
});

test('plan cards show schedule summary and the new plan is valid for immediate use',()=>{
  const row=planRows([{...freshPlan(),kinds:['summary','weather'],interval:30,days:'workday'}],id=>({summary:'每日总结',weather:'天气看板'})[id]);
  assert.equal(row[0].names,'每日总结、天气看板');
  assert.equal(row[0].repeat,'工作日 · 每 30 分钟，至 22:00');
  assert.deepEqual(freshPlan().kinds,['summary']);
});

test('opening the online scene selector restores its own scene preview and bypasses weather refresh',async()=>{
  const saved={id:'song-1',kind:'music',title:'测试歌曲'};
  const ctx={
    state:{kind:'summary',sceneItem:saved,sceneCache:{music:saved},scale:100,spacing:100,elementSpacing:100,textSnap:40,online:true,
      photoPreset:'natural',scenePreset:'vivid',presets:{}},
    data:{kind:'summary',scene:'music',busy:false},
    setData(patch,callback){Object.assign(this.data,patch);callback?.();},
    commit(patch){Object.assign(this.state,patch);},kindName:id=>id,
    canRefresh:()=>true,board:()=>null,updateProviderRows(){},updateImageEditor(){},
    redraw(){this.redrawn=true;},
  };
  ctx.autoRefresh=()=>page.autoRefresh.call(ctx);
  globalThis.wx={pageScrollTo(){}};
  page.openKind.call(ctx,'online');
  assert.equal(ctx.data.previewLoading,true);
  assert.equal(ctx.data.scene,'music');
  assert.equal(ctx.data.sceneItem.id,'song-1');
  assert.equal(ctx.redrawn,true);
  await page.autoRefresh.call(ctx);
  assert.equal(ctx.refreshed,undefined);
});

test('adding a multi-template release preserves the explicitly selected card kind',async()=>{
  const result={origin:'https://raw.githubusercontent.com/example/layouts/main/default.json',pack:{
    name:'多个类型',templates:{summary:{name:'总结',nodes:[]},weather:{name:'天气',nodes:[]}},
  }};
  const ctx={state:{boards:[],hiddenCards:[]},data:{},commit(patch){Object.assign(this.state,patch);},
    setData(patch){Object.assign(this.data,patch);},openKind(id){this.opened=id;}};
  await page.addBoard.call(ctx,result,'weather');
  assert.equal(ctx.state.boards.length,1);
  assert.equal(ctx.state.boards[0].kind,'weather');
  assert.deepEqual(Object.keys(ctx.state.boards[0].pack.templates),['weather']);
  assert.equal(ctx.opened,'board:'+ctx.state.boards[0].id);
});

test('retrying a failed cached illustration fetches a fresh image instead of replaying the broken URL',async()=>{
  const old={id:'acg:broken',kind:'acg',artwork:'https://eo-img.loliapi.com/i/pe/old.webp',savedAt:Date.now()};
  const ctx={data:{kind:'scene:acg',scene:'acg',sceneItem:old},state:{sceneCache:{acg:old}},
    setData(patch){Object.assign(this.data,patch);},
    commit(patch){Object.assign(this.state,patch);},
    randomScene(){this.refetched=true;return Promise.resolve();},redraw(){this.redrawn=true;}};
  await page.retryPreview.call(ctx);
  assert.equal(ctx.state.sceneCache.acg.savedAt,0);
  assert.equal(ctx.refetched,true);
  assert.equal(ctx.redrawn,undefined);
});

test('music layout shortcuts apply their size and lyric mode together',()=>{
  const song={id:'song',kind:'music'};
  const ctx={data:{busy:false,lyricMode:'cover',sceneFont:140},state:{sceneFont:140},
    setData(patch){Object.assign(this.data,patch);},commit(patch){Object.assign(this.state,patch);},
    saveScene(){this.saved=true;},redraw(){this.redrawn=true;}};
  page.applyMusicLayoutPreset.call(ctx,{currentTarget:{dataset:{id:'lyrics'}}});
  assert.equal(ctx.data.lyricMode,'lyrics');assert.equal(ctx.data.sceneFont,110);
  assert.equal(ctx.data.sceneAutoFont,true);assert.equal(ctx.saved,true);assert.equal(ctx.redrawn,true);
});

test('tone shortcut applies a preset immediately and manual edits leave preset state',()=>{
  const ctx={data:{tone:{brightness:100},toneNote:'',nav:'cards'},state:{presets:{}},
    setData(patch){
      for(const [path,value] of Object.entries(patch)){
        const parts=path.split('.');let target=this.data;
        for(const part of parts.slice(0,-1))target=target[part]||={};target[parts.at(-1)]=value;
      }
    },redraw(){this.redrawn=true;}};
  page.useTone.call(ctx,{currentTarget:{dataset:{id:'vivid'}}});
  assert.equal(ctx.data.tonePresetId,'vivid');assert.equal(ctx.data.tone.adaptive,undefined);assert.equal(ctx.redrawn,true);
  page.toneChange.call(ctx,{detail:{value:121},currentTarget:{dataset:{id:'contrast'}}});
  assert.equal(ctx.data.tonePresetId,'');assert.equal(ctx.data.tone.contrast,121);
});

test('layout shortcut updates the visible sliders and persisted defaults together',()=>{
  const ctx={data:{busy:false,status:''},state:{scale:100,spacing:100,elementSpacing:100,textSnap:45},
    setData(patch){Object.assign(this.data,patch);},
    commit(patch){Object.assign(this.state,patch);},
    redraw(){this.redrawn=true;}};
  page.applyLayoutPreset.call(ctx,{currentTarget:{dataset:{id:'spacious'}}});
  assert.deepEqual([ctx.data.draftScale,ctx.data.draftSpacing,ctx.data.draftElement,ctx.data.draftSnap],[150,118,112,45]);
  assert.deepEqual([ctx.state.scale,ctx.state.spacing,ctx.state.elementSpacing,ctx.state.textSnap],[150,118,112,45]);
  assert.equal(ctx.data.layoutPresetId,'spacious');assert.equal(ctx.redrawn,true);
});

test('quick tone defaults apply independently to photo and online images',()=>{
  const ctx={data:{busy:false},state:{photoAdaptive:true,sceneAdaptive:true,photoPreset:'natural',scenePreset:'natural'},
    setData(patch){Object.assign(this.data,patch);},commit(patch){Object.assign(this.state,patch);}};
  page.setDefaultTonePreset.call(ctx,{currentTarget:{dataset:{id:'vivid',target:'photo'}}});
  assert.equal(ctx.state.photoAdaptive,false);assert.equal(ctx.state.photoPreset,'vivid');
  assert.equal(ctx.state.sceneAdaptive,true);assert.equal(ctx.state.scenePreset,'natural');
  page.setDefaultTonePreset.call(ctx,{currentTarget:{dataset:{id:'adaptive',target:'scene'}}});
  assert.equal(ctx.state.sceneAdaptive,true);assert.equal(ctx.state.photoPreset,'vivid');
});
