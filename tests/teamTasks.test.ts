import { describe, expect, it } from 'vitest'
import { describeChange, parseTeamTaskDef, teamTaskDef, whenText, type TeamTaskVersion } from '../src/shared/teamTasks'
import { ChatStore } from '../src/main/chatStore'
import { parseTask, TaskStore } from '../src/main/tasks/taskStore'

const base = { prompt: 'Summarise the week', cadence: { kind: 'weekly', day: 5, at: '16:00' }, policy: { allowWrites: true }, widget: 'list', profileRef: null, trigger: null }

describe('team task definitions', () => {
  it('keep only what can be shared', () => {
    const d = parseTeamTaskDef({ ...base, folder: '/Users/me/secret', profileRef: 'mine:abc', trigger: { kind: 'after-task', taskId: '11111111-1111-4111-8111-111111111111', onlyIfOk: true } })
    expect(d).toEqual({
      prompt: 'Summarise the week',
      cadence: { kind: 'weekly', day: 5, at: '16:00' },
      trigger: null,
      policy: { allowWrites: true, allowShell: false, allowConnectorChanges: false, allowWeb: false },
      widget: 'list',
      profileRef: null
    })
    expect(JSON.stringify(d)).not.toContain('secret')
    expect(parseTeamTaskDef({ ...base, profileRef: 'team:abc' }).profileRef).toBe('team:abc')
    expect(() => parseTeamTaskDef({ ...base, prompt: '' })).toThrow()
    expect(whenText(d)).toMatch(/Friday/)
  })

  it('describe who changed what', () => {
    const v = (version: number, over: Partial<TeamTaskVersion> = {}, def: object = {}): TeamTaskVersion => ({
      version,
      name: 'Weekly summary',
      def: parseTeamTaskDef({ ...base, ...def }),
      projectName: 'Reports',
      audienceAll: true,
      changedBy: 'Sam',
      changedAt: '2026-10-14T10:00:00Z',
      ...over
    })
    expect(describeChange(null, v(1))).toEqual(['Published'])
    expect(describeChange(v(1), v(2, { name: 'Friday summary', audienceAll: false }, { prompt: 'New', policy: { allowWrites: false, allowWeb: true } }))).toEqual([
      'Renamed to “Friday summary”',
      'New instructions',
      'No longer allows changing files without asking',
      'Allows web tools without asking',
      'Shown to chosen people'
    ])
    expect(describeChange(v(1), v(2, {}, { cadence: { kind: 'daily', at: '08:00' }, widget: null }))).toEqual([expect.stringMatching(/^Now runs: /), 'No longer shown on Today'])
  })

  it('link a task on this Mac to its published copy', () => {
    const tasks = new TaskStore(new ChatStore(':memory:').database)
    const t = tasks.save(parseTask({ name: 'Weekly', prompt: 'Summarise', folder: '/tmp', cadence: { kind: 'daily', at: '09:00' } }))
    expect(t.teamTaskId).toBeNull()
    tasks.setTeamTask(t.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    expect(tasks.byTeamTask('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')?.id).toBe(t.id)
    // Editing keeps the link.
    tasks.save(parseTask({ id: t.id, name: 'Weekly 2', prompt: 'Summarise', folder: '/tmp', cadence: { kind: 'daily', at: '09:00' } }))
    expect(tasks.get(t.id)!.teamTaskId).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    expect(teamTaskDef(tasks.get(t.id)!).prompt).toBe('Summarise')
    tasks.setTeamTask(t.id, null)
    expect(tasks.byTeamTask('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')).toBeNull()
  })
})
