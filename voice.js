const Rec = self.SpeechRecognition || self.webkitSpeechRecognition;
export const canListen = !!Rec;

/** Starts listening. Call directly from a tap. Returns {stop, cancel}. */
export function listen({ lang, onText, onEnd }) {
  const rec = new Rec();
  let heard = false, over = false, timer;
  const end = (reason) => { if (!over) { over = true; clearTimeout(timer); onEnd(reason); } };
  rec.lang = lang || navigator.language || 'en-GB';
  rec.interimResults = true;
  rec.onresult = (e) => {
    if (over) return;
    heard = true;
    clearTimeout(timer);
    onText([...e.results].map((r) => r[0].transcript.trim()).join(' ').trim());
  };
  rec.onerror = (e) => end(e.error);
  rec.onend = () => end(heard ? 'ok' : 'no-speech');
  // Some iPhone versions turn the mic on in home-screen apps but never return words.
  timer = setTimeout(() => { end('no-speech'); rec.abort(); }, 7000);
  try { rec.start(); } catch { setTimeout(() => end('failed')); }
  return {
    stop() { rec.stop(); setTimeout(() => end(heard ? 'ok' : 'no-speech'), 1500); },
    cancel() { over = true; clearTimeout(timer); rec.abort(); },
  };
}
