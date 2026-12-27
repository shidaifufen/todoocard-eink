export const minimumSize = 18;
const family = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const closing = /^[，。！？；：、,.!?;:%…）》】」』〉”’]/;
const opening = /^[（《【「『〈“‘]+$/;

export function font(size, bold = false, mono = false) {
  return (bold ? '700 ' : '400 ') + size + 'px ' + (mono ? 'monospace' : family);
}

export function ellipsize(ctx, text, width, more = false) {
  if (!more && ctx.measureText(text).width <= width) return text;
  if (ctx.measureText('…').width > width) return '';
  const chars = Array.from(text.replace(/…+$/, ''));
  let low = 0, high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= width) low = mid;
    else high = mid - 1;
  }
  return chars.slice(0, low).join('').trimEnd() + '…';
}

// Keep words and closing punctuation together, including in bilingual paragraphs.
export function wrap(ctx, text, width, limit = Infinity) {
  const rows = [];
  for (const paragraph of text.split('\n')) {
    const tokens = paragraph.match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*|[ \t]+|./gu) || [];
    const units = [];
    for (const token of tokens) {
      if (units.length && (closing.test(token) || opening.test(units[units.length - 1])))
        units[units.length - 1] += token;
      else units.push(token);
    }
    let row = '';
    for (const unit of units) {
      if (row && ctx.measureText(row + unit).width > width) {
        rows.push(row.trimEnd());
        if (rows.length >= limit) return rows;
        row = unit.trimStart();
      } else row += unit;
      if (unit.length <= 1 || ctx.measureText(row).width <= width) continue;
      const chars = Array.from(row);
      let start = 0;
      while (start < chars.length) {
        let end = start + 1;
        while (end < chars.length && ctx.measureText(chars.slice(start, end + 1).join('')).width <= width) end++;
        if (end === chars.length) break;
        if (closing.test(chars[end]) && end > start + 1) end--;
        rows.push(chars.slice(start, end).join(''));
        if (rows.length >= limit) return rows;
        start = end;
      }
      row = chars.slice(start).join('').trimStart();
    }
    rows.push(row);
    if (rows.length >= limit) break;
  }
  return rows;
}

// WeChat can expose only width. Reserve the full line box in that case.
export function metrics(ctx, size, sample) {
  const m = ctx.measureText(sample);
  const a = m.actualBoundingBoxAscent, d = m.actualBoundingBoxDescent;
  if (Number.isFinite(a) && Number.isFinite(d) && a + d > 0 && (a >= 0 || ctx.textBaseline === 'top')) {
    return {ascent:Math.ceil(a), descent:Math.ceil(d)};
  }
  if (ctx.textBaseline === 'top') return {ascent:0, descent:Math.ceil(size * 1.12)};
  const numeric = /^[-+0-9.:~°% ]+$/.test(sample);
  const descender = /[gjpqy]/.test(sample) ? .27 : .19;
  return {ascent:Math.ceil(size * .92), descent:Math.ceil(size * (numeric ? .1 : descender))};
}

// Measure the same lines and baseline that will be painted. Each box owns its
// remaining space, including the last line's descenders and any explicit gap.
export function drawTextBox(ctx, value, x, y, width, height, options) {
  const text = String(value ?? '');
  if (!text || width <= 0 || height <= 0) return;
  const {size, bold, mono, ink = '#000', align = 'left', baseline,
    spacing = 1, lineHeight = 1.4, lineGap, verticalAlign = 'top', mode = 'shrink', legacyTop = false} = options;
  const minimum = Math.max(minimumSize, options.minimum ?? minimumSize);
  const requested = Math.max(minimum, Math.min(size, options.maximum ?? 240));
  // Native top baselines differ. Use the measured overhang when available,
  // and an alphabetic line box for automatic fitting on width-only canvases.
  ctx.font = font(requested, bold, mono);
  const useTop = legacyTop && (mode === 'clip' || Number.isFinite(ctx.measureText('国').actualBoundingBoxAscent));
  ctx.textBaseline = useTop ? 'top' : 'alphabetic';
  ctx.textAlign = align;
  ctx.fillStyle = ink;
  const offset = align === 'center' ? width / 2 : align === 'right' ? width : 0;
  function measure(px) {
    ctx.font = font(px, bold, mono);
    const rows = options.wrap === false ? text.split('\n', Math.ceil(height / px) + 1) :
      wrap(ctx, text, width, Math.ceil(height / px) + 1);
    // Avoid a single orphan character after a natural break.
    if (options.wrap !== false && !text.includes('\n') && rows.length === 2 && Array.from(rows[1]).length === 1) {
      const chars = Array.from(rows[0]);
      const last = chars[chars.length - 1];
      if (chars.length > 2 && /[\u3400-\u9fff]/.test(last) && ctx.measureText(last + rows[1]).width <= width) {
        rows[1] = chars.pop() + rows[1];
        rows[0] = chars.join('');
      }
    }
    let ascent = 0, descent = 0;
    for (const row of rows) {
      const box = metrics(ctx, px, row);
      ascent = Math.max(ascent, box.ascent);
      descent = Math.max(descent, box.descent);
    }
    const step = Math.max(Math.ceil(px * 1.18), ascent + descent + 4,
      Math.round((lineGap ?? px * lineHeight) * spacing));
    const first = Math.max(ascent, Math.min(baseline ?? ascent, height - descent));
    const count = Math.max(0, Math.floor((height - first - descent) / step) + 1);
    const fits = count >= rows.length && rows.every(row => ctx.measureText(row).width <= width);
    return {rows,step,first,descent,count,fits};
  }
  let layout = measure(requested);
  // Explicit ellipsis keeps the requested body size. Fit single lines before truncating.
  if (!layout.fits && (mode !== 'ellipsis' || !layout.count || options.wrap === false)) {
    let lo = minimum, hi = Math.floor(requested);
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (measure(mid).fits) lo = mid;
      else hi = mid - 1;
    }
    layout = measure(lo);
  }
  const {rows,step,first,descent,count} = layout;
  const length = Math.min(rows.length, count);
  const slack = Math.max(0,height-first-descent-(length-1)*step);
  const inset = baseline == null ? slack * ({top:0,center:.5,bottom:1}[verticalAlign]) : 0;
  for (let i = 0; i < length; i++) {
    const more = i === length - 1 && rows.length > length;
    const row = ellipsize(ctx, rows[i], width, more && mode !== 'clip');
    if (row) ctx.fillText(row, x + offset, y + first + inset + i * step);
  }
}
