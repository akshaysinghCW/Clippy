import { existsSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  blockedApp,
  computerAction,
  describeAction,
  parseComputerSettings,
  parseKeyCombo,
  pointIn,
  refusedCombo,
  toScreen,
  type AppIdentity
} from '../src/shared/computerUse'
import { ComputerController, type InputHelper, type ScreenShot } from '../src/main/computer/controller'
import { MacInput } from '../src/main/computer/macInput'
import { decideToolCall, type ModeContext } from '../src/main/agent/modePolicy'
import { NO_GUARDRAILS } from '../src/shared/guardrails'
import type { InputRequest } from '../src/main/computer/macInput'

const OWN = 4242
const on = { enabled: true, blockedApps: ['Mail'] }

describe('computer use rules', () => {
  it('know the tools and the apps it never touches', () => {
    expect(computerAction('mcp__computer__click')).toBe('click')
    expect(computerAction('mcp__computer__format_disk')).toBeNull()
    expect(computerAction('mcp__github__click')).toBeNull()
    expect(blockedApp({ bundleId: 'com.apple.Terminal', name: 'Terminal' }, on)).toBe('Terminal')
    expect(blockedApp({ bundleId: 'com.1password.1password', name: '1Password 8' }, on)).toBe('1Password')
    expect(blockedApp({ bundleId: 'com.apple.mail', name: 'Mail' }, on)).toBe('Mail')
    expect(blockedApp({ bundleId: 'com.apple.TextEdit', name: 'TextEdit', pid: 7 }, on, OWN)).toBeNull()
    expect(blockedApp({ bundleId: 'x', name: 'Anything', pid: OWN }, on, OWN)).toBe('Clippy')
    expect(parseComputerSettings({ enabled: 'yes', blockedApps: [' Mail ', 3, 'Mail'] })).toEqual({ enabled: false, blockedApps: ['Mail'] })
  })

  it('parse keys and refuse dangerous combinations', () => {
    expect(parseKeyCombo('cmd+shift+t')).toEqual({ code: 17, flags: 0x100000 | 0x20000 })
    expect(parseKeyCombo('Return')).toEqual({ code: 36, flags: 0 })
    expect(parseKeyCombo('hyper+x')).toHaveProperty('error')
    expect(parseKeyCombo('cmd+é')).toHaveProperty('error')
    expect(refusedCombo('ctrl+cmd+q')).toMatch(/lock/)
    expect(refusedCombo('command + shift + q')).toMatch(/log you out/)
    expect(refusedCombo('cmd+q')).toBeNull()
  })

  it('check points against the latest screenshot and map them to the screen', () => {
    expect(pointIn(null, 1, 1)).toHaveProperty('error')
    expect(pointIn({ width: 100, height: 50 }, 100, 10)).toHaveProperty('error')
    expect(pointIn({ width: 100, height: 50 }, 10.4, 20.6)).toEqual({ x: 10, y: 21 })
    expect(toScreen({ width: 1280, height: 800, scale: 0.5, originX: 0, originY: 0 }, { x: 640, y: 400 })).toEqual({ x: 1280, y: 800 })
    expect(describeAction('drag', { x: 1, y: 2, to_x: 3, to_y: 4 })).toBe('Drag from (1, 2) to (3, 4)')
    expect(describeAction('type', { text: 'hello' })).toBe('Type “hello”')
  })
})

describe('the mode policy', () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-cu-')))
  const ctx = (over: Partial<ModeContext> = {}): ModeContext => ({ folder, plansDir: join(folder, 'p'), planActive: false, safe: false, shell: false, networkAsk: false, computer: true, ...over })
  it('refuses computer use when it’s off, in safe and plan mode (except looking), and when the team turns it off', () => {
    expect(decideToolCall(ctx(), 'mcp__computer__click', { x: 1, y: 1 }).decision).toBe('check-approval')
    expect(decideToolCall(ctx({ computer: false }), 'mcp__computer__screenshot', {}).decision).toBe('refuse')
    expect(decideToolCall(ctx({ safe: true }), 'mcp__computer__type', { text: 'x' }).decision).toBe('refuse')
    expect(decideToolCall(ctx({ safe: true }), 'mcp__computer__screenshot', {}).decision).toBe('check-approval')
    expect(decideToolCall(ctx({ planActive: true }), 'mcp__computer__click', {}).decision).toBe('refuse')
    const team = ctx({ guardrails: { ...NO_GUARDRAILS, blockedTools: ['Computer'] }, teamName: 'T' })
    expect(decideToolCall(team, 'mcp__computer__screenshot', {})).toMatchObject({ decision: 'refuse', reason: expect.stringMatching(/computer use is turned off/) })
  })
})

