// One Whisper worker for the window (Stage 26, shared with live voice in
// Stage 38), so the model is loaded once.

import type { WorkerReply, WorkerRequest } from './whisperWorker'

let worker: Worker | null = null
const waiting = new Map<number, (r: WorkerReply) => void>()
let nextId = 1
let onError: ((message: string) => void) | null = null

function get(): Worker {
  if (!worker) {
    const w = new Worker(new URL('./whisperWorker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<WorkerReply>) => {
      const r = e.data
      const id = 'id' in r ? r.id : undefined
      if (id !== undefined) {
        waiting.get(id)?.(r)
        waiting.delete(id)
      } else if (r.type === 'error') onError?.(r.message)
    }
    worker = w
  }
  return worker
}

/** Load the model ahead of time, so the first transcription is quick. */
export function loadModel(model: string, errors?: (message: string) => void): void {
  if (errors) onError = errors
  get().postMessage({ type: 'load', model } satisfies WorkerRequest)
}

/** What was said in 16 kHz mono samples (the samples are handed to the worker). */
export async function transcribe(model: string, audio: Float32Array): Promise<string> {
  const id = nextId++
  const reply = await new Promise<WorkerReply>((resolve) => {
    waiting.set(id, resolve)
    get().postMessage({ type: 'transcribe', id, model, audio } satisfies WorkerRequest, [audio.buffer])
  })
  if (reply.type === 'error') throw new Error(reply.message)
  return reply.type === 'text' ? reply.text : ''
}
