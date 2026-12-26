// Comparing app versions ("0.12.0"), for update notices.

const VERSION = /^(\d{1,4})\.(\d{1,4})\.(\d{1,6})$/

export function isVersion(v: unknown): v is string {
  return typeof v === 'string' && VERSION.test(v)
}

/** True if `candidate` is a newer version than `current`. Anything unparseable is never newer. */
export function isNewer(candidate: string, current: string): boolean {
  const a = VERSION.exec(candidate)
  const b = VERSION.exec(current)
  if (!a || !b) return false
  for (let i = 1; i <= 3; i++) {
    const d = Number(a[i]) - Number(b[i])
    if (d !== 0) return d > 0
  }
  return false
}
