// Git in the working folder (Stage 19), read-only: the branch, the changed
// files, and a file's text in the last commit. Nothing here changes the
// repository. Kept free of Electron so it can be tested against a real
// repository.
//
// Git is run without optional locks (so `status` doesn't write the index), with
// the repository's fsmonitor and hooks switched off, and with a small, fixed
// environment. The agent can't change Git's own files: its file tools refuse
// paths in .git (folderGuard.ts) and the shell sandbox denies writes to
// .git/config and .git/hooks.

import { execFile, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { GitFileDiff, GitFileStatus, GitInfo, GitState } from '@shared/types'

/** At most this many changed files are listed. */
export const MAX_GIT_FILES = 500
/** Files larger than this aren't shown as a diff. */
export const MAX_DIFF_BYTES = 1024 * 1024
const TIMEOUT_MS = 8000

/**
 * Where git is. /usr/bin/git is only a stub until Apple's command line tools
 * are installed (running it opens an installer), so it's used only when
 * they are.
 */
export function findGit(pathEnv: string | undefined, toolsInstalled: () => boolean, exists: (p: string) => boolean = existsSync): string | null {
  const dirs = [...(pathEnv ?? '').split(delimiter), '/opt/homebrew/bin', '/usr/local/bin'].filter((d) => d && isAbsolute(d))
  for (const dir of dirs) {
    if (dir === '/usr/bin') continue
    const p = join(dir, 'git')
    if (exists(p)) return p
  }
  return exists('/usr/bin/git') && toolsInstalled() ? '/usr/bin/git' : null
}

function appleToolsInstalled(): boolean {
  try {
    execFileSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore', timeout: 3000 })
    return true
  } catch {
    return false
  }
}

let gitPath: string | null | undefined

function git(): string | null {
  if (gitPath === undefined) gitPath = findGit(process.env.PATH, appleToolsInstalled)
  return gitPath
}

/** Whether git can be used on this Mac (looked up once; setGitPath(undefined) looks again). */
export function gitAvailable(): boolean {
  return git() !== null
}

/** For tests: use this git (or look again with undefined). */
export function setGitPath(path: string | null | undefined): void {
  gitPath = path
}

const SAFE_ARGS = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.quotePath=false']

function run(bin: string, folder: string, args: string[]): Promise<Buffer> {
  return new Promise((done, fail) => {
    execFile(
      bin,
      [...SAFE_ARGS, ...args],
      {
        cwd: folder,
        encoding: 'buffer',
        timeout: TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
          HOME: process.env.HOME ?? '',
          LANG: 'en_US.UTF-8',
          GIT_TERMINAL_PROMPT: '0',
          GIT_OPTIONAL_LOCKS: '0',
          GIT_CONFIG_NOSYSTEM: '1'
        }
      },
      (err, stdout, stderr) => {
        if (err) {
          const message = Buffer.isBuffer(stderr) ? stderr.toString('utf8').trim() : ''
          fail(new Error(message || err.message))
        } else done(stdout)
      }
    )
  })
}

const text = (b: Buffer): string => b.toString('utf8').trim()

/** Parse `git status --porcelain=v1 -z`. Paths are relative to the repository's top folder. */
export function parsePorcelain(out: string): { path: string; from?: string; status: GitFileStatus['status'] }[] {
  const parts = out.split('\0')
  const files: { path: string; from?: string; status: GitFileStatus['status'] }[] = []
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]!
    if (entry.length < 4) continue
    const x = entry[0]!
    const y = entry[1]!
    const path = entry.slice(3)
    const xy = x + y
    let status: GitFileStatus['status']
    if (xy === '??') status = 'untracked'
    else if (x === 'U' || y === 'U' || xy === 'AA' || xy === 'DD') status = 'conflicted'
    else if (x === 'R' || x === 'C') status = 'renamed'
    else if (x === 'D' || y === 'D') status = 'deleted'
    else if (x === 'A') status = 'added'
    else status = 'modified'
    if (x === 'R' || x === 'C') {
      // The original path follows as its own entry.
      files.push({ path, from: parts[i + 1], status })
      i++
    } else files.push({ path, status })
  }
  return files
}

