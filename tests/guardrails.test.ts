import { describe, expect, it } from 'vitest'
import { blockedCommandWord, blockedHost, blockedPathPattern, isEmpty, NO_GUARDRAILS, parseGuardrails } from '../src/shared/guardrails'

describe('parseGuardrails', () => {
  it('keeps only valid entries, whatever the team settings contain', () => {
    expect(
      parseGuardrails({
        blockedTools: ['Bash', 'Teleport', 3, 'Bash'],
        blockedCommands: [' Curl ', '', 'x'.repeat(300)],
        blockedPaths: ['*.env', 'secrets/'],
        blockedHosts: ['Example.com', '*.internal', 'bad host!', 'http://x.com'],
        alwaysAsk: ['Write', 'Web'],
        webAllowedSites: ['https://NodeJS.org/docs', '*.mozilla.org', 'not a site', 'localhost'],
        extra: 'ignored'
      })
    ).toEqual({
      blockedTools: ['Bash'],
      blockedCommands: ['curl'],
      blockedPaths: ['*.env', 'secrets/'],
      blockedHosts: ['example.com', '*.internal'],
      webAllowedSites: ['nodejs.org', '*.mozilla.org'],
      alwaysAsk: ['Write', 'Web']
    })
    expect(parseGuardrails(null)).toEqual(NO_GUARDRAILS)
    expect(parseGuardrails(['curl'])).toEqual(NO_GUARDRAILS)
    expect(isEmpty(parseGuardrails({}))).toBe(true)
  })
})

describe('blockedCommandWord', () => {
  it('matches whole words, ignoring case', () => {
    expect(blockedCommandWord('curl -sI https://example.com', ['curl'])).toBe('curl')
    expect(blockedCommandWord('ls && CURL x', ['curl'])).toBe('curl')
    expect(blockedCommandWord('echo hi | /usr/bin/curl x', ['curl'])).toBe('curl')
    expect(blockedCommandWord('npm run curling-stones', ['curl'])).toBeNull()
    expect(blockedCommandWord('git   push origin main', ['git push'])).toBe('git push')
    expect(blockedCommandWord('git pull', ['git push'])).toBeNull()
  })
})

describe('blockedPathPattern', () => {
  it('matches names anywhere, paths from the folder, and whole folders', () => {
    expect(blockedPathPattern('.env', ['*.env', '.env'])).toBe('*.env')
    expect(blockedPathPattern('config/prod.env', ['*.env'])).toBe('*.env')
    expect(blockedPathPattern('notes.md', ['*.env'])).toBeNull()
    expect(blockedPathPattern('secrets/a/b.txt', ['secrets/'])).toBe('secrets/')
    expect(blockedPathPattern('app/secrets/key.pem', ['secrets/'])).toBe('secrets/')
    expect(blockedPathPattern('secrets', ['secrets/'])).toBe('secrets/')
    expect(blockedPathPattern('docs/a.md', ['docs/*.md'])).toBe('docs/*.md')
    expect(blockedPathPattern('other/docs/a.md', ['docs/*.md'])).toBeNull()
    expect(blockedPathPattern('private/deep/x.txt', ['private/**'])).toBe('private/**')
  })
})

describe('blockedHost', () => {
  it('matches exact hosts and wildcard subdomains', () => {
    expect(blockedHost('example.com', ['example.com'])).toBe('example.com')
    expect(blockedHost('api.example.com', ['example.com'])).toBeNull()
    expect(blockedHost('api.example.com', ['*.example.com'])).toBe('*.example.com')
    expect(blockedHost('example.com', ['*.example.com'])).toBe('*.example.com')
    expect(blockedHost('notexample.com', ['*.example.com'])).toBeNull()
  })
})