describe('the controller', () => {
  const textedit: AppIdentity = { bundleId: 'com.apple.TextEdit', name: 'TextEdit', pid: 11 }
  const terminal: AppIdentity = { bundleId: 'com.apple.Terminal', name: 'Terminal', pid: 12 }
  const own: AppIdentity = { bundleId: 'com.github.Electron', name: 'Clippy', pid: OWN }

  function setup(opts: { at?: (x: number, y: number) => AppIdentity; front?: AppIdentity; enabled?: boolean } = {}) {
    const sent: InputRequest[] = []
    let front = opts.front ?? own
    const input: InputHelper = {
      run: async (req) => void sent.push(req),
      frontmost: async () => front,
      appAt: async (x, y) => (opts.at ?? (() => textedit))(x, y),
      activate: async (pid) => {
        front = [textedit, terminal, own].find((a) => a.pid === pid) ?? front
        return front
      }
    }
    const shot: ScreenShot = { jpeg: Buffer.from('jpeg'), width: 1280, height: 800, scale: 1280 / 1440, originX: 0, originY: 0, at: 1 }
    const c = new ComputerController({ input, capture: async () => shot, settings: () => ({ enabled: opts.enabled ?? true, blockedApps: [] }), ownPid: OWN, settleMs: 0 })
    return { c, sent, setFront: (a: AppIdentity) => (front = a) }
  }

  it('needs a screenshot first, then clicks at the matching screen point and returns a new screenshot', async () => {
    const { c, sent } = setup()
    expect((await c.act('click', { x: 10, y: 10 })).isError).toBe(true)
    const shot = await c.act('screenshot', {})
    expect(shot.image).toBe(Buffer.from('jpeg').toString('base64'))
    expect(shot.text).toMatch(/1280×800/)
    const r = await c.act('click', { x: 640, y: 400 })
    expect(r.isError).toBeUndefined()
    expect(r.image).toBeTruthy()
    expect(sent).toEqual([{ op: 'click', x: 720, y: 450, button: 'left', count: 1 }])
  })

  it('refuses points on off-limits apps, and this app’s own windows', async () => {
    const { c, sent } = setup({ at: (x) => (x < 100 ? terminal : own) })
    await c.act('screenshot', {})
    expect((await c.act('click', { x: 10, y: 300 })).text).toMatch(/Terminal/)
    expect((await c.act('double_click', { x: 500, y: 300 })).text).toMatch(/Clippy/)
    expect((await c.act('drag', { x: 500, y: 300, to_x: 10, to_y: 300 })).isError).toBe(true)
    expect(sent).toEqual([])
  })

  it('types into the app last clicked into, bringing it back to the front first', async () => {
    const { c, sent } = setup()
    await c.act('screenshot', {})
    // Nothing clicked yet, and Clippy is in front (you just approved): refused.
    expect((await c.act('type', { text: 'hi' })).text).toMatch(/click into the app/)
    await c.act('click', { x: 600, y: 300 })
    const r = await c.act('type', { text: 'Hello\nworld' })
    expect(r.text).toMatch(/typed into TextEdit/)
    expect(sent.at(-1)).toEqual({ op: 'type', text: 'Hello\nworld' })
    expect((await c.act('key', { keys: 'cmd+s' })).text).toMatch(/pressed cmd\+s in TextEdit/)
    expect(sent.at(-1)).toEqual({ op: 'key', code: 1, flags: 0x100000 })
    expect((await c.act('key', { keys: 'ctrl+cmd+q' })).isError).toBe(true)
    expect((await c.act('type', { text: 'x'.repeat(2001) })).isError).toBe(true)
  })

  it('sends no screenshot while an off-limits app is in front, and does nothing when off', async () => {
    const s = setup({ front: terminal })
    const r = await s.c.act('screenshot', {})
    expect(r.image).toBeUndefined()
    expect(r.text).toMatch(/Terminal is in front/)
    const off = setup({ enabled: false })
    expect((await off.c.act('screenshot', {})).text).toMatch(/off in Settings/)
  })
})

const helper = join(__dirname, '..', 'native', 'bin', 'cu-helper')
describe.skipIf(!existsSync(helper))('the macOS helper (read-only requests)', () => {
  it('says which app is in front and which app is at a point', async () => {
    const m = new MacInput(helper)
    const front = await m.frontmost()
    expect(front).toHaveProperty('pid')
    expect(await m.appAt(-100000, -100000)).toEqual({ bundleId: null, name: 'Desktop', pid: null })
    await expect(m.run({ op: 'nope' } as never)).rejects.toThrow(/Unknown request/)
  })
})
