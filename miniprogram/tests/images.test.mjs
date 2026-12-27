import test from 'node:test';
import assert from 'node:assert/strict';
import {image,previewFile,loadArtwork} from '../lib/images.js';

const artwork='https://is1-ssl.mzstatic.com/image/movie/600x900bb.jpg';

function canvasImages(reads,invalid = new Set()) {
  return {createImage() {
    return {width:600,height:900,
      set src(path) {
        this.path=path;
        reads.push(path);
        queueMicrotask(() => {
          if (invalid.has(path)) this.onerror?.();
          else this.onload?.();
        });
      },
    };
  }};
}

test('image preparation uses the native local path and reduces oversized artwork',async()=>{
  const compressed=[];
  globalThis.wx={
    getImageInfo({src,success}) {
      success(src==='large' ? {width:2400,height:3600}
        : {width:600,height:900,path:'native:'+src,orientation:'up'});
    },
    compressImage(options) {compressed.push(options);options.success({tempFilePath:'small'});},
  };
  assert.deepEqual(await previewFile('cached'),{path:'native:cached'});
  assert.deepEqual(await previewFile('large'),{path:'small',orientation:1});
  assert.equal(compressed[0].compressedHeight,1600);
  assert.equal(compressed[0].src,'large');
});

test('Android canvas decode failure retries native re-encoding while retaining the original',async()=>{
  const reads=[],compressions=[];
  globalThis.wx={
    getImageInfo({src,success}) {success({width:600,height:900,path:src});},
    compressImage(options) {compressions.push(options);options.success({tempFilePath:'compatible.jpg'});},
  };
  const item={artwork,localArtwork:'saved:original'};
  const result=await loadArtwork(canvasImages(reads,new Set(['saved:original'])),item);
  assert.deepEqual(reads,['saved:original','compatible.jpg']);
  assert.equal(compressions[0].quality,95);
  assert.equal(result.bitmap.path,'compatible.jpg');
  assert.equal(result.path,'saved:original');
  assert.deepEqual(item,{artwork,localArtwork:'saved:original'});
});

test('an expired cached file and invalid website image recover through cloud before saving',async()=>{
  const reads=[],saved=[],requests=[];
  globalThis.wx={
    getImageInfo({src,success,fail}) {
      if (src==='saved:expired' || src==='site:invalid') return fail({errMsg:'getImageInfo:fail invalid image'});
      success({width:600,height:900,path:src});
    },
    downloadFile(options) {requests.push(options.url);options.success({statusCode:200,tempFilePath:'site:invalid'});},
    cloud:{
      init() {},
      async callFunction({data}) {assert.equal(data.url,artwork);return {result:{ok:true,data:{fileID:'cloud://movie'}}};},
      async downloadFile() {return {tempFilePath:'cloud:valid.jpg'};},
    },
    getFileSystemManager:()=>({saveFile({tempFilePath,success}) {saved.push(tempFilePath);success({savedFilePath:'saved:recovered.jpg'});}}),
  };
  const item={artwork,localArtwork:'saved:expired'};
  const result=await loadArtwork(canvasImages(reads),item);
  assert.equal(requests.length,1);
  assert.equal(result.path,'saved:recovered.jpg');
  assert.equal(result.bitmap.path,'cloud:valid.jpg');
  assert.deepEqual(saved,['cloud:valid.jpg']);
  assert.equal(item.localArtwork,'saved:expired');
});

test('WebP decodes directly when WeChat reports an image-info or resize limitation',async()=>{
  const reads=[];
  globalThis.wx={
    getImageInfo({fail}){fail({errMsg:'getImageInfo:fail unsupported WebP resize'});},
    compressImage(){throw Error('resize path should be skipped after image-info rejects WebP');},
  };
  const original='saved:original-illustration.webp';
  const result=await loadArtwork(canvasImages(reads),{artwork:'unused',localArtwork:original});
  assert.equal(result.path,original);
  assert.equal(result.bitmap.path,original);
  assert.deepEqual(reads,[original]);
});

test('a failed primary image decode reaches its alternate image address',async()=>{
  const reads=[],requests=[],saved=[];
  globalThis.wx={
    getImageInfo({src,success,fail}) {
      if (src==='broken') return fail({errMsg:'getImageInfo:fail invalid image'});
      success({width:600,height:900,path:src});
    },
    downloadFile(options) {
      const address=new URL(options.url).searchParams.get('url');requests.push(address);
      options.success({statusCode:200,tempFilePath:address===artwork?'broken':'fallback.jpg'});
    },
    cloud:{
      init() {},
      async callFunction() {return {result:{ok:true,data:{fileID:'cloud://broken'}}};},
      async downloadFile() {return {tempFilePath:'broken'};},
    },
    getFileSystemManager:()=>({saveFile({tempFilePath,success}) {saved.push(tempFilePath);success({savedFilePath:'saved:fallback.jpg'});}}),
  };
  const fallback='https://images.metahub.space/poster/medium/tt1234567/img';
  const result=await loadArtwork(canvasImages(reads),{artwork,artworkFallback:fallback});
  assert.deepEqual(requests,[artwork,fallback]);
  assert.deepEqual(saved,['fallback.jpg']);
  assert.equal(result.path,'saved:fallback.jpg');
});

test('a failed download is retryable without persisting an invalid cache or replacing the selection',async()=>{
  let valid=false,saves=0,downloads=0;
  const item={id:'movie-one',artwork,localArtwork:'saved:expired',title:'原电影'};
  const original=structuredClone(item);
  globalThis.wx={
    getImageInfo({src,success,fail}) {
      if (!valid || src==='saved:expired') return fail({errMsg:'getImageInfo:fail invalid image'});
      success({width:600,height:900,path:src});
    },
    downloadFile(options) {downloads++;options.success({statusCode:200,tempFilePath:'new.jpg'});},
    cloud:{
      init() {},
      async callFunction() {return {result:{ok:true,data:{fileID:'cloud://retry'}}};},
      async downloadFile() {return {tempFilePath:'new.jpg'};},
    },
    getFileSystemManager:()=>({saveFile({success}) {saves++;success({savedFilePath:'saved:retry.jpg'});}}),
  };
  await assert.rejects(loadArtwork(canvasImages([]),item),error=>/invalid image/.test(error.errMsg));
  assert.equal(saves,0);assert.deepEqual(item,original);
  valid=true;
  assert.equal((await loadArtwork(canvasImages([]),item)).path,'saved:retry.jpg');
  assert.equal(downloads,2);assert.equal(saves,1);assert.deepEqual(item,original);
});

test('a canvas decoder that never responds releases its queue after the timeout',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const source={};
  const pending=image({createImage:()=>source},'saved:stalled');
  const rejected=assert.rejects(pending,/图片读取超时/);
  t.mock.timers.tick(6000);
  await rejected;
  assert.equal(source.onload,null);assert.equal(source.onerror,null);
});

test('WebP temp files without extensions still decode when resizing fails and saved-file space is full',async()=>{
  globalThis.wx={
    downloadFile({success}) {success({statusCode:200,tempFilePath:'wxfile://tmp_42'});},
    getImageInfo({fail}) {fail({errMsg:'getImageInfo:fail unsupported format'});},
    getFileSystemManager:()=>({saveFile({fail}) {fail({errMsg:'quota exceeded'});}}),
  };
  const result=await loadArtwork(canvasImages([]),{artwork:'https://eo-img.loliapi.com/i/pe/img407.webp'});
  assert.equal(result.bitmap.path,'wxfile://tmp_42');
  assert.equal(result.path,'');
});
