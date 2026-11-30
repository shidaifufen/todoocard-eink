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
export function writeTextV2(ctx,n,text,w,h,ink,scale,spacing,rowsOf){
  const minimum=n.minTextSize??10, mode=n.overflow??(n.shrink===false?'clip':'shrink');
  let size=clamp((n.textSize??24)*clamp(scale,.8,1.5),minimum,n.maxTextSize??240),rows,step,ascent,descent;
  const measure=s=>ctx.measureText(s).width;
  function calculate(){
    ctx.font=(n.bold?'700 ':'400 ')+size+'px '+(n.fontFamily==='mono'?'monospace':'"PingFang SC","Microsoft YaHei",sans-serif');
    const m=ctx.measureText('国Ag');ascent=m.fontBoundingBoxAscent??size*1.05615234;descent=m.fontBoundingBoxDescent??size*.2709961;
    step=n.lineGap? n.lineGap*clamp(spacing,.8,1.6):Math.max(ascent+descent,size*(n.lineHeight??1.4)*clamp(spacing,.8,1.6));
    rows=rowsOf(text,measure,w,n.wrap!==false);
  }
  calculate();
  const fits=()=>rows.every(r=>measure(r)<=w)&&(n.baseline??ascent)+(rows.length-1)*step+descent<=h&&(!own(n,'baseline')||n.baseline-ascent>=0);
  while(mode==='shrink'&&size>minimum&&!fits()){size=Math.max(minimum,size-1);calculate();}
  const extent=ascent+descent+(rows.length-1)*step;
  const baseline=n.baseline??ascent+Math.max(0,h-extent)*({top:0,center:.5,bottom:1}[n.verticalAlign||'top']);
  const count=Math.max(0,Math.floor((h-baseline-(mode==='clip'?0:descent))/step)+1);
  ctx.textBaseline='alphabetic';ctx.textAlign=n.align||'left';ctx.fillStyle=ink;
  const x={left:0,center:w/2,right:w}[ctx.textAlign];
  rows.slice(0,count).forEach((original,i)=>{
    let row=original;
    if(mode!=='clip'&&(measure(row)>w||i===count-1&&rows.length>count)){
      const points=Array.from(row);while(points.length&&measure(points.join('')+'…')>w)points.pop();
      row=measure('…')<=w?points.join('')+'…':'';
    }ctx.fillText(row,x,baseline+i*step);
  });
}
export function forecastV2(ctx,n,st,w,h,ink,scale,spacing,black){
  const size=clamp((n.textSize??20)*clamp(scale,.8,1.5),n.minTextSize??18,n.maxTextSize??240);
  ctx.font='700 '+size+'px "PingFang SC","Microsoft YaHei",sans-serif';ctx.fillStyle=black;ctx.textBaseline='alphabetic';ctx.textAlign='left';
  const first=n.firstBaseline??Math.max(18,20*scale), desired=n.rowGap??Math.max(22,27*spacing*((st.elementSpacing||100)/100));
  const gap=Math.max(1,Math.min(desired,(h-first-5)/2));
  const days=(st.weather?.daily3||[]).filter(v=>Number.isFinite(v.lo)&&Number.isFinite(v.hi)).slice(0,3);
  if(!days.length){ctx.fillText('刷新天气后显示三天预报',0,first);return;}
  const lo=Math.min(...days.map(v=>v.lo)),hi=Math.max(...days.map(v=>v.hi)),span=Math.max(1,hi-lo);
  const values=days.map(v=>v.lo+'~'+v.hi+'°'),valueWidth=Math.max(...values.map(v=>ctx.measureText(v).width));
  const labelWidth=w*(n.labelFraction??.39),start=labelWidth+9,valueStart=w-valueWidth,barWidth=Math.max(6,valueStart-start-12);
  days.forEach((v,i)=>{const y=first+i*gap;let label=v.label+' '+v.text;
    while(label.length>1&&ctx.measureText(label).width>labelWidth)label=label.slice(0,-1);
    ctx.fillStyle=black;ctx.fillText(label,0,y);ctx.fillText(values[i],valueStart,y);
    const a=start+(v.lo-lo)*(barWidth-5)/span,b=start+(v.hi-lo)*(barWidth-5)/span;
    ctx.fillStyle=ink;ctx.fillRect(a,y-3-(n.barHeight??9),Math.max(5,b-a),n.barHeight??9);
  });
}
