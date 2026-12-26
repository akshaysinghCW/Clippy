// Mouse, keyboard and window information on macOS for computer use
// (Stage 25), through a small Swift helper (native/cu-helper), built with the
// app. Posting events needs Accessibility permission for Clippy. Kept free
// of Electron (the helper's path is passed in).

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import type { AppIdentity } from '@shared/computerUse'

/** One request to the helper. Coordinates are global screen points. */
export type InputRequest =
  | { op: 'frontmost' }
  | { op: 'appAt'; x: number; y: number }
  | { op: 'activate'; pid: number }
  | { op: 'click'; x: number; y: number; button: 'left' | 'right'; count: number }
  | { op: 'move'; x: number; y: number }
  | { op: 'drag'; x: number; y: number; toX: number; toY: number }
  | { op: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { op: 'type'; text: string }
  | { op: 'key'; code: number; flags: number }

export class MacInput {
  constructor(private readonly helperPath: string | null) {}

  get available(): boolean {
    return Boolean(this.helperPath && existsSync(this.helperPath))
  }

  run<T = { ok: true }>(req: InputRequest, timeoutMs = 15_000): Promise<T> {
    const path = this.helperPath
    if (!path || !existsSync(path)) return Promise.reject(new Error('The computer-use helper isn’t in this build.'))
    return new Promise((done, fail) => {
      execFile(path, [JSON.stringify(req)], { timeout: timeoutMs, maxBuffer: 1024 * 1024, env: {} }, (err, stdout, stderr) => {
        if (err) return fail(new Error((stderr?.toString() || err.message).trim().slice(0, 500)))
        try {
          done(JSON.parse(stdout.toString().trim() || 'null') as T)
        } catch {
          fail(new Error('The computer-use helper gave an answer that isn’t JSON.'))
        }
      })
    })
  }

  frontmost(): Promise<AppIdentity> {
    return this.run<AppIdentity>({ op: 'frontmost' })
  }

  appAt(x: number, y: number): Promise<AppIdentity> {
    return this.run<AppIdentity>({ op: 'appAt', x, y })
  }

  activate(pid: number): Promise<AppIdentity> {
    return this.run<AppIdentity>({ op: 'activate', pid })
  }
}
