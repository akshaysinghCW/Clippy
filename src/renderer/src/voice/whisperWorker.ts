// Transcribes speech on this Mac (Stage 26): Whisper through Transformers.js,
// on the GPU (WebGPU) when there is one, otherwise WebAssembly. Model files
// come only from the app (clippy-model://), never from the web, and the
// WebAssembly runtime is bundled with the app.

import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'
import ortMjs from '../../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url'
import ortWasm from '../../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url'
import { MODEL_SCHEME, voiceModel } from '@shared/voice'

env.allowRemoteModels = false
env.allowLocalModels = true
env.localModelPath = `${MODEL_SCHEME}://models/`
env.useBrowserCache = false
// Load the runtime straight from the app's files. With this on (the default
// where the Cache API exists, as on the dev server's http origin but not
// under file://), Transformers.js copies the runtime into a blob: URL and
// imports that, which the content security policy rightly refuses.
env.useWasmCache = false
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = { mjs: ortMjs, wasm: ortWasm }
  env.backends.onnx.wasm.numThreads = 1
  env.backends.onnx.wasm.proxy = false
}

export type WorkerRequest = { type: 'load'; model: string } | { type: 'transcribe'; id: number; model: string; audio: Float32Array }
export type WorkerReply =
  | { type: 'loaded'; model: string; device: string; ms: number }
  | { type: 'text'; id: number; text: string; ms: number }
  | { type: 'error'; id?: number; message: string }

let loaded: { model: string; asr: AutomaticSpeechRecognitionPipeline; device: string } | null = null

async function load(id: string): Promise<{ asr: AutomaticSpeechRecognitionPipeline; device: string }> {
  if (loaded?.model === id) return loaded
  const m = voiceModel(id)
  const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator && (await (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter().catch(() => null))
  const device = gpu ? 'webgpu' : 'wasm'
  const asr = (await pipeline('automatic-speech-recognition', m.repo, {
    device,
    dtype: m.dtype as never
  })) as AutomaticSpeechRecognitionPipeline
  loaded = { model: id, asr, device }
  return loaded
}

const post = (r: WorkerReply): void => (self as unknown as Worker).postMessage(r)

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data
  try {
    if (req.type === 'load') {
      const t = performance.now()
      const { device } = await load(req.model)
      post({ type: 'loaded', model: req.model, device, ms: Math.round(performance.now() - t) })
      return
    }
    const t = performance.now()
    const { asr } = await load(req.model)
    const m = voiceModel(req.model)
    const out = (await asr(req.audio, { chunk_length_s: 30, stride_length_s: 5, ...(m.multilingual ? { task: 'transcribe' } : {}) })) as { text: string } | { text: string }[]
    const text = Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text
    post({ type: 'text', id: req.id, text, ms: Math.round(performance.now() - t) })
  } catch (err) {
    post({ type: 'error', ...(req.type === 'transcribe' ? { id: req.id } : {}), message: (err as Error).message })
  }
}
