import {preferredFor} from '../shared/providers.js';
import {cloudContent,publicImage,publicRequest} from '../shared/miniplatform.js';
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

export async function fetchArtwork(kind) {
  if (kind !== 'bing') throw new Error('不支持的图片来源');
  const reply = await publicRequest('https://www.bing.com/HPImageArchive.aspx', {
    data:{format:'js',idx:0,n:1,mkt:'zh-CN'},
  });
  const picture = reply.images?.[0];
  if (!picture?.url?.startsWith('/th?')) throw new Error('壁纸接口没有返回图片');
  const path = await publicImage('https://www.bing.com' + picture.url);
  return {path:await rememberFile(path), meta:{}, credit:picture.copyright};
}
