import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeCalendar, buildChinaHolidayItem, loadChinaCalendars, chinaDate } from './china-holidays.mjs';

const fixture = async year => JSON.parse(await readFile(new URL('../data/holidays-cn/' + year + '.json', import.meta.url), 'utf8'));
const calendars = await Promise.all([2026, 2027].map(async year => normalizeCalendar(await fixture(year), year)));

test('November countdown crosses the year and groups complete Chinese breaks', () => {
  const item = buildChinaHolidayItem(calendars, '2026-11-29');
  assert.equal(item.remaining, 33);
  assert.equal(item.by, '2027 · 元旦');
  assert.deepEqual(item.periods[0], { name: '元旦', start: '2027-01-01', end: '2027-01-03', length: 3 });
  assert.equal(item.periods[1].name, '春节');
  assert.equal(item.periods[1].length, 9);
  assert.equal(item.workdays[0].date, '2027-01-31');
});

test('Every day inside a multi-day break remains a holiday', () => {
  for (const date of ['2027-01-01', '2027-01-02', '2027-01-03']) {
    const item = buildChinaHolidayItem(calendars, date);
    assert.equal(item.title, '正在放假');
    assert.equal(item.remaining, 0);
    assert.equal(item.periods[0].name, '元旦');
    assert.equal(item.periods[0].length, 3);
  }
  assert.equal(buildChinaHolidayItem(calendars, '2027-01-04').periods[0].name, '春节');
});

test('Makeup workday is not treated as a holiday', () => {
  const item = buildChinaHolidayItem(calendars, '2027-01-31');
  assert.equal(item.title, '还有 5 天');
  assert.equal(item.workdays[0].date, '2027-01-31');
  assert.equal(item.periods[0].start, '2027-02-05');
});

test('Never invent unannounced next-year dates', () => {
  const item = buildChinaHolidayItem(calendars, '2027-12-31');
  assert.equal(item.title, '安排待公布');
  assert.equal(item.remaining, null);
  assert.deepEqual(item.periods, []);
});

test('China midnight is independent of the worker timezone', () => {
  assert.equal(chinaDate(new Date('2026-11-29T15:59:59Z')), '2026-11-29');
  assert.equal(chinaDate(new Date('2026-11-29T16:00:00Z')), '2026-11-30');
  assert.equal(buildChinaHolidayItem(calendars, '2026-12-31').remaining, 1);
});

test('Domestic API daily lunar names are grouped and makeup days excluded', () => {
  const calendar = normalizeCalendar({ code: 0, holiday: {
    a: { name: '除夕', date: '2027-02-05', holiday: true, rest: 999 },
    b: { name: '初一', date: '2027-02-06', holiday: true },
    c: { name: '春节后调休', date: '2027-02-14', holiday: false },
  } }, 2027);
  const item = buildChinaHolidayItem([calendar], '2027-02-04');
  assert.equal(item.remaining, 1);
  assert.equal(item.periods[0].length, 2);
  assert.equal(item.periods[0].name, '春节');
  assert.equal(item.workdays[0].date, '2027-02-14');
});

test('Invalid dates, wrong years and conflicting duplicate days are rejected', () => {
  const valid = { name: '测试', date: '2027-01-01', isOffDay: true };
  for (const days of [
    [{ ...valid, date: '2027-02-30' }],
    [{ ...valid, date: '2026-01-01' }],
    [valid, { ...valid, isOffDay: false }],
    [{ ...valid, isOffDay: 'false' }],
  ]) assert.throws(() => normalizeCalendar({ days }, 2027));
  assert.equal(normalizeCalendar({ days: [valid, valid] }, 2027).days.length, 1);
});

test('API outage uses verified cloud snapshots and preserves cross-year dates', async () => {
  const warnings = [];
  const result = await loadChinaCalendars('2026-11-29', {
    fetchJSON: async () => { throw new Error('offline'); },
    warn: message => warnings.push(message),
  });
  assert.equal(buildChinaHolidayItem(result, '2026-11-29').remaining, 33);
  assert.equal(warnings.length, 2);
});

test('Domestic service works when the GitHub source is unavailable', async () => {
  let domesticRequests = 0;
  const result = await loadChinaCalendars('2026-11-29', {
    fetchJSON: async address => {
      if (!address.startsWith('https://timor.tech/')) throw new Error('unreachable');
      domesticRequests++;
      const data = await fixture(Number(address.slice(-4)));
      return { code: 0, holiday: Object.fromEntries(data.days.map(d => [d.date, { name: d.name, date: d.date, holiday: d.isOffDay }])) };
    },
    readSnapshot: async () => { throw new Error('must not reach snapshot'); },
    warn: () => {},
  });
  assert.equal(domesticRequests, 2);
  assert.equal(buildChinaHolidayItem(result, '2026-11-29').remaining, 33);
});

test('Total failure preserves the old card rather than publishing invented information', async () => {
  await assert.rejects(loadChinaCalendars('2026-11-29', {
    fetchJSON: async () => { throw new Error('offline'); },
    readSnapshot: async () => { throw new Error('missing'); },
    warn: () => {},
  }), /保留上次/);
});


test('published holiday layout separates the large title and shows countdowns beside each break', async () => {
  const pack = JSON.parse(await readFile(new URL('../layouts/scenes/live-holidays.json', import.meta.url), 'utf8'));
  const nodes = pack.templates.custom.nodes;
  const title = nodes.find(n => n.type === 'text' && n.y === 88);
  assert.ok(title.y >= 85);
  assert.ok(title.y + title.height < 186);
  assert.equal(nodes.filter(n => n.type === 'rect' && n.y > 60 && n.y < 90).length, 0);
  const day = nodes.find(n => n.y === 752).text.slice(0, 10);
  for (const label of nodes.filter(n => / · 放\d+天$/.test(n.text || ''))) {
    const date = nodes.find(n => n.y === label.y + 50).text.slice(0, 10).replaceAll('.', '-');
    const remaining = Math.max(0, (Date.parse(date) - Date.parse(day)) / 86400000);
    assert.equal(nodes.find(n => n.x === 344 && n.y === label.y).text, remaining ? remaining + ' 天后' : '放假中');
  }
});
