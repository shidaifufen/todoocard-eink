import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {catalog,snapshots} from '../lib/bundled-layouts.js';
import {fetchBoard} from '../lib/boards.js';
import {branchesFor,categoriesFor,catalogChoices,flattenCatalog,versionsFor} from '../lib/layout-catalog.js';
const require=createRequire(import.meta.url);
const {createHandler}=require('../cloudfunctions/todocardContent/content.js');

let workshop;
globalThis.Page = page => { workshop = page; };
await import('../pages/workshop/index.js');

const rows=[
  {category:'weather',categoryTitle:'天气',branch:'forecast',branchTitle:'大字卡',version:'v2',versionName:'清晰天气 v2',url:'https://example.org/v2.json'},
  {category:'weather',categoryTitle:'天气',branch:'forecast',branchTitle:'大字卡',version:'v1',versionName:'经典布局 v1',url:'https://example.org/v1.json'},
  {category:'weather',categoryTitle:'天气',branch:'blocks',branchTitle:'色块卡',version:'v1',versionName:'色块 v1',url:'https://example.org/blocks.json'},
  {category:'quote',categoryTitle:'每日一句',branch:'minimal',branchTitle:'极简',version:'latest',versionName:'最新版',url:'https://example.org/quote.json'},
];

test('cloud catalog choices narrow by type, style branch, and version',()=>{
  assert.deepEqual(categoriesFor(rows),[
    {id:'weather',title:'天气'},
    {id:'quote',title:'每日一句'},
  ]);
  assert.deepEqual(branchesFor(rows,'weather'),[
    {id:'forecast',title:'大字卡'},
    {id:'blocks',title:'色块卡'},
  ]);
  assert.deepEqual(versionsFor(rows,'weather','forecast').map(row=>row.version),['v2','v1']);
  assert.equal(versionsFor(rows,'quote','missing').length,0);
});

test('bundled catalogue expands into the same version rows as online cloud directory',()=>{
  const rows=flattenCatalog({catalogVersion:1,categories:[{
    id:'weather',title:'天气',branches:[{id:'big',title:'大字天气',description:'温度与预报',kind:'weather',versions:[
      {id:'v2',name:'清晰版',url:'https://example.org/v2.json'},
    ]}],
  }]});
  assert.deepEqual(rows,[{
    title:'大字天气',kind:'weather',category:'weather',categoryTitle:'天气',branch:'big',branchTitle:'大字天气',
    version:'v2',versionName:'清晰版',url:'https://example.org/v2.json',group:'天气',description:'温度与预报',
  }]);
});

test('cloud catalog falls back to the bundled public directory when GitHub is unavailable',async()=>{
  const handler=createHandler({getCaller:()=> 'user',fetch:async()=>{throw Error('offline');}});
  const reply=await handler({action:'catalog'});
  assert.equal(reply.ok,true);
  assert.deepEqual(reply.data,flattenCatalog(catalog));
  assert.ok(reply.data.some(item=>item.category==='weather'&&item.branch==='weather-dashboard'&&item.version==='v1'));
  assert.ok(reply.data.some(item=>item.category==='weather'&&item.branch==='weather-dashboard'&&item.version==='v2'));
  assert.ok(reply.data.every(item=>item.url.startsWith('https://raw.githubusercontent.com/shidaifufen/todoocard-eink/')));
});

test('search finds the selected version and resets the style when switching categories',()=>{
  const v1=catalogChoices(rows,'经典布局');
  assert.equal(v1.selected.version,'v1');
  assert.equal(catalogChoices(rows,'',v1.selected).versionIndex,1);
  assert.equal(catalogChoices(rows,'',{category:'quote'}).selected.branch,'minimal');
  assert.equal(catalogChoices(rows,'无结果').selected,null);
});

test('the selected catalogue version opens a single-card preview with its branch and version identity',()=>{
  const selected={category:'quote',categoryTitle:'每日一句',branch:'minimal',branchTitle:'极简引文',kind:'quote',version:'v2',versionName:'极简引文 · v2',url:'https://example.org/quote-v2.json'};
  const ctx={data:{catalogChoices:{selected}},importBoardLink(url,options){this.request={url,options};}};
  workshop.chooseCloud.call(ctx);
  assert.equal(ctx.request.url,selected.url);
  assert.equal(ctx.request.options.catalog,selected);

  const previewContext={data:{},setData(patch){Object.assign(this.data,patch);},redraw(){},preparePackPreviews(){}};
  const beforeWx=globalThis.wx;
  globalThis.wx={...(beforeWx||{}),pageScrollTo(){}};
  try {
    workshop.openPreview.call(previewContext,{name:selected.branchTitle,templates:{quote:{name:selected.branchTitle,nodes:[]}}},false,false,selected);
    assert.deepEqual(previewContext.data.packKinds,[{id:'quote',name:'每日一句'}]);
    assert.equal(previewContext.data.previewCatalogSelection.versionName,selected.versionName);
  } finally {
    globalThis.wx=beforeWx;
  }
});

