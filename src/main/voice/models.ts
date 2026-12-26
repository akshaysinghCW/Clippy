// Speech models for voice (Stage 26): downloaded once from Hugging Face after
// the user agrees, checked against the SHA-256 Hugging Face publishes for each
// large file, kept in the app's data folder, and served to the window through
// the clippy-model:// scheme. Kept free of Electron (fetch is passed in).

import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, normalize, relative } from 'node:path'
import type { ModelStatus, VoiceModel } from '@shared/voice'

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>

const HF = 'https://huggingface.co'
const READY_FILE = '.complete'

interface TreeEntry {
  path: string
  size: number
  lfs?: { oid: string; size: number }
}

export class VoiceModels {
  private progress = new Map<string, number>()
  private errors = new Map<string, string>()
  private aborts = new Map<string, AbortController>()

  constructor(
    private readonly root: string,
    private readonly fetchFn: Fetch,
    private readonly onChange: () => void = () => {}
  ) {}

  /** Where a model's files go: <root>/<repo>. */
  dir(model: VoiceModel): string {
    return join(this.root, ...model.repo.split('/'))
  }

  status(model: VoiceModel): ModelStatus {
    const p = this.progress.get(model.id)
    if (p !== undefined) return { state: 'downloading', progress: p }
    const err = this.errors.get(model.id)
    if (err) return { state: 'error', message: err }
    return existsSync(join(this.dir(model), READY_FILE)) ? { state: 'ready' } : { state: 'missing' }
  }

  /** The file a clippy-model://<repo>/<file> address names, if it's one of a ready model's files. */
  fileFor(models: readonly VoiceModel[], urlPath: string): string | null {
    let path: string
    try {
      path = decodeURIComponent(urlPath).replace(/^\/+/, '')
    } catch {
      return null
    }
    for (const m of models) {
      if (!path.startsWith(`${m.repo}/`)) continue
      const file = path.slice(m.repo.length + 1)
      if (!m.files.includes(file) || this.status(m).state !== 'ready') return null
      const abs = normalize(join(this.dir(m), file))
      const rel = relative(this.dir(m), abs)
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null
      return abs
    }
    return null
  }

  /** Download a model's files (again, if something's missing), checking each large file's SHA-256. */
  async download(model: VoiceModel): Promise<void> {
    if (this.progress.has(model.id)) return
    const abort = new AbortController()
    this.aborts.set(model.id, abort)
    this.errors.delete(model.id)
    this.progress.set(model.id, 0)
    this.onChange()
    const dir = this.dir(model)
    try {
      rmSync(join(dir, READY_FILE), { force: true })
      // What Hugging Face says each file is: its size, and for large files the SHA-256.
      const tree = new Map<string, TreeEntry>()
      for (const sub of ['', 'onnx']) {
        const res = await this.fetchFn(`${HF}/api/models/${model.repo}/tree/main${sub ? `/${sub}` : ''}`, { signal: abort.signal })
        if (!res.ok) throw new Error(`Hugging Face answered ${res.status} for the file list.`)
        for (const e of (await res.json()) as TreeEntry[]) tree.set(e.path, e)
      }
      const files = model.files.map((f) => {
        const entry = tree.get(f)
        if (!entry) throw new Error(`${f} isn’t in ${model.repo}.`)
        return entry
      })
      const total = files.reduce((n, f) => n + (f.lfs?.size ?? f.size), 0)
      let done = 0
      for (const f of files) {
        const size = f.lfs?.size ?? f.size
        const dest = join(dir, ...f.path.split('/'))
        if (existsSync(dest) && statSync(dest).size === size && (!f.lfs || (await sha256(dest)) === f.lfs.oid)) {
          done += size
          continue
        }
        mkdirSync(dirname(dest), { recursive: true })
        const part = `${dest}.part`
        const res = await this.fetchFn(`${HF}/${model.repo}/resolve/main/${f.path}`, { signal: abort.signal })
        if (!res.ok || !res.body) throw new Error(`Downloading ${f.path} failed (${res.status}).`)
        const hash = createHash('sha256')
        const out = createWriteStream(part)
        let got = 0
        const reader = res.body.getReader()
        for (;;) {
          const { done: end, value } = await reader.read()
          if (end) break
          hash.update(value)
          got += value.length
          if (!out.write(value)) await new Promise((r) => out.once('drain', r))
          this.progress.set(model.id, Math.min(0.999, (done + got) / total))
          this.onChange()
        }
        await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
        if (got !== size) throw new Error(`${f.path} is the wrong size (${got} bytes, expected ${size}).`)
        if (f.lfs && hash.digest('hex') !== f.lfs.oid) throw new Error(`${f.path} didn’t match its published checksum.`)
        renameSync(part, dest)
        done += size
      }
      writeFileSync(join(dir, READY_FILE), new Date().toISOString())
    } catch (err) {
      this.errors.set(model.id, abort.signal.aborted ? 'The download was cancelled.' : (err as Error).message)
    } finally {
      this.progress.delete(model.id)
      this.aborts.delete(model.id)
      this.onChange()
    }
  }

  cancel(model: VoiceModel): void {
    this.aborts.get(model.id)?.abort()
  }

  remove(model: VoiceModel): void {
    this.cancel(model)
    rmSync(this.dir(model), { recursive: true, force: true })
    this.errors.delete(model.id)
    this.onChange()
  }
}

function sha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}

/** Content type for a model file. */
export function modelContentType(path: string): string {
  return path.endsWith('.json') ? 'application/json' : 'application/octet-stream'
}
