import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parsePack,renderPack} from '../shared/layout-pack.js';
import {resolveNode,validateExtension} from '../shared/layout-capabilities.js';
const pack=node=>({schemaVersion:1,templates:{custom:{nodes:[node]}}});
test('defaults, bounds and affine rules have the same contract as Android',()=>{
  const n={type:'rect',x:10,y:100,width:100,height:100,adjustments:{y:{elementSpacing:100},height:{elementSpacing:-100}}};
  validateExtension(n);assert.equal(resolveNode(n,{elementSpacing:1.4}).y,140);
  const parsed=parsePack(JSON.stringify(pack(n)));assert.deepEqual(parsed.requires,['layout-adjustments']);
  for(const node of [{type:'text',baseline:-1},{type:'text',minTextSize:60,maxTextSize:20},
    {type:'text',overflow:'execute'},{type:'rect',adjustments:{y:{script:'alert(1)'}}},
    {type:'rect',y:700,height:90,adjustments:{y:{elementSpacing:700}}}])assert.throws(()=>parsePack(JSON.stringify(pack(node))));
  assert.throws(()=>parsePack(JSON.stringify({...pack({type:'rect'}),requires:['new-widget']})),/新版/);
  assert.throws(()=>validateExtension({baseline:Infinity}));
});
test('baseline text draws at large size and old packs retain their top alignment',()=>{
  const drawn=[],ctx=new Proxy({measureText:s=>({width:s.length*20}),fillText:(...a)=>drawn.push(a)},
    {get:(o,k)=>o[k]??(()=>{})});
  const n={type:'text',text:'11°',x:48,y:116,width:246,height:132,textSize:88,maxTextSize:103,baseline:115,overflow:'clip',bold:true};
  renderPack(ctx,pack(n).templates.custom,{now:new Date(),elementSpacing:100},{scale:1.3});
  assert.equal(drawn[0][2],115);assert.match(ctx.font,/103px/);
  drawn.length=0;renderPack(ctx,pack({type:'text',text:'old',width:300,height:100,shrink:false}).templates.custom,{now:new Date()});
  assert.equal(drawn[0][2],0);assert.equal(ctx.textBaseline,'top');
});
test('all shipped schema packs and extended weather pass shared validation',async()=>{
  const files=['default.json','weather-blocks.json','weather-blue.json'];
  for(const file of files){const raw=await readFile(new URL('../../layouts/'+file,import.meta.url),'utf8');const parsed=parsePack(raw);
    assert.ok(parsed.templates.weather2.nodes.some(n=>n.baseline!==undefined));
    assert.deepEqual(parsePack(JSON.stringify(parsed)),parsed);
  }
});
