const Rec = self.SpeechRecognition || self.webkitSpeechRecognition;
export const canListen = !!Rec;
export const LIMIT = 30 * 60e3; // a forgotten recording ends by itself after half an hour

const QUIET = 10e3; // a session this long without words is replaced, as iPhones let them die unannounced
let held = null; // the recognizer that may still have the microphone: {rec, freed, onFreed, at: when it was aborted}
let worked = false; // words have come through since the app opened, so permission is given

const words = (s) => s.toLowerCase().split(/\s+/).filter(Boolean);
const join = (parts) => parts.filter(Boolean).join(' ');

/** Joins one session's results. Some phones repeat earlier words in each new result; those count once. */
export function joinResults(list) {
  const out = [];
  for (const raw of list) {
    const text = raw.trim(), last = out.at(-1);
    if (!text) continue;
    if (last && words(last).every((w, i) => words(text)[i] === w)) out[out.length - 1] = text;
    else out.push(text);
  }
  return join(out);
}

/**
 * Records until stop() is called. Call directly from a tap.
 * Phones end speech sessions whenever they like, often without saying so. This keeps opening new ones
 * and joins their words, so one recording can last many minutes.
 * onText gets everything said so far; onQuiet runs once if no words come at first; onEnd gets
 * 'ok', 'no-speech', 'limit' or the browser's error.
 */
export function record({ lang, onText, onQuiet, onEnd }) {
  let said = '', now = ''; // words from finished sessions, and from the current one
  let session = null, over = false, stopping = false, failures = 0;
  let quiet, wait, next, closing;
  const total = () => join([said, now]);
  const hush = setTimeout(() => { if (!total()) onQuiet?.(); }, 7000);
  const limit = setTimeout(() => finish('limit'), LIMIT);
  const clear = () => [quiet, wait, next, closing].forEach(clearTimeout);

  function finish(reason) {
    if (over) return;
    over = true;
    clear();
    clearTimeout(hush);
    clearTimeout(limit);
    release(session);
    onEnd(reason === 'ok' && !total() ? 'no-speech' : reason);
  }
  /** Puts the current words away and carries on in a new session. */
  function renew(delay = 0) {
    if (over) return;
    if (stopping) return finish('ok');
    clear();
    said = total();
    now = '';
    release(session);
    session = null;
    if (delay) next = setTimeout(begin, delay); else begin();
  }
  /** A session broke before giving words: try again a few times, a little later each time. */
  function failed(reason) {
    if (++failures > 5) finish(reason); else renew(failures * 300);
  }

  function open() {
    if (over || session) return;
    const rec = new Rec(), mine = { rec, freed: false, onFreed: null }, opened = Date.now();
    let heardAt = 0;
    session = held = mine;
    const live = () => !over && session === mine;
    const watch = () => { clearTimeout(quiet); quiet = setTimeout(renew, QUIET); };
    rec.lang = lang || navigator.language || 'en-GB';
    rec.interimResults = true;
    rec.continuous = true;
    rec.onstart = rec.onaudiostart = () => { if (live()) { clearTimeout(wait); watch(); } };
    rec.onresult = (e) => {
      if (!live()) return;
      worked = true;
      failures = 0;
      clearTimeout(wait);
      const text = joinResults([...e.results].map((r) => r[0].transcript));
      // After a pause some iPhones begin again from nothing instead of adding on: keep what was there.
      const a = words(now), b = words(text);
      if (heardAt && Date.now() - heardAt > 900 && b.length && b.length <= a.length / 2 && a[0] !== b[0]) said = total();
      now = text;
      heardAt = Date.now();
      watch();
      onText(total());
    };
    rec.onerror = (e) => {
      if (!live()) return;
      if (e.error === 'no-speech') renew();
      else if (['aborted', 'network', 'audio-capture'].includes(e.error)) failed(e.error);
      else finish(e.error);
    };
    rec.onend = () => {
      mine.freed = true;
      if (held === mine) held = null;
      mine.onFreed?.();
      if (!live()) return;
      if (!heardAt && Date.now() - opened < 1000 && !stopping) failed('interrupted'); else renew();
    };
    // Not on the first use: the permission question may still be open.
    if (worked) wait = setTimeout(() => failed('interrupted'), 2000);
    try { rec.start(); } catch { setTimeout(() => { if (live()) failed('interrupted'); }); }
  }
  /** Opens at once, unless the previous session was aborted under half a second ago and has not let go yet. */
  function begin() {
    const old = held;
    if (!old) return open();
    let gone = false;
    const go = () => { if (!gone) { gone = true; if (held === old) held = null; open(); } };
    release(old);
    const left = old.at + 500 - Date.now();
    if (old.freed || left <= 0) return go();
    old.onFreed = go;
    setTimeout(go, left);
  }

  begin();
  return {
    /** Ends after a moment for the last words; a second call ends right now. */
    stop() {
      if (stopping || !session) return finish('ok');
      stopping = true;
      clear();
      closing = setTimeout(() => finish('ok'), 1000);
      try { session.rec.stop(); } catch { finish('ok'); }
    },
    cancel() { over = true; clear(); clearTimeout(hush); clearTimeout(limit); release(session); },
    /** Forgets the words so far, because the text was edited by hand, and carries on after the typing. */
    restart() { if (stopping) return finish('ok'); renew(1000); said = ''; },
    renew,
  };
}

function release(s) {
  if (!s || s.at) return;
  s.at = Date.now();
  try { s.rec.abort(); } catch { /* already gone */ }
}
