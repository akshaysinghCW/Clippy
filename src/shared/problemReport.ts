// Report a problem (Stage 46): what goes in a report, with keys, tokens and
// passwords taken out. Kept free of Electron and the DOM so it can be
// unit-tested and used by the UI and the log writer.

import { flagPrivate, type FlaggedLine } from './memoryImport'

export interface ProblemReport {
  whatHappened: string
  expected: string
  /** The diagnostics summary, as shown (and possibly edited) in the preview. */
  diagnostics: string
  /** The recent log, or null if left out. */
  log: string | null
  /** A PNG of the window as a data URL, or null if left out. */
  screenshot: string | null
}

/** Where a report went. */
export type ReportOutcome = { sent: 'team'; teamName: string } | { sent: 'file'; file: string; why: string | null } | null

/** A report as owners and admins see it in the Team window. */
export interface ReceivedReport {
  id: string
  reporter: string
  createdAt: string
  appVersion: string
  whatHappened: string
  expected: string
  diagnostics: string
  log: string | null
  screenshot: string | null
  status: 'new' | 'seen' | 'done'
}

export const MAX_TEXT = 8000
export const MAX_DIAGNOSTICS = 20_000
export const MAX_LOG = 200_000
export const MAX_SCREENSHOT = 3_000_000

/** Each kind of secret, and how it's found. Order matters: the most specific first. */
const SECRETS: { reason: string; re: RegExp; keep?: number }[] = [
  { reason: 'an Anthropic API key', re: /\bsk-ant-[A-Za-z0-9_-]{8,}/g },
  { reason: 'a Supabase key', re: /\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{8,}/g },
  { reason: 'a directory token', re: /\bscim_[0-9a-f]{16,}/g },
  { reason: 'a key', re: /\b(?:sk|pk|rk)[-_](?:live|test|proj)?[-_]?[A-Za-z0-9]{16,}/g },
  { reason: 'a GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g },
  { reason: 'a Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { reason: 'an AWS key', re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { reason: 'a Google key', re: /\bAIza[A-Za-z0-9_-]{30,}/g },
  { reason: 'a sign-in token', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g },
  // "Bearer abc…", "Authorization: Basic …": keep the word, remove what follows.
  { reason: 'a token', re: /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, keep: 1 },
  // "password=…", "api_key: …", "client_secret": "…": keep the name.
  {
    reason: 'a password or secret',
    re: /\b((?:password|passwd|pwd|passphrase|secret|client_secret|api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|token|apikey)["']?\s*[:=]\s*["']?)[^\s"',;&]{4,}/gi,
    keep: 1
  },
  { reason: 'a code in an address', re: /([?&#](?:code|token|access_token|refresh_token|key|sig|signature)=)[^&\s#"']{6,}/gi, keep: 1 },
  { reason: 'what looks like a key', re: /\b[A-Fa-f0-9]{40,}\b/g },
  { reason: 'what looks like a key', re: /\b(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{48,}={0,2}/g }
]

/** The text with secrets replaced by "[removed: …]", and what was removed (by reason, with counts). */
export function scrubSecrets(text: string): { text: string; removed: { reason: string; count: number }[] } {
  const counts = new Map<string, number>()
  let out = text
  for (const s of SECRETS) {
    out = out.replace(s.re, (...m: string[]) => {
      counts.set(s.reason, (counts.get(s.reason) ?? 0) + 1)
      return `${s.keep ? m[s.keep] : ''}${s.keep && /\w$/.test(m[s.keep] ?? '') ? ' ' : ''}[removed: ${s.reason}]`
    })
  }
  return { text: out, removed: [...counts].map(([reason, count]) => ({ reason, count })) }
}

/** What was taken out of a text (counting its "[removed: …]" marks), by reason. */
export function removedIn(text: string): { reason: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const m of text.matchAll(/\[removed: ([^\]]+)\]/g)) counts.set(m[1]!, (counts.get(m[1]!) ?? 0) + 1)
  return [...counts].map(([reason, count]) => ({ reason, count }))
}

/** What the form starts with: the diagnostics, the recent log, a screenshot, and where it will go. */
export interface ReportDraft {
  diagnostics: string
  log: string
  screenshot: string | null
  /** In a team: it goes there (unless its database update is missing); otherwise it's saved as a file. */
  destination: { kind: 'team'; teamName: string } | { kind: 'file' }
}

/** Lines that still look private once secrets are out (emails, phone or card numbers…): shown to check, not removed. */
export function stillPrivate(text: string): FlaggedLine[] {
  return flagPrivate(text).filter((f) => !/\[removed: /.test(f.text) || f.reason !== 'what looks like a key or token')
}

export interface DiagnosticsInput {
  appVersion: string
  electron: string
  macOS: string
  arch: string
  databaseVersion: number
  features: Record<string, string | number | boolean>
  recentErrors: string[]
}

/** The diagnostics summary, as plain text (scrubbed). */
export function diagnosticsText(d: DiagnosticsInput): string {
  const lines = [
    `App: Clippy ${d.appVersion} (Electron ${d.electron})`,
    `macOS: ${d.macOS} (${d.arch})`,
    `Chat database: version ${d.databaseVersion}`,
    '',
    'Features:',
    ...Object.entries(d.features).map(([k, v]) => `- ${k}: ${typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v)}`),
    '',
    d.recentErrors.length ? 'Recent errors:' : 'Recent errors: none',
    ...d.recentErrors.slice(-20).map((e) => `- ${e.length > 400 ? `${e.slice(0, 400)}…` : e}`)
  ]
  return scrubSecrets(lines.join('\n')).text
}

/** Check a report from the form. Throws with an explanation. Everything is scrubbed again. */
export function cleanReport(raw: unknown): ProblemReport {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const text = (v: unknown, max: number): string => (typeof v === 'string' ? scrubSecrets(v.slice(0, max)).text.trim() : '')
  const whatHappened = text(r.whatHappened, MAX_TEXT)
  if (!whatHappened) throw new Error('Say what happened first.')
  const shot = typeof r.screenshot === 'string' ? r.screenshot : null
  if (shot && (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(shot) || shot.length > MAX_SCREENSHOT)) throw new Error('The screenshot can’t be sent (it’s too large). Leave it out.')
  return {
    whatHappened,
    expected: text(r.expected, MAX_TEXT),
    diagnostics: text(r.diagnostics, MAX_DIAGNOSTICS),
    log: typeof r.log === 'string' && r.log.trim() ? text(r.log.slice(-MAX_LOG), MAX_LOG) : null,
    screenshot: shot
  }
}

/** The report as a text file (for saving outside a team). */
export function reportText(r: ProblemReport, at: Date): string {
  return [
    `Clippy problem report, ${at.toISOString()}`,
    '',
    'What happened:',
    r.whatHappened,
    '',
    'What I expected:',
    r.expected || '(not given)',
    '',
    '— Diagnostics —',
    r.diagnostics,
    '',
    r.log ? '(The recent log is in log.txt.)' : '(No log included.)',
    r.screenshot ? '(A screenshot is in screenshot.png.)' : '(No screenshot included.)',
    ''
  ].join('\n')
}

/** True if a database error means the Stage 46 update hasn't been run. */
export function reportsMissing(message: string): boolean {
  return /problem_reports/.test(message) && /(does not exist|schema cache|could not find)/i.test(message)
}
