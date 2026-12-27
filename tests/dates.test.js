import test from 'node:test';
import assert from 'node:assert/strict';
import { findAppointment } from '../dates.js';

const now = new Date(2026, 11, 27, 12);
const cases = [
  ['Pickup date: 04.01.2027 at 15:30', '2027-01-04', '15:30'],
  ['Purchased 24.12.2026 14:32\nTOTAL 12.50 EUR\nReady for collection\n05/01/2027 from 10:00', '2027-01-05', '10:00'],
  ['WINTER MARKET\nSaturday 16 January\n6pm - 10pm\nTickets 12.50', '2027-01-16', '18:00'],
  ['Jan 12th, 2027 7:30 PM', '2027-01-12', '19:30'],
  ['Konzert\nSamstag, 23. Januar 2027\nEinlass 19 Uhr, Beginn 20 Uhr', '2027-01-23', '19:00'],
  ['Ihr Termin: Mi, 13.01. 9.30 Uhr', '2027-01-13', '09:30'],
  ['Ihr Termin: Mi, 13.01. 09:30', '2027-01-13', '09:30'],
  ['Öffnungszeiten Mo-Fr 9:00-18:00\nAbholung ab 08.01.27', '2027-01-08', ''],
  ['2027-02-03 08:05', '2027-02-03', '08:05'],
  ['5. März 2027, 18.30 Uhr', '2027-03-05', '18:30'],
  ['31.12.2026 23:00 New Year party', '2026-12-31', '23:00'],
  ['Today 27.12.2026 20:00', '2026-12-27', '20:00'],
  ['Milk 1.29\nBread 2.49\nTel 030 123 45 67', '', ''],
];
for (const [text, date, time] of cases) test(text.replace(/\n/g, ' / '), () => {
  const r = findAppointment(text, now);
  assert.deepEqual([r.date, r.time], [date, time]);
});
test('a purchase date in the past is reported, not used', () => {
  assert.deepEqual(findAppointment('24.12.2026 14:32\nTOTAL 9.99', now), { date: '', time: '', past: '2026-12-24' });
  assert.equal(findAppointment('03. Dez\nTOTAL', now).past, '2026-12-03');
});
test('month-first dates for US phones', () => {
  assert.equal(findAppointment('Due 02/03/2027', now, true).date, '2027-02-03');
  assert.equal(findAppointment('Due 02/03/2027', now).date, '2027-03-02');
  assert.equal(findAppointment('Due 01/25/2027', now).date, '2027-01-25');
});
