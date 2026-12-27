import {drawTextBox, font} from './typography.js';
import {drawHourly} from './weather-charts.js';
import { qrcode } from './qr.js';
// 与桌面版 card_render.py 对齐的绘制骨架：同一套外边距、线宽、字号层级。
export const W = 528, H = 792, M = 34, GW = W - M * 2;
const BLACK = '#000', WHITE = '#fff', RED = '#ff0000', YELLOW = '#ffff00', BLUE = '#0000ff', GREEN = '#00ff00';
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
let FS = 1.1, LS = 1.1;
export function setLayout(fs, ls) {
  FS = Math.max(.8, Math.min(1.5, fs || 1.1));
  LS = Math.max(.75, Math.min(1.5, ls || 1.1));
}

function label(ctx, text, x, y, w, h, size, options = {}) {
  drawTextBox(ctx, text, x, y, w, h, {
    size:Math.round(size * FS), spacing:LS, verticalAlign:'center', wrap:false, ...options,
  });
}
function rowStep(preferred, height, count, minimum) {
  return Math.min(height / Math.max(1, count), Math.max(minimum, Math.round(preferred * LS)));
}
function density(st) {
  return Math.min(1.4, Math.max(.7, (st.elementSpacing || 100) / 100));
}
const bg = ctx => { ctx.fillStyle = WHITE; ctx.fillRect(0, 0, W, H); };
function head(ctx, title, meta = '') {
  ctx.fillStyle = RED; ctx.fillRect(M, 34, 13, 13);
  ctx.font = font(Math.round(16 * FS));
  const right = meta ? Math.min(160, Math.ceil(ctx.measureText(meta).width) + 4) : 0;
  label(ctx, title, M + 24, 10, GW - right - 38, 61, 30, {bold:true,minimum:24});
  label(ctx, meta, W - M - right, 14, right, 54, 16, {align:'right'});
  ctx.fillStyle = BLACK; ctx.fillRect(M, 82, GW, 2);
  ctx.fillStyle = RED; ctx.fillRect(M, 82, 90, 6);
}
const rule = (ctx, y, w = GW) => { ctx.fillStyle = BLACK; ctx.fillRect(M, y, w, 2); };
/** 桌面版 _bar：2px 描边 + 内缩 3px 的填充 */
function bar(ctx, x, y, w, h, pct, color) {
  ctx.strokeStyle = BLACK; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x + 3, y + 3, Math.max(0, (w - 6) * Math.min(1, Math.max(0, pct))), h - 6);
}
const footer = (ctx, left = '土豆片', right = '') => {
  rule(ctx, H - 96);
  label(ctx, left, M, H - 84, right ? GW - 196 : GW, 46, 16);
  if (right) label(ctx, right, W - M - 180, H - 84, 180, 46, 16, {align:'right'});
};
const wxText = (c) => (c === 0 ? '晴' : c < 4 ? '多云' : c < 50 ? '雾' : c < 70 ? '雨' : c < 80 ? '雪' : '雨');
export { wxText };

/** 天气图标：实心色块 + 黑描边，墨水屏上才看得清 */
export function wxIcon(ctx, x, y, size, code) {
  const cx = x + size / 2, cy = y + size / 2, r = size / 5;
  ctx.lineWidth = Math.min(5, size / 14);
  if (code === 0 || code === 1) {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = YELLOW; ctx.fill(); ctx.strokeStyle = BLACK; ctx.stroke();
    ctx.strokeStyle = BLACK; ctx.lineWidth = Math.min(6, size / 12);
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * i) / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r * 1.55), cy + Math.sin(a) * (r * 1.55));
      ctx.lineTo(cx + Math.cos(a) * (r * 2.25), cy + Math.sin(a) * (r * 2.25));
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = BLACK;
    for (const [dx, dy] of [[-r, 0], [0, -r], [r, 0]]) {
      ctx.beginPath(); ctx.arc(cx + dx, cy + dy, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillRect(cx - r, cy, r * 2, r);
    if (code >= 50) {
      ctx.strokeStyle = BLUE; ctx.lineWidth = Math.min(5, size / 14);
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.moveTo(cx - r + i * r, cy + r); ctx.lineTo(cx - r + i * r - 4, cy + r * 1.8); ctx.stroke();
      }
    }
  }
}

