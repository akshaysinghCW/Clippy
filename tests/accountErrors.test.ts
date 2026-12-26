import { describe, expect, it } from 'vitest'
import { EventMapper } from '../src/main/agent/eventMapper'
import { BILLING_PROBLEM, KEY_REJECTED, accountProblem, isKeyRejected } from '../src/shared/accountErrors'

const T = 'turn-1'

// What the CLI sends when Anthropic turns the key down (its text is "Invalid API key · Fix external API key").
const rejected = {
  type: 'assistant',
  error: 'authentication_failed',
  parent_tool_use_id: null,
  message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'Invalid API key · Fix external API key' }] }
}

describe('account problems', () => {
  it('turns a rejected key into one clear line, not the CLI wording', () => {
    const m = new EventMapper(T, '/work')
    expect(m.map(rejected)).toEqual([{ kind: 'error', turnId: T, message: KEY_REJECTED }])
    expect(m.accountProblem).toBe(KEY_REJECTED)
    // A second report adds nothing.
    expect(m.map(rejected)).toEqual([])
  })

  it('names billing problems, and leaves other errors to the usual path', () => {
    expect(accountProblem('billing_error')).toBe(BILLING_PROBLEM)
    expect(accountProblem('rate_limit')).toBeNull()
    expect(accountProblem(undefined)).toBeNull()
  })

  it('leaves a helper\u2019s message and ordinary answers alone', () => {
    const m = new EventMapper(T, '/work')
    const helper = { ...rejected, parent_tool_use_id: 'tool-1' }
    expect(m.map(helper).some((e) => e.kind === 'error')).toBe(false)
    expect(m.accountProblem).toBeNull()
  })

  it('knows which line offers Change key', () => {
    expect(isKeyRejected(KEY_REJECTED)).toBe(true)
    expect(isKeyRejected(BILLING_PROBLEM)).toBe(false)
  })
})
