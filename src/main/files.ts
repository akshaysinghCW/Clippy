// The files side panel's view of the working folder. Every path from the UI
// goes through the same guard as the agent's tools: it's resolved (following
// symlinks) and refused if it lands outside the folder. Kept free of
// Electron so it can be unit-tested; opening, revealing and trashing are done
// by the caller with the paths `resolve()` returns.

import { createHash } from 'node:crypto'
import { cpSync, existsSync, lstatSync, openSync, readFileSync, readSync, closeSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import type { FileEntry, FilePreview } from '@shared/types'
import { isInside, realResolve } from './folderGuard'

const MAX_TEXT_BYTES = 256 * 1024
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const BINARY_SNIFF_BYTES = 8192

const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml'
}

/** Documents macOS Quick Look can draw a thumbnail of. */
const DOCUMENT_TYPES = new Set(['.pdf', '.docx', '.doc', '.pptx', '.ppt', '.xlsx', '.xls', '.key', '.pages', '.numbers', '.rtf'])

/** Shown nowhere: macOS folder metadata. */
const HIDDEN = new Set(['.DS_Store'])

export type Thumbnailer = (absPath: string) => Promise<string | null>

/** Refuse anything that isn't a plain relative path string. */
function checkRel(rel: unknown): string {
  if (typeof rel !== 'string' || rel.includes('\0')) throw new Error('Invalid path.')
  return rel
}

function toRel(root: string, abs: string): string {
  return relative(root, abs).split(sep).join('/')
}

/** "notes.md" → "notes 2.md", "notes 3.md", … until the name is free. */
export function uniqueName(dir: string, name: string): string {
  if (!existsSync(join(dir, name))) return name
  const ext = extname(name)
  const stem = ext && ext !== name ? name.slice(0, -ext.length) : name
  const suffix = ext && ext !== name ? ext : ''
  for (let n = 2; ; n++) {
    const candidate = `${stem} ${n}${suffix}`
    if (!existsSync(join(dir, candidate))) return candidate
  }
}

/** Text files up to this size can be edited in the app (Stage 28). */
export const MAX_EDIT_BYTES = 1024 * 1024

/** A short hash of a file's text, to tell whether it changed. */
export function textHash(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 32)
}

export class FolderFiles {
  readonly root: string

  constructor(folder: string) {
    this.root = realpathSync.native(folder)
  }

  /** The real absolute path for `rel`, or an error if it's outside the folder. */
  resolve(rel: unknown): string {
    const target = realResolve(checkRel(rel) || '.', this.root)
    if (!isInside(this.root, target)) throw new Error('That path is outside the working folder.')
    return target
  }

  /** `resolve()`, but the working folder itself isn't allowed (for trash). */
  resolveItem(rel: unknown): string {
    const target = this.resolve(rel)
    if (target === this.root) throw new Error('The working folder itself can’t be changed here.')
    return target
  }

