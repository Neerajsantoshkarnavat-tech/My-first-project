import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

// A stand-in for the phone's recognizer. Only one session can hold the mic; a second one stays silent.
let mic = null, made = [], reportsEnd = false, clock = 0;
class Fake {
  constructor() { made.push(this); this.results = []; }
  start() { if (mic) return; mic = this; this.onstart?.(); }
  say(text, isFinal = false) {
    assert.equal(mic, this, 'this session has the microphone');
    if (this.results.at(-1)?.isFinal === false) this.results.pop();
    this.results.push(Object.assign([{ transcript: text }], { isFinal }));
    this.onresult({ results: this.results });
  }
  stop() { if (reportsEnd) this.free(); }
  abort() { this.free(); }
  free() { if (mic === this) { mic = null; if (reportsEnd) setTimeout(() => this.onend(), 20); } }
}
globalThis.self = globalThis;
globalThis.SpeechRecognition = Fake;
const { record, joinResults, LIMIT } = await import('../voice.js');

const tick = (ms) => { for (let i = 0; i < ms; i += 20) mock.timers.tick(20); }; // small steps, so timers set by timers run on time
const last = () => made.at(-1);
function start() {
  const log = { text: '', end: null, quiet: 0 };
  log.ctl = record({ lang: 'en-GB', onText: (t) => { log.text = t; }, onQuiet: () => { log.quiet++; }, onEnd: (r) => { assert.equal(log.end, null, 'ends once'); log.end = r; } });
  return log;
}
const phone = (name, fn) => test(name, () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: clock += 1e8 });
  mic = null; reportsEnd = false;
  try { fn(); } finally { mock.timers.reset(); }
});

for (const [name, close] of [
  ['the phone ends sessions properly', (r) => { r.free(); }],
  ['the phone lets sessions die unannounced', (r) => { r.dead = true; }],
  ['the phone reports silence as an error', (r) => { r.onerror({ error: 'no-speech' }); }],
]) phone(`records for 12 minutes when ${name}`, () => {
  reportsEnd = name.includes('properly');
  const s = start(), all = [];
  for (let n = 0; tick(600), n < 36; n++) {
    last().say(`word${n}`); last().say(`word${n} done`, true);
    all.push(`word${n} done`);
    assert.equal(s.text, all.join(' '));
    if (n % 2) close(last());
    tick(19400);
    assert.equal(s.end, null);
  }
  last().say('bye', true);
  s.ctl.stop(); tick(1100);
  assert.deepEqual([s.text, s.end, mic], [`${all.join(' ')} bye`, 'ok', null]);
});
phone('stop waits for the last words; then recording again works at once', () => {
  const a = start(); tick(100);
  last().say('buy'); a.ctl.stop(); tick(300); last().say('buy milk', true); tick(800);
  assert.deepEqual([a.text, a.end, mic], ['buy milk', 'ok', null]);
  const b = start(); tick(600); last().say('and bread', true);
  assert.equal(b.text, 'and bread');
  b.ctl.stop(); b.ctl.stop();
  assert.equal(b.end, 'ok');
  const n = made.length; tick(20000);
  assert.deepEqual([made.length, mic], [n, null]);
});
phone('silence, even at the start, does not end it', () => {
  const s = start(); tick(65000);
  assert.deepEqual([s.end, s.quiet], [null, 1]);
  last().say('hello', true);
  assert.equal(s.text, 'hello');
  s.ctl.cancel(); tick(20000);
  assert.deepEqual([s.end, mic], [null, null]);
});
phone('a phone that starts over after a pause does not lose words', () => {
  const s = start(); tick(100);
  last().say('call the bank about the loan'); tick(2000); last().say('and'); last().say('and buy'); last().say('and buy some milk', true);
  assert.equal(s.text, 'call the bank about the loan and buy some milk');
  s.ctl.cancel();
});
phone('refusal, repeated failure and the time limit end it', () => {
  const a = start(); last().onerror({ error: 'not-allowed' });
  assert.equal(a.end, 'not-allowed');
  tick(600);
  const b = start(); for (let i = 0; i < 6; i++) { tick(2500); if (!b.end) last().onerror({ error: 'network' }); }
  assert.equal(b.end, 'network');
  tick(600);
  const c = start(); tick(1000); last().say('x', true); mock.timers.tick(LIMIT);
  assert.equal(c.end, 'limit');
});
phone('typing keeps the recording and starts a new text', () => {
  const s = start(); tick(100); last().say('old words', true);
  s.ctl.restart(); tick(300); s.ctl.restart(); tick(1700);
  last().say('new words', true);
  assert.deepEqual([s.text, s.end], ['new words', null]);
  s.ctl.cancel();
});
test('repeated results count once', () => {
  assert.equal(joinResults(['Buy', 'buy milk', 'buy milk and eggs']), 'buy milk and eggs');
  assert.equal(joinResults(['call mum', ' tomorrow ', '']), 'call mum tomorrow');
});
