import {publicRequest,cloudContent} from '../shared/miniplatform.js';
import {fetchPack,parsePack,githubFile} from '../shared/layout-pack.js';
export const isLive = url => /^https:\/\/raw\.githubusercontent\.com\/shidaifufen\/todoocard-eink\/main\/layouts\/scenes\/live-[a-z0-9-]+\.json$/.test(url||'');
export async function fetchBoard(url,values={}) {
  const file=githubFile(url);
  if(!file.raw)return {pack:await fetchPack(url),origin:url};
  const raw=await publicRequest(file.raw,{dataType:'text'}).catch(()=>publicRequest(file.api,{dataType:'text'}));
  const data=typeof raw==='string'?JSON.parse(raw):raw;
  if(data.boardVersion===1) {
    const reply=await cloudContent('board',{manifest:data,values});
    return {...reply,pack:parsePack(JSON.stringify(reply.pack)),manifest:data,origin:file.raw};
  }
  return {pack:parsePack(JSON.stringify(data)),origin:file.raw};
}
export const boardKey = id=>'board:'+id;
export function sidebar(state,builtin,scenes) {
  const map=new Map([...builtin,...(state.boards||[]).map(b=>({id:boardKey(b.id),name:b.pack.name})),
    ...(state.sceneShortcuts||[]).filter(id=>scenes.some(s=>'scene:'+s.id===id)).map(id=>({id,name:scenes.find(s=>'scene:'+s.id===id).name}))].map(v=>[v.id,v]));
  return [...new Set([...(state.cardOrder||[]),...map.keys()])].filter(id=>map.has(id)&&!(state.hiddenCards||[]).includes(id)).map(id=>map.get(id));
}
export function moveCard(order,id,target) {
  const list=order.slice(),a=list.indexOf(id),b=list.indexOf(target);if(a<0||b<0)return order;
  list.splice(b,0,list.splice(a,1)[0]);return list;
}
export function withDeadline(work,ms=15000) {
  let timer;return Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('获取超时，换另一张卡片')),ms);})]).finally(()=>clearTimeout(timer));
}
