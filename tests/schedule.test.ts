import { describe, expect, it } from 'vitest'
import { describeCadence, dueAction, nextRun, parseCadence } from '../src/shared/schedule'

const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi)

describe('parseCadence', () => {
  it('accepts valid cadences and explains bad ones', () => {
    expect(parseCadence({ kind: 'minutes', every: '15' })).toEqual({ kind: 'minutes', every: 15 })
    expect(parseCadence({ kind: 'weekly', day: 1, at: '08:30' })).toEqual({ kind: 'weekly', day: 1, at: '08:30' })
    expect(() => parseCadence({ kind: 'minutes', every: 1 })).toThrow('5 to 720')
    expect(() => parseCadence({ kind: 'daily', at: '25:00' })).toThrow('09:00')
    expect(() => parseCadence({ kind: 'weekly', day: 7, at: '09:00' })).toThrow('day')
    expect(() => parseCadence({ kind: 'yearly' })).toThrow()
  })

  it('describes cadences in words', () => {
    expect(describeCadence({ kind: 'minutes', every: 5 })).toBe('Every 5 minutes')
    expect(describeCadence({ kind: 'hours', every: 1 })).toBe('Every hour')
    expect(describeCadence({ kind: 'weekdays', at: '09:00' })).toBe('Weekdays at 09:00')
    expect(describeCadence({ kind: 'weekly', day: 1, at: '08:30' })).toBe('Mondays at 08:30')
  })
})

describe('nextRun', () => {
  const anchor = at(2026, 10, 14, 10, 0)

  it('counts intervals from when the task was created', () => {
    expect(nextRun({ kind: 'minutes', every: 5 }, anchor, anchor)).toEqual(at(2026, 10, 14, 10, 5))
    expect(nextRun({ kind: 'minutes', every: 5 }, at(2026, 10, 14, 10, 7), anchor)).toEqual(at(2026, 10, 14, 10, 10))
    expect(nextRun({ kind: 'hours', every: 6 }, at(2026, 10, 14, 23, 0), anchor)).toEqual(at(2026, 10, 15, 4, 0))
  })

  it('finds the next daily, weekday and weekly time', () => {
    // 14 Oct 2026 is a Wednesday.
    expect(nextRun({ kind: 'daily', at: '09:00' }, at(2026, 10, 14, 8, 0), anchor)).toEqual(at(2026, 10, 14, 9, 0))
    expect(nextRun({ kind: 'daily', at: '09:00' }, at(2026, 10, 14, 9, 0), anchor)).toEqual(at(2026, 10, 15, 9, 0))
    expect(nextRun({ kind: 'weekdays', at: '09:00' }, at(2026, 10, 16, 10, 0), anchor)).toEqual(at(2026, 10, 19, 9, 0)) // Friday → Monday
    expect(nextRun({ kind: 'weekly', day: 1, at: '08:30' }, at(2026, 10, 14, 10, 0), anchor)).toEqual(at(2026, 10, 19, 8, 30))
    expect(nextRun({ kind: 'weekly', day: 3, at: '11:00' }, at(2026, 10, 14, 10, 0), anchor)).toEqual(at(2026, 10, 14, 11, 0))
  })
})

describe('dueAction', () => {
  const anchor = at(2026, 10, 14, 10, 0)
  const every5 = { kind: 'minutes' as const, every: 5 }

  it('waits until a task is due', () => {
    expect(dueAction(every5, at(2026, 10, 14, 10, 5), at(2026, 10, 14, 10, 3), anchor)).toEqual({ run: false, next: at(2026, 10, 14, 10, 5) })
  })

  it('runs once after the Mac slept through three runs, then carries on the schedule', () => {
    // Due at 10:05; the lid was closed until 10:21, missing 10:05, 10:10, 10:15 and 10:20.
    expect(dueAction(every5, at(2026, 10, 14, 10, 5), at(2026, 10, 14, 10, 21), anchor)).toEqual({ run: true, next: at(2026, 10, 14, 10, 25) })
  })

  it('runs a daily task missed while the app was closed once, at startup', () => {
    const daily = { kind: 'daily' as const, at: '09:00' }
    expect(dueAction(daily, at(2026, 10, 12, 9, 0), at(2026, 10, 14, 12, 0), anchor)).toEqual({ run: true, next: at(2026, 10, 15, 9, 0) })
  })
})
