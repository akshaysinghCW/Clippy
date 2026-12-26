// Keeps the agent inside one working folder.
//
// Every tool call is checked before it runs (from a PreToolUse hook, which
// fires for every call). Paths are resolved against the folder, `~` is
// expanded, and symlinks are followed, so `link-to-home/secret.txt` can't
// escape. Tools that aren't on the Stage 1 list are refused outright.

import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** Tools the agent may use in Stage 1. Anything else is refused. */
export const ALLOWED_TOOLS = [
  'Read',
  'Write',
  'Edit',
  'Glob',
  'Grep',
  'TaskCreate',
  'TaskUpdate',
  'TaskList',
  'TaskGet'
] as const

const TOOLS_WITHOUT_PATHS = new Set(['TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet'])

export type GuardResult = { ok: true } | { ok: false; reason: string }

function expandHome(p: string): string {
  if (p === '~') return homedir()
  if (p.startsWith('~/')) return join(homedir(), p.slice(2))
  return p
}

/**
 * Resolve `p` to a real absolute path, following symlinks. For paths that
 * don't exist yet (a file about to be written), resolve the nearest existing
 * ancestor and append the rest.
 */
export function realResolve(p: string, base: string): string {
  let current = resolve(base, expandHome(p))
  const rest: string[] = []
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) break
    rest.unshift(basename(current))
    current = parent
  }
  const real = existsSync(current) ? realpathSync.native(current) : current
  return rest.length ? join(real, ...rest) : real
}

/** True if `target` (already real) is `root` or inside it. */
export function isInside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
}

/** The fixed part of a glob pattern, before its first wildcard. */
export function globStaticPrefix(pattern: string): string {
  const parts = pattern.split('/')
  const fixed: string[] = []
  for (const part of parts) {
    if (/[*?[\]{}]/.test(part)) break
    fixed.push(part)
  }
  // A leading '' means the pattern was absolute.
  if (fixed.length === 1 && fixed[0] === '') return '/'
  return fixed.join('/')
}

/**
 * Patterns that could reach outside the folder in ways a fixed prefix can't
 * show: a `..` segment anywhere, or a brace alternative that starts at `/` or `~`
 * (for example `{../secret,x}` or `{/etc/*,x}`).
 */
export function isRiskyPattern(pattern: string): boolean {
  if (/(^|[/{,])\.\.([/},]|$)/.test(pattern)) return true
  if (/[{,]\s*[/~]/.test(pattern)) return true
  return false
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined
}

/** Every filesystem location a tool call would touch, as given by the agent. */
export function pathsForTool(tool: string, input: Record<string, unknown>): string[] | null {
  switch (tool) {
    case 'Read':
    case 'Write':
    case 'Edit': {
      const fp = str(input.file_path)
      return fp ? [fp] : []
    }
    case 'Glob': {
      const out: string[] = []
      const base = str(input.path)
      if (base) out.push(base)
      const pattern = str(input.pattern)
      if (pattern) {
        const prefix = globStaticPrefix(expandHome(pattern))
        if (prefix) out.push(base && !isAbsolute(prefix) ? join(base, prefix) : prefix)
      }
      return out
    }
    case 'Grep': {
      const out: string[] = []
      const base = str(input.path)
      if (base) out.push(base)
      const glob = str(input.glob)
      if (glob) {
        const prefix = globStaticPrefix(expandHome(glob))
        if (prefix) out.push(base && !isAbsolute(prefix) ? join(base, prefix) : prefix)
      }
      return out
    }
    default:
      return TOOLS_WITHOUT_PATHS.has(tool) ? [] : null
  }
}

/**
 * Decide whether a tool call stays inside `folder`.
 * `folder` must be an existing directory; it's resolved to its real path here.
 */
export function checkToolCall(folder: string, tool: string, input: unknown): GuardResult {
  if (!(ALLOWED_TOOLS as readonly string[]).includes(tool)) {
    return { ok: false, reason: `The ${tool} tool isn't enabled in this app.` }
  }
  const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const paths = pathsForTool(tool, args)
  if (paths === null) return { ok: false, reason: `The ${tool} tool isn't enabled in this app.` }

  for (const key of ['pattern', 'glob'] as const) {
    const pattern = (tool === 'Glob' || tool === 'Grep') && key in args ? str(args[key]) : undefined
    // Grep's `pattern` is a regex over file contents, not a path.
    if (pattern && !(tool === 'Grep' && key === 'pattern') && isRiskyPattern(pattern)) {
      return {
        ok: false,
        reason: `Refused: the ${key} "${pattern}" could reach outside the working folder. Use a pattern without ".." or absolute alternatives.`
      }
    }
  }

  const root = realpathSync.native(folder)
  for (const p of paths) {
    const target = realResolve(p, root)
    if (!isInside(root, target)) {
      return {
        ok: false,
        reason:
          `Refused: "${p}" is outside the working folder (${root}). ` +
          'Only files inside the working folder can be used. Use a path inside it, or ask the user to choose a different folder.'
      }
    }
    // Git's own files can hold commands that Git runs (hooks, config), and the
    // app runs Git in this folder (Stage 19), so the agent's file tools can't change them.
    if ((tool === 'Write' || tool === 'Edit') && relative(root, target).split(sep).includes('.git')) {
      return { ok: false, reason: `Refused: "${p}" is inside a .git folder, which the agent can't change. Use git commands instead.` }
    }
  }
  return { ok: true }
}
