// Screen capture. The app's own window is kept out of the picture: it's
// hidden for the moment of the capture (and marked as content-protected,
// which macOS also honours), then shown again.

import { desktopCapturer, screen, systemPreferences, type BrowserWindow, type NativeImage } from 'electron'
import type { ScreenPermission } from '@shared/types'

/** Longest edge sent to the model. Larger screenshots cost more and the API scales them down anyway. */
export const MAX_EDGE = 1568
const THUMB_WIDTH = 360
/** Time for the window to leave the screen before capturing. */
const HIDE_DELAY_MS = 300

export function screenPermission(): ScreenPermission {
  if (process.platform !== 'darwin') return 'granted'
  try {
    const status = systemPreferences.getMediaAccessStatus('screen')
    return status === 'granted' || status === 'denied' || status === 'not-determined' || status === 'restricted' ? status : 'unknown'
  } catch {
    return 'unknown'
  }
}

export interface Captured {
  png: Buffer
  width: number
  height: number
  thumbnail: string
}

function scaled(img: NativeImage): NativeImage {
  const { width, height } = img.getSize()
  const edge = Math.max(width, height)
  if (edge <= MAX_EDGE) return img
  const k = MAX_EDGE / edge
  return img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' })
}

/** Capture the display the pointer is on, without `win` in it. */
export async function captureScreen(win: BrowserWindow | null): Promise<Captured> {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const wasShown = Boolean(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized())
  win?.setContentProtection(true)
  if (wasShown) {
    win!.hide()
    await new Promise((r) => setTimeout(r, HIDE_DELAY_MS))
  }
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor)
      }
    })
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0]
    if (!source || source.thumbnail.isEmpty()) throw new Error('The screen couldn’t be captured.')
    const img = scaled(source.thumbnail)
    const { width, height } = img.getSize()
    const thumb = img.resize({ width: THUMB_WIDTH, quality: 'good' })
    return { png: img.toPNG(), width, height, thumbnail: `data:image/jpeg;base64,${thumb.toJPEG(70).toString('base64')}` }
  } finally {
    if (win && !win.isDestroyed()) {
      win.setContentProtection(false)
      if (wasShown) win.show()
    }
  }
}
