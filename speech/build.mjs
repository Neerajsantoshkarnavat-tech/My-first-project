// How speech/transformers.js was made: transformers.js 4.4.0 with every model except Whisper left out.
// In a folder with @huggingface/transformers@4.4.0, esbuild and this file: node build.mjs
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
await build({stdin:{resolveDir:'.',contents:"export {AutomaticSpeechRecognitionPipeline,WhisperForConditionalGeneration,AutoTokenizer,AutoProcessor,env} from './node_modules/@huggingface/transformers/src/transformers.js';"},bundle:true,format:'esm',minify:true,platform:'browser',outfile:'transformers.js',alias:{'onnxruntime-web/webgpu':'onnxruntime-web/wasm'},logLevel:'info',
 plugins:[{name:'only-whisper',setup(b){
  b.onLoad({filter:/src\/models\/models\.js$/},()=>({contents:"export * from './whisper/modeling_whisper.js';",loader:'js'}));
  b.onLoad({filter:/src\/models\/registry\.js$/},async a=>({contents:(await readFile(a.path,'utf8')).replace(/^ {4}\['(?!whisper')[^']+',\s*'[A-Za-z0-9]+'\],\n/gm,''),loader:'js'}));
  b.onResolve({filter:/^(\.\/onnx-node\.js|sharp|onnxruntime-node|fs|path|url|node:.*|stream|stream\/promises)$/},a=>({path:a.path,namespace:'none'}));
  b.onLoad({filter:/.*/,namespace:'none'},()=>({contents:'export default {}; export const Readable = undefined, pipeline = undefined;',loader:'js'}));
 }}]});
