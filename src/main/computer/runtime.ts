// While the agent is using the computer (Stage 25): Clippy's windows are
// kept out of screenshots, a small panel floats on top with what's happening
// and a Stop button (and approval buttons, so you needn't switch back to the
// main window), and Esc stops the run.

import { BrowserWindow, globalShortcut, screen } from 'electron'
import { join } from 'node:path'
import type { ComputerOverlayState } from '@shared/types'

export interface RuntimeDeps {
  mainWindow(): BrowserWindow | null
  /** Where the window loads the UI from (the overlay is the same UI, at #overlay). */
  load(win: BrowserWindow, hash: string): void
  preload: string
  harden(win: BrowserWindow): void
  /** Stop the run that's using the computer. */
  stop(): void
  /** Tell the windows the overlay state changed. */
  broadcast(state: ComputerOverlayState): void
}

const IDLE: ComputerOverlayState = { active: false, status: '', pending: null }

export class ComputerRuntime {
  private overlay: BrowserWindow | null = null
  private state: ComputerOverlayState = IDLE
  /** Clippy is sending keys itself: Esc then isn't the user's. */
  private sendingKeys = false
  private escape = false

  constructor(private readonly deps: RuntimeDeps) {}

  get current(): ComputerOverlayState {
    return this.state
  }

  get overlayContents(): Electron.WebContents | null {
    return this.overlay && !this.overlay.isDestroyed() ? this.overlay.webContents : null
  }

  sending(busy: boolean): void {
    this.sendingKeys = busy
    // The agent's own Esc key must reach the app, not stop the run.
    if (busy && this.escape) {
      globalShortcut.unregister('Escape')
      this.escape = false
    } else if (!busy && this.state.active) this.registerEscape()
  }

  private registerEscape(): void {
    if (this.escape) return
    try {
      this.escape = globalShortcut.register('Escape', () => {
        if (!this.sendingKeys) this.deps.stop()
      })
    } catch {
      this.escape = false
    }
  }

  /** Computer use started, or what it's doing changed. */
  update(next: Partial<ComputerOverlayState>): void {
    const wasActive = this.state.active
    this.state = { ...this.state, ...next, active: true }
    if (!wasActive) {
      this.deps.mainWindow()?.setContentProtection(true)
      this.registerEscape()
    }
    this.showOverlay()
    this.deps.broadcast(this.state)
  }

  /** The run ended: put everything back. */
  end(): void {
    if (!this.state.active) return
    this.state = IDLE
    const main = this.deps.mainWindow()
    if (main && !main.isDestroyed()) main.setContentProtection(false)
    if (this.escape) globalShortcut.unregister('Escape')
    this.escape = false
    if (this.overlay && !this.overlay.isDestroyed()) this.overlay.close()
    this.overlay = null
    this.deps.broadcast(this.state)
  }

  private showOverlay(): void {
    if (this.overlay && !this.overlay.isDestroyed()) {
      if (!this.overlay.isVisible()) this.overlay.showInactive()
      return
    }
    const area = screen.getPrimaryDisplay().workArea
    const width = 380
    const win = new BrowserWindow({
      width,
      height: 150,
      x: area.x + area.width - width - 16,
      y: area.y + 16,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      hasShadow: true,
      title: 'Clippy is using your computer',
      webPreferences: { preload: this.deps.preload, contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    // Never in the agent's screenshots.
    win.setContentProtection(true)
    this.deps.harden(win)
    this.deps.load(win, 'overlay')
    win.once('ready-to-show', () => win.showInactive())
    win.on('closed', () => {
      if (this.overlay === win) this.overlay = null
    })
    this.overlay = win
  }
}

/** Where the helper is: next to the app's resources when packaged, in native/bin during development. */
export function helperPath(isPackaged: boolean, resourcesPath: string, appPath: string): string {
  return isPackaged ? join(resourcesPath, 'cu-helper') : join(appPath, 'native', 'bin', 'cu-helper')
}
