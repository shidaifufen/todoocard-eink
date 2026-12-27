import {drawTextBox} from './typography.js';
import {drawHourly, drawForecast} from './weather-charts.js';
import {features,textKeys,chartKeys,validateViewport,validateExtension,resolveNode,requiredFeatures} from './layout-capabilities.js';
import { qrcode } from './qr.js';
import { publicRequest } from './miniplatform.js';
import * as T from './templates.js';

export const LIMIT = 256 * 1024;
const kinds = ['summary', 'quote', 'todo', 'progress', 'calendar', 'weather', 'weather2', 'countdown', 'poem', 'custom'];
const palette = { black: '#000', white: '#fff', blue: '#00f', red: '#f00', green: '#0f0', yellow: '#ff0' };
const fields = new Set(('weatherCity weatherText weatherTemp weatherHigh weatherLow weatherAqi weatherHumidity ' +
  'weatherFeels weatherSunrise weatherSunset weatherUpdated weatherSource wearAdvice date time week year month day yearPercent ' +
  'quote quoteBy poemTitle poemBy poemText poemNote customTitle customText todoCount historyDate historyTitle historyText historySource').split(' '));
const matching = /\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g;
const style = 'textSize color bold align lineHeight '+textKeys.join(' ');
const options = {
  rect: 'fill border borderWidth radius', text: style + ' text wrap shrink',
  list: style + ' source numbered emptyText', weatherIcon: '', weatherHours: 'color',
  forecastBars: 'color '+chartKeys.join(' '), block: 'blockType text textSize centered color', builtin: 'kind',
};
const lists = ['todos', 'poemLines', 'customLines', 'weatherForecast', 'countdowns'];
const blocks = 'title bigdate weather todos quote poem dots countdown text qr rule'.split(' ');
const ranges = { x: [0, 527], y: [0, 791], width: [1, 528], height: [1, 792], textSize: [10, 160],
  lineHeight: [1, 2.5], borderWidth: [0, 20], radius: [0, 80] };

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function keys(object, allowed) {
  requireValue(object && typeof object === 'object' && !Array.isArray(object) &&
    Object.keys(object).every(key => allowed.split(' ').includes(key)), '版式含不支持的字段');
}

function label(value, key) {
  if (!has(value, key)) return '';
  requireValue(typeof value[key] === 'string' && value[key].length <= 4096, key + ' 文字无效');
  return value[key];
}

function geometry({ x = 0, y = 0, width = 528 - x, height = 792 - y }) {
  return [x, y, width, height];
}

export function parsePack(raw) {
  requireValue(encodeURIComponent(raw).replace(/%[0-9a-f]{2}/gi, 'x').length <= LIMIT, '版式包不能超过 256 KB');
  const pack = JSON.parse(raw.replace(/^\uFEFF/, ''));
  keys(pack, 'schemaVersion name templates requires');
  requireValue(!has(pack,'requires') || Array.isArray(pack.requires) && pack.requires.every(f=>features.includes(f)), '此版式需要新版应用支持');
  requireValue(pack.schemaVersion === 1, '仅支持 schemaVersion 1');
  label(pack, 'name');
  keys(pack.templates, kinds.join(' '));
  requireValue(Object.keys(pack.templates).length, '版式包需要至少一张卡片');
  for (const template of Object.values(pack.templates)) {
    keys(template, 'name sources nodes viewport');
    validateViewport(template);
    label(template, 'name');
    if (has(template, 'sources')) {
      requireValue(Array.isArray(template.sources) && template.sources.every(s => ['weather', 'quote', 'poem', 'history'].includes(s)), '数据来源无效');
    }
    requireValue(Array.isArray(template.nodes) && template.nodes.length >= 1 && template.nodes.length <= 96, '每张卡片需要 1～96 个元素');
    for (const node of template.nodes) validateNode(node);
  }
  const required=[...new Set([...(pack.requires||[]),...Object.values(pack.templates).flatMap(requiredFeatures)])].sort();
  if(required.length)pack.requires=required;
  return pack;
}

