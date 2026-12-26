// The desktop shell around the main window: the app menu, the menu-bar icon,
// notifications, and remembering where the window was.

import {
  app,
  BrowserWindow,
  Menu,
  nativeImage,
  Notification,
  screen,
  Tray,
  type MenuItemConstructorOptions
} from 'electron'
import { APP_NAME } from '@shared/app'
import type { MenuCommand } from '@shared/types'
import { getWindowBounds, setWindowBounds } from './settings'
import { TRAY_ICON_1X, TRAY_ICON_2X } from './trayIcon'
import { restoreBounds } from './windowState'

type Send = (command: MenuCommand) => void

export function buildAppMenu(send: Send): void {
  const isDev = !app.isPackaged
  const template: MenuItemConstructorOptions[] = [
    {
      label: APP_NAME,
      submenu: [
        { role: 'about', label: `About ${APP_NAME}` },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CommandOrControl+,', click: () => send('settings') },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide', label: `Hide ${APP_NAME}` },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: `Quit ${APP_NAME}` }
      ]
    },
    {
      label: 'File',
      submenu: [
        { label: 'New Chat', accelerator: 'CommandOrControl+N', click: () => send('new-chat') },
        { label: 'Choose Working Folder…', accelerator: 'CommandOrControl+O', click: () => send('choose-folder') },
        { type: 'separator' },
        { label: 'Capture Screen', click: () => send('capture') },
        { label: 'Export Chat as PDF…', accelerator: 'CommandOrControl+Shift+E', click: () => send('export-pdf') },
        { type: 'separator' },
        { role: 'close' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Command Palette…', accelerator: 'CommandOrControl+K', click: () => send('palette') },
        { type: 'separator' },
        { label: 'Find…', accelerator: 'CommandOrControl+F', click: () => send('find') },
        { label: 'Find Next', accelerator: 'CommandOrControl+G', click: () => send('find-next') },
        { label: 'Find Previous', accelerator: 'Shift+CommandOrControl+G', click: () => send('find-prev') },
        { type: 'separator' },
        { label: 'Memory…', click: () => send('memory') },
        { label: 'Skills…', click: () => send('skills') },
        { type: 'separator' },
        { label: 'Show or Hide Files', accelerator: 'Alt+CommandOrControl+0', click: () => send('toggle-files') },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(isDev ? ([{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }] as MenuItemConstructorOptions[]) : [])
      ]
    },
    {
      label: 'Go',
      submenu: [
        { label: 'Back', accelerator: 'CommandOrControl+[', click: () => send('back') },
        { label: 'Forward', accelerator: 'CommandOrControl+]', click: () => send('forward') },
        { type: 'separator' },
        { label: 'Chat', accelerator: 'CommandOrControl+1', click: () => send('show-chat') },
        { label: 'Today', accelerator: 'CommandOrControl+2', click: () => send('show-today') },
        { type: 'separator' },
        { label: 'Next Chat', accelerator: 'Alt+CommandOrControl+Down', click: () => send('next-chat') },
        { label: 'Previous Chat', accelerator: 'Alt+CommandOrControl+Up', click: () => send('prev-chat') },
        { label: 'Message Box', accelerator: 'CommandOrControl+L', click: () => send('focus-message') }
      ]
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: "What's New", click: () => send('whats-new') },
        { label: 'Keyboard Shortcuts', accelerator: 'CommandOrControl+/', click: () => send('shortcuts') },
        { type: 'separator' },
        { label: 'Report a Problem…', click: () => send('report-problem') }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

let tray: Tray | null = null

/** The menu-bar icon. `show` brings the window forward (creating it if it was closed). */
export function createTray(send: Send, show: () => void): void {
  if (tray) return
  const icon = nativeImage.createFromDataURL(TRAY_ICON_1X)
  icon.addRepresentation({ scaleFactor: 2, dataURL: TRAY_ICON_2X })
  icon.setTemplateImage(true)
  tray = new Tray(icon)
  tray.setToolTip(APP_NAME)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'New Chat', click: () => (show(), send('new-chat')) },
      { label: 'Capture Screen', click: () => send('capture') },
      { type: 'separator' },
      { label: `Show ${APP_NAME}`, click: show },
      { type: 'separator' },
      { label: `Quit ${APP_NAME}`, role: 'quit' }
    ])
  )
}

/** A notification, only when the window isn't in front. Clicking it shows the window. */
export function notify(win: BrowserWindow | null, enabled: boolean, title: string, body: string, show: () => void): void {
  if (!enabled || !Notification.isSupported()) return
  if (win && !win.isDestroyed() && win.isVisible() && win.isFocused()) return
  const n = new Notification({ title, body, silent: false })
  n.on('click', show)
  n.show()
}

/** Window options for where the window was last time. */
export function savedWindowOptions(): { x?: number; y?: number; width: number; height: number; maximized: boolean } {
  return restoreBounds(
    getWindowBounds(),
    screen.getAllDisplays().map((d) => d.workArea)
  )
}

/** Save the window's position and size as it moves (debounced) and when it closes. */
export function trackWindowBounds(win: BrowserWindow): void {
  let timer: NodeJS.Timeout | null = null
  const save = (): void => {
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
    const maximized = win.isMaximized()
    // Keep the normal size while maximised, so un-maximising next time goes back to it.
    const b = maximized ? (getWindowBounds() ?? win.getNormalBounds()) : win.getBounds()
    setWindowBounds({ x: b.x, y: b.y, width: b.width, height: b.height, maximized })
  }
  const later = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(save, 500)
  }
  win.on('resize', later)
  win.on('move', later)
  win.on('maximize', save)
  win.on('unmaximize', save)
  win.on('close', () => {
    if (timer) clearTimeout(timer)
    save()
  })
}
