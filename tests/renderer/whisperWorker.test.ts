import { beforeAll, describe, expect, it, vi } from 'vitest'

// Transformers.js's settings object, as the worker sees it.
const env = { backends: { onnx: { wasm: {} as Record<string, unknown> } } } as Record<string, any>
vi.mock('@huggingface/transformers', () => ({ env, pipeline: vi.fn() }))

beforeAll(async () => {
  ;(globalThis as { self?: unknown }).self = globalThis
  await import('../../src/renderer/src/voice/whisperWorker')
})

describe('the speech worker’s settings', () => {
  it('loads models only from the app, never the web', () => {
    expect(env.allowRemoteModels).toBe(false)
    expect(env.allowLocalModels).toBe(true)
    expect(env.localModelPath).toBe('clippy-model://models/')
    expect(env.useBrowserCache).toBe(false)
  })

  it('loads the runtime from the app’s own files, not a CDN or a blob: copy (which the CSP refuses)', () => {
    // With the cache on, Transformers.js imports the runtime from a blob: URL; that failed under npm run dev.
    expect(env.useWasmCache).toBe(false)
    const paths = env.backends.onnx.wasm.wasmPaths as { mjs: string; wasm: string }
    for (const p of [paths.mjs, paths.wasm]) {
      expect(p).not.toMatch(/^(https?:|blob:)/)
      expect(p).toMatch(/ort-wasm-simd-threaded\.asyncify\.(mjs|wasm)/)
    }
    expect(env.backends.onnx.wasm.proxy).toBe(false)
  })
})