// 每日一句
export function drawQuote(ctx, st) {
  bg(ctx);
  const t = st.now;
  const date = String(t.getDate()).padStart(2,'0');
  label(ctx, '每日一句', M + 24, 12, GW - 160, 58, 30, {bold:true});
  ctx.fillStyle = RED; ctx.fillRect(M, 34, 13, 13);
  label(ctx, (t.getMonth()+1) + '/' + date, W-M-120, 14, 120, 54, 16, {align:'right'});
  label(ctx, '“', M, 92, 90, 65, 72, {ink:RED,bold:true});
  const inset = Math.round(18 * density(st));
  ctx.fillStyle = RED; ctx.fillRect(M, 164, 8, 210);
  label(ctx, st.quote, M+34, 155+inset, GW-50, 425-inset, 40,
    {bold:true, wrap:true, verticalAlign:'top', minimum:24});
  label(ctx, '— ' + (st.quoteBy || '今日一句'), M+34, 586+inset, GW-44, 44, 18);
  [RED, YELLOW, BLUE].forEach((c, i) => {
    ctx.beginPath(); ctx.arc(M+10+i*22, H-122, 7, 0, Math.PI*2); ctx.fillStyle=c; ctx.fill();
  });
  footer(ctx, 'hitokoto', t.getFullYear() + '-' + String(t.getMonth()+1).padStart(2,'0') + '-' + date);
}

// 每日总结
export function drawSummary(ctx, st) {
  bg(ctx);
  const t = st.now;
  const date = String(t.getDate()).padStart(2,'0');
  head(ctx, '每日总结', String(t.getMonth()+1).padStart(2,'0') + '/' + date + ' ' + WEEK[t.getDay()]);
  label(ctx, date, M, 100, 172, 102, 72, {ink:RED});
  label(ctx, (t.getMonth()+1)+'月', M+2, 211, 172, 40, 18, {bold:true});
  const w = st.weather;
  if (Number.isFinite(w?.temp)) {
    label(ctx, Math.round(w.temp)+'℃', 224, 103, W-M-224, 98, 60);
    label(ctx, [w.text,w.city].filter(Boolean).join(' · '), 224, 211, W-M-224, 40, 17);
  }
  ctx.fillStyle = YELLOW; ctx.fillRect(M, 266, GW, 8);
  const top = 283 + Math.round(14 * density(st));
  label(ctx, '今日待办', M, top, 280, 40, 20, {bold:true});
  label(ctx, st.todos.length+' 项', W-M-156, top, 156, 40, 16, {align:'right'});
  const items = st.todos.length ? st.todos.slice(0,3).map(item => '· '+item) : ['今天还没有安排'];
  const step = rowStep(51, 244, items.length, 44);
  items.forEach((item,i) => label(ctx, item, M, top+52+i*step, GW, step-6, 22, {minimum:23}));
  const y = top + 57 + items.length * step + Math.round(16 * density(st));
  const mp = t.getDate() / new Date(t.getFullYear(), t.getMonth()+1, 0).getDate();
  label(ctx, '本月', M, y, 160, 36, 16, {bold:true});
  label(ctx, Math.round(mp*100)+'%', W-M-150, y, 150, 36, 16, {align:'right'});
  bar(ctx, M, y+44, GW, 16, mp, GREEN);
  footer(ctx);
}

