import { describe, expect, it } from 'vitest'
import { findMatches, stepIndex } from '../src/shared/findText'
import { DEFAULT_SIZE, MIN_SIZE, restoreBounds } from '../src/main/windowState'

const screen = { x: 0, y: 25, width: 1512, height: 920 }

describe('restoreBounds', () => {
  it('reopens where the window was', () => {
    expect(restoreBounds({ x: 100, y: 80, width: 1200, height: 700, maximized: false }, [screen])).toEqual({
      x: 100, y: 80, width: 1200, height: 700, maximized: false
    })
  })

  it('falls back to the default when the saved spot is on a display that\'s gone', () => {
    expect(restoreBounds({ x: 3000, y: 80, width: 1200, height: 700, maximized: true }, [screen])).toEqual({ ...DEFAULT_SIZE, maximized: true })
    expect(restoreBounds(null, [screen])).toEqual({ ...DEFAULT_SIZE, maximized: false })
  })

  it('keeps the title bar below the menu bar and the size within the display', () => {
    const r = restoreBounds({ x: 0, y: 0, width: 4000, height: 3000, maximized: false }, [screen])
    expect(r).toMatchObject({ y: 25, width: 1512, height: 920 })
    const small = restoreBounds({ x: 10, y: 40, width: 200, height: 100, maximized: false }, [screen])
    expect(small).toMatchObject({ width: MIN_SIZE.width, height: MIN_SIZE.height })
  })

  it('works across several displays', () => {
    const second = { x: 1512, y: 0, width: 2560, height: 1415 }
    expect(restoreBounds({ x: 1700, y: 100, width: 1400, height: 900, maximized: false }, [screen, second])).toMatchObject({ x: 1700, y: 100 })
  })
})

describe('find in chat', () => {
  it('finds every match, ignoring case, without overlaps', () => {
    expect(findMatches('Read notes.md, then NOTES again', 'notes')).toEqual([5, 20])
    expect(findMatches('aaaa', 'aa')).toEqual([0, 2])
    expect(findMatches('anything', '')).toEqual([])
  })

  it('steps through matches and wraps round', () => {
    expect(stepIndex(-1, 3, 1)).toBe(0)
    expect(stepIndex(-1, 3, -1)).toBe(2)
    expect(stepIndex(2, 3, 1)).toBe(0)
    expect(stepIndex(0, 3, -1)).toBe(2)
    expect(stepIndex(0, 0, 1)).toBe(-1)
  })
})
