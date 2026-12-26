// What can stop the app starting properly (Stage 31), checked before the
// window opens, so it can say what's wrong instead of failing silently.
// Kept free of Electron so it can be tested.

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isPublicKey } from './backend/config'

import type { StartupProblem } from '@shared/startup'
export type { StartupProblem }

/** Whether the app's data folder can be written. */
export function dataFolderProblem(dir: string): StartupProblem | null {
  const probe = join(dir, `.write-check-${randomUUID()}`)
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(probe, 'ok')
    if (readFileSync(probe, 'utf8') !== 'ok') throw new Error('What was written couldn’t be read back.')
    return null
  } catch (err) {
    return { kind: 'data-folder', path: dir, message: (err as Error).message }
  } finally {
    rmSync(probe, { force: true })
  }
}

/**
 * The build's Supabase settings, when they're set but can't be used: a secret
 * key (never allowed in the app), or an address or key that isn't valid.
 * Not set at all is fine: accounts are just unavailable.
 */
export function supabaseProblem(url: unknown, key: unknown): StartupProblem | null {
  const u = typeof url === 'string' ? url.trim() : ''
  const k = typeof key === 'string' ? key.trim() : ''
  if (!u && !k) return null
  if (k && (k.startsWith('sb_secret_') || (k.split('.').length === 3 && !isPublicKey(k)))) return { kind: 'supabase-secret' }
  if (!u || !k) return { kind: 'supabase-invalid', message: `${!u ? 'MAIN_VITE_SUPABASE_URL' : 'MAIN_VITE_SUPABASE_ANON_KEY'} is missing.` }
  try {
    if (new URL(u).protocol !== 'https:') return { kind: 'supabase-invalid', message: 'The Supabase address must start with https://.' }
  } catch {
    return { kind: 'supabase-invalid', message: 'The Supabase address isn’t a web address.' }
  }
  if (!isPublicKey(k)) return { kind: 'supabase-invalid', message: 'The Supabase key isn’t a publishable (public) key.' }
  return null
}
