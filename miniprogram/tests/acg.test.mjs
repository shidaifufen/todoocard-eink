import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire}from 'node:module';
import {acgImageURL}from '../../web/online/acg.js';
const require=createRequire(import.meta.url),{createOnline}=require('../cloudfunctions/todocardContent/online.js'),{createHandler}=require('../cloudfunctions/todocardContent/content.js');
const art='https://eo-img.loliapi.com/i/pe/img123.webp';
test('ACG is an independent category; each draw gets a new API response with provider provenance',async()=>{
 let calls=0;const online=createOnline(async address=>{assert.equal(address,'https://www.loliapi.com/acg/pe/?type=json');return {url:art.replace('123',String(++calls)),width:528,height:792};},()=>[]);
 assert.equal(online.kinds.acg.name,'二次元图片');
 const a=await online.randomItems('acg'),b=await online.randomItems('acg');
 assert.notEqual(a[0].id,b[0].id);assert.equal(a[0].requestProvider.id,'loli_portrait');assert.equal(calls,2);
});
test('ACG provider failure retries alternatives once; landscape and unknown search are explicit',async()=>{
 const calls=[];const online=createOnline(async address=>{calls.push(address);if(address.includes('/pe/'))throw Error('portrait offline');return {url:art.replace('/pe/','/pc/')};},()=>[]);
 const result=await online.randomItems('acg','loli_portrait');assert.equal(result[0].requestProvider.id,'loli_landscape');assert.ok(result[0].requestProvider.fallback);assert.equal(calls.length,2);
 await assert.rejects(online.findItems('acg','不支持的作品名'),/竖屏/);
 const landscape=createOnline(async address=>{assert.match(address,/\/pc\//);return {url:art};},()=>[]);
 assert.ok((await landscape.findItems('acg','横屏'))[0].artwork);
});
test('ACG accepts only expected image hosts, paths and safe nested provider URLs',()=>{
 assert.equal(acgImageURL(art),art);
 assert.equal(acgImageURL('https://eo-img.future.example/i/pe/img1.webp'),'https://eo-img.loliapi.com/i/pe/img1.webp');
 const original='https://tvax4.sinaimg.cn/large/abc123.jpg';
 assert.equal(acgImageURL('https://image.baidu.com/search/down?url='+encodeURIComponent(original)),original);
 for(const address of ['http://eo-img.loliapi.com/i/pe/img1.webp','https://127.0.0.1/i/pe/img1.webp','https://user:pass@eo-img.loliapi.com/i/pe/img1.webp','https://eo-img.loliapi.com/private/token','https://image.baidu.com/search/down?url=https://127.0.0.1/secret'])assert.equal(acgImageURL(address),'');
});
test('WeChat cloud image proxy accepts ACG originals but does not enable arbitrary image URLs',async()=>{
 const handler=createHandler({getCaller:()=> 'user',fetch:async url=>({bytes:Buffer.from('image'),type:'image/webp'}),upload:async()=>({fileID:'cloud://acg'})});
 assert.deepEqual(await handler({action:'image',url:art}),{ok:true,data:{fileID:'cloud://acg'}});
 assert.equal((await handler({action:'image',url:'https://eo-img.loliapi.com.evil/i/pe/img1.webp'})).ok,false);
});
