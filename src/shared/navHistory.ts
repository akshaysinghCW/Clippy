// Back and forward through what you've looked at (Stage 29): chats in any
// folder, a new chat in a folder, the Today page, and team shared chats.
// Kept free of the DOM so it can be unit-tested.

export type Place =
  | { kind: 'chat'; chatId: string }
  | { kind: 'new'; folder: string }
  | { kind: 'today' }
  | { kind: 'shared'; sharedId: string }

export interface NavHistory {
  places: Place[]
  index: number
}

export const MAX_PLACES = 100
export const EMPTY_HISTORY: NavHistory = { places: [], index: -1 }

export function samePlace(a: Place | undefined, b: Place | undefined): boolean {
  if (!a || !b || a.kind !== b.kind) return false
  switch (a.kind) {
    case 'chat':
      return a.chatId === (b as typeof a).chatId
    case 'new':
      return a.folder === (b as typeof a).folder
    case 'shared':
      return a.sharedId === (b as typeof a).sharedId
    case 'today':
      return true
  }
}

/** You went somewhere (not by Back or Forward): it's added after where you were, dropping what was ahead. */
export function visit(h: NavHistory, place: Place): NavHistory {
  if (samePlace(h.places[h.index], place)) return h
  // A new chat that got its first message becomes that chat: replace, don't add.
  const current = h.places[h.index]
  if (current?.kind === 'new' && place.kind === 'chat') {
    const places = h.places.slice(0, h.index + 1)
    places[h.index] = place
    return { places, index: h.index }
  }
  const places = [...h.places.slice(0, h.index + 1), place].slice(-MAX_PLACES)
  return { places, index: places.length - 1 }
}

/** Where Back (-1) or Forward (+1) goes, skipping places that are gone; or null if there's nowhere to go. */
export function step(h: NavHistory, by: -1 | 1, exists: (p: Place) => boolean = () => true): { history: NavHistory; place: Place } | null {
  for (let i = h.index + by; i >= 0 && i < h.places.length; i += by) {
    const place = h.places[i]!
    if (exists(place)) return { history: { ...h, index: i }, place }
  }
  return null
}

/** Forget a place (a deleted chat). */
export function forget(h: NavHistory, isGone: (p: Place) => boolean): NavHistory {
  const keep = h.places.map((p) => !isGone(p))
  const places = h.places.filter((_, i) => keep[i])
  const before = keep.slice(0, h.index + 1).filter(Boolean).length
  return { places, index: Math.min(places.length - 1, Math.max(-1, before - 1)) }
}

/** The chat after (+1) or before (-1) the current one in a list, or null. */
export function adjacentChat(ids: string[], current: string | null, by: -1 | 1): string | null {
  if (!ids.length) return null
  const i = current ? ids.indexOf(current) : -1
  if (i === -1) return by === 1 ? ids[0]! : ids[ids.length - 1]!
  const j = i + by
  return j >= 0 && j < ids.length ? ids[j]! : null
}

/** The app's keyboard shortcuts, for the cheat sheet. */
export const SHORTCUTS: readonly { keys: string; what: string }[] = [
  { keys: '⌘K', what: 'Command palette: search chats, go anywhere' },
  { keys: '⌘N', what: 'New chat' },
  { keys: '⌘[ / ⌘]', what: 'Back and forward through chats and pages' },
  { keys: '⌥⌘↓ / ⌥⌘↑', what: 'Next and previous chat in this folder' },
  { keys: '⌘1 / ⌘2', what: 'Chat / Today page' },
  { keys: '⌘L', what: 'Go to the message box' },
  { keys: '⌘F, ⌘G', what: 'Find in the chat, find next' },
  { keys: '⌘O', what: 'Choose a working folder' },
  { keys: '⇧⌘E', what: 'Export the chat as PDF' },
  { keys: '⌘,', what: 'Settings' },
  { keys: '⌘/', what: 'This list' },
  { keys: '/', what: 'Slash commands, in the message box' },
  { keys: 'Hold Right Option', what: 'Talk (if voice is set up)' },
  { keys: 'Esc', what: 'Stop computer use while it runs' }
]
