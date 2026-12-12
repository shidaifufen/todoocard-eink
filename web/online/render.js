import { finishGraphics, tuneImage, vivid } from './tone.js';
import { defaultPhraseLayout, kinds } from './sources.js';

const BLACK = '#000', WHITE = '#fff', BLUE = '#00f', YELLOW = '#ff0', RED = '#f00';
const W = 528, H = 792;
const family = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';

function rect(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

function line(g, value, x, y, width, size, color = BLACK, bold = false, minSize = size, outline, center = false) {
  const font = (bold ? '700 ' : '400 ');
  minSize = Math.max(18, minSize);
  size = Math.max(minSize, size);
  let text = String(value || '');
  g.font = font + size + 'px ' + family;
  while (size > minSize && g.measureText(text).width > width) {
    size = Math.max(minSize, size - 1);
    g.font = font + size + 'px ' + family;
  }
  while (text.length && g.measureText(text).width > width) {
    const short = text.endsWith('…') ? text.slice(0, -2) : text.slice(0, -1);
    text = short ? short + '…' : '';
  }
  // All callers use a top baseline. WeChat devices may only expose width, and
  // alphabetic ascent/descent are not a top-aligned line's occupied height.
  const height = size * 1.2;
  if (center) y -= height / 2;
  if (outline) {
    g.lineWidth = 3;
    g.lineJoin = 'round';
    g.strokeStyle = outline;
    g.strokeText(text, x, y);
  }
  g.fillStyle = color;
  g.fillText(text, x, y);
  return y + height;
}

function wrap(g, text, width) {
  const rows = [];
  for (const paragraph of text.split('\n')) {
    const tokens = paragraph.match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*|[ \t]+|./g) || [];
    const units = [];
    for (const token of tokens) {
      // Keep English words intact even in bilingual text, and keep closing
      // punctuation with the preceding word/character instead of on a new line.
      if (/^[，。！？；：、,.!?;:%…）》】」』〉”’]/.test(token) && units.length)
        units[units.length - 1] += token;
      else if (units.length && /^[（《【「『〈“‘]+$/.test(units[units.length - 1]))
        units[units.length - 1] += token;
      else units.push(token);
    }
    let row = '';
    for (const unit of units) {
      if (row && g.measureText(row + unit).width > width) {
        rows.push(row.trimEnd());
        row = unit.trimStart();
      } else row += unit;
      while (g.measureText(row).width > width && row.length > 1) {
        let count = 1;
        while (count < row.length && g.measureText(row.slice(0, count + 1)).width <= width) count++;
        if (/^[，。！？；：、,.!?;:%…）》】」』〉”’]/.test(row.slice(count)) && count > 1) count--;
        rows.push(row.slice(0, count));
        row = row.slice(count).trimStart();
      }
    }
    rows.push(row);
  }
  return rows;
}

function block(g, value, x, y, width, height, size, color = BLACK, bold = false, fit = true, outline,
  centered = false) {
  size = Math.max(18, size);
  const style = bold ? '700 ' : '400 ';
  let rows, step;
  for (;;) {
    g.font = style + size + 'px ' + family;
    rows = wrap(g, String(value || ''), width);
    step = Math.round(size * 1.38);
    if (!fit || ((rows.length - 1) * step + size * 1.2 <= height &&
        rows.every(row => g.measureText(row).width <= width)) || size <= 18) break;
    size = Math.max(18, size - 2);
  }
  const cap = Math.max(1, Math.floor((height - size * 1.2) / step) + 1);
  if (centered) y += Math.max(0, (height - (Math.min(rows.length, cap) - 1) * step - size * 1.2) / 2);
  let bottom = y;
  for (let i = 0; i < Math.min(rows.length, cap); i++) {
    const row = i === cap - 1 && rows.length > cap ? rows[i] + '…' : rows[i];
    bottom = line(g, row, x, y + i * step, width, size, color, bold, size, outline);
  }
  return { fits: rows.length <= cap, bottom };
}

