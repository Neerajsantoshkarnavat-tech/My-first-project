const Rec = self.SpeechRecognition || self.webkitSpeechRecognition;
export const canListen = !!Rec;
export const LIMIT = 30 * 60e3; // a forgotten recording ends by itself after half an hour

const QUIET = 10e3; // where sessions may be reopened freely, one this long without words is replaced
const PARK = 10 * 60e3; // a paused session gives the microphone back after this long
let held = null; // the session that may still have the microphone
let parked = null; // a session kept open between recordings
let worked = false; // words have come through since the app opened, so permission is given
let log = [];
const note = (what) => { log = [...log, what].slice(-10); };
/** What the phone's speech service last did, for error messages. */
export const trace = () => log.join(' ');

const split = (s) => s.split(/\s+/).filter(Boolean);
const words = (s) => split(s.toLowerCase().replace(/[.,;:!?]/g, ' '));
const join = (parts) => parts.filter(Boolean).join(' ');
const begins = (long, short) => short.every((w, i) => long[i] === w);

/** Joins one session's results. Some phones repeat earlier words in each new result; those count once. */
export function joinResults(list) {
  const out = [];
  for (const raw of list) {
    const text = raw.trim(), last = out.at(-1);
    if (!text) continue;
    if (last && begins(words(text), words(last))) out[out.length - 1] = text;
    else out.push(text);
  }
  return join(out);
}

/** From here on, only words said after this moment count. */
function mark(s) {
  let n = 0;
  while (s.results[n]?.isFinal) n++;
  s.skip = n;
  s.past = split(joinResults(s.results.map((r) => r.text)));
  s.tail = split(joinResults(s.results.slice(n).map((r) => r.text))); // still being worked out by the phone
  s.markedAt = s.heardAt;
}
/** The words said since mark(). `gap` is the silence before the newest result. */
function since(s, gap) {
  const list = s.results.slice(s.skip).map((r) => r.text);
  if (list.length && s.tail.length) { // the phone may still correct the sentence that was under way
    const now = split(list[0]), a = words(now.join(' ')), b = words(s.tail.join(' '));
    const alike = b.filter((w) => a.includes(w)).length >= b.length / 2;
    if (alike || s.results[s.skip].isFinal || gap < 900) list[0] = now.slice(s.tail.length).join(' ');
    else s.tail = [];
  } else if (list.length && s.past.length > 2 && begins(words(list.at(-1)), words(s.past.join(' ')))) {
    return split(list.at(-1)).slice(s.past.length).join(' ');
  }
  return joinResults(list).replace(/^[\s.,;:]+/, '');
}

/**
 * Records until stop() is called. Call directly from a tap.
 *
 * With `keep` (iPhones) one session stays open across recordings: stop() only stops taking words, and the
 * next record() goes on with it, because iPhones often give a second session no words at all. Call letGo()
 * when the form closes to give the microphone back. Elsewhere sessions end early by themselves, so new
 * ones are opened as needed and their words joined.
 * onText gets everything said so far; onQuiet runs once if no words come at first; onEnd gets
 * 'ok', 'no-speech', 'limit' or the browser's error.
 */
