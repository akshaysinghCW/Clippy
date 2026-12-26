import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { correctRecorded, runCost } from '../src/shared/runCost'
import { parseProfileDef, plainCheck } from '../src/shared/profiles'
import { chatReducer, initialChat } from '../src/shared/chatState'
import { ChatStore } from '../src/main/chatStore'
import { decideToolCall, type ModeContext } from '../src/main/agent/modePolicy'

describe('the cost of each run', () => {
  it('is the difference from the chat’s running total', () => {
    const a = runCost({ total: 0, models: {} }, 0.02, { opus: { costUsd: 0.02, inputTokens: 10, outputTokens: 5 } })
    expect(a.cost).toBeCloseTo(0.02)
    const b = runCost(a.after, 0.05, { opus: { costUsd: 0.045, inputTokens: 25, outputTokens: 9 }, haiku: { costUsd: 0.005, inputTokens: 4, outputTokens: 2 } })
    expect(b.cost).toBeCloseTo(0.03)
    expect(b.models).toEqual({ opus: { costUsd: expect.closeTo(0.025), inputTokens: 15, outputTokens: 4 }, haiku: { costUsd: 0.005, inputTokens: 4, outputTokens: 2 } })
    // A reopened chat from before models were tracked: the cost is right, the split isn't known.
    const c = runCost({ total: 0.05, models: null }, 0.06, { opus: { costUsd: 0.06, inputTokens: 1, outputTokens: 1 } })
    expect(c.cost).toBeCloseTo(0.01)
    expect(c.models).toBeUndefined()
    // The CLI started counting again: the whole report is this run.
    expect(runCost({ total: 0.05, models: {} }, 0.01).cost).toBeCloseTo(0.01)
  })

  it('past records (running totals) are turned into each run’s cost', () => {
    expect(correctRecorded([0.01, 0.03, 0.06])).toEqual([0.01, expect.closeTo(0.02), expect.closeTo(0.03)])
    expect(correctRecorded([0.02, 0, 0.05])).toEqual([0.02, 0, expect.closeTo(0.03)])
  })

  it('the database correction runs once, keeping the reported figures', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clippy-cost-'))
    try {
      const path = join(dir, 'chats.sqlite')
      const s = new ChatStore(path)
      s.createChat({ id: 'c', folder: '/f', title: 'C', modes: { plan: false, safe: false } }, 1)
      for (const [i, cost] of [0.01, 0.03, 0.06].entries()) {
        s.recordUsage({ runId: `r${i}`, chatId: 'c', teamId: null, costUsd: cost, inputTokens: 1, outputTokens: 1, at: 10 + i })
      }
      s.recordUsage({ runId: 'task', chatId: 'other', teamId: null, costUsd: 0.5, inputTokens: 1, outputTokens: 1, at: 20 })
      s.close()
      // As a version-9 database would have them: no corrections yet.
      const raw = new DatabaseSync(path)
      raw.exec('UPDATE usage SET raw_cost_usd = NULL; UPDATE chats SET cost_total = NULL; PRAGMA user_version = 9')
      raw.close()
      const again = new ChatStore(path)
      const rows = again.database.prepare('SELECT run_id, cost_usd, raw_cost_usd FROM usage ORDER BY at').all() as { run_id: string; cost_usd: number; raw_cost_usd: number }[]
      expect(rows.map((r) => [r.run_id, Number(r.cost_usd.toFixed(4)), r.raw_cost_usd])).toEqual([
        ['r0', 0.01, 0.01],
        ['r1', 0.02, 0.03],
        ['r2', 0.03, 0.06],
        ['task', 0.5, 0.5]
      ])
      expect(again.chatCosts('c')).toEqual({ total: 0.06, models: null })
      again.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('helpers in profiles', () => {
  it('are checked', () => {
    const base = { name: 'Writer' }
    const ok = parseProfileDef({ ...base, helpers: [{ name: 'Reviewer', description: 'Reviews', instructions: 'Review.', model: 'claude-haiku-5-5', allowWrites: 'yes' }] })
    expect(ok.helpers).toEqual([{ name: 'reviewer', description: 'Reviews', instructions: 'Review.', model: 'claude-haiku-5-5', allowWrites: false, shell: false, web: false, connectors: [] }])
    expect(() => parseProfileDef({ ...base, helpers: [{ name: 'general-purpose', description: 'x', instructions: 'x' }] })).toThrow(/already uses/)
    expect(() => parseProfileDef({ ...base, helpers: [{ name: 'a b', description: 'x', instructions: 'x' }] })).toThrow(/lowercase/)
    expect(() => parseProfileDef({ ...base, helpers: [{ name: 'rev', description: '', instructions: 'x' }] })).toThrow(/description/)
    const two = { name: 'rev', description: 'x', instructions: 'x' }
    expect(() => parseProfileDef({ ...base, helpers: [two, two] })).toThrow(/same name/)
    expect(parseProfileDef(base).helpers).toEqual([])
  })

  it('a test can check that a helper was asked', () => {
    const check = { kind: 'helper-used' as const, helper: 'reviewer' }
    expect(plainCheck(check, '', () => false, ['reviewer']).pass).toBe(true)
    expect(plainCheck(check, '', () => false, []).detail).toMatch(/wasn’t asked/)
    expect(() => parseProfileDef({ name: 'x', tests: [{ prompt: 'p', checks: [{ kind: 'helper-used', helper: '' }] }] })).toThrow(/helper/)
  })

  it('only the profile’s helpers can be asked, never in the background or elsewhere', () => {
    const ctx = { folder: '/tmp', plansDir: '/tmp/p', planActive: false, safe: false, shell: false, networkAsk: false, helpers: ['reviewer'] } as ModeContext
    expect(decideToolCall(ctx, 'Agent', { subagent_type: 'reviewer', prompt: 'p', description: 'd' }).decision).toBe('check-approval')
    expect(decideToolCall(ctx, 'Agent', { subagent_type: 'general-purpose' }).decision).toBe('refuse')
    expect(decideToolCall(ctx, 'Agent', { subagent_type: 'reviewer', isolation: 'worktree' }).decision).toBe('refuse')
    expect(decideToolCall({ ...ctx, helpers: [] }, 'Agent', { subagent_type: 'reviewer' }).decision).toBe('refuse')
  })
})

describe('helper steps in the chat', () => {
  it('nest under the step that asked, keep the helper’s name, and stay out of the answer', () => {
    const turnId = 't'
    let s = chatReducer(initialChat, { type: 'user-sent', turnId, prompt: 'p' })
    const ev = (e: object) => (s = chatReducer(s, { type: 'event', event: { turnId, ...e } as never }))
    ev({ kind: 'tool-call', toolUseId: 'a1', name: 'Agent', label: 'Ask the reviewer: Review', input: {} })
    ev({ kind: 'text', blockKey: 'h:0', text: 'Reading the note.', parent: 'a1' })
    ev({ kind: 'tool-call', toolUseId: 'r1', name: 'Write', label: 'Write note.md', input: {}, parent: 'a1', agent: 'reviewer' })
    ev({ kind: 'refused', toolUseId: 'r1', name: 'Write', reason: 'no' })
    ev({ kind: 'tool-result', toolUseId: 'a1', isError: false, text: 'Add a title.', helper: { name: 'reviewer', model: 'claude-haiku-5-5', tokens: 9, toolUses: 1, durationMs: 5 } })
    const items = s.turns[0]!.items
    expect(items.filter((i) => i.type === 'text')).toEqual([])
    expect(items[0]).toMatchObject({ id: 'a1', notes: ['Reading the note.'], helper: { name: 'reviewer' }, status: 'ok' })
    expect(items[1]).toMatchObject({ id: 'r1', parent: 'a1', agent: 'reviewer', status: 'refused' })
  })
})