// 今日待办
export function drawTodo(ctx, st) {
  bg(ctx);
  const t = st.now;
  ctx.fillStyle = YELLOW; ctx.fillRect(0, 0, W, 124);
  label(ctx, '今日待办', M, 10, GW-130, 58, 34, {bold:true});
  label(ctx, (t.getMonth()+1)+'月'+t.getDate()+'日 '+WEEK[t.getDay()], M, 75, GW-130, 36, 16);
  label(ctx, st.todos.length, W-M-120, 15, 120, 88, 46, {bold:true,align:'right'});
  const items = st.todos.slice(0,7);
  const start = 130 + Math.round(18 * density(st));
  const step = rowStep(68, 684-start, items.length, 58);
  items.forEach((item, i) => {
    const y = start + step * i;
    ctx.strokeStyle = BLACK; ctx.lineWidth = 2; ctx.strokeRect(M, y+8, 26, 26);
    label(ctx, item, M+40, y, GW-42, 42, 24, {minimum:24});
    ctx.fillStyle = BLACK; ctx.fillRect(M+40, y+48, GW-42, 2);
  });
  footer(ctx, '勾掉一件算一件');
}

// 年度进度
export function drawProgress(ctx, st) {
  bg(ctx);
  const now = st.now;
  const y0 = new Date(now.getFullYear(), 0, 1), y1 = new Date(now.getFullYear()+1, 0, 1);
  const total = Math.round((y1-y0)/86400000), passed = Math.round((now-y0)/86400000)+1;
  const pct = passed / total;
  head(ctx, '时间进度', String(now.getFullYear()));
  label(ctx, Math.round(pct*100)+'%', M, 100, GW, 102, 68, {ink:RED});
  label(ctx, '已过 '+passed+' / '+total+' 天', M+4, 211, GW-4, 43, 21);
  const cols = 32, gap = (GW-12)/(cols-1);
  const dy = 265 + Math.round(14 * density(st));
  for (let i=0; i<total; i++) {
    const cx = M+6+(i%cols)*gap, cy = dy+Math.floor(i/cols)*gap;
    ctx.beginPath(); ctx.arc(cx, cy, 5.5, 0, Math.PI*2);
    if (i < passed) { ctx.fillStyle=RED; ctx.fill(); }
    else { ctx.strokeStyle=BLACK; ctx.lineWidth=2; ctx.stroke(); }
  }
  const top = dy + Math.ceil(total/cols)*gap + 16;
  rule(ctx, top);
  const m0 = new Date(now.getFullYear(), now.getMonth(), 1), m1 = new Date(now.getFullYear(), now.getMonth()+1, 1);
  const rows = [
    ['本月', (now-m0)/(m1-m0), GREEN],
    ['本周', ((now.getDay()||7)-1+now.getHours()/24)/7, BLUE],
    ['今天', (now.getHours()*60+now.getMinutes())/1440, RED],
  ];
  const step = rowStep(54, 654-top, rows.length, 45);
  rows.forEach(([name,p,c], i) => {
    const y = top+12+i*step;
    label(ctx, name, M, y, 62, 36, 19, {bold:true});
    label(ctx, Math.round(p*100)+'%', M+69, y, 86, 36, 19, {align:'right'});
    bar(ctx, M+170, y+7, GW-170, 22, p, c);
  });
  label(ctx, '今年还剩', M, 666, GW, 36, 19, {bold:true});
  ctx.fillStyle=RED; ctx.fillRect(M, 714, 10, 38);
  label(ctx, (total-passed)+' 天', M+24, 708, 200, 50, 30);
  label(ctx, '土豆片', W-M-216, 708, 216, 50, 16, {align:'right'});
}