function validateNode(node) {
  requireValue(node && has(options, node.type), '元素类型无效');
  keys(node, 'type x y width height showIf adjustments ' + options[node.type]);
  for (const [key, [min, max]] of Object.entries(ranges)) {
    if (has(node, key)) requireValue(Number.isFinite(node[key]) && node[key] >= min && node[key] <= max, key + ' 数值越界');
  }
  validateExtension(node);
  const [x, y, w, h] = geometry(node);
  requireValue(x + w <= 528.01 && y + h <= 792.01, '元素超出 528×792 画布');
  for (const key of ['fill', 'border', 'color']) {
    if (has(node, key)) requireValue([...Object.keys(palette), 'aqiColor', 'aqiInk'].includes(node[key]), '请使用六色名称');
  }
  for (const key of ['bold', 'wrap', 'shrink', 'numbered', 'centered']) {
    if (has(node, key)) requireValue(typeof node[key] === 'boolean', key + ' 必须为布尔值');
  }
  if (has(node, 'align')) requireValue(['left', 'center', 'right'].includes(node.align), '文字对齐方式无效');
  const condition = label(node, 'showIf');
  requireValue(!condition || fields.has(condition), '条件字段无效');
  for (const key of ['text', 'emptyText']) {
    const value = label(node, key);
    requireValue([...value.matchAll(matching)].every(match => fields.has(match[1])) &&
      !value.replace(matching, '').includes('{{'), '内容绑定字段无效');
  }
  if (node.type === 'list') requireValue(lists.includes(node.source), '列表来源无效');
  if (node.type === 'block') requireValue(blocks.includes(node.blockType), '组合元素无效');
  if (node.type === 'builtin') requireValue(kinds.includes(node.kind), '内置卡片类型无效');
}

