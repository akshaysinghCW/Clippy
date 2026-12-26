// Line diffs for edit steps and approval cards (Stage 18). Kept free of the
// DOM so it can be unit-tested.

import { diffLines } from 'diff'

export type DiffRow =
  | { type: 'same' | 'add' | 'del'; text: string }
  /** Unchanged lines left out of a long stretch. */
  | { type: 'gap'; count: number }

/** Lines of context kept around each change. */
export const CONTEXT_LINES = 3

/** The line-by-line difference between two texts, with long unchanged stretches folded. */
export function lineDiff(before: string, after: string, context = CONTEXT_LINES): DiffRow[] {
  const rows: { type: 'same' | 'add' | 'del'; text: string }[] = []
  for (const part of diffLines(before, after)) {
    const lines = part.value.replace(/\n$/, '').split('\n')
    const type = part.added ? 'add' : part.removed ? 'del' : 'same'
    for (const text of lines) rows.push({ type, text })
  }
  // Keep `context` unchanged lines either side of each change; fold the rest.
  const keep = rows.map((r) => r.type !== 'same')
  rows.forEach((r, i) => {
    if (r.type === 'same') return
    for (let j = Math.max(0, i - context); j <= Math.min(rows.length - 1, i + context); j++) keep[j] = true
  })
  const out: DiffRow[] = []
  let gap = 0
  rows.forEach((r, i) => {
    if (keep[i]) {
      if (gap) out.push({ type: 'gap', count: gap })
      gap = 0
      out.push(r)
    } else gap++
  })
  if (gap) out.push({ type: 'gap', count: gap })
  return out
}

/** How many lines were added and removed. */
export function diffStats(rows: DiffRow[]): { added: number; removed: number } {
  return {
    added: rows.filter((r) => r.type === 'add').length,
    removed: rows.filter((r) => r.type === 'del').length
  }
}
