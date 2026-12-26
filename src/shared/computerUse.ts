// Computer use (Stage 25): the agent taking screenshots and using the mouse
// and keyboard in other Mac apps, through the app's own tools. Kept free of
// Electron and the DOM so it can be unit-tested and used by the UI.

/** The app's computer-use tools are named mcp__computer__<action>. */
export const COMPUTER_SERVER = 'computer'
export const COMPUTER_PREFIX = `mcp__${COMPUTER_SERVER}__`

export type ComputerAction = 'screenshot' | 'click' | 'double_click' | 'right_click' | 'move' | 'drag' | 'scroll' | 'type' | 'key' | 'wait'
export const COMPUTER_ACTIONS: readonly ComputerAction[] = ['screenshot', 'click', 'double_click', 'right_click', 'move', 'drag', 'scroll', 'type', 'key', 'wait']

export function computerAction(tool: string): ComputerAction | null {
  if (!tool.startsWith(COMPUTER_PREFIX)) return null
  const a = tool.slice(COMPUTER_PREFIX.length) as ComputerAction
  return COMPUTER_ACTIONS.includes(a) ? a : null
}

/** Actions that only look (they never need more than a first, per-chat consent). */
export function isLookOnly(action: ComputerAction): boolean {
  return action === 'screenshot' || action === 'wait'
}

export interface ComputerSettings {
  /** Off by default. */
  enabled: boolean
  /** More apps it must never act on: names or bundle ids, added by you. */
  blockedApps: string[]
}

export const DEFAULT_COMPUTER: ComputerSettings = { enabled: false, blockedApps: [] }

export function parseComputerSettings(raw: unknown): ComputerSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const apps = Array.isArray(r.blockedApps)
    ? [...new Set(r.blockedApps.filter((a): a is string => typeof a === 'string').map((a) => a.trim()).filter((a) => a && a.length <= 120))].slice(0, 100)
    : []
  return { enabled: r.enabled === true, blockedApps: apps }
}

/**
 * Apps computer use never acts on: this app, system settings and password
 * prompts, password stores, and apps that run commands (typing into those
 * would get around the sandbox).
 */
export const ALWAYS_BLOCKED: readonly { name: string; bundleIds: string[] }[] = [
  { name: 'Clippy', bundleIds: ['com.akshaysingh.clippy', 'com.github.Electron'] },
  { name: 'System Settings', bundleIds: ['com.apple.systempreferences', 'com.apple.Settings', 'com.apple.settings.PrivacySecurity.extension'] },
  { name: 'Password prompts', bundleIds: ['com.apple.SecurityAgent', 'com.apple.loginwindow', 'com.apple.coreservices.uiagent', 'com.apple.LocalAuthentication.UIAgent'] },
  { name: 'Keychain Access', bundleIds: ['com.apple.keychainaccess'] },
  { name: 'Passwords', bundleIds: ['com.apple.Passwords'] },
  { name: '1Password', bundleIds: ['com.1password.1password', 'com.agilebits.onepassword7', 'com.agilebits.onepassword-osx'] },
  { name: 'Bitwarden', bundleIds: ['com.bitwarden.desktop'] },
  { name: 'LastPass', bundleIds: ['com.lastpass.LastPass'] },
  { name: 'Dashlane', bundleIds: ['com.dashlane.Dashlane', 'com.dashlane.dashlanephonefinal'] },
  { name: 'Terminal', bundleIds: ['com.apple.Terminal'] },
  { name: 'iTerm', bundleIds: ['com.googlecode.iterm2'] },
  { name: 'Warp', bundleIds: ['dev.warp.Warp-Stable', 'dev.warp.Warp'] },
  { name: 'Ghostty', bundleIds: ['com.mitchellh.ghostty'] },
  { name: 'kitty', bundleIds: ['net.kovidgoyal.kitty'] },
  { name: 'Alacritty', bundleIds: ['org.alacritty'] },
  { name: 'Script Editor', bundleIds: ['com.apple.ScriptEditor2'] },
  { name: 'Automator', bundleIds: ['com.apple.Automator'] },
  { name: 'Shortcuts', bundleIds: ['com.apple.shortcuts'] }
]

export interface AppIdentity {
  bundleId: string | null
  name: string | null
  /** The process that owns the window, to recognise this app's own windows. */
  pid?: number | null
}

/** The name of the rule that keeps computer use away from this app, or null if it may act on it. */
export function blockedApp(app: AppIdentity, settings: ComputerSettings, ownPid?: number): string | null {
  if (ownPid !== undefined && app.pid === ownPid) return 'Clippy'
  const id = (app.bundleId ?? '').toLowerCase()
  const name = (app.name ?? '').toLowerCase()
  for (const b of ALWAYS_BLOCKED) {
    if (b.bundleIds.some((x) => x.toLowerCase() === id) || b.name.toLowerCase() === name) return b.name
  }
  for (const b of settings.blockedApps) {
    const x = b.toLowerCase()
    if (x === id || x === name) return b
  }
  return null
}

// ——— Keys ———

