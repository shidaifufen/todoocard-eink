import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {builtinWeather} from '../shared/builtin-layout.js';
import {renderPack, parsePack} from '../shared/layout-pack.js';
import * as cards from '../shared/templates.js';
import {drawForecast, drawHourly} from '../shared/weather-charts.js';
import {drawTextBox} from '../shared/typography.js';

const state = {
  now:new Date(2026,11,27,10,3),
  weather:{temp:-3, hi:2, lo:-6, feels:-5, city:'北京', text:'晴', code:0, aqi:37, hum:69,
    sunrise:'07:20', sunset:'17:10', clock:'09:45', source:'Open-Meteo',
    daily3:['明天','后天','12-30'].map((label,i)=>({label,text:i===2?'多云':'晴',lo:-6,hi:i===1?4:3}))},
  hourly:[-3,0,2,1,1,1].map((temp,i)=>({t:String(i+9).padStart(2,'0')+':00',temp,text:'晴'})),
  todos:Array(7).fill('会议记录、票据与下周安排'.repeat(3)),
  countdowns:Array(6).fill({date:'2027-01-01',name:'需要在下个月前完成的项目'.repeat(3)}),
  poem:{title:'诗题'.repeat(12),author:'作者',dynasty:'宋',lines:Array(18).fill('晚风吹过河面，倒映出点点星光。')},
  poemNote:'这是一段很长的赏析，必须给落款留出空间。'.repeat(15),
  quote:'在有限空间里合理安排文字与留白。'.repeat(6),
  custom:{title:'工作计划'.repeat(6),lines:Array(6).fill('这是一个很长的自定义事项。'.repeat(2)),qr:'https://example.org'},
};

const cases = [
  [1.4,.88,84], [1.45,1,100], [1.5,1.18,112],
  [1.5,.75,70], [1.5,1.5,140], [1.4,.75,140], [1.4,1.5,70],
];

// A width-only WeChat canvas. Keep track of translations, viewport scaling
// and the unclipped ink, so a test cannot pass just because clip() hid text.
function recording() {
  const rows = [], dots = [], stack = [];
  let transform = {x:0,y:0,sx:1,sy:1};
  let clip = {left:0,right:528,top:0,bottom:792}, frame;
  const box = (x,y,w,h) => ({
    left:transform.x+x*transform.sx, right:transform.x+(x+w)*transform.sx,
    top:transform.y+y*transform.sy, bottom:transform.y+(y+h)*transform.sy,
  });
  const ctx = {
    font:'400 24px sans-serif',
    save() { stack.push({transform:{...transform},clip,font:this.font,textAlign:this.textAlign,textBaseline:this.textBaseline}); },
    restore() {
      const saved=stack.pop();
      transform=saved.transform;
      clip=saved.clip;
      this.font=saved.font;
      this.textAlign=saved.textAlign;
      this.textBaseline=saved.textBaseline;
    },
    translate(x,y) { transform.x+=x*transform.sx; transform.y+=y*transform.sy; },
    scale(x,y) { transform.sx*=x; transform.sy*=y; },
    beginPath() { frame=null; },
    rect(...args) { frame=box(...args); },
    clip() { clip=frame; },
    fill() {
      // Some packs repaint the native poem below its header with an opaque panel.
      if (!frame) return;
      for (const row of rows) {
        if (row.left>=frame.left && row.right<=frame.right && row.top>=frame.top && row.bottom<=frame.bottom)
          row.covered=true;
      }
    },
    fillRect(x,y,w,h) { if(w===6 && h===6) dots.push(box(x,y,w,h)); },
    strokeRect(){}, arc(){}, arcTo(){}, moveTo(){}, lineTo(){}, closePath(){}, stroke(){},
    get size() { return Number(this.font.match(/([\d.]+)px/)[1]); },
    measureText(text) {
      const width=Array.from(String(text)).reduce((sum,ch)=>sum+this.size*(ch.charCodeAt(0) < 128 ? .56 : 1),0);
      return {width};
    },
    fillText(text,x,y) {
      const size=this.size;
      const width=this.measureText(text).width;
      const left=x-width*({left:0,center:.5,right:1}[this.textAlign]||0);
      const top=y-size*({top:0,middle:.5,alphabetic:.86}[this.textBaseline]??.86);
      const height=size*(/^[-+0-9.:~°% ]+$/.test(text) ? .93 : 1);
      const ink=box(left,top,width,height);
      assert.ok(Object.values(ink).every(Number.isFinite), text+' has invalid coordinates');
      assert.ok(ink.left>=clip.left-.01 && ink.right<=clip.right+.01 &&
        ink.top>=clip.top-.01 && ink.bottom<=clip.bottom+.01, text+' would be clipped');
      rows.push({...ink,text,size});
    },
  };
  return {ctx,rows,dots};
}

