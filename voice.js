const Rec = self.SpeechRecognition || self.webkitSpeechRecognition;
export const canListen = !!Rec;

let held = null; // the recognizer that may still have the microphone: {rec, freed, onFreed, at: when it was aborted}
let worked = false; // words have come through since the app opened, so permission is given

/**
 * Starts listening. Call directly from a tap. Returns {stop, cancel}.
 * iPhones often never report that a session ended, and a session left open silently blocks the next one.
 * So this decides for itself when speech is over, always aborts the old session, and starts a new one each time.
 */
export function listen({ lang, onText, onEnd }) {
  let heard = false, over = false, retried = false, session = null, quiet, wait;
  const finish = (reason) => {
    if (over) return;
    over = true;
    clearTimeout(quiet);
    clearTimeout(wait);
    release(session);
    onEnd(reason);
  };
  const endIn = (ms) => { clearTimeout(quiet); quiet = setTimeout(() => finish(heard ? 'ok' : 'no-speech'), ms); };
  const again = () => { // one fresh try when a session dies or stays silent straight away
    if (over || retried || heard) return false;
    retried = true;
    clearTimeout(wait);
    release(session);
    begin();
    return true;
  };

  function open() {
    if (over) return;
    const rec = new Rec(), mine = { rec, freed: false, onFreed: null };
    session = held = mine;
    const live = () => !over && session === mine;
    rec.lang = lang || navigator.language || 'en-GB';
    rec.interimResults = true;
    rec.onstart = rec.onaudiostart = () => { if (live()) clearTimeout(wait); };
    rec.onresult = (e) => {
      if (!live()) return;
      heard = worked = true;
      clearTimeout(wait);
      const results = [...e.results];
      endIn(results.at(-1)?.isFinal ? 1500 : 3000);
      onText(results.map((r) => r[0].transcript.trim()).join(' ').trim());
    };
    rec.onerror = (e) => { if (live() && !(e.error === 'aborted' && again())) finish(e.error); };
    rec.onend = () => {
      mine.freed = true;
      if (held === mine) held = null;
      mine.onFreed?.();
      if (live()) finish(heard ? 'ok' : 'no-speech');
    };
    // Some iPhone versions turn the mic on in home-screen apps but never return words.
    endIn(7000);
    // Not on the first use: the permission question may still be open.
    if (worked && !retried) wait = setTimeout(again, 1500);
    try { rec.start(); } catch { setTimeout(() => { if (live() && !again()) finish('failed'); }); }
  }
  /** Starts at once, unless the previous session was aborted under half a second ago and has not let go yet. */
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
    stop() { try { session?.rec.stop(); } catch { /* already stopped */ } endIn(1000); },
    cancel() { over = true; clearTimeout(quiet); clearTimeout(wait); release(session); },
  };
}

function release(s) {
  if (!s || s.at) return;
  s.at = Date.now();
  try { s.rec.abort(); } catch { /* already gone */ }
}
