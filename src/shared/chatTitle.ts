// A chat's title as people see it (Round 6 of the UI work): tidy and
// sentence-like, even when the first message was a command or a quote.

/**
 * Collapses spaces and typed escapes (a literal \n or \t), drops quotes and
 * markdown marks around it, starts with a capital letter, and cuts long ones
 * with an ellipsis. Empty becomes "New chat".
 */
export function cleanTitle(raw: string, max = 80): string {
  let t = raw
    .replace(/\\[ntr]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s"'\u201c\u201d\u2018\u2019`>*#-]+/, '')
    .replace(/["'\u201c\u201d\u2018\u2019`]+$/, '')
    .trim()
  if (!t) return 'New chat'
  // A capital first letter, but leave words like "iPhone" or "macOS" alone.
  if (/^\p{Ll}(?!\p{Lu})/u.test(t)) t = t[0]!.toUpperCase() + t.slice(1)
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}\u2026` : t
}