// 月历
export function drawCalendar(ctx, st) {
  bg(ctx);
  const t = st.now;
  const first = new Date(t.getFullYear(), t.getMonth(), 1);
  const days = new Date(t.getFullYear(), t.getMonth()+1, 0).getDate();
  const startCol = (first.getDay()+6)%7;
  const yearDay = Math.round((t-new Date(t.getFullYear(),0,1))/86400000)+1;
  head(ctx, t.getFullYear()+' 年 '+(t.getMonth()+1)+' 月', '第 '+yearDay+' 天');
  const colW = GW/7;
  Array.from('一二三四五六日').forEach((name, i) => {
    label(ctx, name, M+i*colW, 104, colW, 44, 18, {bold:true,align:'center',ink:i>=5?RED:BLACK});
  });
  const rows = Math.ceil((startCol+days)/7);
  const cellH = Math.min(505/rows, Math.max(66, Math.round(80*LS)));
  const start = 165 + Math.min(505-rows*cellH, 24*density(st));
  for (let d=1; d<=days; d++) {
    const idx=startCol+d-1, col=idx%7, row=Math.floor(idx/7);
    const cx=M+(col+.5)*colW, cy=start+(row+.5)*cellH;
    const selected = d === t.getDate();
    if (selected) {
      ctx.beginPath(); ctx.arc(cx, cy, 30, 0, Math.PI*2); ctx.fillStyle=RED; ctx.fill();
    }
    label(ctx, d, cx-24, cy-20, 48, 40, 26, {align:'center', ink:selected?WHITE:col>=5?RED:BLACK});
  }
  footer(ctx, '土豆片 · 月历');
}

// 倒计时
export function drawCountdown(ctx, st) {
  bg(ctx);
  head(ctx, '倒计时', (st.now.getMonth()+1)+'/'+st.now.getDate());
  const items = st.countdowns.slice(0,6);
  const start = 102 + Math.round(22*density(st));
  const step = rowStep(76, 674-start, items.length, 58);
  if (!items.length) label(ctx, '还没有纪念日', M, start, GW, 50, 18);
  items.forEach((item, i) => {
    const y = start + step*i;
    const days = Math.ceil((new Date(item.date+'T00:00:00')-new Date(st.now.toDateString()))/86400000);
    const value = days+' 天';
    ctx.font = font(Math.round(22*FS));
    const right = Math.min(210, Math.ceil(ctx.measureText(value).width)+4);
    label(ctx, item.name, M, y, GW-right-16, step-22, 22, {bold:true,wrap:true,minimum:21});
    label(ctx, value, W-M-right, y, right, step-22, 22, {align:'right'});
    rule(ctx, y+step-8);
  });
  footer(ctx);
}

// 版式包中的原生天气
export function drawWeather(ctx, st) {
  bg(ctx);
  const w = st.weather;
  head(ctx, '今日天气', w?.city || '');
  if (!Number.isFinite(w?.temp)) {
    label(ctx, '请刷新天气', M, 168, GW, 56, 22);
    return;
  }
  label(ctx, Math.round(w.temp)+'℃', M, 104, GW-120, 120, 80, {ink:RED});
  wxIcon(ctx, W-M-98, 115, 92, w.code ?? 0);
  label(ctx, w.text, M, 237, GW, 58, 38, {bold:true});
  rule(ctx, 310);
  const stats = [['最高',w.hi,RED],['最低',w.lo,BLUE],['体感',w.feels,GREEN]];
  stats.forEach(([name,value,ink], i) => {
    const x = M + i * GW/3;
    label(ctx, name, x, 325, 142, 32, 17);
    label(ctx, Number.isFinite(value) ? Math.round(value)+'°' : '--', x, 363, 142, 51, 28);
    ctx.fillStyle=ink; ctx.fillRect(x, 422, 32, 6);
  });
  ctx.save();
  ctx.translate(M, 458);
  drawHourly(ctx, st.hourly, GW, 164, BLUE, FS, LS, density(st));
  ctx.restore();
  const hours = (st.hourly || []).filter(v=>Number.isFinite(v.temp)).slice(0,6);
  hours.forEach((v,i) => {
    const cell = GW / hours.length;
    label(ctx, v.text, M+i*cell+2, 631, cell-4, 46, 14, {align:'center'});
  });
  footer(ctx, '土豆片 · 天气');
}

