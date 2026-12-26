import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChatList } from '../../src/renderer/src/components/ChatList'

const noop = (): void => {}
const base = {
  activeId: null, running: false, onOpen: noop, onDelete: noop, onNew: noop, shared: [], teamName: null, projectName: null,
  viewingShared: null, canShare: false, onShare: noop, onUnshare: noop, onOpenShared: noop, onPin: noop, folder: '/work/site'
}

describe('the chat list', () => {
  it('lists a pinned chat once, under Pinned, with a pin icon to unpin it', () => {
    const out = renderToStaticMarkup(
      <ChatList
        {...base}
        chats={[
          { id: 'a', title: 'Pinned here', updatedAt: 1, shared: false, pinned: true },
          { id: 'b', title: 'Not pinned', updatedAt: 1, shared: false }
        ]}
        pinned={[
          { id: 'a', title: 'Pinned here', folder: '/work/site', updatedAt: 1 },
          { id: 'c', title: 'Pinned elsewhere', folder: '/work/books', updatedAt: 1 }
        ]}
      />
    )
    expect(out).not.toMatch(/\\u[0-9a-f]{4}/i)
    expect(out).toContain('aria-label="Unpin: Pinned here"')
    expect(out).toContain('lucide-pin')
    expect(out.match(/Pinned here/g)).toHaveLength(3) // the title, and in the Unpin button's label and tooltip
    expect(out.split('In this folder')[1]).not.toContain('Pinned here')
    expect(out).toContain('Not pinned')
    expect(out).toContain('books')
  })

  it('says so when every chat in the folder is pinned', () => {
    const out = renderToStaticMarkup(
      <ChatList {...base} chats={[{ id: 'a', title: 'Only', updatedAt: 1, shared: false, pinned: true }]} pinned={[{ id: 'a', title: 'Only', folder: '/work/site', updatedAt: 1 }]} />
    )
    expect(out).toContain('Every chat in this folder is pinned.')
  })
})

/** Files under a folder, recursively. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

/** Unicode escapes on a line that aren't inside a JavaScript string, template or regex (so JSX would show them as text). */
function escapesOutsideStrings(line: string): string[] {
  const found: string[] = []
  let quote: string | null = null
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (quote) {
      if (ch === '\\') {
        i++
        continue
      }
      if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`' || ch === '/') {
      // A regex or comment starts with "/": skip the rest of a comment, treat a regex like a string.
      if (ch === '/' && line[i + 1] === '/') break
      if (ch === '/' && !/[(=,:!&|?{};]\s*$/.test(line.slice(0, i))) continue
      quote = ch
      continue
    }
    if (ch === '\\' && /^u[0-9a-fA-F]{4}/.test(line.slice(i + 1))) found.push(line.slice(i, i + 6))
  }
  return found
}

describe('the window’s source', () => {
  it('has no unicode escapes in JSX text, where they’d show as written', () => {
    const problems: string[] = []
    for (const f of files(join(__dirname, '../../src/renderer/src')).filter((p) => p.endsWith('.tsx'))) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, n) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
          // Inside JSX the double quotes of attributes are text too, so check those separately.
          for (const m of line.matchAll(/=\"([^"]*)\"/g)) if (/\\u[0-9a-fA-F]{4}/.test(m[1]!)) problems.push(`${f}:${n + 1}: ${line.trim()}`)
          if (escapesOutsideStrings(line).length) problems.push(`${f}:${n + 1}: ${line.trim()}`)
        })
    }
    expect(problems).toEqual([])
  })
})
