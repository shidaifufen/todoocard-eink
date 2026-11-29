import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {parsePack} from '../shared/layout-pack.js';
import {sidebar,moveCard,withDeadline} from '../lib/boards.js';
const require=createRequire(import.meta.url),{resolveBoard}=require('../cloudfunctions/todocardContent/board-engine.js');
const manifest=JSON.parse(await readFile(new URL('../../layouts/boards/community-note.json',import.meta.url),'utf8'));
test('API board binds user fields, JSON paths and keeps defaults on acquisition failure',async()=>{
 const result=await resolveBoard(manifest,{heading:'我的看板',note:'自己的备注'},async()=>({name:'测试项目',stargazers_count:123}));
 const pack=parsePack(JSON.stringify(result.pack));
 assert.equal(result.values.stars,'123');assert.equal(result.values.heading,'我的看板');assert.equal(result.errors.length,0);
 assert.ok(pack.templates.custom.nodes.some(n=>n.text==='自己的备注'));
 const failed=await resolveBoard(manifest,{},async()=>{throw Error('offline');});
 assert.equal(failed.errors.length,1);assert.equal(failed.values.repo,'todoocard-eink');
});
test('API boards reject malformed mappings, number input, scripts and unknown fields',async()=>{
 for(const mutate of [m=>m.feeds[0].bindings.repo='constructor.name',m=>m.feeds[0].url='http://example.com',m=>m.fields.note.type='script',m=>m.script='eval',m=>m.template.script='eval']) {
  const m=structuredClone(manifest);mutate(m);await assert.rejects(resolveBoard(m,{},async()=>({})));
 }
 await assert.rejects(resolveBoard(manifest,{stars:'not a number'},async()=>({})),/数字/);
 const m=structuredClone(manifest);m.template.nodes.push({type:'text',text:'{{note}}',showIf:'note',textSize:32});
 const r=await resolveBoard(m,{note:''},async()=>({}));parsePack(JSON.stringify(r.pack));assert.equal(r.pack.templates.custom.nodes.length,manifest.template.nodes.length);
});
test('Removing a sidebar entry preserves membership for restoration and order',()=>{
 const builtin=[{id:'a',name:'甲'},{id:'b',name:'乙'}],state={cardOrder:['b','a'],hiddenCards:['a'],sceneShortcuts:['scene:movie']};
 assert.deepEqual(sidebar(state,builtin,[{id:'movie',name:'电影'}]).map(c=>c.id),['b','scene:movie']);
 assert.deepEqual(moveCard(['a','b','scene:movie'],'scene:movie','a'),['scene:movie','a','b']);
 state.hiddenCards=[];assert.equal(sidebar(state,builtin,[{id:'movie',name:'电影'}])[1].id,'a');
});
test('Acquisition deadlines reject stalled work',async()=>{
 await assert.rejects(withDeadline(new Promise(()=>{}),15),/超时/);
});
let page;globalThis.Page=definition=>page=definition;await import('../pages/workshop/index.js');
test('History snapshots keep original content without copying settings or private keys',()=>{
 const snapshot=page.cardSnapshot({weather:{temp:20},scale:135,ai:{key:'secret'},device:{id:'private'},plans:[1],boards:[2],quote:'原句'});
 assert.deepEqual(snapshot,{weather:{temp:20},quote:'原句',scale:135});
});
test('An exhausted random plan records failures and marks its execution to prevent rapid retries',async()=>{
 const now=new Date(),time=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');
 const ctx={visible:true,canvas:{},data:{},state:{device:{},plans:[{id:'p',enabled:true,start:time,end:'23:59',days:'all',interval:0,kinds:['board:a','board:b']}],history:[]},
  board:()=>({}),kindName:id=>id,updateBoard:async()=>{throw Error('offline');},sendKind:()=>{throw Error('must not send');},commit(p){Object.assign(this.state,p);}};
 await page.checkSchedule.call(ctx);
 assert.equal(ctx.state.history.length,2);assert.match(ctx.state.history[0].detail,/获取失败/);assert.ok(ctx.state.plans[0].last);assert.equal(ctx.planRunning,false);
});