// 诗词和赏析分别排版，为印章和页脚预留固定空间。
export function drawPoem(ctx, st) {
  bg(ctx);
  const poem = st.poem || {};
  head(ctx, poem.title || '今日诗词', [poem.dynasty,poem.author].filter(Boolean).join(' · '));
  const note = (st.poemNote || '').trim();
  const top = 119 + Math.round(12*density(st));
  const noteHeight = note ? Math.min(196, Math.max(80, Math.ceil(note.length/16)*36*LS)) : 0;
  const ruleY = note ? 654-noteHeight-58 : 676;
  label(ctx, (poem.lines || []).join('\n'), M, top, GW, ruleY-top-12, 36,
    {bold:true, wrap:true, minimum:st.poemFull?18:24, lineHeight:1.42});
  if (note) {
    rule(ctx, ruleY);
    label(ctx, '赏析', M, ruleY+9, GW, 38, 17, {ink:RED,bold:true});
    label(ctx, note, M, ruleY+54, GW, noteHeight, 21, {wrap:true,verticalAlign:'top'});
  }
  footer(ctx, '每日诗词 · 土豆片');
  ctx.fillStyle = RED; ctx.fillRect(W-M-54, 707, 54, 54);
  label(ctx, '诗', W-M-54, 707, 54, 54, 26, {align:'center',bold:true,ink:WHITE});
}

// 自定义文字和二维码
export function drawCustom(ctx, st) {
  bg(ctx);
  const card = st.custom || {};
  head(ctx, card.title || '我的卡片', (st.now.getMonth()+1)+'/'+st.now.getDate());
  label(ctx, String(st.now.getDate()).padStart(2,'0'), M, 107, 174, 116, 72, {ink:RED});
  label(ctx, (st.now.getMonth()+1)+'月', M+194, 118, 180, 40, 18, {bold:true});
  label(ctx, WEEK[st.now.getDay()], M+194, 168, 180, 36, 16);
  let bottom = 678;
  if (card.qr) {
    const qr = qrcode(0,'M');
    qr.addData(String(card.qr));
    qr.make();
    const n = qr.getModuleCount();
    const cell = Math.max(1, Math.floor(192/(n+8)));
    const size = (n+8)*cell, x = Math.floor((W-size)/2);
    const y = bottom-size;
    ctx.strokeStyle=BLACK; ctx.lineWidth=2; ctx.strokeRect(x,y,size,size);
    ctx.fillStyle = BLACK;
    for (let r=0; r<n; r++) {
      for (let col=0; col<n; col++) {
        if (qr.isDark(r,col)) ctx.fillRect(x+(col+4)*cell, y+(r+4)*cell, cell, cell);
      }
    }
    bottom = y-14;
  }
  const top = 229 + Math.round(20*density(st));
  label(ctx, (card.lines || []).join('\n'), M, top, GW, bottom-top, 24, {wrap:true,verticalAlign:'top'});
  footer(ctx);
}