export function githubFile(link) {
  const parts = /^https:\/\/(github\.com|raw\.githubusercontent\.com)\/([^?#]+)(?:[?#].*)?$/i.exec(link.trim());
  requireValue(parts, '请输入公开 GitHub HTTPS 文件链接');
  const url = { hostname: parts[1].toLowerCase() };
  const path = parts[2].split('/');
  if (url.hostname === 'github.com' && path.length >= 6 &&
      (path.slice(2, 4).join('/') === 'releases/download' || path.slice(2, 5).join('/') === 'releases/latest/download')) {
    const [owner, repo,, mode, tagOrDownload, ...asset] = path;
    const selector = mode === 'latest' ? 'latest' : 'tags/' + tagOrDownload;
    return { release: 'https://api.github.com/repos/' + owner + '/' + repo + '/releases/' + selector, asset: decodeURIComponent(asset.join('/')) };
  }
  if (url.hostname === 'github.com' && ['blob', 'raw'].includes(path[2])) path.splice(2, 1);
  else requireValue(url.hostname === 'raw.githubusercontent.com', '请使用 GitHub 文件或 Release 附件下载链接');
  requireValue(path.length >= 4 && path.every(Boolean), '链接缺少文件路径');
  const [owner, repo, ...tail] = path;
  const fromRefs = tail[0] === 'refs' && ['heads', 'tags'].includes(tail[1]);
  const [ref, ...file] = fromRefs ? tail.slice(2) : tail;
  requireValue(file.length, '链接缺少文件路径');
  return {
    raw: 'https://raw.githubusercontent.com/' + path.join('/'),
    api: 'https://api.github.com/repos/' + owner + '/' + repo + '/contents/' + file.join('/') + '?ref=' + encodeURIComponent(decodeURIComponent(ref)),
  };
}

export async function fetchPack(link) {
  const file = githubFile(link);
  if (file.release) {
    const release = await publicRequest(file.release);
    const asset = release.assets?.find(item => item.name === file.asset);
    requireValue(asset, '该 Release 中没有这个附件');
    return parsePack(await publicRequest(asset.browser_download_url, {dataType: 'text'}));
  }
  return parsePack(await githubText(file));
}

export async function githubText(file) {
  // Some gateways can reach GitHub Contents even when the raw CDN times out.
  let timer;
  try {
    return await Promise.race([
      publicRequest(file.api, {dataType:'text'}),
      new Promise((_,reject) => { timer = setTimeout(() => reject(Error('目录请求超时')), 6500); }),
    ]);
  } catch {
    return publicRequest(file.raw, {dataType:'text'});
  } finally {
    clearTimeout(timer);
  }
}

export function needsWeather(template) {
  return template.sources?.includes('weather') || template.nodes.some(n =>
    ['weatherIcon', 'weatherHours', 'forecastBars'].includes(n.type) ||
    ['summary', 'weather', 'weather2'].includes(n.kind) || n.blockType === 'weather' ||
    n.source === 'weatherForecast' || n.showIf?.startsWith('weather') || n.showIf === 'wearAdvice' ||
    /\{\{(?:weather[A-Za-z]+|wearAdvice)\}\}/.test((n.text || '') + (n.emptyText || '')));
}

const dayNumber = (y, m, d) => Date.UTC(y, m, d) / 86400000;
const pad = n => String(n).padStart(2, '0');
const valuesFor = st => {
  const now = st.now, w = st.weather || {}, p = st.poem || {};
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const elapsed = dayNumber(y, m, d) - dayNumber(y, 0, 1) + 1;
  const total = dayNumber(y + 1, 0, 1) - dayNumber(y, 0, 1);
  const number = n => Number.isFinite(n) ? String(Math.round(n)) : '--';
  const temp = w.temp;
  const advice = !Number.isFinite(temp) ? '选择城市后显示' : temp < 10 ? '厚外套，注意保暖' :
    temp < 18 ? '外套加长袖' : temp < 26 ? '长袖或薄外套' : '轻薄短袖，注意补水';
  return {
    weatherCity: w.city || st.city || '', weatherText: w.text || '', weatherTemp: number(temp),
    weatherHigh: number(w.hi), weatherLow: number(w.lo), weatherAqi: number(w.aqi), weatherHumidity: number(w.hum),
    weatherFeels: number(w.feels), weatherSunrise: w.sunrise || '--:--', weatherSunset: w.sunset || '--:--',
    weatherUpdated: w.clock || '未更新', weatherSource:w.source || '天气资料', wearAdvice: advice,
    date: [y, pad(m + 1), pad(d)].join('-'), time: pad(now.getHours()) + ':' + pad(now.getMinutes()),
    week: '周' + '日一二三四五六'[now.getDay()], year: y, month: m + 1, day: d, yearPercent: Math.floor(elapsed * 100 / total),
    quote: st.quote || '', quoteBy: st.quoteBy || '', poemTitle: p.title || '',
    poemBy: [p.dynasty, p.author].filter(Boolean).join(' · '), poemText: (p.lines || []).join('\n'),
    poemNote: st.poemNote || '', customTitle: st.custom?.title || '', customText: (st.custom?.lines || []).join('\n'),
    todoCount: st.todos?.length || 0, historyDate:st.historyToday?.date||'',historyTitle:st.historyToday?.title||'历史上的今天',historyText:st.historyToday?.description||'刷新后显示当天历史事件',historySource:st.historyToday?.source||'',
  };
};

function listFor(key, st) {
  if (key === 'todos') return st.todos || [];
  if (key === 'poemLines') return st.poem?.lines || [];
  if (key === 'customLines') return st.custom?.lines || [];
  if (key === 'weatherForecast') return (st.weather?.daily3 || []).map(d => d.label + ' ' + d.text + '  ' + d.lo + '~' + d.hi + '°');
  const now = st.now;
  const today = dayNumber(now.getFullYear(), now.getMonth(), now.getDate());
  return (st.countdowns || []).map(e => e.name + '  ' + (Math.round(Date.parse(e.date) / 86400000 - today)) + ' 天');
}

const bind = (s, values) => (s || '').replace(matching, (_, key) => String(values[key] ?? '').slice(0, 4000)).slice(0, 12000);
const color = (name, w) => {
  if (name === 'aqiInk') return w?.aqi > 100 ? palette.white : palette.black;
  if (name === 'aqiColor') return !Number.isFinite(w?.aqi) ? palette.white : w.aqi <= 50 ? palette.green : w.aqi <= 100 ? palette.yellow : palette.red;
  return palette[name];
};
function write(ctx, n, text, w, h, ink, scale, spacing) {
  const legacy = !textKeys.some(key => has(n, key));
  drawTextBox(ctx, text, 0, 0, w, h, {
    size: Math.round((n.textSize ?? 24) * Math.max(.8,Math.min(1.5,scale))), minimum:n.minTextSize, maximum:n.maxTextSize,
    wrap:n.wrap, bold:n.bold, mono:n.fontFamily === 'mono', ink, align:n.align,
    baseline:n.baseline, verticalAlign:n.verticalAlign, legacyTop:legacy, lineHeight:n.lineHeight, lineGap:n.lineGap,
    mode:n.overflow ?? (n.shrink === false ? 'clip' : 'shrink'), spacing,
  });
}

const native = { summary: T.drawSummary, quote: T.drawQuote, todo: T.drawTodo, progress: T.drawProgress,
  calendar: T.drawCalendar, weather: T.drawWeather, weather2: T.drawWeather2, countdown: T.drawCountdown,
  poem: T.drawPoem, custom: T.drawCustom };

function drawBlock(ctx, n, st, values, w, h, ink, scale, spacing) {
  const value = {
    title: values.customTitle, bigdate: values.date + '  ' + values.week,
    weather: [values.weatherCity, values.weatherText, values.weatherTemp + '°'].filter(Boolean).join('  '),
    todos: listFor('todos', st).map((v, i) => (i + 1) + '. ' + v).join('\n') || '今天还没有安排',
    quote: [values.quote, values.quoteBy].filter(Boolean).join('\n'),
    poem: [values.poemTitle, values.poemBy, values.poemText].filter(Boolean).join('\n'),
    countdown: listFor('countdowns', st).join('\n') || '在倒计时中添加纪念日',
  };
  const text = bind(n.text, values);
  if (n.blockType === 'rule') {
    ctx.fillStyle = ink; ctx.fillRect(0, 0, w, Math.min(h, 3));
  } else if (n.blockType === 'dots') {
    const step = w / 52;
    const passed = Math.floor(values.yearPercent * .52);
    for (let i = 0; i < 52; i++) {
      ctx.beginPath(); ctx.arc((i + .5) * step, h * .22, Math.min(step * .34, h * .12), 0, Math.PI * 2);
      ctx.fillStyle = ink; ctx.strokeStyle = palette.black; if (i < passed) ctx.fill(); else ctx.stroke();
    }
    ctx.translate(0, h * .45);
    write(ctx, n, '已过 ' + values.yearPercent + '%', w, h * .55, palette.black, scale, spacing);
  } else if (n.blockType === 'qr') {
    requireValue(typeof qrcode === 'function', '二维码组件未加载，请联网后重试');
    const qr = qrcode(0, 'M'); qr.addData(text || 'https://github.com/shidaifufen'); qr.make();
    const count = qr.getModuleCount(), unit = Math.floor(Math.min(w, h) / (count + 8));
    requireValue(unit > 0, '二维码区域太小');
    const size = unit * (count + 8), x = n.centered ? Math.floor((w - size) / 2) : 0;
    ctx.fillStyle = palette.white; ctx.fillRect(x, 0, size, size);
    ctx.fillStyle = palette.black;
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) if (qr.isDark(row, col)) ctx.fillRect(x + (col + 4) * unit, (row + 4) * unit, unit, unit);
    }
  } else {
    write(ctx, { ...n, align: n.centered ? 'center' : 'left' }, n.blockType === 'title' ? text || value.title : value[n.blockType] ?? text, w, h, ink, scale, spacing);
  }
}

