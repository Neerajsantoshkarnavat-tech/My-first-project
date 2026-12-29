import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

// A stand-in for the phone's recognizer. Only one session can hold the mic; a second one stays silent.
let mic = null, made = [], reportsEnd = false;
class Fake {
  constructor() { made.push(this); }
  start() { if (mic) return; mic = this; this.onstart?.(); }
  say(text, isFinal = false) { if (mic === this) this.onresult({ results: [Object.assign([{ transcript: text }], { isFinal })] }); }
  stop() { if (reportsEnd) this.free(); }
  abort() { this.aborted = true; this.free(); }
  free() { if (mic === this) { mic = null; if (reportsEnd) setTimeout(() => this.onend(), 20); } }
}
globalThis.self = globalThis;
globalThis.SpeechRecognition = Fake;
const { listen } = await import('../voice.js');

function session() {
  const log = { text: '', end: null };
  log.ctl = listen({ lang: 'en-GB', onText: (t) => { log.text = t; }, onEnd: (r) => { assert.equal(log.end, null, 'ends once'); log.end = r; } });
  return log;
}
let clock = 0;
const tick = (ms) => { for (let i = 0; i < ms; i += 10) mock.timers.tick(10); }; // small steps, so timers set by timers run on time
const last = () => made.at(-1);

for (const ends of [false, true]) test(`speaks several times in a row, phone ${ends ? 'reports' : 'never reports'} the end`, () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: clock += 1e6 });
  reportsEnd = ends; mic = null;
  for (const words of ['buy milk', 'and bread', 'and eggs']) {
    const s = session();
    tick(600);
    last().say(words, true);
    assert.equal(s.text, words);
    tick(1600);
    assert.equal(s.end, 'ok');
    assert.equal(mic, null, 'microphone let go');
    tick(100);
  }
  mock.timers.reset();
});
test('a pause while speaking does not cut the sentence off', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: clock += 1e6 });
  reportsEnd = false; mic = null;
  const s = session();
  tick(600);
  last().say('call'); tick(2500); last().say('call the bank'); tick(2500);
  assert.equal(s.end, null);
  tick(600);
  assert.deepEqual([s.text, s.end], ['call the bank', 'ok']);
  mock.timers.reset();
});
test('a session that starts silent is retried once', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: clock += 1e6 });
  reportsEnd = false; mic = {}; // something else holds it
  const s = session(), n = made.length;
  tick(1000);
  mic = null;
  tick(1500);
  assert.ok(made.length > n);
  last().say('hello', true);
  tick(1500);
  assert.deepEqual([s.text, s.end], ['hello', 'ok']);
  mock.timers.reset();
});
test('stop, cancel and silence all let go of the microphone', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: clock += 1e6 });
  reportsEnd = false; mic = null;
  const a = session(); tick(600); last().say('x'); a.ctl.stop(); tick(1000);
  assert.deepEqual([a.end, mic], ['ok', null]);
  const b = session(); tick(600); b.ctl.cancel(); tick(9000);
  assert.deepEqual([b.end, mic], [null, null]);
  const c = session(); tick(9000);
  assert.deepEqual([c.end, mic], ['no-speech', null]);
  mock.timers.reset();
});
test('a later tap starts at once, so the first word is not lost', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: clock += 1e6 });
  reportsEnd = false; mic = null;
  const a = session(); tick(600); last().say('x', true); tick(3000);
  const n = made.length;
  session();
  assert.deepEqual([a.end, made.length, mic === last()], ['ok', n + 1, true]);
  tick(9000);
  mock.timers.reset();
});
