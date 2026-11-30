import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {imageMaterials,createMaterialInbox,materialInbox} from '../lib/materials.js';
import {importPhotoFiles} from '../lib/photo-import.js';

const material = (path,type='image/jpeg') => ({path,type,name:'聊天图片.jpg',size:1024});
const entry = (...items) => ({scene:1173,forwardMaterials:items});

test('WeChat declares only image material editing on the actual workshop page',async()=>{
  const config=JSON.parse(await readFile(new URL('../app.json',import.meta.url),'utf8'));
  assert.deepEqual(config.supportedMaterials.map(m=>m.materialType),['image/*']);
  const item=config.supportedMaterials[0];
  assert.ok(item.name.includes('${nickname}'));
  assert.ok(item.name.replace('${nickname}','').length<=6);
  assert.ok(item.desc.length<=22);
  assert.ok(config.pages.includes(item.path));
});

test('Material inbox handles cold and warm launches once without reading page query paths',()=>{
  const inbox=createMaterialInbox();
  assert.equal(inbox.receive({scene:1001,forwardMaterials:[material('ordinary')]}),false);
  assert.equal(inbox.receive(entry(material('cold'))),true);
  let calls=0;const stop=inbox.subscribe(()=>calls++);
  assert.equal(calls,0);assert.equal(inbox.take().files[0].path,'cold');
  assert.equal(inbox.take(),undefined);
  inbox.receive(entry(material('warm')));assert.equal(calls,1);
  assert.equal(inbox.take().files[0].path,'warm');assert.equal(inbox.hasPending(),false);
  stop();inbox.receive(entry(material('next')));assert.equal(calls,1);
});

test('Only valid image MIME entries are accepted, duplicate files and excess files are skipped',()=>{
  const batch=imageMaterials(entry(material('a'),material('a'),material('pdf','application/pdf'),
    material(''),...Array.from({length:12},(_,i)=>material('photo:'+i))));
  assert.equal(batch.files.length,9);assert.equal(batch.skipped,7);
  assert.equal(batch.files[0].path,'a');assert.equal(new Set(batch.files.map(f=>f.path)).size,9);
  assert.equal(imageMaterials({scene:1173}),null);
});

test('Import saves decodable images, carries orientation, and keeps partial failures out of the album',async()=>{
  const original=[{id:'old',path:'saved:old',meta:{}}],saved=[];
  const result=await importPhotoFiles([{path:'good'},{path:'expired'},{tempFilePath:'rotated'}],original,{
    preview:async path=>{if(path==='expired')throw Error('图片已失效');return {path:'small:'+path,orientation:6};},
    metadata:async()=>({camera:'原机型',orientation:1}),
    persist:async path=>{saved.push(path);return 'saved:'+path;},
  });
  assert.equal(original.length,1);assert.equal(result.photos.length,3);
  assert.equal(result.added.length,2);assert.notEqual(result.added[0].id,result.added[1].id);
  assert.equal(result.added[0].meta.orientation,6);assert.equal(result.added[0].meta.camera,'原机型');
  assert.deepEqual(saved,['small:good','small:rotated']);assert.deepEqual(result.errors,['图片已失效']);
});

test('A full album and oversized image do not delete older photos or write new files',async()=>{
  const services={preview:()=>{throw Error('must not decode');}};
  const full=await importPhotoFiles([{path:'chat'}],Array.from({length:14},(_,i)=>({id:String(i)})),services);
  assert.equal(full.photos.length,14);assert.equal(full.added.length,0);assert.match(full.errors[0],/相册已满/);
  const huge=await importPhotoFiles([{path:'large',size:41*1024*1024}],[],services);
  assert.match(huge.errors[0],/40MB/);
});

let page,app;
globalThis.Page=value=>page=value;
globalThis.App=value=>app=value;
await import('../pages/workshop/index.js');
await import('../app.js');

test('App onShow queues chat images and the page waits for the canvas and active BLE to finish',async()=>{
  while(materialInbox.hasPending())materialInbox.take();
  app.onShow(entry(material('chat:1')));
  const opened=[];
  const ctx={visible:true,data:{busy:false},canvas:null,
    async importPhotos(files,options){opened.push({files,options});}};
  assert.equal(await page.consumeMaterials.call(ctx),false);
  ctx.canvas={};ctx.data.busy=true;
  assert.equal(await page.consumeMaterials.call(ctx),false);assert.ok(materialInbox.hasPending());
  ctx.data.busy=false;
  assert.equal(await page.consumeMaterials.call(ctx),true);
  assert.equal(opened.length,1);assert.equal(opened[0].files[0].path,'chat:1');assert.ok(opened[0].options.chat);
  assert.equal(await page.consumeMaterials.call(ctx),false);
});

test('Concurrent material notifications queue while the first image imports and are not lost',async()=>{
  const opened=[];
  let release;
  const ctx={visible:true,canvas:{},data:{},async importPhotos(files){opened.push(files[0].path);if(opened.length===1)await new Promise(r=>release=r);}};
  materialInbox.receive(entry(material('first')));
  const job=page.consumeMaterials.call(ctx);
  materialInbox.receive(entry(material('second')));
  assert.equal(await page.consumeMaterials.call(ctx),false);
  release();assert.equal(await job,true);assert.deepEqual(opened,['first','second']);
});

test('Chat picker opens editable images with no automatic BLE transmission',async()=>{
  let requested,imported;
  globalThis.wx={chooseMessageFile(options){requested=options;options.success({tempFiles:[{path:'picked'}]});}};
  await page.chatPhotos.call({data:{},async importPhotos(files,options){imported={files,options};}});
  assert.equal(requested.type,'image');assert.equal(requested.count,9);
  assert.equal(imported.files[0].path,'picked');assert.equal(imported.options.chat,true);
  globalThis.wx={chooseMessageFile(options){options.fail({errMsg:'chooseMessageFile:fail cancel'});}};
  await page.chatPhotos.call({data:{},setData(){assert.fail('cancel should preserve editor/status');}});
});

test('Photo imports hold scheduled/manual transmission until the file is ready',async()=>{
  await page.sendKind.call({data:{importingPhotos:true}},'photo');
  await page.checkSchedule.call({visible:true,canvas:{},data:{importingPhotos:true},state:{} });
});
