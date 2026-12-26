import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { describeGate, fillPrompt, gateOutcome, matchRun, parseInputs, parseWorkflowDef, placeholders, stepMessage, type WorkflowDef, type WorkflowInfo } from '../src/shared/workflows'
import { runWorkflow, type StepRun, type WorkflowIO } from '../src/main/workflows/runner'
import { WorkflowStore } from '../src/main/workflows/store'
import { ChatStore } from '../src/main/chatStore'
import { AnswerCollector, TaskRunner } from '../src/main/tasks/runner'
import { parseTask, TaskStore } from '../src/main/tasks/taskStore'
import type { AgentEvent } from '../src/shared/types'
import { parseSlash } from '../src/shared/slashCommands'

const P = 'mine:11111111-1111-4111-8111-111111111111'
const article = (): WorkflowDef =>
  parseWorkflowDef({
    name: 'Research and write',
    inputs: [{ name: 'topic', label: 'What topic?' }],
    steps: [
      { name: 'Research', prompt: 'Research {{topic}}.' },
      { name: 'Draft', prompt: 'Draft an article about {{topic}} from:\n{{step 1}}', profileRef: P },
      { name: 'Review', prompt: 'Review this against the style guide:\n{{step 2}}', gate: { check: { kind: 'review', criteria: 'it follows the style guide' }, when: 'fails', then: 'stop' } },
      { name: 'Revise', prompt: 'Revise it using:\n{{ step 3 }}' }
    ]
  })

describe('workflow definitions', () => {
  it('check placeholders, inputs and gates', () => {
    expect(placeholders('{{topic}} and {{ Step 2 }}')).toEqual({ inputs: ['topic'], steps: [2] })
    expect(article().steps).toHaveLength(4)
    expect(() => parseWorkflowDef({ name: 'x', steps: [{ prompt: 'Use {{tone}}' }] })).toThrow(/isn’t one of the inputs/)
    expect(() => parseWorkflowDef({ name: 'x', steps: [{ prompt: 'Use {{step 1}}' }] })).toThrow(/earlier steps/)
    expect(() => parseWorkflowDef({ name: 'x', steps: [] })).toThrow(/at least one step/)
    expect(() => parseWorkflowDef({ name: 'x', inputs: [{ name: 'step' }], steps: [{ prompt: 'a' }] })).toThrow(/short words/)
    expect(() => parseWorkflowDef({ name: 'x', inputs: [{ name: 'a' }, { name: 'a' }], steps: [{ prompt: 'a' }] })).toThrow(/same name/)
    expect(() =>
      parseWorkflowDef({ name: 'x', steps: [{ prompt: 'a', gate: { check: { kind: 'contains', text: 'OK' }, when: 'passes', then: 'skip', skipTo: 2 } }, { prompt: 'b' }, { prompt: 'c' }] })
    ).toThrow(/skip ahead/)
    const ok = parseWorkflowDef({ name: 'x', steps: [{ prompt: 'a', gate: { check: { kind: 'contains', text: 'OK' }, when: 'passes', then: 'skip', skipTo: 3 } }, { prompt: 'b' }, { prompt: 'c' }] })
    expect(describeGate(ok.steps[0]!.gate!)).toBe('If the answer mentions “OK”, skip to step 3')
    expect(() => parseWorkflowDef({ name: 'x', steps: [{ prompt: 'a', gate: { check: { kind: 'file-exists', path: '../secret' } } }] })).toThrow(/inside the folder/)
    expect(() => parseWorkflowDef({ name: 'x', steps: [{ prompt: 'a', profileRef: 'nonsense' }] })).toThrow(/profile/)
  })

  it('fill in inputs and earlier answers', () => {
    expect(parseInputs(article(), { topic: ' tea ' })).toEqual({ topic: 'tea' })
    expect(() => parseInputs(article(), {})).toThrow(/What topic/)
    expect(fillPrompt('About {{topic}}: {{step 1}} / {{step 2}}', { topic: 'tea' }, ['notes'])).toBe('About tea: notes / (that step was skipped)')
    expect(fillPrompt('{{step 1}}', {}, ['x'.repeat(25_000)])).toMatch(/\[…the rest is cut\]$/)
    const msg = stepMessage(article(), 1, 'Draft it', { name: 'Writer', instructions: 'Write plainly.' })
    expect(msg).toMatch(/^Workflow “Research and write”, step 2 of 4: Draft/)
    expect(msg).toContain('<profile-instructions>\nWrite plainly.\n</profile-instructions>')
    expect(stepMessage(article(), 0, 'Go', null)).toBe('Workflow “Research and write”, step 1 of 4: Research\n\nGo')
  })

  it('decide what a gate does', () => {
    const g = { check: { kind: 'contains' as const, text: 'x' }, when: 'fails' as const, then: 'stop' as const }
    expect(gateOutcome(g, true, 0)).toEqual({ kind: 'next' })
    expect(gateOutcome(g, false, 0)).toEqual({ kind: 'stop' })
    expect(gateOutcome({ ...g, when: 'passes', then: 'skip', skipTo: 4 }, true, 1)).toEqual({ kind: 'skip', to: 4 })
    expect(gateOutcome(null, false, 0)).toEqual({ kind: 'next' })
  })

  it('are found by /run', () => {
    const list = [{ ref: 'mine:a', def: article() }, { ref: 'mine:b', def: parseWorkflowDef({ name: 'Research', steps: [{ prompt: 'x' }] }) }] as WorkflowInfo[]
    expect(matchRun(list, 'research and write green tea')).toMatchObject({ workflow: { ref: 'mine:a' }, text: 'green tea' })
    expect(matchRun(list, 'Research tea')).toMatchObject({ workflow: { ref: 'mine:b' }, text: 'tea' })
    expect(matchRun(list, 'nothing here')).toBeNull()
    expect(parseSlash('/run research and write tea', [])).toEqual({ kind: 'run', text: 'research and write tea' })
    expect(parseSlash('/run', [])).toMatchObject({ kind: 'problem' })
  })
})

