import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { decideToolCall, isPlanFile, type ModeContext } from '../src/main/agent/modePolicy'

let base: string
let folder: string
let plansDir: string

beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-modes-')))
  folder = join(base, 'work')
  plansDir = join(base, 'agent-config', 'plans')
  mkdirSync(folder, { recursive: true })
  mkdirSync(plansDir, { recursive: true })
  // A link from inside the plans folder back out to the working folder must not count as a plan file.
  symlinkSync(folder, join(plansDir, 'sneaky'))
})

afterAll(() => rmSync(base, { recursive: true, force: true }))

const ctx = (over: Partial<ModeContext> = {}): ModeContext => ({
  folder,
  plansDir,
  planActive: false,
  safe: false,
  shell: true,
  networkAsk: false,
  ...over
})
const write = (file_path: string) => ({ file_path, content: 'x' })

describe('isPlanFile', () => {
  it('accepts Markdown files inside the plans folder only', () => {
    expect(isPlanFile(plansDir, join(plansDir, 'my-plan.md'))).toBe(true)
    expect(isPlanFile(plansDir, join(plansDir, 'my-plan.txt'))).toBe(false)
    expect(isPlanFile(plansDir, plansDir)).toBe(false)
    expect(isPlanFile(plansDir, join(plansDir, '..', 'settings.md'))).toBe(false)
    expect(isPlanFile(plansDir, join(plansDir, 'sneaky', 'notes.md'))).toBe(false)
    expect(isPlanFile(plansDir, undefined)).toBe(false)
  })
})

describe('decideToolCall', () => {
  it('passes normal calls on to the approval check', () => {
    expect(decideToolCall(ctx(), 'Write', write(join(folder, 'a.md')))).toEqual({ decision: 'check-approval' })
    expect(decideToolCall(ctx(), 'Read', { file_path: join(folder, 'a.md') })).toEqual({ decision: 'check-approval' })
  })

  it('still applies the folder guard', () => {
    expect(decideToolCall(ctx(), 'Read', { file_path: '/etc/hosts' }).decision).toBe('refuse')
  })

  it('refuses writes and edits in safe mode, but allows reads and searches', () => {
    const safe = ctx({ safe: true })
    const w = decideToolCall(safe, 'Write', write(join(folder, 'a.md')))
    expect(w).toMatchObject({ decision: 'refuse' })
    expect(w.decision === 'refuse' && w.reason).toContain('safe mode')
    expect(decideToolCall(safe, 'Edit', { file_path: join(folder, 'a.md'), old_string: 'a', new_string: 'b' }).decision).toBe('refuse')
    expect(decideToolCall(safe, 'Read', { file_path: join(folder, 'a.md') }).decision).toBe('check-approval')
    expect(decideToolCall(safe, 'Grep', { pattern: 'x' }).decision).toBe('check-approval')
    expect(decideToolCall(safe, 'TaskCreate', { subject: 'x' }).decision).toBe('check-approval')
  })

  it('in plan mode, allows only the plan file to be written', () => {
    const plan = ctx({ planActive: true })
    expect(decideToolCall(plan, 'Write', write(join(plansDir, 'p.md')))).toEqual({ decision: 'plan-file' })
    expect(decideToolCall(plan, 'Read', { file_path: join(plansDir, 'p.md') })).toEqual({ decision: 'plan-file' })
    const w = decideToolCall(plan, 'Write', write(join(folder, 'a.md')))
    expect(w.decision === 'refuse' && w.reason).toContain('plan mode')
    expect(decideToolCall(plan, 'Read', { file_path: join(folder, 'a.md') }).decision).toBe('check-approval')
  })

  it('refuses the plan folder outside plan mode', () => {
    expect(decideToolCall(ctx(), 'Write', write(join(plansDir, 'p.md'))).decision).toBe('refuse')
  })

  it('sends ExitPlanMode to the plan card only during plan mode', () => {
    expect(decideToolCall(ctx({ planActive: true }), 'ExitPlanMode', {})).toEqual({ decision: 'plan-approval' })
    expect(decideToolCall(ctx(), 'ExitPlanMode', {}).decision).toBe('refuse')
  })
})