function artwork(g, img, x, y, width, height, tone, crop) {
  const sourceWidth = Number(img?.naturalWidth || img?.width);
  const sourceHeight = Number(img?.naturalHeight || img?.height);
  if (![sourceWidth, sourceHeight].every(v => Number.isFinite(v) && v > 0))
    throw new Error('封面尺寸无效，请重新获取图片');
  crop = crop || [0, 0, sourceWidth, sourceHeight];
  if (!Array.isArray(crop) || crop.length !== 4 || !crop.every(Number.isFinite) || crop[2] <= 0 || crop[3] <= 0)
    throw new Error('封面裁切区域无效，请重新获取图片');
  const ratio = Math.max(width / crop[2], height / crop[3]);
  const w = Math.round(crop[2] * ratio), h = Math.round(crop[3] * ratio);
  const left = x + Math.floor((width - w) / 2), top = y + Math.floor((height - h) / 2);
  g.save();
  g.beginPath(); g.rect(x, y, width, height); g.clip();
  g.drawImage(img, ...crop, left, top, w, h);
  g.restore();
  const bounds = { x: Math.max(x,left), y: Math.max(y,top), width: Math.min(width,w), height: Math.min(height,h) };
  const appliedTone=tuneImage(g,bounds.x,bounds.y,bounds.width,bounds.height,tone);
  return {bounds,appliedTone};
}

function music(g, item, img, verses, tone, style, { theme = BLACK, ink = 'auto', fontScale = 1, autoFont = true, crop } = {}) {
  const defaultInk = [WHITE, YELLOW].includes(theme) ? BLACK : WHITE;
  const textColor = ink === 'auto' ? defaultInk : ink;
  const outline = textColor === theme ? (textColor === WHITE ? BLACK : WHITE) : undefined;
  const lyricBackground = ink === WHITE ? BLACK : WHITE;
  const size = base => Math.round(base * fontScale);
  const accent = theme === YELLOW || theme === WHITE ? BLUE : YELLOW;
  if (style !== 'lyrics' || !verses.length) {
    const {bounds,appliedTone} = artwork(g, img, 0, 0, W, W, tone, crop);
    rect(g, 0, W, W, H-W, theme);
    rect(g, 28, 551, 64, 8, accent);
    const creditTop = 754;
    const single = style === 'single' && verses[0];
    const titleHeight = Math.min(100, creditTop - 574 - size(24) * 1.2 - 9 - (single ? 62 : 12));
    const title = block(g, item.title, 28, 574, 472, titleHeight, size(41), textColor, true, true, outline);
    const artistBottom = line(g, item.by, 28, title.bottom + 9, 472, size(24), textColor, false, 18, outline);
    if (single) {
      const top = artistBottom + 10, height = creditTop - 12 - top;
      line(g, verses[0], 28, top + height / 2, 472, Math.min(size(26), Math.floor(height / 1.2)), textColor, true, 17, outline, true);
    }
    line(g, item.source + (style === 'single' && verses[0] ? ' · 歌词 ' + (item.lyricSource || 'LRCLIB') : ''), 28, creditTop, 472, size(18), textColor, false, size(18), outline);
    return { bounds, fits: true, appliedTone };
  }
  rect(g, 0, 0, W, 276, theme);
  const {bounds,appliedTone} = artwork(g, img, 0, 0, 276, 276, tone, crop);
  rect(g, 298, 43, 60, 7, accent);
  const title = block(g, item.title, 298, 78, 202, 113, size(38), textColor, true, true, outline);
  line(g, item.by, 298, title.bottom + 9, 202, size(22), textColor, false, 18, outline);
  rect(g, 0, 276, W, H - 276, lyricBackground);
  const lyricInk = lyricBackground === WHITE ? BLACK : WHITE;
  const { fits } = block(g, verses.join('\n'), 28, 294, 472, 433, autoFont ? 60 : size(34),
    lyricInk, true, autoFont, undefined, true);
  rect(g, 32, 736, 464, 3, BLUE);
  line(g, item.source + ' · 歌词 ' + (item.lyricSource || 'LRCLIB'), 32, 754, 464, size(18), lyricInk);
  return { bounds, fits, appliedTone };
}

function illustration(g,img,tone) { return artwork(g,img,0,0,W,H,tone); }

function movie(g, item, img, tone) {
  const {appliedTone}=artwork(g,img,0,0,W,H,tone);
  const mask = g.createLinearGradient(0,590,0,H);
  mask.addColorStop(0,'#0000'); mask.addColorStop(.65,'#000e'); mask.addColorStop(1,BLACK);
  rect(g,0,590,W,H-590,mask);
  rect(g,0,686,W,H-686,BLACK);
  line(g,item.title,26,700,476,38,WHITE,true);
  if (item.year) line(g,item.year,26,754,476,22,YELLOW,true);
  return {bounds:{x:0,y:0,width:W,height:686},appliedTone};
}