function io(answers: string[], opts: { review?: boolean[]; failStep?: number; stopStep?: number } = {}) {
  const sent: { text: string; profile: string | null }[] = []
  const notes: { index: number; text: string; outcome: string }[] = []
  const reviews = [...(opts.review ?? [])]
  const x: WorkflowIO = {
    send: async (text, profile, index): Promise<StepRun> => {
      sent.push({ text, profile })
      return { ok: index !== opts.failStep, stopped: index === opts.stopStep, answer: answers[index] ?? '', helpersUsed: [] }
    },
    review: async () => ({ output: { pass: reviews.shift() ?? true, reason: 'Checked.' }, error: null }),
    fileExists: (p) => p === 'drafts/article.md',
    profile: (ref) => (ref ? { name: 'Writer', instructions: 'Write plainly.' } : null),
    note: (index, text, outcome) => notes.push({ index, text, outcome })
  }
  return { io: x, sent, notes }
}

describe('running a workflow', () => {
  it('runs the steps in order, each using the one before', async () => {
    const t = io(['RESEARCH NOTES', 'THE DRAFT', 'LOOKS GOOD', 'FINAL'])
    const r = await runWorkflow(article(), { topic: 'tea' }, t.io)
    expect(r).toEqual({ status: 'done', note: 'All 4 steps done.', ran: [0, 1, 2, 3] })
    expect(t.sent.map((s) => s.profile)).toEqual([null, P, null, null])
    expect(t.sent[0]!.text).toContain('Research tea.')
    expect(t.sent[1]!.text).toContain('RESEARCH NOTES')
    expect(t.sent[1]!.text).toContain('Write plainly.')
    expect(t.sent[3]!.text).toContain('LOOKS GOOD')
    expect(t.notes).toEqual([{ index: 2, text: 'Check: Checked. Carrying on.', outcome: 'passed' }])
  })

  it('stops when a check fails, and says why', async () => {
    const t = io(['a', 'b', 'c', 'd'], { review: [false] })
    const r = await runWorkflow(article(), { topic: 'tea' }, t.io)
    expect(r.status).toBe('stopped')
    expect(r.ran).toEqual([0, 1, 2])
    expect(t.notes[0]).toMatchObject({ index: 2, outcome: 'stopped', text: 'The workflow stopped after step 3 (Review): Checked. (If it’s not true that a reviewer agrees that it follows the style guide, stop the workflow.)' })
  })

  it('skips ahead, and stops on errors or when you stop it', async () => {
    const def = parseWorkflowDef({
      name: 'Triage',
      steps: [
        { name: 'Look', prompt: 'look', gate: { check: { kind: 'contains', text: 'nothing to do' }, when: 'passes', then: 'skip', skipTo: 3 } },
        { name: 'Fix', prompt: 'fix' },
        { name: 'Report', prompt: 'report {{step 2}}' }
      ]
    })
    const t = io(['There is Nothing To Do here', 'x', 'done'])
    const r = await runWorkflow(def, {}, t.io)
    expect(r.ran).toEqual([0, 2])
    expect(t.sent[1]!.text).toContain('report (that step was skipped)')
    expect(t.notes[0]!.outcome).toBe('skipped')
    expect((await runWorkflow(def, {}, io(['a', 'b'], { failStep: 1 }).io)).status).toBe('error')
    expect(await runWorkflow(def, {}, io(['a'], { stopStep: 0 }).io)).toMatchObject({ status: 'stopped', ran: [0] })
  })

  it('collects the agent’s answer from a run’s events, without helpers’ text', () => {
    const a = new AnswerCollector('t1')
    a.add({ kind: 'text-delta', turnId: 't1', blockKey: 'b1', text: 'Hel' })
    a.add({ kind: 'text-delta', turnId: 't1', blockKey: 'b1', text: 'lo' })
    a.add({ kind: 'text', turnId: 't1', blockKey: 'h1', text: 'helper notes', parent: 'x' })
    a.add({ kind: 'text', turnId: 't2', blockKey: 'b9', text: 'other run' })
    a.add({ kind: 'tool-call', turnId: 't1', toolUseId: 'u', name: 'Agent', label: '', input: { subagent_type: 'researcher' } } as AgentEvent)
    a.add({ kind: 'text', turnId: 't1', blockKey: 'b2', text: 'World' })
    expect(a.text).toBe('Hello\n\nWorld')
    expect([...a.helpers]).toEqual(['researcher'])
  })
})