function checkRows(rows) {
  const visible=rows.filter(r=>!r.covered);
  assert.ok(visible.length>0);
  for(const [i,a] of visible.entries()) {
    assert.ok(a.size>=18);
    for(const b of visible.slice(i+1)) {
      if(Math.min(a.right,b.right)<=Math.max(a.left,b.left)) continue;
      const gap=Math.max(b.top-a.bottom,a.top-b.bottom);
      assert.ok(gap>=1,a.text+' touches '+b.text);
    }
  }
}

for (const [scale,spacing,elementSpacing] of cases) {
  test('native layout bounds '+[scale,spacing,elementSpacing].join('/'),()=>{
    cards.setLayout(scale,spacing);
    for(const [name,draw] of Object.entries(cards)) {
      if (!name.startsWith('draw')) continue;
      const {ctx,rows}=recording();
      draw(ctx,{...state,elementSpacing});
      checkRows(rows);
      if(name==='drawTodo') assert.equal(rows.filter(r=>r.text.startsWith('会议')).length,7);
      if(name==='drawCountdown') assert.equal(rows.filter(r=>r.text.includes('5 天')).length,6);
      if(name==='drawPoem') assert.ok(rows.some(r=>r.text==='赏析') && rows.some(r=>r.text.endsWith('…')));
    }
  });
}

const packs = {builtin:builtinWeather};
for(const file of ['default','weather-blocks','weather-blue']) {
  const raw=await readFile(new URL('../../layouts/'+file+'.json',import.meta.url),'utf8');
  packs[file]=parsePack(raw).templates;
}
for (const [pack,templates] of Object.entries(packs)) {
  for(const [kind,template] of Object.entries(templates)) {
    test(pack+' / '+kind+' respects text frames across presets and extremes',()=>{
      for(const [scale,spacing,elementSpacing] of cases) {
        cards.setLayout(scale,spacing);
        const {ctx,rows,dots}=recording();
        renderPack(ctx,template,{...state,elementSpacing},{scale,spacing});
        checkRows(rows);
        if(kind==='weather' || kind==='weather2') {
          for(const day of state.weather.daily3) assert.ok(rows.some(row=>row.text.startsWith(day.label)));
          assert.equal(rows.filter(row=>row.text.includes('~')).length,3);
          assert.ok(rows.some(row=>row.text==='-3°'));
          assert.ok(rows.some(row=>row.text.includes('AQI')));
          assert.ok(rows.some(row=>row.text.includes('09:45')));
        }
        if(kind!=='weather') continue;
        const times=rows.filter(row=>/^\d\d:00$/.test(row.text));
        assert.deepEqual(times.map(r=>r.text),state.hourly.map(v=>v.t));
        assert.equal(dots.length,6);
        const heading=rows.find(r=>r.text.includes('未来时段'));
        const next=rows.find(r=>r.text.includes('未来三天'));
        const temps=rows.filter(r=>r.top>=heading.bottom && r.bottom<=times[0].top);
        assert.equal(temps.length,6);
        assert.ok(Math.min(...temps.map(r=>r.top))>=heading.bottom+4);
        assert.ok(Math.max(...temps.map(r=>r.bottom))<Math.min(...dots.map(r=>r.top)));
        assert.ok(Math.max(...dots.map(r=>r.bottom))<times[0].top);
        assert.ok(next.top>=times[0].bottom+5);
      }
    });
  }
}

test('chart spacing responds to the slider, including sparse and flat forecasts',()=>{
  const samples=[.8,1.4].map(spacing=>{
    const {ctx,rows}=recording();
    drawForecast(ctx,state.weather.daily3,464,145,'blue',1.4,spacing,1);
    checkRows(rows);
    return rows[2].top-rows[0].top;
  });
  assert.ok(samples[1]>samples[0]);
  for(const count of [0,1,2,6]) {
    const {ctx,rows}=recording();
    drawHourly(ctx,state.hourly.slice(0,count).map(v=>({...v,temp:-25})),464,122,'blue',1.5,1.5,1.4);
    checkRows(rows);
    assert.equal(rows.filter(row=>row.text==='-25°').length,count);
  }
});


