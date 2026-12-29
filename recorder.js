// The second way to record: keep the sound, then turn it into text on the phone once stop is tapped.
// It avoids the iPhone's own speech service, which often stops giving words after the first recording.
import { windows } from './sound.js';

export const canRecord = !!(navigator.mediaDevices?.getUserMedia && self.MediaRecorder && self.Worker);
const SIZE = 80e6; // bytes of the model, for the progress shown

const RATE = 16000;
const LANGUAGES = new Set('en de fr es it nl pl tr hi mr pt ru uk ar cs da el fi he hu id ja ko no ro sk sv th ur vi zh bn gu pa ta te'.split(' '));

/* ---------- Text from sound ---------- */
let worker, last = 0, watching = () => {};
const jobs = new Map();
function send(sound, lang) {
  if (!worker) {
    worker = new Worker(new URL('./speech/worker.js', import.meta.url), { type: 'module' });
    const drop = (why) => { worker?.terminate(); worker = null; jobs.forEach((j) => j.reject(new Error(why))); jobs.clear(); };
    worker.onmessage = ({ data }) => {
      if (data.loaded) return watching(Math.min(0.99, data.loaded / SIZE));
      const job = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.error) job?.reject(new Error(data.error)); else job?.resolve(data.text);
    };
    worker.onerror = (e) => drop(e.message || 'the reader stopped');
  }
  const id = ++last, code = (lang || navigator.language || 'en').slice(0, 2).toLowerCase();
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject });
    worker.postMessage({ id, sound, language: LANGUAGES.has(code) ? code : 'en' }, sound ? [sound.buffer] : []);
  });
}
/** Downloads and opens the reader. onProgress gets 0 to 1. */
export function prepare(onProgress = () => {}) {
  watching = onProgress;
  navigator.storage?.persist?.().catch(() => {});
  return send(null);
}

async function read(blob, lang) {
  const data = await blob.arrayBuffer();
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(data);
  const sound = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) audio.getChannelData(c).forEach((v, i) => { sound[i] += v / audio.numberOfChannels; });
  const out = [];
  for (const part of windows(sound, RATE)) out.push((await send(part, lang)).trim());
  // Whisper writes things like [Music] or (coughs) for noise.
  return out.join(' ').replace(/[[(][^\])]*[\])]/g, '').replace(/\s+/g, ' ').trim();
}

/* ---------- Sound from the microphone ---------- */
let stream = null, wanted = 0, latest = null;
const live = () => stream?.getAudioTracks().some((t) => t.readyState === 'live' && !t.muted);
async function microphone() {
  if (live()) { stream.getAudioTracks().forEach((t) => { t.enabled = true; }); return stream; }
  letGoMic();
  const turn = ++wanted;
  const opening = navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  const got = await opening;
  if (turn !== wanted) { got.getTracks().forEach((t) => t.stop()); throw new DOMException('closed', 'AbortError'); }
  return (stream = got);
}
/** Turns the microphone off. It stays open, but deaf, between recordings in one form, so the phone need not ask again. */
export function letGoMic() {
  wanted++;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

/**
 * Records until stop(). onStart runs when the microphone is on; onPart(promise) gets the text to come, once for
 * stop() and once for each cut(); onFail gets a reason.
 */
export function recordSound({ lang, limit, onStart, onPart, onFail, onLimit }) {
  let over = false, rec = null, chunks = [], timer;
  function begin(from) {
    const mine = [];
    chunks = mine;
    rec = new MediaRecorder(from);
    rec.ondataavailable = (e) => { if (e.data.size) mine.push(e.data); };
    rec.onerror = () => { if (!over) { over = true; onFail('interrupted'); } };
    rec.start(1000);
  }
  /** Ends the running piece and hands over its text. */
  function piece() {
    const r = rec, mine = chunks;
    if (!r) return;
    rec = null;
    onPart(new Promise((resolve, reject) => {
      const done = () => read(new Blob(mine, { type: r.mimeType }), lang).then(resolve, reject);
      if (r.state === 'inactive') return done();
      r.onstop = done;
      r.stop();
    }));
  }
  const api = {
    sound: true,
    stop() {
      if (over) return;
      over = true;
      clearTimeout(timer);
      piece();
      const s = stream;
      setTimeout(() => { if (s === stream && latest === api) s?.getAudioTracks().forEach((t) => { t.enabled = false; }); }, 300);
    },
    cut() { if (!over && rec) { piece(); begin(stream); } },
    cancel() { over = true; clearTimeout(timer); if (rec?.state === 'recording') { rec.onstop = null; rec.stop(); } rec = null; },
    restart() {},
    renew() {},
  };
  latest = api;
  microphone().then((from) => {
    if (over) { if (latest === api) from.getAudioTracks().forEach((t) => { t.enabled = false; }); return; }
    begin(from);
    from.getAudioTracks()[0].onended = () => { if (!over) { over = true; clearTimeout(timer); piece(); onFail('interrupted'); } };
    timer = setTimeout(() => { api.stop(); onLimit(); }, limit);
    onStart();
  }).catch((err) => { if (!over) { over = true; onFail(err.name === 'NotAllowedError' ? 'not-allowed' : err.name); } });
  return api;
}
