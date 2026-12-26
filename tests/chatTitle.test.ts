import { describe, expect, it } from 'vitest'
import { cleanTitle } from '../src/shared/chatTitle'

describe('cleanTitle', () => {
  it('reads like a sentence', () => {
    expect(cleanTitle('whats the temp in C in chicago today')).toBe('Whats the temp in C in chicago today')
    expect(cleanTitle('  Summarise   the files ')).toBe('Summarise the files')
  })

  it('drops quotes, markdown marks and typed escapes', () => {
    expect(cleanTitle('"Run ls and tell me what\u2019s here"')).toBe('Run ls and tell me what\u2019s here')
    expect(cleanTitle('printf "name,city\\nAna,Chicago"')).toBe('Printf "name,city Ana,Chicago')
    expect(cleanTitle('## Plan for next week')).toBe('Plan for next week')
    expect(cleanTitle("'m testing my team rules")).toBe('M testing my team rules')
  })

  it('leaves words like iPhone alone, and handles empty and long titles', () => {
    expect(cleanTitle('iPhone app ideas')).toBe('iPhone app ideas')
    expect(cleanTitle('   ')).toBe('New chat')
    expect(cleanTitle('a'.repeat(100), 20)).toBe(`A${'a'.repeat(18)}\u2026`)
  })
})
