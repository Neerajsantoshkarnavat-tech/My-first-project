import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addMonths, weekStart, monthDays, events, sideBySide, step, ymd } from '../calendar.js';

test('date steps cross months, years, leap days and clock changes', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2027-01-15', -1), '2026-12-15');
  let d = '2027-01-01';
  for (let i = 0; i < 365; i++) d = addDays(d, 1);
  assert.equal(d, '2028-01-01');
  assert.equal(step('week', '2026-12-28', 1), '2027-01-04');
});
test('weeks start on the chosen day', () => {
  assert.equal(weekStart('2026-12-27', 1), '2026-12-21'); // a Sunday
  assert.equal(weekStart('2026-12-27', 0), '2026-12-27');
  assert.equal(weekStart('2026-12-27', 6), '2026-12-26');
});
test('a month is whole weeks around all its days', () => {
  for (const first of [0, 1, 6]) for (let m = 1; m <= 24; m++) {
    const date = addMonths('2026-01-10', m), days = monthDays(date, first);
    assert.equal(days.length % 7, 0);
    assert.equal(new Set(days).size, days.length);
    const inside = days.filter((d) => d.slice(0, 7) === date.slice(0, 7)).length;
    assert.equal(inside, new Date(+date.slice(0, 4), +date.slice(5, 7), 0).getDate());
    assert.ok(days.slice(0, 7).some((d) => d.endsWith('-01')) && days.slice(-7).some((d) => d.slice(0, 7) === date.slice(0, 7)));
  }
});
test('appointments and dated tasks become events', () => {
  const at = new Date(2027, 0, 5, 23, 30);
  const e = events({ categories: [{ id: 'g', color: '#ffc145' }], receipts: [{ id: 'r', title: 'R', at: +at }, { id: 'x', title: 'no date', at: null }],
    tasks: [{ id: 'a', text: 'A', cat: 'g', date: '2027-01-05', time: '' }, { id: 'b', text: 'B', cat: 'gone', date: '2027-01-05', time: '09:15' }, { id: 'c', text: 'C', cat: 'g' }] });
  assert.deepEqual(e.map((x) => [x.id, x.day, x.from, x.to]), [['a', ymd(at), null, null], ['b', ymd(at), 555, 585], ['r', ymd(at), 1410, 1440]]);
});
test('overlapping entries share the width, others do not', () => {
  const r = sideBySide([{ id: 1, from: 60, to: 120 }, { id: 2, from: 90, to: 150 }, { id: 3, from: 120, to: 180 }, { id: 4, from: 300, to: 360 }]);
  assert.deepEqual(r.map((e) => [e.id, e.col, e.cols]), [[1, 0, 2], [2, 1, 2], [3, 0, 2], [4, 0, 1]]);
});