test('a multi-template preview prepares a card thumbnail for every template',async()=>{
  const pack={name:'精选',templates:{summary:{name:'每日总结'},weather:{name:'天气看板'},weather2:{name:'色块天气'}}};
  const ctx={data:{previewPack:pack},state:{layout:null},catalogPreviewCanvas:{},packPreviewPaths:new Map(),
    previewCanvasQueue:Promise.resolve(),packPreviewGeneration:0,
    board(){return null;},
    setData(patch){Object.assign(this.data,patch);},
    renderPreviewFile(template){return Promise.resolve('/preview/'+template.name+'.png');}};
  await workshop.preparePackPreviews.call(ctx,pack,Object.keys(pack.templates).map(id=>({id,name:pack.templates[id].name})));
  assert.equal(ctx.data.packKinds.length,3);
  assert.deepEqual(ctx.data.packKinds.map(item=>item.previewPath),[
    '/preview/每日总结.png','/preview/天气看板.png','/preview/色块天气.png',
  ]);
});

test('previewing a detected full-pack update preserves every card in the preview',()=>{
  const pack={name:'精选',templates:{summary:{},weather:{},weather2:{}}};
  const ctx={data:{layoutUpdate:pack,kind:'summary'},board(){return null;},
    setData(patch){Object.assign(this.data,patch);},openPreview(pack){this.previewed=pack;}};
  workshop.previewUpdate.call(ctx);
  assert.equal(ctx.previewed,pack);
  assert.deepEqual(Object.keys(ctx.previewed.templates),['summary','weather','weather2']);
  const previewContext={data:{},setData(patch){Object.assign(this.data,patch);},redraw(){},
    preparePackPreviews(previewPack,kinds){this.previewed=previewPack;this.previewKinds=kinds;}};
  const beforeWx=globalThis.wx;
  globalThis.wx={...(beforeWx||{}),pageScrollTo(){}};
  try {
    workshop.openPreview.call(previewContext,pack);
    assert.equal(previewContext.data.packKinds.length,3);
    assert.equal(previewContext.previewKinds.length,3);
  } finally { globalThis.wx=beforeWx; }
});

test('offline preview uses only official static layouts and explicit refresh requires a network result',async()=>{
  globalThis.wx={request({success}){success({statusCode:503});}};
  const entries=flattenCatalog(catalog);
  for (const entry of entries) {
    if (entry.version==='live') {
      await assert.rejects(fetchBoard(entry.url));
    } else {
      const result=await fetchBoard(entry.url);
      assert.equal(result.bundled,true);
      assert.equal(result.pack.name,snapshots[entry.url].name);
    }
  }
  await assert.rejects(fetchBoard(entries[0].url,{},{allowBundled:false}));
  await assert.rejects(fetchBoard('https://github.com/example/test/blob/main/layout.json'));
});

test('an installed classic board switches version in place and retains plan and sidebar references',()=>{
  const [next,classic]=flattenCatalog(catalog).filter(row=>row.branch==='weather-dashboard');
  const old={id:'saved',origin:classic.url,kind:'weather',pack:snapshots[classic.url]};
  const state={boards:[old],cardOrder:['board:saved','summary'],hiddenCards:[],plans:[{kinds:['board:saved']}]};
  const ctx={data:{packKind:'weather'},state,commit(patch){Object.assign(state,patch);},
    setData(patch){Object.assign(this.data,patch);},openKind(id){this.opened=id;}};
  for(const selection of [next,classic]) {
    workshop.addBoard.call(ctx,{origin:selection.url,pack:snapshots[selection.url]});
    assert.equal(state.boards.length,1);
    assert.equal(state.boards[0].id,'saved');
    assert.equal(state.boards[0].version,selection.version);
    assert.equal(state.catalogSelection.url,selection.url);
    assert.equal(ctx.opened,state.plans[0].kinds[0]);
    assert.equal(ctx.opened,state.cardOrder[0]);
  }
});

test('official catalog and independent previews work when the gateway cannot reach GitHub Raw',async()=>{
  const requested=[];
  const entry=flattenCatalog(catalog).find(row => row.branch==='weather-dashboard' && row.version==='v2');
  globalThis.wx={request({data,success}) {
    requested.push(data.url);
    const value=data.url.includes('catalog.json') ? catalog : snapshots[entry.url];
    success({statusCode:200,data:{ok:true,data:JSON.stringify(value)}});
  }};
  const ctx={data:{catalogQuery:''},state:{},filterCatalog:workshop.filterCatalog,
    prepareCatalogPreviews(){},
    setData(patch){Object.assign(this.data,patch);}};
  await workshop.refreshCatalog.call(ctx);
  assert.equal(ctx.data.catalogChoices.categories.length,catalog.categories.length);
  const result=await fetchBoard(entry.url);
  assert.equal(result.origin,entry.url);
  assert.equal(result.pack.name,'清晰天气 · v2');
  assert.equal(requested.length,2);
  assert.ok(requested.every(url=>url.startsWith('https://api.github.com/repos/shidaifufen/todoocard-eink/contents/')));
});
