import { describe, expect, it } from 'vitest'
import { parseDeepLink } from '../src/shared/deepLink'

describe('parseDeepLink', () => {
  it('reads a new-chat link with its prompt', () => {
    expect(parseDeepLink('clippy://new?prompt=Summarise%20this%20folder%0Aplease')).toEqual({
      kind: 'new-chat',
      prompt: 'Summarise this folder\nplease'
    })
    expect(parseDeepLink('clippy://new')).toEqual({ kind: 'new-chat', prompt: '' })
  })

  it('reads an open-chat link only with a real chat id', () => {
    expect(parseDeepLink('clippy://chat/0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual({
      kind: 'open-chat',
      chatId: '0f8fad5b-d9cb-469f-a165-70867728950e'
    })
    expect(parseDeepLink('clippy://chat/../../etc')).toBeNull()
    expect(parseDeepLink('clippy://chat/')).toBeNull()
  })

  it('ignores other schemes, routes and junk', () => {
    expect(parseDeepLink('https://new?prompt=x')).toBeNull()
    expect(parseDeepLink('agentdesk://new?prompt=x')).toBeNull()
    expect(parseDeepLink('clippy://run?command=rm')).toBeNull()
    expect(parseDeepLink('not a url')).toBeNull()
    expect(parseDeepLink(42)).toBeNull()
  })

  it('drops control characters and caps the prompt length', () => {
    const p = parseDeepLink(`clippy://new?prompt=${encodeURIComponent('a\u0000b\u001b[2Jc\td')}`)
    expect(p).toEqual({ kind: 'new-chat', prompt: 'ab[2Jc\td' })
    const long = parseDeepLink(`clippy://new?prompt=${'x'.repeat(15000)}`)
    expect(long?.kind === 'new-chat' && long.prompt.length).toBe(10000)
  })
})
