// Team guardrails (Stage 14): rules an owner or admin sets for everyone in the
// team, enforced on each member's Mac by the same checks as safe mode. They
// add restrictions; they never loosen the folder guard, the sandbox or
// approvals. Kept free of Electron and the DOM so it can be unit-tested and
// shared by the UI.
//
// These are guidance with teeth, not a security boundary on their own: a
// determined agent could reach a blocked host from a script instead of curl,
// for instance. The sandbox (network off unless allowed) is the hard limit.

/**
 * Tools a team can block or make always ask. (Task-list tools are never
 * affected.) "Connectors" covers every connector (MCP) tool. "Email" covers
 * the built-in email and calendar tools (Stage 32), and "Email changes" the
 * ones that draft, send or change the calendar (turning those off leaves
 * reading).
 */
export const GUARDABLE_TOOLS = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash', 'Skill', 'Connectors', 'Web', 'Computer', 'Email', 'Email changes'] as const
export type GuardableTool = (typeof GUARDABLE_TOOLS)[number]

export interface Guardrails {
  /** These tools can't be used at all. */
  blockedTools: GuardableTool[]
  /** Shell commands containing any of these words are refused (for example "curl", "git push"). */
  blockedCommands: string[]
  /** File patterns that can't be read or changed, relative to the working folder ("*.env", "secrets/**"). */
  blockedPaths: string[]
  /** Network hosts shell commands and web tools can't reach, even if the user allows network access ("example.com", "*.internal"). */
  blockedHosts: string[]
  /** Stage 24: the only sites web tools may use (empty: any site that isn't blocked). */
  webAllowedSites: string[]
  /** These tools always wait for approval, even when approvals are off or "always allow" was chosen. */
  alwaysAsk: GuardableTool[]
}

export const NO_GUARDRAILS: Guardrails = { blockedTools: [], blockedCommands: [], blockedPaths: [], blockedHosts: [], webAllowedSites: [], alwaysAsk: [] }

const MAX_ITEMS = 100
const MAX_ITEM_CHARS = 200

function strings(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const x of v) {
    if (typeof x !== 'string') continue
    const t = x.trim()
    if (t && t.length <= MAX_ITEM_CHARS && !out.includes(t)) out.push(t)
    if (out.length >= MAX_ITEMS) break
  }
  return out
}

function tools(v: unknown): GuardableTool[] {
  return strings(v).filter((t): t is GuardableTool => (GUARDABLE_TOOLS as readonly string[]).includes(t))
}

/** Read guardrails from team settings, keeping only what's valid. */
export function parseGuardrails(raw: unknown): Guardrails {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  return {
    blockedTools: tools(r.blockedTools),
    blockedCommands: strings(r.blockedCommands).map((c) => c.toLowerCase()),
    blockedPaths: strings(r.blockedPaths),
    blockedHosts: strings(r.blockedHosts)
      .map((h) => h.toLowerCase())
      .filter((h) => /^(\*\.)?[a-z0-9.-]+$/.test(h)),
    webAllowedSites: strings(r.webAllowedSites)
      .map((h) => h.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
      .filter((h) => /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)),
    alwaysAsk: tools(r.alwaysAsk)
  }
}

export function isEmpty(g: Guardrails): boolean {
  return Object.values(g).every((list) => list.length === 0)
}

/** The first blocked word in a shell command, matched as whole words, ignoring case. */
export function blockedCommandWord(command: string, blocked: readonly string[]): string | null {
  const cmd = command.toLowerCase()
  for (const word of blocked) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
    if (new RegExp(`(^|[^a-z0-9_.-])${escaped}($|[^a-z0-9_.-])`).test(cmd)) return word
  }
  return null
}

/** The team's site rules for web tools: blocked hosts apply to them too. */
export function webRules(g: Guardrails): { allowedSites: string[]; blockedSites: string[] } {
  return { allowedSites: g.webAllowedSites, blockedSites: g.blockedHosts }
}

/** A glob ("*.env", "secrets/**", "docs/*.md") as a regular expression for a relative path. */
export function globToRegExp(glob: string): RegExp {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*'
      i++
      if (glob[i + 1] === '/') i++
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`, 'i')
}

/**
 * The first pattern matching `relPath` (a path relative to the working folder,
 * with "/" separators). A pattern without "/" matches a file or folder name
 * anywhere ("*.env" blocks "config/.env" too); one with "/" matches from the
 * working folder; "dir/" blocks everything inside dir.
 */
export function blockedPathPattern(relPath: string, patterns: readonly string[]): string | null {
  const path = relPath.replace(/^\.\/+/, '').replace(/\/+$/, '')
  const parts = path.split('/')
  for (const pattern of patterns) {
    const p = pattern.replace(/^\.\/+/, '')
    if (p.endsWith('/')) {
      const dir = p.slice(0, -1)
      const re = globToRegExp(dir)
      if (dir.includes('/') ? parts.some((_, i) => re.test(parts.slice(0, i + 1).join('/'))) : parts.slice(0, -1).some((part) => re.test(part)) || re.test(path)) return pattern
      continue
    }
    const re = globToRegExp(p)
    if (p.includes('/') ? re.test(path) : parts.some((part) => re.test(part))) return pattern
  }
  return null
}

/** The blocked host entry matching `host`, if any ("*.example.com" also matches example.com). */
export function blockedHost(host: string, blocked: readonly string[]): string | null {
  const h = host.toLowerCase().replace(/\.$/, '')
  for (const entry of blocked) {
    if (entry.startsWith('*.')) {
      const base = entry.slice(2)
      if (h === base || h.endsWith(`.${base}`)) return entry
    } else if (h === entry) return entry
  }
  return null
}
