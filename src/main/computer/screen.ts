// Screenshots for computer use (Stage 25): the main display, at a size the
// model handles well, with Clippy's own windows left out (they're marked as
// content-protected while computer use is on).

import { desktopCapturer, screen } from 'electron'
import type { ScreenShot } from './controller'

/** Widest screenshot sent: big enough to read, small enough to be quick and cheap. */
export const SHOT_WIDTH = 1280

export async function capturePrimary(): Promise<ScreenShot> {
  const display = screen.getPrimaryDisplay()
  const { width, height } = display.size
  const scale = Math.min(1, SHOT_WIDTH / width)
  const w = Math.round(width * scale)
  const h = Math.round(height * scale)
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: w, height: h } })
  const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0]
  if (!source || source.thumbnail.isEmpty()) {
    throw new Error('The screen couldn’t be captured. Clippy needs Screen Recording permission (System Settings → Privacy & Security).')
  }
  const img = source.thumbnail
  const size = img.getSize()
  return {
    jpeg: img.toJPEG(80),
    width: size.width,
    height: size.height,
    scale: size.width / width,
    originX: display.bounds.x,
    originY: display.bounds.y,
    at: Date.now()
  }
}
