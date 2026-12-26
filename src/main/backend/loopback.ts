// Sign-in callbacks during development. The development build doesn't own the
// clippy:// scheme, so the browser comes back to a listener on this Mac
// instead (add the address to Supabase's redirect URLs; see docs/SUPABASE.md). It
// listens only on 127.0.0.1, only while a sign-in is in progress, and only
// for one path. Kept free of Electron so it can be unit-tested.

import { createServer, type Server } from 'node:http'

export const DEV_CALLBACK_PORT = 48217
export const DEV_CALLBACK_PATH = '/auth-callback'
const MAX_OPEN_MS = 30 * 60 * 1000

const PAGE = (message: string): string =>
  `<!doctype html><meta charset="utf-8"><title>Clippy</title>` +
  `<body style="font:16px -apple-system,sans-serif;padding:48px;max-width:520px">` +
  `<h1 style="font-size:20px">Clippy</h1><p>${message}</p></body>`

export class LoopbackCallback {
  private server: Server | null = null
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly onCallback: (url: string) => void,
    private readonly port = DEV_CALLBACK_PORT,
    private readonly path = DEV_CALLBACK_PATH
  ) {}

  get url(): string {
    return `http://127.0.0.1:${this.port}${this.path}`
  }

  /** Start listening (if not already). Resolves with the redirect URL. */
  start(): Promise<string> {
    if (this.server) return Promise.resolve(this.url)
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', this.url)
        if (req.method !== 'GET' || url.pathname !== this.path) {
          res.writeHead(404).end()
          return
        }
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
        res.end(PAGE('You can close this tab and go back to Clippy.'))
        this.onCallback(url.toString())
      })
      server.once('error', (err) => reject(new Error(`Couldn’t listen for the sign-in (${(err as Error).message}).`)))
      server.listen(this.port, '127.0.0.1', () => {
        this.server = server
        this.timer = setTimeout(() => this.stop(), MAX_OPEN_MS)
        resolve(this.url)
      })
    })
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.server?.close()
    this.server = null
  }
}
