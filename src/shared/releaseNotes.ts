// "What's new" (Stage 30): which release notes to show. The notes are in
// release-notes/<version>.md, bundled with the app. Kept free of the DOM so
// it can be unit-tested.

import { isNewer, isVersion } from './version'

export interface ReleaseNote {
  version: string
  text: string
}

/** Notes from files named like "release-notes/0.30.0.md", newest first. */
export function parseNotes(files: Record<string, string>): ReleaseNote[] {
  return Object.entries(files)
    .map(([path, text]) => ({ version: path.split('/').pop()!.replace(/\.md$/, ''), text: text.trim() }))
    .filter((n) => isVersion(n.version) && n.text)
    .sort((a, b) => (isNewer(a.version, b.version) ? -1 : isNewer(b.version, a.version) ? 1 : 0))
}

/**
 * The notes to show after an update: every version after the last one you
 * saw, up to this one (newest first). If it isn't known which you saw last,
 * this version's only.
 */
export function notesSince(notes: ReleaseNote[], lastSeen: string | null, current: string): ReleaseNote[] {
  const upToNow = notes.filter((n) => !isNewer(n.version, current))
  if (!lastSeen || !isVersion(lastSeen)) return upToNow.filter((n) => n.version === current)
  return upToNow.filter((n) => isNewer(n.version, lastSeen))
}
