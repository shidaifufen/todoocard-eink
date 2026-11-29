import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {tryProviders,optionsFor,preferredFor} from '../shared/providers.js';
const require=createRequire(import.meta.url),{createOnline}=require('../cloudfunctions/todocardContent/online.js'),{createHandler}=require('../cloudfunctions/todocardContent/content.js');

test('Preferred interface is tried first and each backup is attempted once',async()=>{
 const seen=[];const result=await tryProviders('movie','cinemeta',async id=>{seen.push(id);if(id==='apple')return ['fresh'];if(id==='wikipedia')return [];throw Error('offline');});
 assert.deepEqual(seen,['cinemeta','douban','wmdb','wikipedia','apple']);assert.deepEqual(result.value,['fresh']);assert.equal(result.info.requested,'cinemeta');assert.equal(result.info.id,'apple');assert.equal(result.info.failures.length,4);assert.equal(result.info.fallback,true);
});
test('Timed-out preferred responses cannot replace the successful backup',async()=>{
 let primaryFinished=false;const seen=[];
 const result=await tryProviders('music','netease',id=>{seen.push(id);return id==='netease'?new Promise(resolve=>setTimeout(()=>{primaryFinished=true;resolve(['late']);},50)):Promise.resolve(['fresh']);},{perProviderMs:10,totalMs:100});
 assert.deepEqual(seen,['netease','apple']);assert.deepEqual(result.value,['fresh']);assert.equal(result.info.failures[0].message,'连接超时');
 await new Promise(resolve=>setTimeout(resolve,60));assert.equal(primaryFinished,true);assert.deepEqual(result.value,['fresh']);
});
test('A working preferred service does not also query its backup',async()=>{
 const seen=[];const result=await tryProviders('music','apple',async id=>{seen.push(id);return ['fresh'];});
 assert.deepEqual(seen,['apple']);assert.equal(result.info.fallback,false);
 await assert.rejects(tryProviders('music','https://example.com',()=>{throw Error('must not call');}),/接口选项无效/);
 assert.equal(preferredFor({providerPreferences:{music:'removed'}},'music'),'auto');assert.equal(optionsFor('rates').length,0);
});
test('Music search uses the preferred service and returns fallback provenance',async()=>{
 const seen=[];const online=createOnline(async address=>{
  const u=new URL(address);seen.push(u.hostname+u.pathname);
  if(u.hostname==='todocard.internal')throw Error('国内线路暂时离线');
  return {results:[{trackName:'晴天',artistName:'周杰伦',artworkUrl100:'https://is1-ssl.mzstatic.com/image/cover/100x100bb.jpg'}]};
 },()=>[]);
 const rows=await online.findItems('music','晴天','netease');assert.equal(rows[0].source,'Apple Music');assert.equal(rows[0].requestProvider.requested,'netease');assert.equal(rows[0].requestProvider.id,'apple');assert.equal(rows[0].requestProvider.fallback,true);assert.equal(seen.length,2);
});
test('Chinese movie search falls back from Cinemeta to Douban without losing the query',async()=>{
 const seen=[];const online=createOnline(async address=>{
  const u=new URL(address);seen.push(u);
  if(u.hostname!=='todocard.internal')throw Error('线路不可用');
  assert.equal(u.searchParams.get('q'),'流浪地球');return [{id:'12345',type:'movie',title:'流浪地球',year:'2019',img:'https://img1.doubanio.com/view/photo/s_ratio_poster/public/p12345.jpg'}];
 },()=>[]);
 const rows=await online.findItems('movie','流浪地球','cinemeta');assert.equal(rows[0].source,'豆瓣');assert.equal(rows[0].requestProvider.id,'douban');assert.equal(seen.length,2);
});
test('Quote preference and automatic backup preserve actual attribution',async()=>{
 const seen=[];const handle=createHandler({getCaller:()=> 'user',fetch:async u=>{
  seen.push(u.hostname);if(u.hostname.startsWith('international'))throw Error('offline');
  return {bytes:Buffer.from(JSON.stringify({hitokoto:'实际句子',from_who:'实际作者',from:'出处'}))};
 }});
 const result=await handle({action:'quote',provider:'hitokoto_backup'});
 assert.equal(result.ok,true);assert.deepEqual(seen,['international.v1.hitokoto.cn','v1.hitokoto.cn']);assert.equal(result.data.quoteBy,'实际作者');assert.equal(result.data.providerUsage.quote.id,'hitokoto');assert.equal(result.data.providerUsage.quote.fallback,true);
});
test('All-service failure contains both reasons and leaves selection unchanged',async()=>{
 const state={providerPreferences:{weather:'openmeteo'}};
 await assert.rejects(tryProviders('weather',preferredFor(state,'weather'),async id=>{throw Error(id+' offline');}),/openmeteo offline.*domestic offline/);
 assert.equal(state.providerPreferences.weather,'openmeteo');
});
test('Client and cloud deploy the same interface catalog and fallback policy',async()=>{
 const [client,cloud]=await Promise.all([readFile(new URL('../shared/providers.js',import.meta.url),'utf8'),readFile(new URL('../cloudfunctions/todocardContent/providers.js',import.meta.url),'utf8')]);assert.equal(client,cloud);
});
let page;globalThis.Page=definition=>page=definition;await import('../pages/workshop/index.js');
test('Choosing a preferred interface retains the preview and invalidates the old cached selection',()=>{
 const item={id:'old'},ctx={state:{providerPreferences:{weather:'domestic'},sceneCache:{music:{savedAt:123}}},data:{sceneItem:item,sceneResults:[1]},sceneSequence:1,feedSequence:1,
  commit(p){Object.assign(this.state,p);},setData(p){Object.assign(this.data,p);}};
 page.chooseProvider.call(ctx,{detail:{value:2},currentTarget:{dataset:{key:'music'}}});
 assert.equal(ctx.state.providerPreferences.music,'apple');assert.equal(ctx.state.providerPreferences.weather,'domestic');assert.equal(ctx.state.sceneCache.music.savedAt,0);assert.equal(ctx.data.sceneItem,item);assert.deepEqual(ctx.data.sceneResults,[]);
});