describe('decideToolCall: shell and network', () => {
  it('passes a sandboxed command on to the approval check', () => {
    expect(decideToolCall(ctx(), 'Bash', { command: 'ls' })).toEqual({ decision: 'check-approval' })
  })

  it('refuses commands when the shell is off, in safe mode, and in plan mode', () => {
    expect(decideToolCall(ctx({ shell: false }), 'Bash', { command: 'ls' }).decision).toBe('refuse')
    expect(decideToolCall(ctx({ safe: true }), 'Bash', { command: 'ls' }).decision).toBe('refuse')
    expect(decideToolCall(ctx({ planActive: true }), 'Bash', { command: 'ls' }).decision).toBe('refuse')
  })

  it('refuses commands that try to leave the sandbox or run in the background', () => {
    expect(decideToolCall(ctx(), 'Bash', { command: 'ls', dangerouslyDisableSandbox: true }).decision).toBe('refuse')
    expect(decideToolCall(ctx(), 'Bash', { command: 'ls', run_in_background: true }).decision).toBe('refuse')
  })

  it('shows a network card only when network is set to ask', () => {
    expect(decideToolCall(ctx({ networkAsk: true }), 'SandboxNetworkAccess', { host: 'example.com' })).toEqual({
      decision: 'network-approval'
    })
    expect(decideToolCall(ctx(), 'SandboxNetworkAccess', { host: 'example.com' }).decision).toBe('refuse')
    expect(decideToolCall(ctx({ shell: false, networkAsk: true }), 'SandboxNetworkAccess', { host: 'x' }).decision).toBe('refuse')
  })
})

describe('decideToolCall: skills', () => {
  it('allows the Skill tool only while skills are on', () => {
    expect(decideToolCall(ctx({ skillsDir: plansDir }), 'Skill', { skill: 'clippy-skills:docx' })).toEqual({ decision: 'check-approval' })
    expect(decideToolCall(ctx(), 'Skill', { skill: 'x' }).decision).toBe('refuse')
  })

  it('lets reads into the skills library through, but never writes', () => {
    const lib = ctx({ skillsDir: plansDir })
    expect(decideToolCall(lib, 'Read', { file_path: join(plansDir, 'docx', 'SKILL.md') })).toEqual({ decision: 'check-approval' })
    expect(decideToolCall(lib, 'Grep', { pattern: 'x', path: join(plansDir, 'docx') })).toEqual({ decision: 'check-approval' })
    expect(decideToolCall(lib, 'Write', write(join(plansDir, 'docx', 'SKILL.md'))).decision).toBe('refuse')
    expect(decideToolCall(lib, 'Edit', { file_path: join(plansDir, 'docx', 'SKILL.md'), old_string: 'a', new_string: 'b' }).decision).toBe('refuse')
    // Through a symlink back out of the library, or without skills on: refused.
    expect(decideToolCall(lib, 'Read', { file_path: join(plansDir, 'sneaky', '..', '..', 'x.md') }).decision).toBe('refuse')
    expect(decideToolCall(ctx(), 'Read', { file_path: join(plansDir, 'docx', 'SKILL.md') }).decision).toBe('refuse')
  })
})

describe('decideToolCall: memory file', () => {
  const mem = () => join(base, 'agent-config', 'memory.md')
  it('lets the agent read and change its memory file, and nothing next to it', () => {
    const c = ctx({ memoryFile: mem() })
    expect(decideToolCall(c, 'Read', { file_path: mem() })).toEqual({ decision: 'check-approval' })
    expect(decideToolCall(c, 'Edit', { file_path: mem(), old_string: 'a', new_string: 'b' })).toEqual({ decision: 'check-approval' })
    expect(decideToolCall(c, 'Write', write(mem()))).toEqual({ decision: 'check-approval' })
    expect(decideToolCall(c, 'Write', write(join(base, 'agent-config', 'other.md'))).decision).toBe('refuse')
    expect(decideToolCall(c, 'Glob', { pattern: '*', path: join(base, 'agent-config') }).decision).toBe('refuse')
  })

  it('refuses memory edits in safe mode and before a plan is approved', () => {
    expect(decideToolCall(ctx({ memoryFile: mem(), safe: true }), 'Write', write(mem())).decision).toBe('refuse')
    expect(decideToolCall(ctx({ memoryFile: mem(), planActive: true }), 'Edit', { file_path: mem(), old_string: 'a', new_string: 'b' }).decision).toBe('refuse')
    expect(decideToolCall(ctx({ memoryFile: mem(), safe: true }), 'Read', { file_path: mem() }).decision).toBe('check-approval')
  })
})

