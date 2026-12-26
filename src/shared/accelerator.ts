// Global shortcuts as Electron accelerators ("Command+Alt+Shift+S"). Shared so
// the UI can record one from a key press and the main process can check it.

export interface KeyPress {
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export const DEFAULT_CAPTURE_SHORTCUT = 'Command+Alt+Shift+S'

const NAMED: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Escape: 'Escape',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Backquote: '`'
}

/** The key part of an accelerator for `KeyboardEvent.code`, or null for modifiers and unsupported keys. */
export function keyName(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code)
  if (m) return m[1]!
  m = /^Digit([0-9])$/.exec(code)
  if (m) return m[1]!
  m = /^F([1-9]|1[0-9]|2[0-4])$/.exec(code)
  if (m) return code
  return NAMED[code] ?? null
}

const MODIFIERS = ['Command', 'Control', 'Alt', 'Shift'] as const
const KEY = /^([A-Z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Enter|Tab|Backspace|Delete|Escape|Up|Down|Left|Right|Home|End|PageUp|PageDown|[-=[\];',./\\`])$/

/**
 * Turn a key press into an accelerator. A global shortcut needs Command,
 * Control or Option (Shift alone isn't enough) unless the key is F1–F24.
 * Returns an explanation instead when the press can't be used.
 */
export function acceleratorFromKey(e: KeyPress): { accelerator: string } | { problem: string } {
  const key = keyName(e.code)
  if (!key) return { problem: 'Press a letter, number, function key or other key, together with modifiers.' }
  const mods = [e.metaKey && 'Command', e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean) as string[]
  const isFunctionKey = /^F\d+$/.test(key)
  if (!isFunctionKey && !(e.metaKey || e.ctrlKey || e.altKey)) {
    return { problem: 'Include Command, Control or Option, so the shortcut doesn’t clash with typing.' }
  }
  return { accelerator: [...mods, key].join('+') }
}

/** True if `s` is an accelerator `acceleratorFromKey` could have made (or "" for off). */
export function isValidAccelerator(s: unknown): s is string {
  if (s === '') return true
  if (typeof s !== 'string' || s.length > 64) return false
  const parts = s.split('+')
  const key = parts.pop()
  if (!key || !KEY.test(key)) return false
  const seen = new Set<string>()
  for (const p of parts) {
    if (!(MODIFIERS as readonly string[]).includes(p) || seen.has(p)) return false
    seen.add(p)
  }
  return /^F\d+$/.test(key) || seen.has('Command') || seen.has('Control') || seen.has('Alt')
}

/** How to show an accelerator on a Mac: ⌘⌥⇧S. */
export function displayAccelerator(s: string): string {
  if (!s) return 'Off'
  const symbols: Record<string, string> = { Command: '⌘', Control: '⌃', Alt: '⌥', Shift: '⇧' }
  const parts = s.split('+')
  const key = parts.pop() ?? ''
  const order = ['Control', 'Alt', 'Shift', 'Command']
  return parts.sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((p) => symbols[p] ?? p).join('') + key
}