export function record({ lang, keep, onText, onQuiet, onEnd }) {
  let said = '', now = ''; // words put away, and those of the current session
  let session = null, over = false, stopping = false, failures = 0, any = false;
  let quiet, wait, next, closing;
  const total = () => join([said, now]);
  const hush = setTimeout(() => { if (!any) onQuiet?.(); }, 7000);
  const limit = setTimeout(() => finish('limit'), LIMIT);
  const clear = () => [quiet, wait, next, closing].forEach(clearTimeout);
  const alive = (s) => s && !s.freed && !s.at;

  function finish(reason) {
    if (over) return;
    over = true;
    clear();
    clearTimeout(hush);
    clearTimeout(limit);
    if (keep && any && alive(session) && ['ok', 'limit'].includes(reason)) park(session); else release(session);
    onEnd(reason === 'ok' && !any ? 'no-speech' : reason);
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
  const watch = () => { clearTimeout(quiet); if (!keep) quiet = setTimeout(renew, QUIET); };

  /** What this recording does with its session's events. */
  const owner = {
    started() { clearTimeout(wait); watch(); },
    result(gap) {
      any = worked = true;
      failures = 0;
      clearTimeout(wait);
      const text = since(session, gap), a = words(now), b = words(text);
      watch();
      if (!b.length) return;
      // After a pause some iPhones begin again from nothing instead of adding on: keep what was there.
      if (gap > 900 && b.length <= a.length / 2 && a[0] !== b[0]) said = total();
      now = text;
      onText(total());
    },
    error(e) {
      if (e === 'no-speech') renew();
      else if (['aborted', 'network', 'audio-capture'].includes(e)) failed(e);
      else finish(e);
    },
    ended(quickly) { if (quickly && !stopping) failed('interrupted'); else renew(); },
  };

  function open() {
    if (over || session) return;
    // Not on the first use: the permission question may still be open.
    if (worked) wait = setTimeout(() => failed('interrupted'), keep ? 4000 : 2000);
    session = held = start(lang, owner);
  }
  /** Opens at once, unless the previous session was aborted under half a second ago and has not let go yet. */
  function begin() {
    if (parked && !(keep && parked.lang === lang && alive(parked))) letGo();
    if (parked) { // go on with the session that was kept open
      session = parked;
      clearTimeout(session.timer);
      parked = null;
      mark(session);
      session.owner = owner;
      any = false;
      note('resume');
      return;
    }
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
      closing = setTimeout(() => finish('ok'), keep ? 700 : 1000);
      if (!keep || !any) try { session.rec.stop(); } catch { finish('ok'); }
    },
    cancel() { over = true; clear(); clearTimeout(hush); clearTimeout(limit); release(session); },
    /** Forgets the words so far, as they were taken over or edited by hand, and goes on listening. */
    restart() { said = now = ''; if (session) mark(session); },
    renew,
  };
}

function start(lang, owner) {
  const rec = new Rec(), opened = Date.now();
  const s = { rec, lang, owner, results: [], skip: 0, past: [], tail: [], heardAt: 0, freed: false, onFreed: null, at: 0 };
  note('open');
  rec.lang = lang || navigator.language || 'en-GB';
  rec.interimResults = true;
  rec.continuous = true;
  rec.onstart = () => { note('start'); if (!s.at) s.owner?.started(); };
  rec.onaudiostart = () => { note('audio'); if (!s.at) s.owner?.started(); };
  rec.onresult = (e) => {
    if (s.at) return;
    if (!s.heardAt) note('words');
    s.results = [...e.results].map((r) => ({ text: r[0].transcript, isFinal: r.isFinal }));
    const gap = s.heardAt ? Date.now() - s.heardAt : 0;
    s.heardAt = Date.now();
    s.owner?.result(gap);
  };
  rec.onerror = (e) => {
    note(e.error);
    if (s.at) return;
    if (s.owner) s.owner.error(e.error); else release(s);
  };
  rec.onend = () => {
    note('end');
    s.freed = true;
    if (held === s) held = null;
    if (parked === s) { clearTimeout(s.timer); parked = null; }
    s.onFreed?.();
    if (!s.at) s.owner?.ended(!s.heardAt && Date.now() - opened < 1000);
  };
  try { rec.start(); } catch (err) { note(err.name); setTimeout(() => { if (!s.at) s.owner?.error('aborted'); }); }
  return s;
}

function park(s) {
  s.owner = null;
  parked = s;
  s.timer = setTimeout(letGo, PARK);
  note('pause');
}
/** Gives the microphone back after recordings made with `keep`. */
export function letGo() {
  const s = parked;
  parked = null;
  release(s);
}
function release(s) {
  if (!s || s.at) return;
  s.at = Date.now();
  s.owner = null;
  clearTimeout(s.timer);
  if (parked === s) parked = null;
  if (s.freed) return;
  try { s.rec.abort(); } catch { /* already gone */ }
}