describe('decideToolCall: team guardrails', () => {
  const g = (over: Partial<import('../src/shared/guardrails').Guardrails> = {}) => ({
    blockedTools: [], blockedCommands: [], blockedPaths: [], blockedHosts: [], webAllowedSites: [], alwaysAsk: [], ...over
  })
  const team = (over: Parameters<typeof g>[0]) => ctx({ guardrails: g(over), teamName: 'Team Rocket', networkAsk: true })

  it('refuses blocked commands, naming the team rule', () => {
    const v = decideToolCall(team({ blockedCommands: ['curl'] }), 'Bash', { command: 'curl -sI https://example.com' })
    expect(v.decision).toBe('refuse')
    expect(v.decision === 'refuse' && v.reason).toMatch(/^Refused by your team's rules \(Team Rocket\): commands using `curl` are blocked\./)
    expect(decideToolCall(team({ blockedCommands: ['curl'] }), 'Bash', { command: 'ls -la' })).toEqual({ decision: 'check-approval' })
  })

  it('turns tools off entirely, before any other rule', () => {
    expect(decideToolCall(team({ blockedTools: ['Write'] }), 'Write', write(join(folder, 'a.md'))).decision).toBe('refuse')
    expect(decideToolCall(team({ blockedTools: ['Skill'] }), 'Skill', { skill: 'x' }).decision).toBe('refuse')
    expect(decideToolCall(ctx({ guardrails: g({ blockedTools: ['Read'] }), planActive: true }), 'Read', { file_path: join(plansDir, 'p.md') }).decision).toBe('refuse')
  })

  it('keeps off-limits files out of reach inside the folder, and leaves outside paths to the folder guard', () => {
    const t = team({ blockedPaths: ['*.env', 'secrets/'] })
    expect(decideToolCall(t, 'Read', { file_path: join(folder, 'config', 'prod.env') }).decision).toBe('refuse')
    expect(decideToolCall(t, 'Write', write(join(folder, 'secrets', 'key.txt'))).decision).toBe('refuse')
    expect(decideToolCall(t, 'Glob', { pattern: '*', path: join(folder, 'secrets') }).decision).toBe('refuse')
    expect(decideToolCall(t, 'Read', { file_path: join(folder, 'notes.md') })).toEqual({ decision: 'check-approval' })
    // The memory file is outside the working folder: guardrails' paths don't apply to it.
    expect(decideToolCall({ ...t, memoryFile: join(base, 'm.env') }, 'Read', { file_path: join(base, 'm.env') })).toEqual({ decision: 'check-approval' })
  })

  it('blocks network hosts even when the user allows network access', () => {
    expect(decideToolCall(team({ blockedHosts: ['*.example.com'] }), 'SandboxNetworkAccess', { host: 'api.example.com' }).decision).toBe('refuse')
    expect(decideToolCall(team({ blockedHosts: ['*.example.com'] }), 'SandboxNetworkAccess', { host: 'registry.npmjs.org' })).toEqual({ decision: 'network-approval' })
  })
})

describe('decideToolCall: connectors', () => {
  const connectors = { ids: new Set(['github']), readOnly: new Map([['mcp__github__list_issues', true], ['mcp__github__close_issue', false]]) }
  const c = (over: Partial<ModeContext> = {}) => ctx({ connectors, ...over })

  it('allows tools of connectors that are on, and refuses others', () => {
    expect(decideToolCall(c(), 'mcp__github__list_issues', {})).toEqual({ decision: 'check-approval' })
    expect(decideToolCall(c(), 'mcp__github__unknown_tool', {})).toEqual({ decision: 'check-approval' })
    expect(decideToolCall(c(), 'mcp__slack__post', {}).decision).toBe('refuse')
    expect(decideToolCall(ctx(), 'mcp__github__list_issues', {}).decision).toBe('refuse')
  })

  it('only allows read-only connector tools in safe mode and plan mode', () => {
    expect(decideToolCall(c({ safe: true }), 'mcp__github__list_issues', {})).toEqual({ decision: 'check-approval' })
    expect(decideToolCall(c({ safe: true }), 'mcp__github__close_issue', {}).decision).toBe('refuse')
    expect(decideToolCall(c({ safe: true }), 'mcp__github__unknown_tool', {}).decision).toBe('refuse')
    expect(decideToolCall(c({ planActive: true }), 'mcp__github__close_issue', {}).decision).toBe('refuse')
  })

  it('obeys a team turning connectors off', () => {
    const g = { blockedTools: ['Connectors' as const], blockedCommands: [], blockedPaths: [], blockedHosts: [], webAllowedSites: [], alwaysAsk: [] }
    const v = decideToolCall(c({ guardrails: g, teamName: 'Team Rocket' }), 'mcp__github__list_issues', {})
    expect(v.decision === 'refuse' && v.reason).toMatch(/connectors are turned off/)
  })
})

