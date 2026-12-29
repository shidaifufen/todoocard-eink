import {neutral, vivid} from '../shared/tone.js';
import {adaptive} from '../shared/adaptive-tone.js';

export const cards = [
  ['summary','每日总结'], ['weather','天气看板'], ['weather2','色块天气'],
  ['quote','每日一句'], ['poem','每日诗词'], ['todo','待办清单'],
  ['calendar','月历'], ['progress','年度进度'], ['countdown','倒计时'],
  ['custom','自定义'], ['photo','照片'], ['bing','必应壁纸'], ['online','在线场景'],
].map(([id,name]) => ({id,name}));
export const cardName = id => cards.find(card => card.id === id)?.name || ({'scene:music':'音乐封面','scene:movie':'电影海报','scene:series':'电视剧海报','scene:acg':'二次元图片','scene:manga':'动漫／漫画封面','scene:english':'英语短语','scene:idiom':'成语词条','scene:rates':'汇率速览','scene:holidays':'假日倒数','scene:earthquake':'一周地震','scene:television':'剧集档案'})[id] || id;

export const presets = [
  {id:'natural', name:'自然', tone:neutral},
  {id:'vivid', name:'鲜明', tone:vivid},
  {id:'clean', name:'净色', tone:{...vivid,snap:75}},
  {id:'illustration', name:'插画净色', tone:{...neutral,brightness:107,contrast:118,saturation:105,snap:45}},
  {id:'mono', name:'黑白', tone:{...neutral,saturation:0}},
];
export const minimumCardScale = 140;
export const adjustmentFields = [
  {id:'brightness', name:'亮度', min:65, max:145},
  {id:'contrast', name:'对比度', min:60, max:160},
  {id:'saturation', name:'饱和度', min:0, max:200},
  {id:'shadows', name:'暗部提亮', min:0, max:100},
  {id:'snap', name:'杂色吸附', min:0, max:100},
];
export const feedKinds = ['summary','weather','weather2','quote','poem'];
export const defaultLayoutLink = 'https://github.com/shidaifufen/todoocard-eink/blob/main/layouts/featured.json';
export const newCrop = () => ({zoom:100,x:0,y:0});
const defaults = {
  providerPreferences:{},providerUsage:{},boards:[],hiddenCards:[],cardOrder:[],sceneShortcuts:[],boardValues:{},sceneCache:{},version:'1.2.11',
  kind:'summary', city:'北京', quote:'长风破浪会有时，直挂云帆济沧海。', quoteBy:'李白《行路难》',
  poem:{title:'静夜思',author:'李白',dynasty:'唐',lines:['床前明月光，疑是地上霜。','举头望明月，低头思故乡。']},
  poemNote:'', custom:{title:'我的卡片',lines:[],qr:''}, todos:[], countdowns:[],
  scale:minimumCardScale, spacing:100, elementSpacing:100, textSnap:45, online:true, lookupCity:true, presets:{},
  photoPreset:'natural', scenePreset:'vivid', photoAdaptive:true,sceneAdaptive:true,captionSize:100, caption:true,
  photoId:'', photos:[], plans:[], history:[], layouts:[], layout:null,
  layoutLink:defaultLayoutLink, autoLayout:true,
  device:null,
};

const storageKey = 'todoo-mini-state-v1';
export function load() {
  try {
    const original=wx.getStorageSync(storageKey)||{};
    const state=withoutGeneration({...defaults,...original,version:defaults.version});
    if (JSON.stringify(original)!==JSON.stringify(state)) save(state);
    return state;
  }
  catch { return {...defaults}; }
}
export function withoutGeneration(original) {
  const state={...original};
  const savedScale=Number(state.scale);
  state.scale=Math.max(minimumCardScale,Math.min(150,Number.isFinite(savedScale)?savedScale:defaults.scale));
  delete state.ai;
  const artwork={...state.artwork};
  delete artwork.ai;
  state.artwork=artwork;
  if (state.kind==='ai') state.kind='summary';
  for(const key of ['cardOrder','hiddenCards'])state[key]=(state[key]||[]).filter(id=>id!=='ai');
  state.plans=(state.plans||[]).map(plan=>{
    if(!plan.kinds?.includes('ai'))return plan;
    const kinds=plan.kinds.filter(id=>id!=='ai');
    return {...plan,kinds,enabled:!!kinds.length&&plan.enabled};
  });
  state.history=(state.history||[]).map(item=>item.kind==='ai'?{...item,kind:'photo',title:'照片'}:item);
  return state;
}
export function save(state) { wx.setStorageSync(storageKey,state); }
export function presetTone(state, id) {
  return {...(presets.find(preset => preset.id === id) || presets[0]).tone, ...state.presets[id]};
}
export function imageTone(state, scene=false) {
  return state[scene?'sceneAdaptive':'photoAdaptive'] ? {...adaptive} : presetTone(state,state[scene?'scenePreset':'photoPreset']);
}

const pad = value => String(value).padStart(2,'0');
export const stamp = date => [date.getFullYear(),pad(date.getMonth()+1),pad(date.getDate())].join('-');
export const clock = date => pad(date.getHours()) + ':' + pad(date.getMinutes());
export function duePlans(plans, now) {
  const minute = now.getHours()*60 + now.getMinutes();
  const weekday = now.getDay();
  return plans.filter(plan => {
    if (!plan.enabled || !plan.kinds.length || plan.last === stamp(now)+' '+clock(now)) return false;
    const start = toMinute(plan.start);
    if (!plan.interval) return start === minute;
    const end = toMinute(plan.end);
    const elapsed = (minute-start+1440)%1440;
    const startDay = end < start && minute < start ? (weekday+6)%7 : weekday;
    if (plan.days === 'workday' && (startDay===0 || startDay===6)) return false;
    if (plan.days === 'weekend' && startDay!==0 && startDay!==6) return false;
    return elapsed <= (end-start+1440)%1440 && elapsed % plan.interval === 0;
  });
}
const toMinute = time => {
  const [h,m] = time.split(':').map(Number);
  return h*60+m;
};
