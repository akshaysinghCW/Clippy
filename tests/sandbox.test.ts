import { describe, expect, it } from 'vitest'
import { privateReadPaths, sandboxSettings, SECRET_ENV_VARS, shellInputProblem } from '../src/main/agent/sandbox'

const APP = '/Users/me/Library/Application Support/Clippy'

describe('sandboxSettings', () => {
  it('always sandboxes, with no way out and no silent fallback', () => {
    const s = sandboxSettings({ network: 'off', appDataDir: APP, home: '/Users/me' })
    expect(s).toMatchObject({
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      autoAllowBashIfSandboxed: false
    })
  })

  it('blocks the network outright when network is off', () => {
    const s = sandboxSettings({ network: 'off', appDataDir: APP, home: '/Users/me' })
    expect(s.network).toEqual({ allowedDomains: [], strictAllowlist: true, allowLocalBinding: false })
  })

  it('asks per host (no pre-allowed domains) when network is "ask"', () => {
    const s = sandboxSettings({ network: 'ask', appDataDir: APP, home: '/Users/me' })
    expect(s.network?.allowedDomains).toEqual([])
    expect(s.network?.strictAllowlist).toBeUndefined()
  })

  it('hides the API key and private folders from commands', () => {
    const s = sandboxSettings({ network: 'off', appDataDir: APP, home: '/Users/me' })
    expect(s.credentials?.envVars?.map((v) => v.name)).toEqual([...SECRET_ENV_VARS])
    expect(s.credentials?.envVars?.every((v) => v.mode === 'deny')).toBe(true)
    expect(s.filesystem?.denyRead).toEqual(privateReadPaths(APP, '/Users/me'))
    expect(s.filesystem?.denyRead).toContain(APP)
    expect(s.filesystem?.denyRead).toContain('/Users/me/.ssh')
    expect(s.filesystem?.denyRead).toContain('/Users/me/.claude')
  })
})

describe('shellInputProblem', () => {
  it('allows a plain foreground command', () => {
    expect(shellInputProblem({ command: 'ls -la' })).toBeNull()
  })

  it('refuses empty, unsandboxed and background commands', () => {
    expect(shellInputProblem({ command: '   ' })).toMatch(/empty/)
    expect(shellInputProblem({})).toMatch(/empty/)
    expect(shellInputProblem({ command: 'ls', dangerouslyDisableSandbox: true })).toMatch(/sandbox/)
    expect(shellInputProblem({ command: 'sleep 9', run_in_background: true })).toMatch(/background/)
  })
})

describe('sandboxSettings: app folders', () => {
  it('re-allows reading the skills library and tools folder, and writing only the tools folder', () => {
    const s = sandboxSettings({ network: 'off', appDataDir: APP, home: '/Users/me', readable: [`${APP}/skills`], writable: [`${APP}/agent-tools`] })
    expect(s.filesystem?.allowRead).toEqual([`${APP}/skills`, `${APP}/agent-tools`])
    expect(s.filesystem?.allowWrite).toEqual([`${APP}/agent-tools`])
    expect(s.filesystem?.denyRead).toContain(APP)
  })
})

describe('sandboxSettings: team-blocked hosts', () => {
  it('denies them even in "ask" mode', () => {
    expect(sandboxSettings({ network: 'ask', appDataDir: APP, home: '/Users/me', deniedHosts: ['example.com'] }).network?.deniedDomains).toEqual(['example.com'])
    expect(sandboxSettings({ network: 'ask', appDataDir: APP, home: '/Users/me' }).network).not.toHaveProperty('deniedDomains')
  })
})

