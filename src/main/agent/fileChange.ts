// What a Write or Edit did to a file, for the Changes list (Stage 19). Kept
// free of Electron so it can be unit-tested.

import { readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'

/**
 * A file change from a Write or Edit result, if the file is in the working
 * folder (plan and memory files aren't listed). Its text after the change is
 * read from disk.
 */
export function fileChangeFrom(
  folder: string,
  tool: string,
  response: unknown
): { path: string; created: boolean; before: string | null; after: string | null } | null {
  if (tool !== 'Write' && tool !== 'Edit') return null
  const r = (response && typeof response === 'object' ? response : {}) as Record<string, unknown>
  const file = r.filePath
  if (typeof file !== 'string' || !isAbsolute(file)) return null
  let root: string
  let real: string
  try {
    root = realpathSync.native(folder)
    real = join(realpathSync.native(dirname(file)), basename(file))
  } catch {
    return null
  }
  const rel = relative(root, real)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null
  const before = typeof r.originalFile === 'string' ? r.originalFile : null
  let after: string | null = null
  try {
    after = readFileSync(real, 'utf8')
  } catch {
    after = null
  }
  return { path: rel.split(sep).join('/'), created: r.type === 'create' || before === null, before, after }
}