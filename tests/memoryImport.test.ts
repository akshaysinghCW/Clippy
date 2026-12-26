import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { flagPrivate, IMPORT_PROMPT, importedSection, withImport, withoutLines } from '../src/shared/memoryImport'
import { notesSince, parseNotes } from '../src/shared/releaseNotes'

describe('importing memory', () => {
  it('asks the other assistant for shareable facts only', () => {
    expect(IMPORT_PROMPT).toMatch(/Leave out passwords, account or card numbers/)
  })

  it('turns the answer into a dated section, tidied', () => {
    const answer = '<p>Here’s what I know:</p>\r\n\r\n\r\n# Work\n• Product manager\n* Uses Notion\n\n\n\n## Style\n- Short answers'
    const s = importedSection(answer, 'ChatGPT', new Date(2026, 9, 14))
    expect(s).toBe('## Imported from ChatGPT (14 October 2026)\n\nHere’s what I know:\n\n## Work\n- Product manager\n- Uses Notion\n\n### Style\n- Short answers')
    expect(withImport('- Write in British English\n\n', s)).toBe(`- Write in British English\n\n${s}\n`)
    expect(withImport('', s)).toBe(`${s}\n`)
    expect(importedSection('x'.repeat(30_000), 'X', new Date()).length).toBeLessThan(20_100)
  })

  it('flags lines that look private, and removes them on request', () => {
    const text = [
      '- Name: Sam',
      '- Email: sam@example.com',
      '- Card 4111 1111 1111 1111',
      '- Order number 1234 5678 9012 3456',
      '- Phone +44 7700 900123',
      '- OpenAI key sk-proj-abcdefghijklmnop1234',
      '- password: hunter2',
      '- IBAN GB33BUKB20201555555555',
      '- Likes short answers'
    ].join('\n')
    const flagged = flagPrivate(text)
    expect(flagged.map((f) => [f.line, f.reason])).toEqual([
      [1, 'an email address'],
      [2, 'what looks like a card number'],
      [4, 'a phone number'],
      [5, 'what looks like a key or token'],
      [6, 'a password'],
      [7, 'an ID number']
    ])
    expect(withoutLines(text, flagged.map((f) => f.line))).toBe('- Name: Sam\n- Order number 1234 5678 9012 3456\n- Likes short answers')
  })
})

describe('what’s new', () => {
  const notes = parseNotes({ 'x/0.28.0.md': 'a', 'x/0.30.0.md': 'c', 'x/0.29.0.md': 'b', 'x/0.31.0.md': 'future', 'x/notes.md': 'skip', 'x/0.27.0.md': ' ' })

  it('shows the versions since the last one seen, newest first, and none from the future', () => {
    expect(notes.map((n) => n.version)).toEqual(['0.31.0', '0.30.0', '0.29.0', '0.28.0'])
    expect(notesSince(notes, '0.28.0', '0.30.0').map((n) => n.version)).toEqual(['0.30.0', '0.29.0'])
    expect(notesSince(notes, '0.30.0', '0.30.0')).toEqual([])
    expect(notesSince(notes, null, '0.30.0').map((n) => n.version)).toEqual(['0.30.0'])
  })

  it('every version up to this one has notes, including this one', () => {
    const version = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')).version as string
    expect(existsSync(join(__dirname, '..', 'release-notes', `${version}.md`))).toBe(true)
    for (const f of readdirSync(join(__dirname, '..', 'release-notes'))) {
      expect(f).toMatch(/^\d+\.\d+\.\d+\.md$/)
      expect(readFileSync(join(__dirname, '..', 'release-notes', f), 'utf8').trim()).not.toBe('')
    }
  })
})
