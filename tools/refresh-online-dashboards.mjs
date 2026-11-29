import { readFile, writeFile } from 'node:fs/promises';
import { findItems } from '../web/online/sources.js';
import { buildChinaHolidayItem, loadChinaCalendars } from './china-holidays.mjs';

const jobs = [
  { kind: 'rates', title: '汇率速览', color: 'blue', query: '' },
  { kind: 'holidays', title: '假日倒数', color: 'yellow', provider: 'china' },
  { kind: 'holidays', file: 'holidays-hk', title: '香港假日倒数', color: 'yellow', query: '香港' },
  { kind: 'earthquake', title: '一周地震', color: 'red', query: '' },
  { kind: 'television', title: '剧集档案', color: 'black', titles: [
    'Sherlock', 'The Office', 'Planet Earth', 'Friends', 'Doctor Who', 'The Crown',
  ] },
];

const rect = (x, y, width, height, fill) => ({ type: 'rect', x, y, width, height, fill });
const text = (x, y, width, height, value, textSize, color, options) => ({
  type: 'text', x, y, width, height, text: String(value || '').replaceAll('{{', '｛｛'),
  textSize, color, shrink: true, ...options,
});

function createPack(job, item) {
  const ink = job.color === 'yellow' ? 'black' : 'white';
  const nodes = [
    rect(0, 0, 528, 230, job.color),
    text(28, 22, 472, 42, job.title, 26, ink, { bold: true }),
    rect(28, 65, 48, 5, ink),
    text(28, 78, 472, 103, item.title, job.kind === 'television' ? 50 : 75, ink, { bold: true }),
    text(28, 186, 472, 39, item.by, 25, ink),
  ];
  const area = item.summary ? 255 : 464;
  const height = Math.floor(area / Math.max(1, item.rows.length));
  item.rows.forEach(([label, value], i) => {
    const y = 245 + i * height;
    nodes.push(text(28, y + 8, 118, height - 20, label, 23, 'black', { bold: true }));
    nodes.push(text(156, y + 8, 344, height - 20, value, item.summary ? 25 : 34, 'black', { bold: true }));
    nodes.push(rect(28, y + height - 5, 472, 2, 'black'));
  });
  if (item.summary) {
    nodes.push(text(28, 507, 472, 31, '剧情简介', 21, 'blue', { bold: true }));
    nodes.push(text(28, 540, 472, 185, item.summary, 24, 'black', { wrap: true }));
  }
  nodes.push(rect(0, 736, 528, 56, 'black'));
  nodes.push(text(28, 746, 472, 34, item.source, 20, 'white'));
  return { schemaVersion: 1, name: job.title, templates: { custom: { name: job.title, nodes } } };
}

async function publish(job) {
  // Anchor the daily television rotation to Hong Kong time.
  const day = Math.floor((Date.now() + 8 * 3600_000) / 86400_000);
  const query = job.titles?.[day % job.titles.length] ?? job.query;
  const items = job.provider === 'china' ?
    [buildChinaHolidayItem(await loadChinaCalendars())] : await findItems(job.kind, query);
  const item = items[0] || (job.kind === 'earthquake' && {
    title: '暂无记录', by: 'USGS 近一周重要地震', rows: [['数据范围', '最近七天']],
    source: 'USGS · 近一周重要地震',
  });
  if (!item) throw new Error(job.title + '暂无数据');
  const path = new URL('../layouts/scenes/live-' + (job.file || job.kind) + '.json', import.meta.url);
  const next = JSON.stringify(job.provider === 'china' ? createChinaPack(item) : createPack(job, item), null, 2) + '\n';
  const previous = await readFile(path, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
  if (previous !== next) await writeFile(path, next);
  console.log(job.title, item.title);
}

function createChinaPack(item) {
  const nodes = [
    rect(0, 0, 528, 230, 'yellow'),
    text(28, 22, 472, 42, '假日倒数 · 中国内地', 26, 'black', { bold: true }),
    text(28, 88, 472, 86, item.title, 66, 'black', { bold: true }),
    text(28, 186, 472, 39, item.by, 25, 'black'),
  ];
  item.periods.forEach((period, i) => {
    const y = 248 + i * 110;
    nodes.push(text(28, y, 304, 46, period.name + ' · 放' + period.length + '天', 30, 'black', { bold: true }));
    const until = Math.max(0, (Date.parse(period.start) - Date.parse(item.today)) / 86400000);
    nodes.push(text(344, y, 156, 46, until ? until + ' 天后' : '放假中', 28, 'blue', { bold: true, align: 'right' }));
    const dates = period.start.replaceAll('-', '.') +
      (period.end === period.start ? '' : ' — ' + period.end.slice(5).replace('-', '.'));
    nodes.push(text(28, y + 50, 472, 35, dates, 25, 'black'));
    nodes.push(rect(28, y + 99, 472, 2, 'black'));
  });
  if (!item.periods.length) {
    nodes.push(text(28, 270, 472, 120, '下一年度假期尚未公布，请以官方通知为准。', 32, 'black', { wrap: true }));
  }
  const makeup = item.workdays.map(day => day.date.slice(5).replace('-', '.')).join(' / ');
  nodes.push(rect(0, 708, 528, 84, 'black'));
  nodes.push(text(28, 715, 472, 30, '国务院办公厅假期安排 · 含调休', 20, 'white'));
  nodes.push(text(28, 752, 472, 28, item.today + (makeup ? ' · 补班 ' + makeup : ' · 暂无后续补班'), 19, 'white'));
  return { schemaVersion: 1, name: '假日倒数', templates: { custom: { name: '假日倒数', nodes } } };
}

const only = process.argv.find(arg => arg.startsWith('--only='))?.slice(7).split(',');
const selected = only ? jobs.filter(job => only.includes(job.file || job.kind)) : jobs;
if (!selected.length) throw new Error('没有匹配的云端看板');
const results = await Promise.allSettled(selected.map(publish));
for (const result of results) if (result.status === 'rejected') console.error(result.reason.message);
if (results.some(result => result.status === 'rejected')) process.exitCode = 1;