function phraseCard(g, item, layout = defaultPhraseLayout) {
  const { inset: x, markerWidth, markerHeight, markerGap, headingSize, bodyOffset } = layout;
  const width = W - 2 * x;
  const textX = x + markerWidth + markerGap;
  const textWidth = W - x - textX;
  rect(g, 0, 0, W, 167, BLUE);
  line(g, item.by || '英语短语', x, 22, width, 23, WHITE, true);
  block(g, item.title, x, 60, width, 101, 65, WHITE, true);
  const sections = (item.details || []).map((value, i) => ({
    value, label: item.labels?.[i] || '英文释义',
  })).filter(section => section.value);
  const weights = sections.map(({value}) => {
    g.font = '400 25px ' + family;
    return Math.max(1, wrap(g, value, textWidth).length);
  });
  const remaining = 542 - 65 * sections.length;
  const sum = weights.reduce((total, weight) => total + weight, 0);
  let y = 184;
  sections.forEach(({ value, label }, i) => {
    const height = 65 + Math.floor(remaining * weights[i] / sum);
    line(g, label, textX, y, textWidth, headingSize, BLACK, true);
    rect(g, x, Math.round(y + (headingSize * 1.2 - markerHeight) / 2), markerWidth, markerHeight, i % 2 ? RED : BLUE);
    block(g, value, textX, y + bodyOffset, textWidth, height - bodyOffset - 7, label === '中文释义' ? 30 : 25);
    y += height;
  });
  rect(g, 0, 741, W, 51, BLACK);
  line(g, item.source, x, 756, width, 20, WHITE);
}

function dictionary(g, kind, item) {
  const idiom = kind === 'idiom';
  rect(g, 0, 0, W, 248, idiom ? YELLOW : BLUE);
  const ink = idiom ? BLACK : WHITE;
  line(g, idiom ? '成语' : '英语短语', 30, 26, 468, 24, ink, true);
  block(g, item.title, 30, 76, 468, idiom ? 116 : 143, idiom ? 86 : 58, ink, true);
  if (idiom) line(g, item.by, 32, 197, 464, 26, ink);
  const details = (item.details || []).map((value, i) => ({ value, label: item.labels?.[i] })).filter(x => x.value);
  const h = Math.floor(464 / Math.max(1, details.length));
  details.forEach(({ value, label }, i) => {
    const y = 272 + i * h;
    rect(g, 30, y + 4, 48, 6, i === 0 ? BLUE : i === 1 ? RED : YELLOW);
    line(g, label || '释义 ' + (i + 1), 95, y, 402, 18, BLACK, true);
    block(g, value, 30, y + 35, 468, h - 47, idiom ? 27 : 25);
  });
  rect(g, 0, 744, W, 48, BLACK);
  line(g, item.source, 30, 756, 468, 18, WHITE);
}

function information(g, kind, item) {
  if (kind === 'holidays' && item.region === 'CN') return chinaHolidayCard(g, item);
  const colors = { rates: BLUE, holidays: YELLOW, earthquake: RED, television: BLACK };
  const theme = colors[kind];
  const ink = theme === YELLOW ? BLACK : WHITE;
  const inset = 28, width = W - inset * 2;
  rect(g, 0, 0, W, 242, theme);
  line(g, kinds[kind].name, inset, 25, width, 25, ink, true);
  rect(g, inset, 63, 46, 5, ink);
  const title = block(g, item.title, inset, 85, width, 99,
    kind === 'television' ? 49 : 78, ink, true);
  if (item.by) {
    line(g, item.by, inset, Math.min(205, title.bottom + 12), width, 25, ink, false, 18);
  }
  if (kind === 'television') {
    item.rows.forEach(([label, value], index) => {
      const x = inset + (index % 2) * 240;
      const y = 264 + Math.floor(index / 2) * 83;
      line(g, label, x, y, 222, 19, BLUE, true);
      line(g, value, x, y + 27, 222, 27, BLACK, true, 18);
    });
    const top = 265 + Math.ceil(item.rows.length / 2) * 83;
    if (item.summary) {
      rect(g, inset, top, width, 3, BLACK);
      line(g, '剧情简介', inset, top + 14, width, 20, BLUE, true);
      block(g, item.summary, inset, top + 46, width, 718 - top - 46, 26);
    }
  } else {
    const rows=item.rows.filter(([,value])=>value).slice(0,4);
    const rowHeight=Math.floor(464/Math.max(1,rows.length));
    rows.forEach(([label,value],index)=>{
      const top=252+index*rowHeight;
      if(kind==='holidays'){
        const dateLabel=/^\d{2}-\d{2}$/.test(label);
        const [name,length]=dateLabel?[value,'']:String(label).split(' · ');
        const [dates,countdown]=dateLabel?[label,'']:String(value).split(' · ');
        line(g,name,inset,top+10,countdown?300:472,30,BLACK,true,18);
        if(countdown){g.textAlign='right';line(g,countdown.replace('天后',' 天后'),500,top+10,156,27,BLUE,true,18);g.textAlign='left';}
        line(g,dates+(length?'  ·  放假'+length:''),inset,top+63,472,24,BLACK,false,18);
      }else if(kind==='rates'){
        line(g,label,inset,top+rowHeight/2,104,24,theme,true,18,undefined,true);
        g.textAlign='right';line(g,value,500,top+rowHeight/2,352,42,BLACK,true,18,undefined,true);g.textAlign='left';
      }else{
        line(g,label,inset,top+10,472,21,theme,true,18);
        block(g,value,inset,top+47,472,rowHeight-60,32,BLACK,true);
      }
      rect(g,inset,top+rowHeight-3,width,2,BLACK);
    });
  }

  rect(g, 0, 736, W, H - 736, BLACK);
  line(g, item.source, inset, 754, width, 21, WHITE);
}