// A fixed card may have adjacent or overlapping text frames. Keep the ink
// inside the available space, without moving labels relative to their panels.
function contentBox(node, nodes) {
  let [x, y, w, h] = geometry(node);
  if (node.type !== 'text' && node.type !== 'list') return [x, y, w, h];
  for (const next of nodes) {
    if (next === node) continue;
    if (next.type === 'weatherIcon' && next.x > x + 24 && next.y < y + h && next.y + next.height > y) {
      w = Math.min(w, next.x - x - 4);
    }
    if (next.y <= y || next.x >= x + w - 4 || next.x + next.width <= x + 4) continue;
    if (next.type === 'rect' && next.height > 10) continue;
    const distance = next.y - y;
    if (distance >= 25) h = Math.min(h, Math.max(23, distance - 5));
  }
  // Keep fixed content inside a shared panel edge.
  const nearEdge = node.baseline != null && nodes.some(other => other.type === 'rect' &&
    other.x < x + w && other.x + other.width > x && Math.abs(other.y - y) < 2);
  const padding = node.baseline != null || node.adjustments ? 0 : Math.min(2, Math.max(0, (h - 24) / 2));
  const margin = Math.min(Math.max(0, h - 21), Math.max(padding, nearEdge ? 5 : 0));
  y += margin;
  h -= margin + padding;
  return [x, y, w, h];
}

