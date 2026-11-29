import { readFile } from 'node:fs/promises';

const DAY = 86400000;
export const chinaDate = (now = new Date()) =>
  new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);

function dateNumber(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('假期日期无效');
  const n = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(n) || new Date(n).toISOString().slice(0, 10) !== value) throw new Error('假期日期无效');
  return n;
}

export function normalizeCalendar(data, year) {
  const raw = Array.isArray(data.days) ? data.days :
    data.code === 0 && data.holiday && typeof data.holiday === 'object' ?
      Object.values(data.holiday).map(day => ({ name: day.name, date: day.date, isOffDay: day.holiday })) : [];
  if (!raw.length || (data.year != null && data.year !== year)) throw new Error('假期年份或数据无效');
  const days = new Map();
  for (const day of raw) {
    dateNumber(day.date);
    if (!day.date.startsWith(year + '-') || typeof day.isOffDay !== 'boolean' ||
        typeof day.name !== 'string' || !day.name.trim()) throw new Error('假期条目无效');
    // Timor names individual lunar days; the board groups the entire Spring Festival break.
    const name = /^(除夕|初[一二三四五六七八九十]+)$/.test(day.name) ? '春节' :
      day.name.replace(/节后补班|节前补班|补班|前调休|后调休|调休/g, '').trim();
    const next = { date: day.date, name: name || day.name, isOffDay: day.isOffDay };
    const old = days.get(day.date);
    if (old && (old.name !== next.name || old.isOffDay !== next.isOffDay)) throw new Error('假期日期冲突');
    days.set(day.date, next);
  }
  return { year, days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}

export function buildChinaHolidayItem(calendars, today = chinaDate()) {
  const current = dateNumber(today);
  const days = calendars.flatMap(c => c.days).sort((a, b) => a.date.localeCompare(b.date));
  const periods = [];
  for (const day of days.filter(d => d.isOffDay)) {
    const previous = periods.at(-1);
    if (previous && previous.name === day.name && dateNumber(day.date) - dateNumber(previous.end) === DAY) {
      previous.end = day.date;
      previous.length++;
    } else periods.push({ name: day.name, start: day.date, end: day.date, length: 1 });
  }
  const upcoming = periods.filter(p => dateNumber(p.end) >= current);
  const next = upcoming[0];
  const workdays = days.filter(d => !d.isOffDay && dateNumber(d.date) >= current);
  const remaining = next ? Math.max(0, (dateNumber(next.start) - current) / DAY) : null;
  return {
    title: next ? remaining ? '还有 ' + remaining + ' 天' : '正在放假' : '安排待公布',
    by: next ? next.start.slice(0, 4) + ' · ' + next.name : '请等待下一年度官方安排',
    rows: upcoming.slice(0, 4).map(p => [p.name, p.start + ' 至 ' + p.end + ' · ' + p.length + '天']),
    periods: upcoming.slice(0, 4), workdays: workdays.slice(0, 2), today, remaining,
    source: '中国内地 · 国务院办公厅假期安排',
  };
}

async function fetchCalendar(address) {
  const response = await fetch(address, { signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const value = await response.text();
  if (value.length > 256 * 1024) throw new Error('假期响应过大');
  return JSON.parse(value);
}

export async function loadChinaCalendars(today = chinaDate(), {
  fetchJSON = fetchCalendar,
  readSnapshot = async year => JSON.parse(await readFile(new URL('../data/holidays-cn/' + year + '.json', import.meta.url), 'utf8')),
  warn = console.warn,
} = {}) {
  const year = Number(today.slice(0, 4));
  const results = await Promise.all([year, year + 1].map(async y => {
    const sources = [
      () => fetchJSON('https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/' + y + '.json'),
      () => fetchJSON('https://timor.tech/api/holiday/year/' + y),
      () => readSnapshot(y),
    ];
    for (let i = 0; i < sources.length; i++) {
      try {
        const calendar = normalizeCalendar(await sources[i](), y);
        if (i === 2) warn('中国假期 ' + y + '：接口暂不可用，沿用已核对的云端日历');
        return calendar;
      } catch { /* Fall back only to published dates; never infer next year's dates. */ }
    }
    warn('中国假期 ' + y + '：尚无可用的已公布安排');
    return null;
  }));
  const available = results.filter(Boolean);
  if (!available.length) throw new Error('中国假期数据获取失败，保留上次云端看板');
  return available;
}