  list(dirRel: unknown): FileEntry[] {
    const dir = this.resolve(dirRel)
    if (!statSync(dir).isDirectory()) throw new Error('That isn’t a folder.')
    const entries: FileEntry[] = []
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (HIDDEN.has(d.name)) continue
      const abs = join(dir, d.name)
      try {
        const st = lstatSync(abs)
        const kind: FileEntry['kind'] = st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : 'file'
        entries.push({ name: d.name, path: toRel(this.root, abs), kind, size: st.size, mtimeMs: st.mtimeMs })
      } catch {
        // Vanished between readdir and lstat.
      }
    }
    return entries.sort((a, b) =>
      a.kind === 'dir' && b.kind !== 'dir'
        ? -1
        : b.kind === 'dir' && a.kind !== 'dir'
          ? 1
          : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    )
  }

  async preview(rel: unknown, thumbnail?: Thumbnailer): Promise<FilePreview> {
    const abs = this.resolve(rel)
    const st = statSync(abs)
    if (st.isDirectory()) return { kind: 'dir' }
    const ext = extname(abs).toLowerCase()

    const mime = IMAGE_TYPES[ext]
    if (mime) {
      if (st.size > MAX_IMAGE_BYTES) return { kind: 'too-large', size: st.size }
      return { kind: 'image', dataUrl: `data:${mime};base64,${readFileSync(abs).toString('base64')}`, size: st.size }
    }
    if (DOCUMENT_TYPES.has(ext)) {
      return { kind: 'document', thumbnail: thumbnail ? await thumbnail(abs).catch(() => null) : null, size: st.size }
    }

    const fd = openSync(abs, 'r')
    try {
      const buf = Buffer.alloc(Math.min(st.size, MAX_TEXT_BYTES))
      const n = readSync(fd, buf, 0, buf.length, 0)
      const head = buf.subarray(0, Math.min(n, BINARY_SNIFF_BYTES))
      if (head.includes(0)) return { kind: 'binary', size: st.size }
      return { kind: 'text', text: buf.subarray(0, n).toString('utf8'), truncated: st.size > n, size: st.size }
    } finally {
      closeSync(fd)
    }
  }

  /** A text file to edit in the app (Stage 28): its text, and a hash to tell later whether it changed. */
  readText(rel: unknown): { path: string; text: string; hash: string } {
    const abs = this.resolveItem(rel)
    if (relative(this.root, abs).split(sep).includes('.git')) throw new Error('Files inside .git can\u2019t be edited here.')
    const st = statSync(abs)
    if (!st.isFile()) throw new Error('Only files can be edited.')
    if (st.size > MAX_EDIT_BYTES) throw new Error('Files over 1 MB can\u2019t be edited here. Use Open to edit it in another app.')
    const buf = readFileSync(abs)
    if (buf.subarray(0, BINARY_SNIFF_BYTES).includes(0)) throw new Error('That isn\u2019t a text file.')
    const text = buf.toString('utf8')
    return { path: toRel(this.root, abs), text, hash: textHash(text) }
  }

  /**
   * Save an edited text file, unless it changed on disk since it was read
   * (`baseHash`); then nothing is written and its current text comes back.
   * The save replaces the file in one step, keeping its permissions.
   */
  writeText(
    rel: unknown,
    text: unknown,
    baseHash: unknown
  ): { ok: true; before: string; hash: string } | { ok: false; current: string | null; currentHash: string | null } {
    if (typeof text !== 'string' || typeof baseHash !== 'string') throw new Error('Invalid save.')
    if (Buffer.byteLength(text) > MAX_EDIT_BYTES) throw new Error('That\u2019s over 1 MB, the most that can be saved here.')
    const abs = this.resolveItem(rel)
    if (relative(this.root, abs).split(sep).includes('.git')) throw new Error('Files inside .git can\u2019t be edited here.')
    let current: string | null = null
    let mode = 0o644
    try {
      const st = statSync(abs)
      mode = st.mode & 0o777
      current = readFileSync(abs).toString('utf8')
    } catch {
      current = null
    }
    if (current === null || textHash(current) !== baseHash) return { ok: false, current, currentHash: current === null ? null : textHash(current) }
    const tmp = join(dirname(abs), `.${basename(abs)}.clippy-${process.pid}-${Date.now()}`)
    writeFileSync(tmp, text, { mode })
    try {
      renameSync(tmp, abs)
    } catch (err) {
      rmSync(tmp, { force: true })
      throw err
    }
    return { ok: true, before: current, hash: textHash(text) }
  }

  /**
   * Copy files or folders from elsewhere into `destRel`, never overwriting:
   * a name that's taken gets a number added. Returns the new relative paths.
   */
  addFiles(sources: string[], destRel: unknown): string[] {
    const dest = this.resolve(destRel)
    if (!statSync(dest).isDirectory()) throw new Error('Drop files onto a folder.')
    const added: string[] = []
    for (const src of sources) {
      if (typeof src !== 'string' || !src) continue
      const st = lstatSync(src)
      if (!st.isFile() && !st.isDirectory()) throw new Error(`Only files and folders can be added (${basename(src)}).`)
      // Dropping a folder into itself (or below itself) would copy forever.
      const realSrc = realpathSync.native(src)
      if (st.isDirectory() && isInside(realSrc, dest)) throw new Error(`Can’t copy ${basename(src)} into itself.`)
      const target = join(dest, uniqueName(dest, basename(src)))
      cpSync(src, target, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
      added.push(toRel(this.root, target))
    }
    return added
  }
}