export function renderPack(ctx, template, st, { scale = 1, spacing = 1 } = {}) {
  ctx.save();
  try {
    ctx.fillStyle = palette.white;
    ctx.fillRect(0, 0, 528, 792);
    const values = valuesFor(st);
    if(template.viewport){const v=template.viewport;ctx.scale(528/v.width,792/v.height);ctx.translate(-(v.x||0),-(v.y||0));}
    const density = Math.max(.7, Math.min(1.4, (st.elementSpacing || 100) / 100));
    const nodes = template.nodes
      .filter(n => !n.showIf || String(values[n.showIf] ?? '').trim())
      .map(n => resolveNode(n, {fontScale:scale, lineSpacing:spacing, elementSpacing:density}));
    for (const n of nodes) {
      const [x,y,w,h] = contentBox(n, nodes);
      const ink = color(n.color || (['weatherHours', 'forecastBars'].includes(n.type) ? 'blue' : 'black'), st.weather);
      ctx.save();
      try {
        ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.translate(x, y);
        if (n.type === 'rect') {
          ctx.beginPath(); roundedRect(ctx, 0, 0, w, h, n.radius || 0);
          ctx.fillStyle = color(n.fill || 'white', st.weather); ctx.fill();
          if (n.border && n.borderWidth !== 0) {
            const stroke = n.borderWidth ?? 2;
            if (w > stroke && h > stroke) {
              ctx.beginPath(); roundedRect(ctx, stroke / 2, stroke / 2, w - stroke, h - stroke, Math.max(0, (n.radius || 0) - stroke / 2));
              ctx.strokeStyle = color(n.border, st.weather); ctx.lineWidth = stroke; ctx.stroke();
            }
          }
        } else if (n.type === 'text' || n.type === 'list') {
          let value = bind(n.text, values);
          if (n.type === 'list') value = listFor(n.source, st).slice(0, 80).map((row, i) => n.numbered ? (i + 1) + '. ' + row : row).join('\n') || bind(n.emptyText, values);
          if (n.baseline != null) n.baseline -= y - n.y;
          write(ctx, n, value.slice(0, 12000), w, h, ink, scale, spacing);
        } else if (n.type === 'weatherIcon') {
          const size = Math.min(w, h);
          T.wxIcon(ctx, size * .16, size * .16, size * .68, st.weather?.code ?? -1);
        } else if (n.type === 'weatherHours') {
          drawHourly(ctx, st.hourly, w, h, ink, scale, spacing, density);
        } else if (n.type === 'forecastBars') {
          drawForecast(ctx, st.weather?.daily3, w, h, ink, scale, spacing, density, n);
        } else if (n.type === 'builtin') {
          T.setLayout(scale,spacing);
          ctx.scale(w / 528, h / 792); native[n.kind](ctx, st);
        } else drawBlock(ctx, n, st, values, w, h, ink, scale, spacing);
      } finally {
        ctx.restore();
      }
    }
  } finally {
    ctx.restore();
  }
}

function roundedRect(ctx, x, y, w, h, radius) {
  const r = Math.min(radius, w/2, h/2);
  if (!r) { ctx.rect(x,y,w,h); return; }
  ctx.moveTo(x+r,y);
  ctx.arcTo(x+w,y,x+w,y+h,r);
  ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r);
  ctx.arcTo(x,y,x+w,y,r);
  ctx.closePath();
}
