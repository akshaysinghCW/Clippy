// Window and session hardening. These close the gaps noted in the reference
// analysis: no permission requests granted by default, no in-app navigation,
// only http(s) links opened externally, and IPC accepted only from our window.

import { BrowserWindow, session, shell, type IpcMainInvokeEvent, type WebContents } from 'electron'

/** URL the renderer is loaded from: the Vite dev server in development, file:// when built. */
export function rendererOrigin(): string | null {
  const dev = process.env.ELECTRON_RENDERER_URL
  return dev ? new URL(dev).origin : null
}

function isOurUrl(url: string): boolean {
  if (!url) return false
  const devOrigin = rendererOrigin()
  if (devOrigin) {
    try {
      return new URL(url).origin === devOrigin
    } catch {
      return false
    }
  }
  return url.startsWith('file://')
}

export function isSafeExternalUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:'
  } catch {
    return false
  }
}

const DEV_CSP = [
  "default-src 'self'",
  // Vite's React refresh preamble is an inline script.
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' ws://localhost:* ws://127.0.0.1:* clippy-model:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ')

/**
 * Session-wide rules. Call once after `app.whenReady()`. `microphone` says
 * whether a window may record audio (Stage 26: only the main window, for
 * push-to-talk); everything else (camera, notifications, location…) is denied.
 */
export function hardenSession(microphone: (wc: WebContents | null) => Promise<boolean> | boolean = () => false): void {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const audioOnly = permission === 'media' && 'mediaTypes' in details && (details.mediaTypes ?? []).length > 0 && details.mediaTypes!.every((t) => t === 'audio')
    if (!audioOnly) return callback(false)
    void Promise.resolve(microphone(wc)).then(callback, () => callback(false))
  })
  ses.setPermissionCheckHandler((wc, permission, _origin, details) => {
    if (permission !== 'media' || ('mediaType' in details && details.mediaType !== 'audio')) return false
    const ok = microphone(wc)
    return ok === true
  })

  if (rendererOrigin()) {
    ses.webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...details.responseHeaders }
      if (isOurUrl(details.url)) headers['Content-Security-Policy'] = [DEV_CSP]
      callback({ responseHeaders: headers })
    })
  }
}

/** Per-window rules: block navigation and new windows; open safe links in the browser. */
export function hardenWindow(win: BrowserWindow): void {
  const wc = win.webContents
  wc.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  wc.on('will-navigate', (event, url) => {
    if (isOurUrl(url) && url === wc.getURL()) return
    event.preventDefault()
    if (isSafeExternalUrl(url)) void shell.openExternal(url)
  })
  wc.on('will-attach-webview', (event) => event.preventDefault())
}

/** Accept IPC only from our main window's top frame, loaded from our own URL. */
export function isTrustedSender(event: IpcMainInvokeEvent, mainContents: WebContents | null): boolean {
  if (!mainContents || event.sender !== mainContents) return false
  const frame = event.senderFrame
  if (!frame || frame !== mainContents.mainFrame) return false
  return isOurUrl(frame.url)
}
