import {drawTextBox, ellipsize, font, metrics, minimumSize} from './typography.js';

function setLabelFont(ctx, labels, requested, limit, bold = false, minimum = minimumSize, sample = labels) {
  let size = Math.max(minimum, Math.floor(requested));
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#000';
  ctx.font = font(size, bold);
  while (size > minimum && labels.some(label => ctx.measureText(label).width > limit)) {
    ctx.font = font(--size, bold);
  }
  const boxes = sample.map(label => metrics(ctx, size, label));
  const ascent = Math.max(...boxes.map(b => b.ascent));
  const descent = Math.max(...boxes.map(b => b.descent));
  return {font:ctx.font, ascent, descent, height:ascent + descent};
}

export function drawHourly(ctx, data, width, height, ink, scale, spacing, density) {
  const hours = (data || []).filter(v => Number.isFinite(v.temp)).slice(0, 6);
  if (!hours.length) {
    drawTextBox(ctx, '刷新天气后显示时段预报', 0, 0, width, height, {size:22,verticalAlign:'center'});
    return;
  }
  const cell = width / hours.length;
  const values = hours.map(v => Math.round(v.temp) + '°');
  const times = hours.map(v => String(v.t ?? ''));
  const title = '未来时段 · 温度趋势';
  const heading = setLabelFont(ctx, [title], Math.min(18 * scale, height * .20), width, true);
  const temperature = setLabelFont(ctx, values, Math.min(17 * scale, height * .19), cell - 6);
  const time = setLabelFont(ctx, times, Math.min(15 * scale, height * .17), cell - 6);
  const free = height - heading.height - temperature.height - time.height;
  if (free < 36 || cell < 42) {
    drawTextBox(ctx, hours.map((v,i) => times[i] + ' ' + values[i]).join('  '), 0, 0, width, height,
      {size:20 * scale,spacing});
    return;
  }

  // Keep the value labels above the highest point, even for steep changes.
  const gap = Math.max(6, Math.min(Math.round(12 * spacing * density), Math.floor((free - 20) / 3)));
  const titleY = 1 + heading.ascent;
  const valueY = titleY + heading.descent + gap + temperature.ascent;
  const timeY = height - time.descent - Math.min(6, Math.floor(free / 10));
  const top = valueY + temperature.descent + Math.max(7, gap);
  const bottom = timeY - time.ascent - Math.max(7, gap);
  const temps = hours.map(v => v.temp);
  const low = Math.min(...temps), high = Math.max(...temps);
  const points = temps.map((temp, i) => ({
    x:cell * (i + .5),
    y:(top + bottom) / 2 - (temp - (high + low) / 2) * (bottom - top) / Math.max(4, high - low),
  }));
  ctx.font = heading.font;
  ctx.fillText(ellipsize(ctx, title, width), 0, titleY);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach(({x,y}, i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
  ctx.stroke();
  ctx.textAlign = 'center';
  points.forEach(({x,y}, i) => {
    ctx.fillStyle = '#f00';
    ctx.fillRect(x - 3, y - 3, 6, 6);
    ctx.fillStyle = '#000';
    ctx.font = temperature.font;
    ctx.fillText(ellipsize(ctx, values[i], cell - 4), x, valueY);
    ctx.font = time.font;
    ctx.fillText(ellipsize(ctx, times[i], cell - 4), x, timeY);
  });
}

export function drawForecast(ctx, data, width, height, ink, scale, spacing, density, node = {}) {
  const days = (data || []).filter(v => Number.isFinite(v.lo) && Number.isFinite(v.hi)).slice(0, 3);
  if (!days.length) {
    drawTextBox(ctx, '刷新天气后显示三天预报', 0, 0, width, height, {size:22,verticalAlign:'center'});
    return;
  }
  const labels = days.map(v => [v.label,v.text].filter(Boolean).join(' '));
  const values = days.map(v => Math.round(v.lo) + '~' + Math.round(v.hi) + '°');
  const minimum = Math.max(minimumSize, node.minTextSize ?? minimumSize);
  const requested = Math.min((node.textSize ?? 18) * scale, node.maxTextSize ?? 240);
  const size = Math.min(requested, height / days.length / 1.28);
  const row = setLabelFont(ctx, values, size, width * .4, true, minimum, [...labels,...values]);
  const intervals = days.length - 1;
  const maxGap = (height - row.height - 2) / Math.max(1, intervals);
  if (row.height > height || (intervals && maxGap < row.height + 2)) {
    drawTextBox(ctx, labels.map((label,i) => label + ' ' + values[i]).join('\n'), 0, 0, width, height,
      {size:minimum, minimum, wrap:false, spacing});
    return;
  }
  // A pack may already apply its line-spacing coefficient to rowGap.
  const desired = node.adjustments?.rowGap ? node.rowGap :
    (node.rowGap ?? height / days.length) * spacing * density;
  const gap = Math.min(maxGap, Math.max(row.height + 6, desired));
  const spare = height - row.height - intervals * gap;
  const first = Math.min(row.ascent + spare - 1, Math.max(row.ascent + 1,
    node.firstBaseline ?? row.ascent + spare / 2));
  const valueWidth = Math.max(...values.map(v => ctx.measureText(v).width));
  const valueStart = Math.max(0, width - valueWidth);
  const labelLimit = Math.max(0, Math.min(width * (node.labelFraction ?? .42), valueStart - 18));
  const start = labelLimit + 10;
  const track = valueStart - start - 12;
  const barHeight = Math.min(node.barHeight ?? 9, row.height);
  const low = Math.min(...days.map(v => v.lo));
  const span = Math.max(1, Math.max(...days.map(v => v.hi)) - low);
  days.forEach((day, i) => {
    const y = first + i * gap;
    ctx.fillStyle = '#000';
    ctx.fillText(ellipsize(ctx, labels[i], labelLimit), 0, y);
    ctx.textAlign = 'right';
    ctx.fillText(ellipsize(ctx, values[i], width), width, y);
    ctx.textAlign = 'left';
    if (track < 5) return;
    const a = (day.lo - low) / span * (track - 5);
    const b = (day.hi - low) / span * (track - 5);
    ctx.fillStyle = ink;
    ctx.fillRect(start + a, y + (row.descent - row.ascent - barHeight) / 2, Math.max(5, b - a), barHeight);
  });
}