test('Preferred Open-Meteo weather falls back to fresh domestic data',async()=>{
 const now=new Date(Date.now()+8*3600000),day=now.toISOString().slice(0,10),at=now.toISOString().replace(/[-:T]/g,'').slice(0,12);
 const hosts=[];const handle=createHandler({getCaller:()=> 'user',fetch:async u=>{
  hosts.push(u.hostname);
  if(u.hostname.includes('open-meteo'))throw Error('Open-Meteo offline');
  if(u.hostname==='toy1.weather.com.cn')return {bytes:Buffer.from('([{"ref":"101280601~guangdong~深圳~Shenzhen~深圳~Shenzhen~755~518001~SZ~广东"}])')};
  return {bytes:Buffer.from(JSON.stringify({data:{observe:{update_time:at,degree:'20',humidity:'60',weather_code:'1',weather:'多云'},air:{aqi:'35'},forecast_24h:{0:{time:day,max_degree:'25',min_degree:'15',day_weather:'晴'}},forecast_1h:{},rise:{}}}))};
 }});
 const reply=await handle({action:'weather',provider:'openmeteo',city:'深圳'});
 assert.equal(reply.ok,true);assert.equal(reply.data.weather.source,'腾讯天气');assert.equal(reply.data.providerUsage.weather.requested,'openmeteo');assert.equal(reply.data.providerUsage.weather.fallback,true);assert.equal(hosts[0],'geocoding-api.open-meteo.com');
});
test('Poem backup success replaces stale analysis and keeps its actual author',async()=>{
 const handle=createHandler({getCaller:()=> 'user',fetch:async u=>{
  if(u.hostname==='v2.jinrishici.com')throw Error('offline');
  return {bytes:Buffer.from(JSON.stringify({content:'海上生明月',origin:'望月怀远',author:'张九龄'}))};
 }});
 const reply=await handle({action:'poem',provider:'jinrishici'});
 assert.equal(reply.ok,true);assert.equal(reply.data.poem.author,'张九龄');assert.equal(reply.data.poemNote,'');assert.equal(reply.data.providerUsage.poem.id,'jinrishici_v1');assert.equal(reply.data.providerUsage.poem.fallback,true);
});

test('Chinese media backup distinguishes movies, series and animation',async()=>{
 const online=createOnline(async address=>{
  const u=new URL(address);if(u.pathname!=='/media/wmdb')throw Error('不应访问海外接口');
  return {data:[
   {doubanId:'1',type:'Movie',year:'2019',data:[{name:'电影版',genre:'科幻',poster:'https://img.wmdb.tv/movie/poster/movie.jpg'}]},
   {doubanId:'2',type:'TVSeries',episodes:30,year:'2023',data:[{name:'电视剧版',genre:'剧情',poster:'https://img.wmdb.tv/movie/poster/tv.webp'}]},
   {doubanId:'3',type:'TVSeries',episodes:100,year:'1993',data:[{name:'动漫版',genre:'动画',poster:'https://img.wmdb.tv/movie/poster/anime.jpg'}]},
  ]};
 },()=>[]);
 assert.equal((await online.findItems('movie','测试','wmdb'))[0].title,'电影版');
 const series=await online.findItems('series','测试','wmdb');assert.ok(series.every(r=>r.title!=='电影版'));
 const manga=await online.findItems('manga','测试','wmdb');assert.deepEqual(manga.map(r=>r.title),['动漫版']);assert.equal(manga[0].requestProvider.fallback,false);
});
