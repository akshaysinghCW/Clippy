import { mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_MEMORY_PROMPT_CHARS, MemoryFile } from '../src/main/memory'
import { memoryRequest } from '../src/shared/memoryRequest'

let base: string
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-memory-')))
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('MemoryFile', () => {
  it('reads as empty before the file exists, then saves and reads back', () => {
    const m = new MemoryFile(join(base, 'memory.md'))
    expect(m.read()).toEqual({ path: join(base, 'memory.md'), text: '', updatedAt: null })
    const saved = m.write('- Write in British English', null)
    expect(saved.text).toBe('- Write in British English\n')
    expect(saved.updatedAt).toEqual(expect.any(Number))
  })

  it('refuses a save when the file changed since it was opened', () => {
    const path = join(base, 'memory.md')
    const m = new MemoryFile(path)
    const opened = m.write('- one', null)
    // The agent edits it meanwhile.
    writeFileSync(path, '- one\n- two\n')
    utimesSync(path, new Date(), new Date((opened.updatedAt ?? 0) + 5000))
    expect(() => m.write('- mine', opened.updatedAt)).toThrow('changed since you opened it')
    expect(readFileSync(path, 'utf8')).toBe('- one\n- two\n')
    expect(() => m.write('- new file', null)).toThrow('changed')
  })

  it('gives the agent its memory, the file path, and how to update it', () => {
    const m = new MemoryFile(join(base, 'memory.md'))
    expect(m.promptSection()).toContain('The memory file is empty.')
    m.write('- Use metric units', null)
    const section = m.promptSection()
    expect(section).toContain(join(base, 'memory.md'))
    expect(section).toContain('<memory>\n- Use metric units\n</memory>')
    expect(section).toContain('Edit or Write tool')
  })

  it('shows only the start of a very long memory', () => {
    const m = new MemoryFile(join(base, 'memory.md'))
    m.write('x'.repeat(MAX_MEMORY_PROMPT_CHARS + 500), null)
    const section = m.promptSection()
    expect(section).toContain(`first ${MAX_MEMORY_PROMPT_CHARS} characters`)
    expect(section.length).toBeLessThan(MAX_MEMORY_PROMPT_CHARS + 2000)
  })
})

describe('memoryRequest', () => {
  it('sends the user\'s note, or asks for a review of the chat', () => {
    expect(memoryRequest('  I prefer tables ')).toBe('Please update your memory file: I prefer tables')
    expect(memoryRequest('')).toMatch(/^Please review this chat and update your memory file/)
  })
})
