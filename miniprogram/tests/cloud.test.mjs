import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../cloudfunctions/todocardContent/content.js';
import { buildServer } from '../cloudfunctions/todocardContent/http-server.js';
import { once } from 'node:events';
import { publicRequest, publicImage } from '../shared/miniplatform.js';

test('Cloud content accepts configured endpoints and confines cover downloads', async () => {
  const visited = [];
  const handle = createHandler({
    getCaller: () => 'wechat-user',
    fetch: async (url, options) => {
      visited.push(url.href);
      if (url.hostname.endsWith('mzstatic.com')) {
        assert.equal(options.redirect(new URL('https://unrelated.example/image/a')), false);
        return { bytes: Buffer.from('cover'), type: 'image/jpeg' };
      }
      return { bytes: Buffer.from('{"results":[]}') };
    },
    upload: async ({ cloudPath }) => {
      assert.match(cloudPath, /^public-media\/[a-f0-9]{64}\.jpg$/);
      return { fileID: 'cloud://cover' };
    },
  });
  const search = { action: 'request', url: 'https://itunes.apple.com/search', query: { term: '王菲' } };
  assert.deepEqual(await handle(search), { ok: true, data: { results: [] } });
  assert.equal((await handle({ ...search, text: true })).data, '{"results":[]}');
  assert.equal((await handle({ ...search, query: { destination: 'local' } })).ok, false);
  assert.equal((await handle({ ...search, url: 'https://itunes.apple.com.example/search' })).ok, false);
  assert.equal((await handle({ ...search, url: 'https://itunes.apple.com/lookup' })).ok, false);
  assert.equal((await handle({ action: 'image', url: 'https://127.0.0.1/image/a' })).ok, false);
  assert.deepEqual(await handle({ action: 'image', url: 'https://is1-ssl.mzstatic.com/image/cover.jpg' }),
    { ok: true, data: { fileID: 'cloud://cover' } });
  assert.equal(visited.length, 2);
});

test('Public requests and cover downloads use the website first', async () => {
  const calls = [];
  globalThis.wx = {
    request(options) {
      calls.push(options);
      options.success({ statusCode: 200, data: { ok: true, data: { hitokoto: '测试' } } });
    },
    downloadFile(options) {
      calls.push(options);
      options.success({ statusCode: 200, tempFilePath: 'wxfile://site-cover.jpg' });
    },
  };
  assert.equal((await publicRequest('https://v1.hitokoto.cn/')).hitokoto, '测试');
  assert.equal(await publicImage('https://is1-ssl.mzstatic.com/image/cover.jpg'), 'wxfile://site-cover.jpg');
  assert.equal(calls[0].url, 'https://hanlingo.cn/todoocard-api/v1/content');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].data.action, 'request');
  assert.equal(new URL(calls[1].url).origin, 'https://hanlingo.cn');
  assert.equal(new URL(calls[1].url).searchParams.get('url'), 'https://is1-ssl.mzstatic.com/image/cover.jpg');
});

test('Failed website requests and downloads fall back to the bound WeChat cloud client', async () => {
  const calls = [];
  globalThis.wx = {
    request(options) { options.fail({ errMsg: 'request:fail domain not registered' }); },
    cloud: {
      init: options => calls.push(options),
      callFunction: async options => {
        calls.push(options);
        const data = options.data.action === 'image' ? { fileID: 'cloud://cover' } : { hitokoto: '测试' };
        return { result: { ok: true, data } };
      },
      downloadFile: async options => {
        assert.equal(options.fileID, 'cloud://cover');
        return { tempFilePath: 'wxfile://cover.jpg' };
      },
    },
  };
  assert.equal((await publicRequest('https://v1.hitokoto.cn/')).hitokoto, '测试');
  assert.equal(await publicImage('https://is1-ssl.mzstatic.com/image/cover.jpg'), 'wxfile://cover.jpg');
  assert.match(calls[0].env, /^cloud1-/);
  assert.deepEqual(calls.slice(1).map(call => [call.name, call.data.action]), [
    ['todocardContent', 'request'], ['todocardContent', 'image'],
  ]);
  assert.deepEqual(calls.slice(1).map(call => call.config.env), [calls[0].env, calls[0].env]);
});

test('Website gateway serves images directly and keeps third-party board feeds on WeChat cloud', async t => {
  const handle = createHandler({
    getCaller: () => true, imageResponse: true,
    fetch: async () => ({ bytes: Buffer.from('cover'), type: 'image/jpg' }),
  });
  const server = buildServer(handle).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/todoocard-api/v1';
  const image = await fetch(base + '/image?url=' + encodeURIComponent('https://is1-ssl.mzstatic.com/image/cover.jpg'));
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/jpeg');
  assert.equal(await image.text(), 'cover');
  const custom = await fetch(base + '/content', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'board', manifest: { feeds: [{ url: 'https://example.com/feed' }] } }),
  });
  assert.equal(custom.status, 421);
  const publicData = await fetch(base + '/content', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'request', url: 'https://example.com/' }),
  });
  assert.equal(publicData.status, 422);
  assert.equal((await publicData.json()).ok, false);
});

test('Weather retries a connection timeout and idioms are served from the cloud bundle', async () => {
  let attempts = 0;
  const handle = createHandler({
    getCaller: () => 'wechat-user',
    fetch: async () => {
      if (++attempts === 1) throw Object.assign(new Error('network timeout'), { code: 'ABORT_ERR' });
      return { bytes: Buffer.from('{"current":{"temperature_2m":15}}') };
    },
  });
  const weather = await handle({ action: 'request', url: 'https://api.open-meteo.com/v1/forecast' });
  assert.equal(weather.data.current.temperature_2m, 15);
  const idioms = await handle({ action: 'idioms', query: '持之以恒' });
  assert.ok(idioms.data.some(item => item.word === '持之以恒'));
  assert.equal(attempts, 2);
});


test('Domestic JPEG MIME variant downloads through cloud storage',async()=>{
 const handle=createHandler({getCaller:()=> 'user',fetch:async()=>({bytes:Buffer.from('cover'),type:'image/jpg'}),upload:async()=>({fileID:'cloud://netease'})});
 const reply=await handle({action:'image',url:'https://p2.music.126.net/cover/109951170413587092.jpg'});
 assert.deepEqual(reply,{ok:true,data:{fileID:'cloud://netease'}});
});

test('Custom board APIs reject literal private addresses and reuse declared cache TTL',async()=>{
 let reads=0;
 const handle=createHandler({getCaller:()=> 'user',fetch:async(url,options)=>{reads++;assert.equal(typeof options.lookup,'function');return {bytes:Buffer.from('{"value":42}')}}});
 const manifest={boardVersion:1,name:'测试',fields:{value:{type:'number',default:0}},feeds:[{url:'https://example.com/data',ttlMinutes:30,bindings:{value:'value'}}],template:{nodes:[{type:'text',text:'{{value}}'}]}};
 assert.equal((await handle({action:'board',manifest})).data.values.value,'42');
 assert.equal((await handle({action:'board',manifest})).data.values.value,'42');assert.equal(reads,1);
 manifest.feeds[0].url='https://127.0.0.1/data';
 const refused=await handle({action:'board',manifest});assert.equal(refused.ok,false);assert.equal(reads,1);
});
