import { readFile } from 'node:fs/promises';

import { chinaDate, normalizeCalendar } from '../web/online/china-holidays.js';
export { chinaDate, normalizeCalendar, buildChinaHolidayItem } from '../web/online/china-holidays.js';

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
