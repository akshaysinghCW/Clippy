// When scheduled tasks run (Stage 16). Kept free of Electron and the DOM so
// it can be unit-tested and used by the UI. Times are local to the Mac.

export type Cadence =
  /** Every N minutes, counted from when the task was created (5 to 720). */
  | { kind: 'minutes'; every: number }
  /** Every N hours, counted from when the task was created (1 to 24). */
  | { kind: 'hours'; every: number }
  /** Every day at HH:MM. */
  | { kind: 'daily'; at: string }
  /** Monday to Friday at HH:MM. */
  | { kind: 'weekdays'; at: string }
  /** One day a week (0 = Sunday) at HH:MM. */
  | { kind: 'weekly'; day: number; at: string }

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Check a cadence from the UI or storage. Throws with an explanation if it isn't usable. */
export function parseCadence(raw: unknown): Cadence {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const time = (v: unknown): string => {
    if (typeof v !== 'string' || !TIME.test(v)) throw new Error('Give a time like 09:00.')
    return v
  }
  switch (r.kind) {
    case 'minutes': {
      const n = Number(r.every)
      if (!Number.isInteger(n) || n < 5 || n > 720) throw new Error('Every 5 to 720 minutes.')
      return { kind: 'minutes', every: n }
    }
    case 'hours': {
      const n = Number(r.every)
      if (!Number.isInteger(n) || n < 1 || n > 24) throw new Error('Every 1 to 24 hours.')
      return { kind: 'hours', every: n }
    }
    case 'daily':
      return { kind: 'daily', at: time(r.at) }
    case 'weekdays':
      return { kind: 'weekdays', at: time(r.at) }
    case 'weekly': {
      const d = Number(r.day)
      if (!Number.isInteger(d) || d < 0 || d > 6) throw new Error('Choose a day of the week.')
      return { kind: 'weekly', day: d, at: time(r.at) }
    }
    default:
      throw new Error('Choose how often the task runs.')
  }
}

/** "Every 15 minutes", "Weekdays at 09:00", "Mondays at 08:30". */
export function describeCadence(c: Cadence): string {
  switch (c.kind) {
    case 'minutes':
      return `Every ${c.every} minutes`
    case 'hours':
      return c.every === 1 ? 'Every hour' : `Every ${c.every} hours`
    case 'daily':
      return `Every day at ${c.at}`
    case 'weekdays':
      return `Weekdays at ${c.at}`
    case 'weekly':
      return `${DAYS[c.day]}s at ${c.at}`
  }
}

/**
 * The first run time strictly after `after`. Interval cadences count from
 * `anchor` (when the task was created); the others use the Mac's local time,
 * so they follow daylight-saving changes.
 */
export function nextRun(c: Cadence, after: Date, anchor: Date): Date {
  if (c.kind === 'minutes' || c.kind === 'hours') {
    const step = (c.kind === 'minutes' ? c.every * 60_000 : c.every * 3_600_000)
    const since = after.getTime() - anchor.getTime()
    const k = since < 0 ? 0 : Math.floor(since / step) + 1
    return new Date(anchor.getTime() + k * step)
  }
  const [h, m] = c.at.split(':').map(Number) as [number, number]
  for (let d = 0; d <= 8; d++) {
    const t = new Date(after.getFullYear(), after.getMonth(), after.getDate() + d, h, m, 0, 0)
    if (t.getTime() <= after.getTime()) continue
    const day = t.getDay()
    if (c.kind === 'weekdays' && (day === 0 || day === 6)) continue
    if (c.kind === 'weekly' && day !== c.day) continue
    return t
  }
  throw new Error('No next run found.')
}

/**
 * What to do at `now` for a task due at `dueAt`: run it (once, however many
 * runs were missed, for example while the Mac slept) and schedule the next
 * run after now; or wait.
 */
export function dueAction(c: Cadence, dueAt: Date, now: Date, anchor: Date): { run: boolean; next: Date } {
  if (dueAt.getTime() > now.getTime()) return { run: false, next: dueAt }
  return { run: true, next: nextRun(c, now, anchor) }
}
