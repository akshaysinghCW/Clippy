import { describe, expect, it } from 'vitest'
import type { Turn } from '../src/shared/chatState'
import { CONTINUE_CHARS, continueMessage, folderName, SHARED_RESULT_CHARS, SHARED_TURN_BYTES, turnForSharing } from '../src/shared/sharing'

const turn = (over: Partial<Turn> = {}): Turn => ({
  id: 't1',
  prompt: 'Tidy the notes',
  items: [
    { type: 'text', key: 'm:0', text: 'Reading them now.' },
    { type: 'step', id: 's1', name: 'Read', label: 'Read notes.md', status: 'ok', input: { file_path: '/Users/me/work/notes.md' }, result: 'short' }
  ],
  tasks: [],
  status: 'done',
  errors: [],
  ...over
})

describe('turnForSharing', () => {
  it('leaves small turns as they are', () => {
    expect(turnForSharing(turn())).toEqual(turn())
  })

  it('shortens long results and inputs', () => {
    const t = turnForSharing(
      turn({ items: [{ type: 'step', id: 's', name: 'Read', label: 'Read big', status: 'ok', input: { content: 'y'.repeat(5000) }, result: 'x'.repeat(10_000) }] })
    )
    const step = t.items[0]!
    if (step.type !== 'step') throw new Error('expected a step')
    expect(step.result!.length).toBeLessThan(SHARED_RESULT_CHARS + 100)
    expect(step.result).toContain('more characters not shared')
    expect(step.input).toMatchObject({ note: expect.stringContaining('not shared in full') })
  })

  it('always fits the size limit', () => {
    const items = Array.from({ length: 400 }, (_, n) => ({
      type: 'step' as const, id: `s${n}`, name: 'Read', label: `Read ${n}`, status: 'ok' as const, result: 'z'.repeat(20_000)
    }))
    const t = turnForSharing(turn({ items }))
    expect(Buffer.byteLength(JSON.stringify(t))).toBeLessThanOrEqual(SHARED_TURN_BYTES)
    expect(t.items[0]).toMatchObject({ label: 'Read 0', result: '(not shared: this turn was too large)' })
  })
})

describe('continueMessage', () => {
  it('describes the chat as a message the user can read and edit', () => {
    const m = continueMessage({ title: 'Notes', sharedBy: 'Sam', turns: [turn()] })
    expect(m).toContain('a chat that Sam shared with me, "Notes"')
    expect(m).toContain('They asked: Tidy the notes')
    expect(m).toContain('The agent said: Reading them now.')
    expect(m).toContain('Step: Read notes.md (ok)')
    expect(m).not.toContain('short') // step results aren't included
    expect(m.endsWith('Next, please: ')).toBe(true)
  })

  it('keeps the newest part of a long chat', () => {
    const turns = Array.from({ length: 300 }, (_, n) => turn({ id: `t${n}`, prompt: `request number ${n} ${'.'.repeat(60)}` }))
    const m = continueMessage({ title: 'Long', sharedBy: 'Sam', turns })
    expect(m).toContain('(earlier part left out)')
    expect(m).toContain('request number 299')
    expect(m).not.toContain('request number 0 ')
    expect(m.length).toBeLessThan(CONTINUE_CHARS + 500)
  })
})

describe('folderName', () => {
  it('keeps only the last part of a path', () => {
    expect(folderName('/Users/me/Work/Website/')).toBe('Website')
    expect(folderName('/')).toBe('')
  })
})