describe('workflows on this Mac', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-workflows-')))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('are stored, and a task can run one as several messages in one chat', async () => {
    const db = new ChatStore(':memory:').database
    const store = new WorkflowStore(db)
    const w = store.save(null, article())
    expect(store.list().map((x) => x.def.name)).toEqual(['Research and write'])
    expect(() => store.save('22222222-2222-4222-8222-222222222222', article())).toThrow(/doesn’t exist/)

    const tasks = new TaskStore(db)
    const task = tasks.save(parseTask({ name: 'Weekly article', folder: dir, cadence: { kind: 'weekly', day: 1, at: '09:00' }, workflow: { ref: `mine:${w.id}`, inputs: { topic: 'tea' } } }))
    expect(task.workflow).toEqual({ ref: `mine:${w.id}`, inputs: { topic: 'tea' } })
    expect(task.prompt).toBe('Runs a workflow.')

    const sent: { turnId: string; text: string; profile: string | null }[] = []
    const recorded: string[] = []
    const events: AgentEvent[] = []
    let profile: string | null = null
    const runner = new TaskRunner({
      store: tasks,
      open: () => {
        let id: string | null = null
        return {
          session: {
            setProfile: (ref) => (profile = ref),
            run: async (text, _k, emit, turnId) => {
              sent.push({ turnId, text, profile })
              emit({ kind: 'text', turnId, blockKey: 'b', text: `answer ${sent.length}` })
              emit({ kind: 'done', turnId, ok: true, stopped: false, durationMs: 1, numTurns: 1, inputTokens: 1, outputTokens: 1, costUsd: 0.01, errors: [] })
            }
          },
          recorder: {
            get chatId() {
              return id
            },
            userSent: (turnId) => {
              id ??= 'chat-1'
              recorded.push(turnId)
            }
          }
        }
      },
      apiKey: () => 'sk-ant-test',
      blocked: () => null,
      onEvent: (e) => events.push(e),
      onRun: () => {},
      onChange: () => {},
      workflow: () => ({
        def: store.get(w.id)!.def,
        inputs: { topic: 'tea' },
        review: async () => ({ output: { pass: false, reason: 'No headings.' }, error: null }),
        fileExists: () => false,
        profile: () => ({ name: 'Writer', instructions: 'Write plainly.' }),
        profileLabel: () => null
      })
    })
    runner.runNow(task.id)
    await new Promise((r) => setTimeout(r, 50))
    // Three steps ran (the review failed), each its own message in the same chat.
    expect(sent.map((s) => s.profile)).toEqual([null, P, null])
    expect(new Set(sent.map((s) => s.turnId)).size).toBe(3)
    expect(recorded).toEqual(sent.map((s) => s.turnId))
    expect(sent[1]!.text).toContain('answer 1')
    const last = tasks.get(task.id)!.lastRun!
    expect(last).toMatchObject({ status: 'stopped', chatId: 'chat-1' })
    expect(last.note).toMatch(/No headings/)
    expect(last.costUsd).toBeCloseTo(0.03)
    expect(events.find((e) => e.kind === 'workflow-note')).toMatchObject({ turnId: sent[2]!.turnId, outcome: 'stopped' })
  })
})

describe('workflow notes in a saved chat', () => {
  it('are saved with their step, though they come after it finished', async () => {
    const { ChatRecorder } = await import('../src/main/chatRecorder')
    const store = new ChatStore(':memory:')
    const r = new ChatRecorder(store, '/f')
    r.userSent('t1', 'Workflow “X”, step 1 of 2: Look', { plan: false, safe: false })
    r.event({ kind: 'done', turnId: 't1', ok: true, stopped: false, durationMs: 1, numTurns: 1, inputTokens: 1, outputTokens: 1, costUsd: 0, errors: [] }, null)
    r.event({ kind: 'workflow-note', turnId: 't1', text: 'Skipping to step 2.', outcome: 'skipped' }, null)
    expect(store.getChat(r.chatId!)!.turns[0]!.workflowNote).toEqual({ text: 'Skipping to step 2.', outcome: 'skipped' })
  })
})