/** The working folder's Git state. */
export async function gitState(folder: string): Promise<GitState> {
  const bin = git()
  if (!bin) return inRepository(folder) ? { kind: 'no-git' } : { kind: 'none' }
  let top: string
  try {
    top = text(await run(bin, folder, ['rev-parse', '--show-toplevel']))
  } catch (err) {
    const message = (err as Error).message
    if (/not a git repository/i.test(message)) return { kind: 'none' }
    // For example, a repository owned by another user ("dubious ownership").
    return { kind: 'error', message: message.split('\n')[0] ?? message }
  }
  try {
    const root = realpathSync.native(folder)
    const realTop = realpathSync.native(top)
    let branch = ''
    let detached = false
    try {
      branch = text(await run(bin, folder, ['symbolic-ref', '--short', '-q', 'HEAD']))
    } catch {
      branch = ''
    }
    let noCommits = false
    try {
      const head = text(await run(bin, folder, ['rev-parse', '--short', 'HEAD']))
      if (!branch) {
        branch = head
        detached = true
      }
    } catch {
      noCommits = true
    }
    const out = (await run(bin, folder, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'])).toString('utf8')
    const inFolder = (p: string): string => relative(root, join(realTop, p)).split(sep).join('/')
    const all = parsePorcelain(out).map((f) => ({ ...f, path: inFolder(f.path), ...(f.from ? { from: inFolder(f.from) } : {}) }))
    const files = all.slice(0, MAX_GIT_FILES)
    const info: GitInfo = { branch, detached, noCommits, files, truncated: all.length > files.length }
    return { kind: 'repo', info }
  } catch (err) {
    return { kind: 'error', message: (err as Error).message.split('\n')[0] ?? 'Git didn’t answer.' }
  }
}

/** Whether the folder or a folder above it has a .git (for when git itself isn't there to ask). */
function inRepository(folder: string): boolean {
  let dir = resolve(folder)
  for (;;) {
    if (existsSync(join(dir, '.git'))) return true
    const up = dirname(dir)
    if (up === dir) return false
    dir = up
  }
}

function looksBinary(b: Buffer): boolean {
  return b.subarray(0, 8000).includes(0)
}

/** A path inside the working folder, or an error. */
function inside(root: string, rel: string): string {
  if (typeof rel !== 'string' || !rel || isAbsolute(rel)) throw new Error('Invalid path.')
  const abs = resolve(root, rel)
  const r = relative(root, abs)
  if (!r || r.startsWith('..') || isAbsolute(r)) throw new Error('That path is outside the working folder.')
  return abs
}

/** A file's text in the last commit (`from` for a renamed file) and on disk now. */
export async function gitFileDiff(folder: string, path: string, from?: string): Promise<GitFileDiff> {
  const bin = git()
  if (!bin) throw new Error('Git isn’t installed.')
  const root = realpathSync.native(folder)
  const abs = inside(root, path)
  const old = from ? inside(root, from) : abs
  let before: Buffer | null = null
  try {
    // `HEAD:./path` is relative to the folder git runs in.
    before = await run(bin, root, ['show', `HEAD:./${relative(root, old).split(sep).join('/')}`])
  } catch {
    before = null
  }
  let after: Buffer | null = null
  try {
    const st = statSync(abs)
    if (st.isFile()) {
      if (st.size > MAX_DIFF_BYTES) return { before: null, after: null, noDiff: true }
      after = readFileSync(abs)
    }
  } catch {
    after = null
  }
  const tooBig = (b: Buffer | null): boolean => b !== null && (b.length > MAX_DIFF_BYTES || looksBinary(b))
  if (tooBig(before) || tooBig(after)) return { before: null, after: null, noDiff: true }
  return { before: before?.toString('utf8') ?? null, after: after?.toString('utf8') ?? null, noDiff: false }
}
