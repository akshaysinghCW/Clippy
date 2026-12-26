import { describe, expect, it } from 'vitest'
import { auditChange, auditCsv, auditKind, describeAudit, type AuditEntry } from '../src/shared/audit'

const e = (action: string, target = '', details: Record<string, unknown> = {}): AuditEntry => ({ id: 1, at: '2026-10-14T10:00:00Z', actor: 'Sam', action, target, details })

describe('team activity in words', () => {
  it('describes each kind of change', () => {
    expect(describeAudit(e('member.joined', 'Ada', { role: 'admin' }))).toBe('Ada joined as an admin')
    expect(describeAudit(e('member.removed', 'Bo'))).toBe('removed Bo from the team')
    expect(describeAudit(e('member.role', 'Bo', { from: 'member', to: 'admin' }))).toBe('changed Bo’s role from member to admin')
    expect(describeAudit(e('invite.created', 'member', { role: 'member', max_uses: 5 }))).toBe('made an invite for a member (up to 5 people)')
    expect(describeAudit(e('settings.changed', '', { instructions: { from: 'a', to: 'b' } }))).toBe('changed the team instructions')
    expect(describeAudit(e('settings.changed', '', { instructions: {}, guardrails: {} }))).toBe('changed the team instructions and the guardrails')
    expect(describeAudit(e('skill.published', 'Release notes'))).toBe('published the skill “Release notes”')
    expect(describeAudit(e('profile.unpublished', 'Writer'))).toBe('removed the agent profile “Writer”')
    expect(describeAudit(e('team_task.changed', 'Weekly', { version: 3 }))).toBe('updated the team task “Weekly” (version 3)')
    expect(describeAudit(e('shared_chat.taken_down', 'Plan', { owner: 'Bo' }))).toBe('took down “Plan”, shared by Bo')
    expect(describeAudit(e('budget.set', 'Bo', { from: null, to: 25 }))).toBe('set Bo’s monthly budget to $25')
    expect(describeAudit(e('team.renamed', 'New', { from: 'Old', to: 'New' }))).toBe('renamed the team from “Old” to “New”')
    expect(describeAudit(e('something.new', 'x'))).toBe('something.new x')
  })

  it('shows settings changes before and after, filters by kind, and exports', () => {
    expect(auditChange(e('settings.changed', '', { instructions: { from: null, to: 'Be brief.' } }))).toEqual([{ what: 'instructions', from: '', to: 'Be brief.' }])
    expect(auditKind('workflow.published')).toBe('published')
    expect(auditKind('member.left')).toBe('member')
    expect(auditCsv([e('member.left', 'Bo')])).toBe('When,Who,What,Details\r\n2026-10-14T10:00:00Z,Sam,Bo left the team,{}\r\n')
  })
})