test('legacy text-v2 and chart-v2 entry points retain their callable contracts',async()=>{
  const {writeTextV2,forecastV2}=await import('../shared/layout-capabilities.js');
  const {ctx,rows}=recording();
  writeTextV2(ctx,{textSize:28},'需要保留的旧入口',400,80,'#000',1.4,1);
  assert.ok(rows.some(r=>r.text==='需要保留的旧入口'));
  const chart=recording();
  forecastV2(chart.ctx,{textSize:20,firstBaseline:21},state,464,94,'#00f',1.5,1.5);
  checkRows(chart.rows);
  assert.equal(chart.rows.filter(r=>r.text.includes('~')).length,3);
});

test('missing weather, empty content and a one-row forecast retain a readable message',()=>{
  for(const templates of Object.values(packs)) {
    for(const template of Object.values(templates)) {
      cards.setLayout(1.5,1.5);
      const {ctx,rows}=recording();
      renderPack(ctx,template,{now:state.now,todos:[],poem:{lines:[]},countdowns:[],custom:{lines:[]},elementSpacing:140},
        {scale:1.5,spacing:1.5});
      checkRows(rows);
    }
  }
  const {ctx,rows}=recording();
  drawForecast(ctx,state.weather.daily3.slice(0,1),464,79,'#00f',1.5,1.5,1.4);
  checkRows(rows);
  assert.equal(rows.filter(r=>r.text.includes('~')).length,1);
});


test('built-in weather credits use the response provenance for each provider',()=>{
  const nodes=builtinWeather.weather.nodes.filter(n=>n.type==='text');
  assert.ok(nodes.some(n=>n.text==='{{weatherSource}} · {{weatherUpdated}}'));
  const blocks=builtinWeather.weather2.nodes.filter(n=>n.type==='text');
  assert.ok(blocks.some(n=>n.text==='{{weatherSource}} · 城市天气与空气质量'));
  const {ctx,rows}=recording();
  renderPack(ctx,builtinWeather.weather,state,{scale:1.4,spacing:1});
  assert.ok(rows.some(row=>row.text==='Open-Meteo · 09:45'));
  const domestic={...state,weather:{...state.weather,source:'腾讯天气'}};
  const recent=recording();
  renderPack(recent.ctx,builtinWeather.weather,domestic,{scale:1.4,spacing:1});
  assert.ok(recent.rows.some(row=>row.text==='腾讯天气 · 09:45'));
  assert.ok(recent.rows.every(row=>!row.text.includes('Open-Meteo')));
});

test('legacy text leaves room for glyphs above the native top baseline',()=>{
  const drawn=[];
  const ctx={
    font:'400 24px sans-serif',
    measureText(text) {
      const size=Number(this.font.match(/([\d.]+)px/)[1]);
      return {width:Array.from(text).length*size*.75,
        actualBoundingBoxAscent:this.textBaseline==='top'?size*.13:size*.9,
        actualBoundingBoxDescent:this.textBaseline==='top'?size*.94:size*.17};
    },
    fillText(text,x,y) {
      const box=this.measureText(text);
      drawn.push({text,top:y-box.actualBoundingBoxAscent,bottom:y+box.actualBoundingBoxDescent});
    },
  };
  for(const text of ['天气看板','-26°','reading below']) {
    drawn.length=0;
    drawTextBox(ctx,text,0,0,464,48,{size:84,wrap:false,legacyTop:true});
    assert.equal(drawn.length,1);
    assert.equal(drawn[0].text,text);
    assert.ok(drawn[0].top>=0 && drawn[0].bottom<=48);
  }
});

test('larger font presets do not reduce the fixed weather title or temperature',()=>{
  const values=cases.slice(0,3).map(([scale,spacing,elementSpacing])=>{
    const {ctx,rows}=recording();
    renderPack(ctx,builtinWeather.weather,{...state,elementSpacing},{scale,spacing});
    return [rows.find(r=>r.text==='天气看板').size,rows.find(r=>r.text==='-3°').size];
  });
  for(let i=1;i<values.length;i++) {
    assert.ok(values[i][0]>=values[i-1][0]);
    assert.ok(values[i][1]>=values[i-1][1]);
  }
});
