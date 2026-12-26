// Finding text for find-in-chat. Kept free of the DOM so it can be unit-tested.

/** Start offsets of every match of `query` in `text`, ignoring case, without overlaps. */
export function findMatches(text: string, query: string): number[] {
  if (!query) return []
  const hay = text.toLocaleLowerCase()
  const needle = query.toLocaleLowerCase()
  // Lower-casing can change length for a few characters; then offsets wouldn't line up, so match exactly.
  const exact = hay.length !== text.length || needle.length !== query.length
  const h = exact ? text : hay
  const n = exact ? query : needle
  const out: number[] = []
  for (let i = h.indexOf(n); i !== -1; i = h.indexOf(n, i + n.length)) out.push(i)
  return out
}

/** The next index when stepping through `count` matches, wrapping round. */
export function stepIndex(current: number, count: number, direction: 1 | -1): number {
  if (count === 0) return -1
  if (current < 0) return direction === 1 ? 0 : count - 1
  return (current + direction + count) % count
}
