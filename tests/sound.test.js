import test from 'node:test';
import assert from 'node:assert/strict';
import { windows } from '../sound.js';

const RATE = 16000;
/** Sound from [seconds, loudness] pairs. */
const make = (...parts) => {
  const out = [];
  for (const [s, a] of parts) for (let i = 0; i < s * RATE; i++) out.push(a * Math.sin(i / 5) + 0.0005 * Math.sin(i * 1.7));
  return Float32Array.from(out);
};
const secs = (w) => w.map((x) => Math.round((x.length / RATE) * 10) / 10);

test('silence gives nothing to read', () => {
  assert.deepEqual(windows(make([5, 0]), RATE), []);
  assert.deepEqual(windows(new Float32Array(0), RATE), []);
});
test('silence around the words is cut off', () => {
  const [w, ...more] = secs(windows(make([4, 0], [2, 0.2], [6, 0]), RATE));
  assert.equal(more.length, 0);
  assert.ok(w > 2 && w < 2.8, String(w));
});
test('a long recording is cut in pauses and nothing is lost', () => {
  const parts = [];
  for (let i = 0; i < 20; i++) parts.push([7, 0.2], [0.6, 0]);
  const w = secs(windows(make(...parts), RATE));
  assert.ok(w.every((s) => s <= 28.6), w.join());
  const total = w.reduce((a, b) => a + b, 0);
  assert.ok(total > 140 && total < 155, String(total));
});
test('talking without any pause is still cut, and quiet speech is kept', () => {
  assert.ok(secs(windows(make([70, 0.2]), RATE)).reduce((a, b) => a + b, 0) >= 69.5);
  assert.equal(windows(make([1, 0], [2, 0.01], [1, 0]), RATE).length, 1);
});
