// Turns recorded sound into text on the phone, with OpenAI's Whisper "base" model. Nothing is sent anywhere.
import { AutomaticSpeechRecognitionPipeline, WhisperForConditionalGeneration, AutoTokenizer, AutoProcessor, env } from './transformers.js';

const here = new URL('./', import.meta.url).href;
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = new URL('./model/', import.meta.url).pathname; // a path: with a full address the library thinks files are missing
env.useBrowserCache = false; // sw.js keeps the files
env.backends.onnx.wasm.wasmPaths = here;
env.backends.onnx.wasm.numThreads = 1;

let loaded = 0;
env.fetch = async (url, options) => {
  const res = await fetch(url, options);
  if (!res.ok || !res.body) return res;
  const from = res.body.getReader();
  const body = new ReadableStream({
    async pull(to) {
      const { done, value } = await from.read();
      if (done) return to.close();
      loaded += value.length;
      postMessage({ loaded });
      to.enqueue(value);
    },
    cancel: (why) => from.cancel(why),
  });
  return new Response(body, { status: res.status, headers: res.headers });
};

let ready;
function load() {
  // Loaded one by one: the ready-made pipeline(), or its progress_callback, would fetch the large files twice.
  ready ||= Promise.all([
    WhisperForConditionalGeneration.from_pretrained('whisper-base', { dtype: 'int8', device: 'wasm' }),
    AutoTokenizer.from_pretrained('whisper-base'),
    AutoProcessor.from_pretrained('whisper-base'),
  ]).then(([model, tokenizer, processor]) => new AutomaticSpeechRecognitionPipeline({ task: 'automatic-speech-recognition', model, tokenizer, processor }))
    .catch((err) => { ready = null; loaded = 0; throw err; });
  return ready;
}

let queue = Promise.resolve();
onmessage = ({ data: { id, sound, language } }) => {
  queue = queue.then(async () => {
    try {
      const run = await load();
      if (!sound) return postMessage({ id, text: '' });
      const out = await run(sound, { language, task: 'transcribe', max_new_tokens: 220 });
      postMessage({ id, text: out.text });
    } catch (err) { postMessage({ id, error: String(err?.message || err) }); }
  });
};