function chinaHolidayCard(g, item) {
  rect(g, 0, 0, W, 230, YELLOW);
  line(g, '假日倒数 · 中国内地', 28, 22, 472, 26, BLACK, true);
  block(g, item.title, 28, 88, 472, 86, 66, BLACK, true);
  line(g, item.by, 28, 186, 472, 25, BLACK);
  item.periods.slice(0, 4).forEach((period, i) => {
    const y = 248 + i * 110;
    line(g, period.name, 28, y, 300, 30, BLACK, true, 18);
    const until = Math.max(0, (Date.parse(period.start) - Date.parse(item.today)) / 86400000);
    g.textAlign = 'right';
    line(g, until ? until + ' 天后' : '放假中', 500, y, 156, 28, BLUE, true, 18);
    g.textAlign = 'left';
    const dates = period.start.replaceAll('-', '.') +
      (period.end === period.start ? '' : ' — ' + period.end.slice(5).replace('-', '.'));
    line(g, dates + ' · 放假' + period.length + '天', 28, y + 50, 472, 25, BLACK, false, 18);
    rect(g, 28, y + 99, 472, 2, BLACK);
  });
  if (!item.periods.length) block(g, '下一年度假期尚未公布，请以官方通知为准。', 28, 270, 472, 120, 32);
  rect(g, 0, 708, W, 84, BLACK);
  line(g, '国务院办公厅假期安排 · 含调休', 28, 715, 472, 20, WHITE);
  const makeup = item.workdays.map(day => day.date.slice(5).replace('-', '.')).join(' / ');
  line(g, item.today + (makeup ? ' · 补班 ' + makeup : ' · 暂无后续补班'), 28, 752, 472, 19, WHITE);
}

export function paint(canvas, kind, item, artwork, verses = [], tone = vivid, style = 'cover', typography) {
  const g = canvas.getContext('2d');
  g.save();
  g.textBaseline = 'top';
  g.textAlign = 'left';
  rect(g, 0, 0, W, H, WHITE);
  let imageBounds, appliedTone, fits = true;
  if (kind === 'music') ({ bounds: imageBounds, fits, appliedTone } = music(g, item, artwork, verses, tone, style, typography));
  else if (kind === 'acg') ({bounds:imageBounds,appliedTone}=illustration(g,artwork,tone));
  else if (kind === 'movie' || kind === 'series' || kind === 'manga') ({bounds:imageBounds,appliedTone}=movie(g, item, artwork, tone));
  else if (kind === 'english') phraseCard(g, item, typography?.phraseLayout);
  else if (item.rows) information(g, kind, item);
  else dictionary(g, kind, item);
  g.restore();
  finishGraphics(g,imageBounds);
  return { fits, imageBounds, appliedTone };
}

export function paintPrompt(canvas) {
  const g = canvas.getContext('2d');
  rect(g, 0, 0, W, H, WHITE);
  rect(g, 0, 0, W, 136, BLUE);
  g.textBaseline = 'top';
  line(g, '在线场景', 30, 43, 468, 48, WHITE, true);
  block(g, '搜索或随机抽一张\n选择后即可预览', 30, 199, 468, 218, 36, BLACK, true);
}
