import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_CATEGORIES as C, guessCategory, soundsUrgent, buildIcs, toFields, toTimestamp, splitItems } from '../lib.js';

test('sorts spoken tasks into categories', () => {
  assert.equal(guessCategory('Buy milk and eggs', C), 'groceries');
  assert.equal(guessCategory('Ask Pret manager about my shift', C), 'pret');
  assert.equal(guessCategory('Business idea: mobile coffee van', C), 'ideas');
  assert.equal(guessCategory('Clean the bathroom', C), 'chores');
  assert.equal(guessCategory('Call mum', C), null);
  assert.equal(guessCategory('Gym on Friday', [...C, { id: 'x', name: 'Gym' }]), 'x');
});
test('spots urgency', () => {
  assert.ok(soundsUrgent('This is urgent, pay rent'));
  assert.ok(!soundsUrgent('Pay rent'));
});
test('date fields round trip', () => {
  const ts = toTimestamp('2027-03-04', '09:05');
  assert.deepEqual(toFields(ts), { date: '2027-03-04', time: '09:05' });
});
test('calendar file has an alarm, escaping and folded lines', () => {
  const ics = buildIcs({ id: 'a', title: 'Shoes, size 9; ' + 'é'.repeat(60), notes: 'a\nb', at: Date.UTC(2027, 0, 2, 9), lead: 60 }, 0);
  assert.match(ics, /DTSTART:20270102T090000Z\r\n/);
  assert.match(ics, /TRIGGER:-PT60M/);
  assert.match(ics, /Shoes\\, size 9\\;/);
  assert.match(ics, /DESCRIPTION:a\\nb/);
  for (const l of ics.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
});

test('splits text into list items', () => {
  const is = (text, ...items) => assert.deepEqual(splitItems(text), items);
  is('milk, eggs and bread', 'Milk', 'Eggs', 'Bread');
  is('I need to buy milk and eggs and 2 kg rice.', 'Milk', 'Eggs', '2 kg rice');
  is('Milk, salt and pepper, eggs, and bread', 'Milk', 'Salt and pepper', 'Eggs', 'Bread');
  is('milk next brandy comma sandwiches', 'Milk', 'Brandy', 'Sandwiches');
  is('- milk\n- eggs\n\n• bread', 'Milk', 'Eggs', 'Bread');
  is('Milch und Brot', 'Milch', 'Brot');
  is('Butter', 'Butter');
  is('call the bank', 'Call the bank');
  is(' , ');
});
