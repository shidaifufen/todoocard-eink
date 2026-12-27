import {drawTextBox} from './typography.js';
import {drawForecast} from './weather-charts.js';
// Optional portable extensions; legacy nodes keep their original rendering path.
export const features = ['text-v2', 'chart-v2', 'layout-adjustments', 'viewport'];
export const textKeys = 'baseline verticalAlign overflow minTextSize maxTextSize fontFamily lineGap'.split(' ');
export const chartKeys = 'textSize minTextSize maxTextSize firstBaseline rowGap barHeight labelFraction'.split(' ');
const bounds = {x:[0,527],y:[0,791],width:[1,528],height:[1,792],textSize:[10,160],minTextSize:[10,240],maxTextSize:[10,240],
  baseline:[0,792],lineGap:[1,792],firstBaseline:[0,792],rowGap:[1,792],barHeight:[1,80],labelFraction:[.1,.8]};
const settings = {fontScale:[.8,1.5],lineSpacing:[.8,1.6],elementSpacing:[.7,1.4]};
const own=(n,k)=>Object.prototype.hasOwnProperty.call(n,k);
const check=(ok,message)=>{if(!ok)throw new Error(message);};
const keys=(n,allowed)=>check(n&&typeof n==='object'&&!Array.isArray(n)&&Object.keys(n).every(k=>allowed.includes(k)),'版式扩展包含未知字段');
const number=(n,k,range)=>{if(own(n,k))check(Number.isFinite(n[k])&&n[k]>=range[0]&&n[k]<=range[1],k+' 数值无效或越界');};
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export function validateViewport(t){
  if(!own(t,'viewport'))return;
  const v=t.viewport;keys(v,['x','y','width','height']);check(own(v,'width')&&own(v,'height'),'viewport 缺少尺寸');
  ['x','y','width','height'].forEach(k=>number(v,k,bounds[k]));
  check((v.x||0)+v.width<=528&&(v.y||0)+v.height<=792,'viewport 超出画布');
}
export function resolveNode(node,values){
  const n={...node};n.x??=0;n.y??=0;n.width??=528-n.x;n.height??=792-n.y;
  for(const [target,rule]of Object.entries(n.adjustments||{})){
    let value=n[target];
    for(const [key,[lo,hi]]of Object.entries(settings))value+=(rule[key]||0)*(clamp(values[key]??1,lo,hi)-1);
    n[target]=clamp(value,rule.min??-Infinity,rule.max??Infinity);
  }
  return n;
}
export function validateExtension(n){
  Object.entries(bounds).forEach(([k,r])=>number(n,k,r));
  for(const [k,choices]of Object.entries({verticalAlign:['top','center','bottom'],overflow:['clip','shrink','ellipsis'],fontFamily:['sans','mono']}))
    if(own(n,k))check(choices.includes(n[k]),k+' 取值无效');
  check((n.minTextSize??10)<=(n.maxTextSize??240),'最小字号不能大于最大字号');
  if(!own(n,'adjustments'))return;
  keys(n.adjustments,Object.keys(bounds));
  for(const [target,rule]of Object.entries(n.adjustments)){
    check(own(n,target)||['x','y','width','height'].includes(target),'调整字段缺少原值');
    keys(rule,[...Object.keys(settings),'min','max']);
    Object.keys(settings).forEach(k=>number(rule,k,[-792,792]));
    ['min','max'].forEach(k=>number(rule,k,bounds[target]));
    check((rule.min??bounds[target][0])<=(rule.max??bounds[target][1]),'调整范围无效');
  }
  for(const fontScale of [.8,1.5])for(const lineSpacing of [.8,1.6])for(const elementSpacing of [.7,1.4]){
    const r=resolveNode(n,{fontScale,lineSpacing,elementSpacing});Object.entries(bounds).forEach(([k,b])=>number(r,k,b));
    check(r.x+r.width<=528.01&&r.y+r.height<=792.01,'调整后的元素超出画布');
    check((r.minTextSize??10)<=(r.maxTextSize??240),'调整后的字号范围无效');
  }
}
export function requiredFeatures(template){
  const f=new Set();if(template.viewport)f.add('viewport');
  for(const n of template.nodes){
    if(n.adjustments)f.add('layout-adjustments');
    if(['text','list'].includes(n.type)&&textKeys.some(k=>own(n,k)))f.add('text-v2');
    if(n.type==='forecastBars'&&chartKeys.some(k=>own(n,k)))f.add('chart-v2');
  }return [...f];
}

export function writeTextV2(ctx, node, text, width, height, ink, scale, spacing) {
  return drawTextBox(ctx, text, 0, 0, width, height, {
    size:(node.textSize ?? 24) * clamp(scale,.8,1.5),
    minimum:node.minTextSize, maximum:node.maxTextSize, bold:node.bold,
    mono:node.fontFamily === 'mono', wrap:node.wrap, ink, align:node.align,
    baseline:node.baseline, verticalAlign:node.verticalAlign,
    lineHeight:node.lineHeight, lineGap:node.lineGap, spacing,
    mode:node.overflow ?? (node.shrink === false ? 'clip' : 'shrink'),
  });
}

export function forecastV2(ctx, node, state, width, height, ink, scale, spacing) {
  return drawForecast(ctx, state.weather?.daily3, width, height, ink, scale, spacing,
    (state.elementSpacing || 100) / 100, node);
}
