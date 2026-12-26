// Computer use (Stage 25): carries out the agent's screenshots, clicks and
// keystrokes, checking each against the apps it must never act on. Kept free
// of Electron (the screen capture and the input helper are passed in) so it
// can be tested.

import {
  blockedApp,
  isLookOnly,
  MAX_TYPE_CHARS,
  parseKeyCombo,
  pointIn,
  refusedCombo,
  toScreen,
  type AppIdentity,
  type ComputerAction,
  type ComputerSettings
} from '@shared/computerUse'
import type { InputRequest } from './macInput'

export interface ScreenShot {
  /** JPEG bytes. */
  jpeg: Buffer
  /** Its size in pixels: the coordinates the agent uses. */
  width: number
  height: number
  /** Screenshot pixels per screen point, and where the display starts (in global points). */
  scale: number
  originX: number
  originY: number
  at: number
}

export interface InputHelper {
  run(req: InputRequest): Promise<unknown>
  frontmost(): Promise<AppIdentity>
  appAt(x: number, y: number): Promise<AppIdentity>
  activate(pid: number): Promise<AppIdentity>
}

export interface ControllerDeps {
  input: InputHelper
  capture(): Promise<ScreenShot>
  settings(): ComputerSettings
  /** This app's process, whose windows are off limits. */
  ownPid: number
  /** Time for the screen to settle after an action, before the next screenshot. */
  settleMs?: number
  /** Before and after this app sends events itself (to tell its own Esc apart from the user's). */
  sending?(busy: boolean): void
}

export interface ActionResult {
  text: string
  /** A screenshot to send back (base64 JPEG), unless something off limits came forward. */
  image?: string
  isError?: boolean
}

/** Height of the menu bar, in points: clicks there go to the front app's menus. */
const MENU_BAR = 30

export class ComputerController {
  private shot: ScreenShot | null = null
  /** The app the agent last clicked into: typing and keys go there. */
  private target: AppIdentity | null = null

  constructor(private readonly deps: ControllerDeps) {}

  get lastShot(): ScreenShot | null {
    return this.shot
  }

  private refuse(text: string): ActionResult {
    return { text: `Refused: ${text}`, isError: true }
  }

  private blocked(app: AppIdentity): string | null {
    return blockedApp(app, this.deps.settings(), this.deps.ownPid)
  }

  private async screenshot(prefix = ''): Promise<ActionResult> {
    this.shot = await this.deps.capture()
    // What's in front now: if it's off limits, nothing of it is sent.
    const front = await this.deps.input.frontmost().catch(() => null)
    const rule = front ? this.blocked(front) : null
    if (rule && rule !== 'Clippy') {
      return {
        text: `${prefix}${rule} is in front, which computer use doesn't look at or act on, so no screenshot was sent. Ask the user to switch to another app.`,
        isError: true
      }
    }
    return {
      text: `${prefix}Screenshot of the main display, ${this.shot.width}×${this.shot.height}. Coordinates for actions are pixels in this image. Clippy's own windows are hidden from it.`,
      image: this.shot.jpeg.toString('base64')
    }
  }

  /** Bring the target app forward (approving in Clippy brings Clippy forward), then check it. */
  private async focusTarget(): Promise<AppIdentity | ActionResult> {
    let app = this.target
    if (!app) {
      const front = await this.deps.input.frontmost()
      if (front.pid === this.deps.ownPid) return this.refuse('click into the app you want to use first, so keys and text go to it.')
      app = front
    }
    const rule = this.blocked(app)
    if (rule) return this.refuse(`computer use never acts on ${rule}.`)
    if (app.pid) {
      const front = await this.deps.input.activate(app.pid).catch(() => null)
      if (front && front.pid !== app.pid) return this.refuse(`${app.name ?? 'That app'} couldn’t be brought to the front.`)
    }
    return app
  }

  /** The app at a screenshot point, checked; or why it can't be used. */
  private async appAtPoint(x: unknown, y: unknown): Promise<{ app: AppIdentity; screen: { x: number; y: number } } | ActionResult> {
    const p = pointIn(this.shot, x, y)
    if ('error' in p) return this.refuse(p.error)
    const screen = toScreen(this.shot!, p)
    let app = await this.deps.input.appAt(screen.x, screen.y)
    if (!app.pid && screen.y - this.shot!.originY < MENU_BAR) {
      // The menu bar belongs to the app in front: make that the target first.
      const focused = await this.focusTarget()
      if ('text' in focused) return focused
      app = focused
    }
    const rule = this.blocked(app)
    if (rule) return this.refuse(`that point is on ${rule}, which computer use never acts on.`)
    return { app, screen }
  }

