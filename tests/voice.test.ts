import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { cleanTranscript, parseVoiceSettings, speakableText, voiceModel, type VoiceModel } from '../src/shared/voice'
import { VoiceModels } from '../src/main/voice/models'

const base = mkdtempSync(join(tmpdir(), 'clippy-voice-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('reading answers aloud', () => {
  it('summarises code, tables and charts, and drops Markdown marks', () => {
    const md = [
      '# Results',
      'Here is **bold** and `code` and a [link](https://example.com).',
      '',
      '```python',
      'print(1)',
      'print(2)',
      '```',
      '',
      '| a | b |',
      '|---|---|',
      '| 1 | 2 |',
      '| 3 | 4 |',
      '',
      '```chart',
      '{"type":"bar"}',
      '```',
      '- one',
      '- two',
      'See https://nodejs.org/en for more.'
    ].join('\n')
    const out = speakableText(md)
    expect(out).toContain('Results')
    expect(out).toContain('Here is bold and code and a link.')
    expect(out).toContain('a python code block here, 2 lines long')
    expect(out).toContain('a table here with 2 rows')
    expect(out).toContain('a chart here')
    expect(out).toContain('one\ntwo')
    expect(out).toContain('See a link for more.')
    expect(out).not.toMatch(/[#*`|]/)
  })

  it('cleans transcripts', () => {
    expect(cleanTranscript(' Summarize the files. ')).toBe('Summarize the files.')
    expect(cleanTranscript(' [BLANK_AUDIO]')).toBe('')
    expect(cleanTranscript(' ...')).toBe('')
  })

  it('reads settings, keeping valid values', () => {
    expect(parseVoiceSettings({ model: 'huge', rate: 9, holdKey: 'KeyQ', readAloud: true })).toMatchObject({ model: 'base.en', rate: 2, holdKey: 'AltRight', readAloud: true })
  })
})

describe('speech model downloads', () => {
  const files: Record<string, Buffer> = { 'config.json': Buffer.from('{}'), 'onnx/model.onnx': Buffer.from('weights'.repeat(1000)) }
  const model: VoiceModel = { ...voiceModel('base.en'), repo: 'test/whisper', files: Object.keys(files) }
  const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')

  function fakeFetch(opts: { badSha?: boolean; truncate?: boolean } = {}) {
    const urls: string[] = []
    const fn = async (url: string): Promise<Response> => {
      urls.push(url)
      if (url.endsWith('/tree/main')) return Response.json([{ path: 'config.json', size: 2 }])
      if (url.endsWith('/tree/main/onnx')) {
        const b = files['onnx/model.onnx']!
        return Response.json([{ path: 'onnx/model.onnx', size: b.length, lfs: { oid: opts.badSha ? 'x'.repeat(64) : sha(b), size: b.length } }])
      }
      const name = url.split('/resolve/main/')[1]!
      const body = files[name]!
      return new Response(opts.truncate && name.endsWith('.onnx') ? body.subarray(0, 10) : body)
    }
    return { fn, urls }
  }

  it('downloads, checks checksums, and serves only the model’s own files', async () => {
    const root = join(base, 'ok')
    const { fn, urls } = fakeFetch()
    const store = new VoiceModels(root, fn)
    expect(store.status(model)).toEqual({ state: 'missing' })
    await store.download(model)
    expect(store.status(model)).toEqual({ state: 'ready' })
    expect(urls.every((u) => u.startsWith('https://huggingface.co/'))).toBe(true)
    const f = store.fileFor([model], '/test/whisper/onnx/model.onnx')
    expect(f && readFileSync(f).equals(files['onnx/model.onnx']!)).toBe(true)
    expect(store.fileFor([model], '/test/whisper/../../../etc/passwd')).toBeNull()
    expect(store.fileFor([model], '/test/whisper/.complete')).toBeNull()
    expect(store.fileFor([model], '/other/repo/config.json')).toBeNull()
    store.remove(model)
    expect(store.status(model)).toEqual({ state: 'missing' })
    expect(store.fileFor([model], '/test/whisper/config.json')).toBeNull()
  })

  it('refuses files that don’t match their checksum or size', async () => {
    for (const opts of [{ badSha: true }, { truncate: true }]) {
      const root = join(base, JSON.stringify(opts).replace(/\W/g, ''))
      const store = new VoiceModels(root, fakeFetch(opts).fn)
      await store.download(model)
      const s = store.status(model)
      expect(s.state).toBe('error')
      expect(existsSync(join(root, 'test', 'whisper', 'onnx', 'model.onnx'))).toBe(false)
    }
  })
})
