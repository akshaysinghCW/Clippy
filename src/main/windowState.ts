// Where the main window opens: where it was last time, if that's still on a
// screen. Kept free of Electron so it can be unit-tested.

import type { WindowBounds } from './settings'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export const MIN_SIZE = { width: 900, height: 480 }
export const DEFAULT_SIZE = { width: 1360, height: 820 }
/** How much of the window's title bar must be on a screen for the saved position to be used. */
const MIN_VISIBLE = 120

function overlap(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const w = Math.min(a.x + a.width, b.x + b.width) - x
  const h = Math.min(a.y + a.height, b.y + b.height) - y
  return w > 0 && h > 0 ? { x, y, width: w, height: h } : null
}

/**
 * The bounds to open with. Saved bounds are used if enough of the title bar
 * is on one of `workAreas` (displays can change between launches), with the
 * size clamped to that display; otherwise the default size, centred by Electron.
 */
export function restoreBounds(saved: WindowBounds | null, workAreas: Rect[]): (Partial<Rect> & { width: number; height: number; maximized: boolean }) {
  if (saved) {
    const titleBar: Rect = { x: saved.x, y: saved.y, width: saved.width, height: 32 }
    for (const area of workAreas) {
      const o = overlap(titleBar, area)
      if (o && o.width >= MIN_VISIBLE) {
        return {
          x: saved.x,
          y: Math.max(saved.y, area.y),
          width: Math.max(MIN_SIZE.width, Math.min(saved.width, area.width)),
          height: Math.max(MIN_SIZE.height, Math.min(saved.height, area.height)),
          maximized: saved.maximized
        }
      }
    }
  }
  return { ...DEFAULT_SIZE, maximized: saved?.maximized ?? false }
}