/** macOS virtual key codes (ANSI layout) for keys the agent can press. */
export const KEY_CODES: Readonly<Record<string, number>> = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17,
  '1': 18, '2': 19, '3': 20, '4': 21, '6': 22, '5': 23, '=': 24, '9': 25, '7': 26, '-': 27, '8': 28, '0': 29,
  ']': 30, o: 31, u: 32, '[': 33, i: 34, p: 35, l: 37, j: 38, "'": 39, k: 40, ';': 41, '\\': 42, ',': 43, '/': 44,
  n: 45, m: 46, '.': 47, '`': 50,
  return: 36, enter: 36, tab: 48, space: 49, backspace: 51, delete: 51, escape: 53, esc: 53,
  forwarddelete: 117, home: 115, end: 119, pageup: 116, pagedown: 121,
  left: 123, right: 124, down: 125, up: 126,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111
}

export const MODIFIER_FLAGS: Readonly<Record<string, number>> = {
  cmd: 0x100000, command: 0x100000, super: 0x100000, meta: 0x100000,
  shift: 0x20000,
  alt: 0x80000, option: 0x80000, opt: 0x80000,
  ctrl: 0x40000, control: 0x40000,
  fn: 0x800000
}

/** "cmd+shift+t" → the key code and modifier flags, or why it isn't a key. */
export function parseKeyCombo(combo: string): { code: number; flags: number } | { error: string } {
  const parts = combo.trim().toLowerCase().split(/\s*\+\s*/).filter(Boolean)
  if (!parts.length || parts.length > 5) return { error: 'Name a key, like "return" or "cmd+s".' }
  let flags = 0
  for (const m of parts.slice(0, -1)) {
    const f = MODIFIER_FLAGS[m]
    if (f === undefined) return { error: `"${m}" isn’t a modifier (use cmd, shift, alt or ctrl).` }
    flags |= f
  }
  const key = parts[parts.length - 1]!
  const code = KEY_CODES[key]
  if (code === undefined) return { error: `"${key}" isn’t a key this tool knows. For text, use the type action.` }
  return { code, flags }
}

/** Key combinations refused even with approval: they'd end the session, lock the Mac or open a terminal-like tool. */
export function refusedCombo(combo: string): string | null {
  const c = combo.trim().toLowerCase().replace(/\s+/g, '').replace(/command|super|meta/g, 'cmd').replace(/control/g, 'ctrl').replace(/option|opt/g, 'alt')
  const keys = new Set(c.split('+'))
  const has = (...k: string[]): boolean => k.every((x) => keys.has(x)) && keys.size === k.length
  if (has('cmd', 'ctrl', 'q')) return 'It would lock the Mac.'
  if (has('cmd', 'shift', 'q') || has('cmd', 'alt', 'shift', 'q')) return 'It would log you out.'
  if (has('cmd', 'alt', 'escape') || has('cmd', 'alt', 'esc')) return 'It would open Force Quit.'
  return null
}

// ——— Inputs ———

export interface Shot {
  width: number
  height: number
}

const int = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null)

/** A point inside the latest screenshot, or why not. */
export function pointIn(shot: Shot | null, x: unknown, y: unknown): { x: number; y: number } | { error: string } {
  if (!shot) return { error: 'Take a screenshot first, so the coordinates mean something.' }
  const px = int(x)
  const py = int(y)
  if (px === null || py === null) return { error: 'Give x and y as numbers, in the latest screenshot’s pixels.' }
  if (px < 0 || py < 0 || px >= shot.width || py >= shot.height) {
    return { error: `(${px}, ${py}) is outside the screenshot, which is ${shot.width}×${shot.height}.` }
  }
  return { x: px, y: py }
}

export const MAX_TYPE_CHARS = 2000

/** A short description of an action, for approval cards and steps: "Click at (412, 230)". */
export function describeAction(action: ComputerAction, input: Record<string, unknown>): string {
  const at = (x: unknown, y: unknown): string => `(${int(x) ?? '?'}, ${int(y) ?? '?'})`
  switch (action) {
    case 'screenshot':
      return 'Take a screenshot'
    case 'click':
      return `Click at ${at(input.x, input.y)}`
    case 'double_click':
      return `Double-click at ${at(input.x, input.y)}`
    case 'right_click':
      return `Right-click at ${at(input.x, input.y)}`
    case 'move':
      return `Move the pointer to ${at(input.x, input.y)}`
    case 'drag':
      return `Drag from ${at(input.x, input.y)} to ${at(input.to_x, input.to_y)}`
    case 'scroll':
      return `Scroll ${typeof input.direction === 'string' ? input.direction : 'down'} at ${at(input.x, input.y)}`
    case 'type': {
      const t = typeof input.text === 'string' ? input.text : ''
      return `Type “${t.length > 80 ? `${t.slice(0, 80)}…` : t}”`
    }
    case 'key':
      return `Press ${typeof input.keys === 'string' ? input.keys : 'a key'}`
    case 'wait':
      return 'Wait, then take a screenshot'
  }
}

/** Scale between the screenshot (what the agent sees) and the screen (points). */
export function toScreen(shot: Shot & { scale: number; originX: number; originY: number }, p: { x: number; y: number }): { x: number; y: number } {
  return { x: shot.originX + p.x / shot.scale, y: shot.originY + p.y / shot.scale }
}