// 原生色块天气
export function drawWeather2(ctx, st) {
  bg(ctx);
  const w = st.weather;
  if (!Number.isFinite(w?.temp)) {
    label(ctx, '请刷新天气', M, 168, GW, 56, 22);
    return;
  }
  const box = (x,y,width,height,ink = WHITE) => {
    ctx.fillStyle=ink; ctx.fillRect(x,y,width,height);
    ctx.strokeStyle=BLACK;
    ctx.lineWidth=2;
    ctx.strokeRect(Math.round(x),Math.round(y),Math.round(x+width)-Math.round(x),Math.round(y+height)-Math.round(y));
  };
  const d = st.now;
  box(M,32,250,84);
  label(ctx, w.city || '本地', M+12, 38, 226, 39, 29, {bold:true});
  label(ctx, '色块天气', M+12, 82, 226, 28, 15);
  box(M+250,32,210,84,YELLOW);
  label(ctx, WEEK[d.getDay()]+' '+d.toTimeString().slice(0,5), M+260, 44, 190, 60, 25, {bold:true});
  const forecastTop = 360 - Math.round(34*(density(st)-1));
  box(M,116,276,forecastTop-116);
  label(ctx, Math.round(w.temp)+'℃', M+14, 126, 246, 94, 76, {bold:true});
  label(ctx, w.text, M+14, 232, 246, 49, 31, {bold:true});
  label(ctx, '今日 '+(w.lo??'--')+'～'+(w.hi??'--')+'°', M+14, 292, 246, 43, 19);
  const mid = M+276;
  const color = w.aqi == null ? WHITE : w.aqi<=50 ? GREEN : w.aqi<=100 ? YELLOW : RED;
  box(mid,116,184,116,color);
  label(ctx, '空气质量 AQI', mid+11, 124, 162, 32, 16, {bold:true});
  label(ctx, w.aqi ?? '--', mid+11, 164, 162, 58, 42, {bold:true});
  box(mid,232,184,forecastTop-232);
  label(ctx, '湿度 '+(w.hum??'--')+'%', mid+11, 246, 162, 38, 19, {bold:true});
  label(ctx, '体感 '+(w.feels??'--')+'°', mid+11, 292, 162, 38, 19, {bold:true});
  const days = (w.daily3 || []).slice(0,3);
  const forecastHeight = 522-forecastTop;
  box(M,forecastTop,52,forecastHeight,BLUE);
  Array.from('3天预报').forEach((ch,i) =>
    label(ctx, ch, M, forecastTop+forecastHeight/2-66+i*33, 52, 30, 18, {bold:true,ink:WHITE,align:'center'}));
  const cell = (GW-52)/3;
  const step = Math.min((forecastHeight-48)/2, Math.max(43, 49*LS));
  for (let i=0; i<3; i++) {
    const x = M+52+i*cell, day = days[i];
    box(x,forecastTop,cell,forecastHeight);
    if (!day) continue;
    const center = forecastTop + forecastHeight/2;
    label(ctx, day.label, x+4, center-step-17, cell-8, 34, 18, {align:'center'});
    label(ctx, day.text, x+4, center-21, cell-8, 42, 28, {align:'center',bold:true});
    label(ctx, day.lo+'～'+day.hi+'°', x+4, center+step-17, cell-8, 34, 20, {align:'center',bold:true});
  }
  box(M,522,GW/2,141,BLUE);
  const half = M+GW/2;
  box(half,522,GW/2,141);
  const tomorrow = days.find(day=>day.label==='明天') || days[1];
  const right = [tomorrow ? '明天 '+(tomorrow.date||'') : '明天',
    tomorrow ? tomorrow.text+' '+tomorrow.lo+'～'+tomorrow.hi+'°' : '--', '今日：'+w.text];
  ['日出 / 日落', w.sunrise || '--', w.sunset || '--'].forEach((text,i) => {
    const y = 528+i*45;
    label(ctx, text, M+12, y, 206, 39, i?26:20, {ink:WHITE,bold:true});
    label(ctx, right[i], half+12, y, 206, 39, i===1?22:18, {bold:i===1});
  });
  box(M,663,GW,82,YELLOW);
  label(ctx, '穿衣参考', M+14, 669, GW-28, 33, 20, {bold:true});
  const t = w.temp;
  const advice = t<0 ? '气温很低，建议羽绒服、厚毛衣。' : t<10 ? '气温较低，建议厚外套加毛衣。'
    : t<18 ? '天气偏凉，外套加长袖合适。' : t<26 ? '温度舒适，长袖或薄外套即可。' : '天气较热，短袖出行。';
  label(ctx, advice, M+14, 705, GW-28, 34, 16);
  label(ctx, w.source || '城市天气', M, 752, GW, 30, 14);
}
