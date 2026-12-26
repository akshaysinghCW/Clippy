import { parseNotes, type ReleaseNote } from '@shared/releaseNotes'

// Bundled with the app at build time, so they need no network.
const files = import.meta.glob('../../../release-notes/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export const RELEASE_NOTES: ReleaseNote[] = parseNotes(files)
