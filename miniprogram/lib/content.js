import {preferredFor} from '../shared/providers.js';
import {cloudContent,call,publicImage,publicRequest,request} from '../shared/miniplatform.js';
import {rememberFile} from './images.js';

export async function refreshContent(kind, state, {strict=false}={}) {
  if(kind==='history') {
    const rows=await cloudContent('history',{provider:preferredFor(state,'history')});
    const previous=state.historyToday;
    const index=rows.findIndex(r=>r.title===previous?.title&&r.date===previous?.date);
    return {historyToday:rows[(index+1)%rows.length],providerUsage:{history:rows[0]?.requestProvider}};
  }
  if(['quote','poem'].includes(kind))return cloudContent(kind,{provider:preferredFor(state,kind)});
  if (kind === 'summary') {
    const results = await Promise.allSettled([refreshContent('quote', state), weather(state)]);
    if(strict && results.some(r=>r.status==='rejected'))throw Error('总结资料未能完整刷新：'+results.filter(r=>r.status==='rejected').map(r=>r.reason.message).join(' · '));
    const patches = results.filter(result => result.status === 'fulfilled').map(result => result.value);
    if (!patches.length) throw results[0].reason;
    return {...Object.assign({},...patches),providerUsage:Object.assign({},...patches.map(p=>p.providerUsage||{}))};
  }
  return weather(state);
}

async function weather(state) {
  return cloudContent('weather',{city:state.city.trim(),place:state.weather?.place,provider:preferredFor(state,'weather')});
}

export async function analysis(state) {
  const {endpoint, model, key} = state.ai;
  if (!endpoint || !model || !key) throw new Error('请在设置里填写文本接口、模型和密钥');
  const {poem} = state;
  const reply = await request(endpoint.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST', header: {'Content-Type': 'application/json', Authorization: 'Bearer ' + key},
    data: {model, max_tokens: 350, messages: [{role: 'user',
      content: '为《' + poem.title + '》写 70 至 110 字中文赏析，不编造背景。诗句：' + poem.lines.join(' / ')}]},
    timeout: 25000,
  });
  const note = reply.choices?.[0]?.message?.content?.trim();
  if (!note) throw new Error('接口没有返回赏析');
  return note.slice(0, 400);
}

export async function fetchArtwork(kind, state, prompt) {
  if (kind === 'bing') {
    const reply = await publicRequest('https://www.bing.com/HPImageArchive.aspx', {
      data:{format:'js',idx:0,n:1,mkt:'zh-CN'},
    });
    const picture = reply.images?.[0];
    if (!picture?.url?.startsWith('/th?')) throw new Error('壁纸接口没有返回图片');
    const path = await publicImage('https://www.bing.com' + picture.url);
    return {path:await rememberFile(path), meta:{}, credit:picture.copyright};
  }
  const {imageEndpoint,imageKey,imageModel} = state.ai;
  if (!prompt?.trim()) throw new Error('请输入生图提示词');
  if (!imageKey || !imageEndpoint || !imageModel) throw new Error('请在设置里配置生图接口、模型和密钥');
  const reply = await request(imageEndpoint.replace(/\/+$/, '') + '/images/generations', {
    method:'POST', header:{'Content-Type':'application/json',Authorization:'Bearer '+imageKey},
    data:{model:imageModel,prompt:prompt.trim(),size:'1024x1024',n:1}, timeout:60000,
  });
  const result=reply.data?.[0];
  if (result?.b64_json) {
    const path=wx.env.USER_DATA_PATH + '/generated-'+Date.now()+'.png';
    wx.getFileSystemManager().writeFileSync(path,result.b64_json,'base64');
    return {path,meta:{}};
  }
  if (result?.url?.startsWith('https://')) return {path:await download(result.url),meta:{}};
  throw new Error('接口没有返回可用图片');
}

async function download(url) {
  const reply = await call('downloadFile',{url,timeout:15000});
  if (reply.statusCode !== 200) throw new Error('图片下载失败');
  return rememberFile(reply.tempFilePath);
}
