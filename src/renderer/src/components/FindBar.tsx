import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { findMatches, stepIndex } from '@shared/findText'

export interface FindBarHandle {
  focus: () => void
  step: (direction: 1 | -1) => void
}

interface Props {
  /** Selector for the element to search (the chat). */
  container: string
  /** Changes when the chat's content changes, so matches are found again. */
  contentKey: unknown
  onClose: () => void
}

const ALL = 'find-all'
const CURRENT = 'find-current'

function clearHighlights(): void {
  CSS.highlights?.delete(ALL)
  CSS.highlights?.delete(CURRENT)
}

/** Text ranges matching `query` in the visible text under `root`. Closed step details are skipped. */
function rangesFor(root: Element, query: string): Range[] {
  const ranges: Range[] = []
  if (!query) return ranges
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement
    if (!parent || !parent.checkVisibility()) continue
    for (const start of findMatches(node.data, query)) {
      const r = document.createRange()
      r.setStart(node, start)
      r.setEnd(node, start + query.length)
      ranges.push(r)
    }
  }
  return ranges
}

/** Find in chat (⌘F): highlights every match and steps through them. */
export const FindBar = forwardRef<FindBarHandle, Props>(function FindBar({ container, contentKey, onClose }, ref) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(-1)
  const [count, setCount] = useState(0)
  const ranges = useRef<Range[]>([])
  const input = useRef<HTMLInputElement>(null)

  const show = useCallback((i: number) => {
    const r = ranges.current[i]
    if (r && CSS.highlights) CSS.highlights.set(CURRENT, new Highlight(r))
    r?.startContainer.parentElement?.scrollIntoView({ block: 'center' })
  }, [])

  // Find again when the query or the chat changes.
  useEffect(() => {
    const root = document.querySelector(container)
    ranges.current = root ? rangesFor(root, query) : []
    setCount(ranges.current.length)
    if (CSS.highlights) {
      if (ranges.current.length) CSS.highlights.set(ALL, new Highlight(...ranges.current))
      else clearHighlights()
    }
    const first = ranges.current.length ? 0 : -1
    setIndex(first)
    if (first === 0) show(0)
  }, [query, container, contentKey, show])

  useEffect(() => clearHighlights, [])

  const step = useCallback(
    (direction: 1 | -1) => {
      const next = stepIndex(index, ranges.current.length, direction)
      setIndex(next)
      if (next >= 0) show(next)
    },
    [index, show]
  )

  useImperativeHandle(ref, () => ({ focus: () => input.current?.select(), step }), [step])

  useEffect(() => {
    input.current?.focus()
  }, [])

  return (
    <div className="find-bar" role="search">
      <input
        ref={input}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            step(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
          }
        }}
        placeholder="Find in chat"
        aria-label="Find in chat"
      />
      <span className="find-count" aria-live="polite">
        {query ? (count ? `${index + 1} of ${count}` : 'No matches') : ''}
      </span>
      <button onClick={() => step(-1)} disabled={!count} aria-label="Previous match" title="Previous (⇧⌘G)">
        ↑
      </button>
      <button onClick={() => step(1)} disabled={!count} aria-label="Next match" title="Next (⌘G)">
        ↓
      </button>
      <button className="link" onClick={onClose}>
        Done
      </button>
    </div>
  )
})
