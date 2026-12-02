const catalog = {
  acg: [['loli_portrait','LoliAPI 竖屏'],['loli_landscape','LoliAPI 横屏'],['sakura','樱花图库']],
  music: [['netease','网易云音乐'],['apple','Apple Music']],
  movie: [['douban','豆瓣'],['wmdb','WMDB 中文影视'],['cinemeta','Cinemeta'],['wikipedia','维基百科'],['apple','Apple TV']],
  series: [['douban','豆瓣'],['wmdb','WMDB 中文影视'],['cinemeta','Cinemeta'],['tvmaze','TVmaze']],
  manga: [['douban','豆瓣读书'],['wmdb','WMDB 动漫'],['anilist','AniList']],
  english: [['phrases','双语词条库'],['dictionary','Free Dictionary'],['datamuse','Datamuse']],
  holidays: [['timor','Timor 假日接口'],['official','已公布官方日历']],
  weather: [['domestic','腾讯天气'],['openmeteo','Open-Meteo']],
  quote: [['hitokoto','一言国内线路'],['hitokoto_backup','一言备用线路']],
  poem: [['jinrishici','今日诗词'],['jinrishici_v1','古诗词备用接口']],
  history: [['baike','百度百科'],['wikipedia','维基百科']],
};
function optionsFor(key) {
  return catalog[key] ? [{id:'auto',name:'自动选择'},...catalog[key].map(([id,name])=>({id,name}))] : [];
}
function preferredFor(state,key) {const id=state.providerPreferences?.[key]||'auto';return optionsFor(key).some(o=>o.id===id)?id:'auto';}
function usageText(info) {
  if(!info)return '';
  return info.fallback ? '已使用备用接口：'+info.name+'（'+info.failures.map(f=>f.name+'：'+f.message).join('；')+'）' : '当前来源：'+info.name;
}
async function tryProviders(key,preferred,load,{perProviderMs=7000,totalMs=16500,automaticFirst}={}) {
  const choices=optionsFor(key).slice(1);
  preferred=preferred||'auto';
  if(!choices.length || (preferred!=='auto'&&!choices.some(v=>v.id===preferred)))throw Error('接口选项无效');
  const first=preferred==='auto'?automaticFirst:preferred;
  const ordered=[...choices.filter(v=>v.id===first),...choices.filter(v=>v.id!==first)];
  const failures=[],deadline=Date.now()+totalMs;
  for(const entry of ordered) {
    const remaining=deadline-Date.now();if(remaining<=0)break;
    let timer;
    try {
      const value=await Promise.race([Promise.resolve().then(()=>load(entry.id)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('连接超时')),Math.min(perProviderMs,remaining));})]);
      if(value==null || (Array.isArray(value)&&!value.length))throw Error('没有可用结果');
      return {value,info:{key,requested:preferred,id:entry.id,name:entry.name,fallback:failures.length>0,failures}};
    } catch(error) {failures.push({id:entry.id,name:entry.name,message:String(error.message||'无法连接').slice(0,160)});}
    finally{clearTimeout(timer);}
  }
  const error=Error('可用接口均获取失败：'+failures.map(f=>f.name+'：'+f.message).join('；'));
  error.providerFailures=failures;throw error;
}
module.exports={catalog,optionsFor,preferredFor,usageText,tryProviders};