  private async send(req: InputRequest): Promise<void> {
    this.deps.sending?.(true)
    try {
      await this.deps.input.run(req)
    } finally {
      this.deps.sending?.(false)
    }
  }

  private async after(what: string): Promise<ActionResult> {
    await new Promise((r) => setTimeout(r, this.deps.settleMs ?? 500))
    return this.screenshot(`${what}. `)
  }

  /** Carry out one action. Errors become results the agent can read. */
  async act(action: ComputerAction, input: Record<string, unknown>): Promise<ActionResult> {
    try {
      if (!this.deps.settings().enabled) return this.refuse('computer use is off in Settings.')
      if (isLookOnly(action)) {
        if (action === 'wait') {
          const s = typeof input.seconds === 'number' ? Math.min(Math.max(input.seconds, 0), 10) : 1
          await new Promise((r) => setTimeout(r, s * 1000))
        }
        return await this.screenshot()
      }
      if (!this.shot) return this.refuse('take a screenshot first, so the coordinates mean something.')
      switch (action) {
        case 'click':
        case 'double_click':
        case 'right_click':
        case 'move': {
          const at = await this.appAtPoint(input.x, input.y)
          if ('text' in at) return at
          if (at.app.pid && at.app.pid !== this.deps.ownPid) await this.deps.input.activate(at.app.pid).catch(() => null)
          if (action === 'move') await this.send({ op: 'move', ...at.screen })
          else await this.send({ op: 'click', ...at.screen, button: action === 'right_click' ? 'right' : 'left', count: action === 'double_click' ? 2 : 1 })
          if (at.app.pid) this.target = at.app
          return await this.after(`Done: ${action.replace('_', '-')} in ${at.app.name ?? 'the desktop'}`)
        }
        case 'drag': {
          const from = await this.appAtPoint(input.x, input.y)
          if ('text' in from) return from
          const to = await this.appAtPoint(input.to_x, input.to_y)
          if ('text' in to) return to
          await this.send({ op: 'drag', ...from.screen, toX: to.screen.x, toY: to.screen.y })
          if (from.app.pid) this.target = from.app
          return await this.after('Done: dragged')
        }
        case 'scroll': {
          const at = await this.appAtPoint(input.x, input.y)
          if ('text' in at) return at
          const amount = typeof input.amount === 'number' ? Math.min(Math.max(Math.round(input.amount), 1), 30) : 5
          const dir = input.direction
          const dy = dir === 'up' ? amount : dir === 'down' || dir === undefined ? -amount : 0
          const dx = dir === 'left' ? amount : dir === 'right' ? -amount : 0
          if (!dx && !dy) return this.refuse('scroll up, down, left or right.')
          await this.send({ op: 'scroll', ...at.screen, dx, dy })
          return await this.after(`Done: scrolled ${typeof dir === 'string' ? dir : 'down'}`)
        }
        case 'type': {
          const text = typeof input.text === 'string' ? input.text : ''
          if (!text) return this.refuse('give the text to type.')
          if (text.length > MAX_TYPE_CHARS) return this.refuse(`type at most ${MAX_TYPE_CHARS} characters at a time.`)
          const app = await this.focusTarget()
          if ('text' in app) return app
          await this.send({ op: 'type', text })
          return await this.after(`Done: typed into ${app.name ?? 'the app in front'}`)
        }
        case 'key': {
          const keys = typeof input.keys === 'string' ? input.keys : ''
          const refused = refusedCombo(keys)
          if (refused) return this.refuse(refused)
          const k = parseKeyCombo(keys)
          if ('error' in k) return this.refuse(k.error)
          const app = await this.focusTarget()
          if ('text' in app) return app
          await this.send({ op: 'key', ...k })
          return await this.after(`Done: pressed ${keys} in ${app.name ?? 'the app in front'}`)
        }
      }
      return this.refuse('unknown action.')
    } catch (err) {
      return { text: `That didn’t work: ${(err as Error).message}`, isError: true }
    }
  }

  /** A new chat starts with no target app and no screenshot. */
  reset(): void {
    this.shot = null
    this.target = null
  }
}
