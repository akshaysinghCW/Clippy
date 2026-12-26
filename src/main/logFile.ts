// The app's log (Stage 46): what the main process prints, in a small
// rotating file in the app's data folder (app.log, then app.1.log, app.2.log;
// the last few days), with keys and tokens removed as it's written. Used by
// Report a problem. Kept free of Electron so it can be tested.

import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { format } from 'node:util'
import { scrubSecrets } from '@shared/problemReport'

export interface LogOptions {
  /** Each file's size before it rotates. */
  maxBytes?: number
  /** Older files kept (app.1.log … app.N.log). */
  keep?: number
  /** Lines older than this are left out when reading. */
  maxAgeDays?: number
  now?: () => number
}

export class LogFile {
  private readonly maxBytes: number
  private readonly keep: number
  private readonly maxAgeMs: number
  private readonly now: () => number

  constructor(
    private readonly dir: string,
    opts: LogOptions = {}
  ) {
    this.maxBytes = opts.maxBytes ?? 1024 * 1024
    this.keep = opts.keep ?? 2
    this.maxAgeMs = (opts.maxAgeDays ?? 5) * 86_400_000
    this.now = opts.now ?? Date.now
  }

  private file(n: number): string {
    return join(this.dir, n === 0 ? 'app.log' : `app.${n}.log`)
  }

  /** Add a line (scrubbed). Never throws: logging mustn't break the app. */
  write(level: 'info' | 'warn' | 'error', ...args: unknown[]): void {
    try {
      mkdirSync(this.dir, { recursive: true })
      const text = scrubSecrets(format(...args)).text.replace(/\r?\n/g, '\n    ')
      const line = `${new Date(this.now()).toISOString()} ${level.toUpperCase()} ${text.length > 4000 ? `${text.slice(0, 4000)}…` : text}\n`
      const current = this.file(0)
      if (existsSync(current) && statSync(current).size + line.length > this.maxBytes) this.rotate()
      appendFileSync(current, line)
    } catch {
      // ignore
    }
  }

  private rotate(): void {
    rmSync(this.file(this.keep), { force: true })
    for (let n = this.keep - 1; n >= 0; n--) if (existsSync(this.file(n))) renameSync(this.file(n), this.file(n + 1))
  }

  /** The recent lines, oldest first (up to `max`), from the last few days. */
  recent(max = 400): string[] {
    const cutoff = this.now() - this.maxAgeMs
    const lines: string[] = []
    for (let n = this.keep; n >= 0; n--) {
      try {
        if (existsSync(this.file(n))) lines.push(...readFileSync(this.file(n), 'utf8').split('\n').filter(Boolean))
      } catch {
        // unreadable
      }
    }
    return lines
      .filter((l) => {
        const t = Date.parse(l.slice(0, 24))
        // Continuation lines (indented) stay with their entry.
        return l.startsWith('    ') || Number.isNaN(t) || t >= cutoff
      })
      .slice(-max)
  }

  /** The recent errors (their first lines). */
  recentErrors(max = 20): string[] {
    return this.recent(2000)
      // Errors and warnings, and errors the window forwarded ("[ui:error] …").
      .filter((l) => / (ERROR|WARN) /.test(l.slice(24, 31)) || /^ INFO \[[a-z-]+:error\]/.test(l.slice(24)))
      .map((l) => l.slice(25))
      .slice(-max)
  }

  /** Copy console output into the log (the console keeps working as before). */
  capture(c: Pick<Console, 'log' | 'info' | 'warn' | 'error'>): void {
    const wrap = (level: 'info' | 'warn' | 'error', orig: (...a: unknown[]) => void) => (...a: unknown[]) => {
      orig(...a)
      this.write(level, ...a)
    }
    c.log = wrap('info', c.log.bind(c))
    c.info = wrap('info', c.info.bind(c))
    c.warn = wrap('warn', c.warn.bind(c))
    c.error = wrap('error', c.error.bind(c))
  }
}
