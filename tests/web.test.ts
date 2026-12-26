import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decideToolCall, type ModeContext } from '../src/main/agent/modePolicy'
import { NO_GUARDRAILS } from '../src/shared/guardrails'
import { fetchProblem, isPrivateHost, normalSite, parseWebSettings, searchWithRules, siteMatches } from '../src/shared/web'

const folder = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-web-')))
const ctx = (over: Partial<ModeContext> = {}): ModeContext => ({
  folder,
  plansDir: join(folder, 'plans'),
  planActive: false,
  safe: false,
  shell: false,
  networkAsk: false,
  web: { search: 'ask', fetch: 'ask' },
  ...over
})
const none = { allowedSites: [], blockedSites: [] }

describe('web settings and sites', () => {
  it('read settings, keeping valid choices', () => {
    expect(parseWebSettings({ search: 'allow', fetch: 'nope' })).toEqual({ search: 'allow', fetch: 'ask' })
    expect(parseWebSettings(null)).toEqual({ search: 'ask', fetch: 'ask' })
  })

  it('match sites and their subdomains', () => {
    expect(normalSite('https://NodeJS.org/en/docs')).toBe('nodejs.org')
    expect(normalSite('*.mozilla.org')).toBe('mozilla.org')
    expect(normalSite('localhost')).toBeNull()
    expect(siteMatches('docs.nodejs.org', 'nodejs.org')).toBe(true)
    expect(siteMatches('evilnodejs.org', 'nodejs.org')).toBe(false)
  })

  it('know hosts on this Mac and the local network', () => {
    for (const h of ['localhost', 'printer.local', 'router', '127.0.0.1', '10.0.0.5', '192.168.1.1', '172.20.0.1', '169.254.169.254', '[::1]', 'fd00::1', '100.100.1.1', 'nas.lan', '0x7f.1'])
      expect(isPrivateHost(h), h).toBe(true)
    for (const h of ['nodejs.org', '8.8.8.8', '172.32.0.1', 'example.com']) expect(isPrivateHost(h), h).toBe(false)
  })
})

describe('reading a page', () => {
  it('refuses odd addresses, local hosts and the team’s blocked sites', () => {
    expect(fetchProblem({ url: 'https://nodejs.org/en' }, none)).toBeNull()
    expect(fetchProblem({ url: 'file:///etc/passwd' }, none)).toMatch(/http and https/)
    expect(fetchProblem({ url: 'http://localhost:3000/admin' }, none)).toMatch(/local network/)
    expect(fetchProblem({ url: 'http://2130706433/' }, none)).toMatch(/local network/) // 127.0.0.1 written as a number
    expect(fetchProblem({ url: 'https://user:pw@example.com' }, none)).toMatch(/password/)
    expect(fetchProblem({ url: 'not a url' }, none)).toMatch(/isn’t a web address/)
    expect(fetchProblem({ url: 'https://a.evil.com/x' }, { allowedSites: [], blockedSites: ['evil.com'] }, 'Team Rocket')).toMatch(/Team Rocket blocks evil.com/)
    expect(fetchProblem({ url: 'https://example.com' }, { allowedSites: ['nodejs.org'], blockedSites: [] })).toMatch(/only allows these sites/)
  })
})

describe('searching', () => {
  it('applies the team’s allowed and blocked sites', () => {
    expect(searchWithRules({ query: 'node' }, none)).toEqual({ input: { query: 'node' }, problem: null })
    expect(searchWithRules({ query: 'node' }, { allowedSites: ['nodejs.org'], blockedSites: [] }).input).toEqual({ query: 'node', allowed_domains: ['nodejs.org'] })
    expect(searchWithRules({ query: 'node', allowed_domains: ['docs.nodejs.org', 'example.com'] }, { allowedSites: ['nodejs.org'], blockedSites: [] }).input).toEqual({
      query: 'node',
      allowed_domains: ['docs.nodejs.org']
    })
    expect(searchWithRules({ query: 'x', blocked_domains: ['a.com'] }, { allowedSites: [], blockedSites: ['*.evil.com'] }).input).toEqual({ query: 'x', blocked_domains: ['a.com', 'evil.com'] })
    expect(searchWithRules({ query: 'x', allowed_domains: ['evil.com'] }, { allowedSites: [], blockedSites: ['evil.com'] }).problem).toMatch(/no sites to search/)
    expect(searchWithRules({ query: ' ' }, none).problem).toMatch(/something to search/)
  })
})

describe('web tools in the mode policy', () => {
  it('are refused when off, by the team, or for local pages; otherwise they go to approval', () => {
    expect(decideToolCall(ctx(), 'WebSearch', { query: 'node' }).decision).toBe('check-approval')
    expect(decideToolCall(ctx(), 'WebFetch', { url: 'https://nodejs.org' }).decision).toBe('check-approval')
    expect(decideToolCall(ctx({ web: { search: 'off', fetch: 'ask' } }), 'WebSearch', { query: 'x' })).toMatchObject({ decision: 'refuse', reason: expect.stringMatching(/Web search is off/) })
    expect(decideToolCall(ctx({ web: undefined }), 'WebFetch', { url: 'https://nodejs.org' }).decision).toBe('refuse')
    const team = ctx({ guardrails: { ...NO_GUARDRAILS, blockedTools: ['Web'] }, teamName: 'Team Rocket' })
    expect(decideToolCall(team, 'WebSearch', { query: 'x' })).toMatchObject({ decision: 'refuse', reason: expect.stringMatching(/web tools are turned off/) })
    expect(decideToolCall(ctx(), 'WebFetch', { url: 'http://192.168.1.1/' }).decision).toBe('refuse')
    const blocked = ctx({ guardrails: { ...NO_GUARDRAILS, blockedHosts: ['evil.com'] }, teamName: 'Team Rocket' })
    expect(decideToolCall(blocked, 'WebFetch', { url: 'https://evil.com/' })).toMatchObject({ decision: 'refuse', reason: expect.stringMatching(/Team Rocket/) })
    // Safe mode doesn't refuse them (they ask instead; see the session).
    expect(decideToolCall(ctx({ safe: true }), 'WebSearch', { query: 'x' }).decision).toBe('check-approval')
  })
})

describe('search sources', () => {
  it('are read from the search result, http(s) only', async () => {
    const { searchSources } = await import('../src/shared/web')
    const text = 'Web search results for query: "x"\n\nLinks: [{"title":"Node.js Releases","url":"https://nodejs.org/r"},{"title":"bad","url":"javascript:alert(1)"}]\n\nSummary'
    expect(searchSources(text)).toEqual([{ title: 'Node.js Releases', url: 'https://nodejs.org/r' }])
    expect(searchSources('Links: not json')).toEqual([])
  })
})
