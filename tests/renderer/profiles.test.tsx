import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import { parseProfileDef } from '../../src/shared/profiles'
import { parseWorkflowDef } from '../../src/shared/workflows'
import type { AppState } from '../../src/shared/types'

beforeAll(() => {
  ;(globalThis as { window?: unknown }).window = { clippy: {} }
})

const ID = '11111111-1111-4111-8111-111111111111'
const def = parseProfileDef({ name: 'Quick chores', model: 'claude-haiku-5-5', shell: false, allowWrites: false, tests: [{ prompt: 'List three things', checks: [] }] })
const run = {
  at: 1,
  pass: false,
  costUsd: 0.002,
  folder: '/tmp/x',
  results: [
    { testId: 't1', prompt: 'List three things', pass: false, checks: [{ check: { kind: 'contains' as const, text: 'three' }, pass: false, detail: 'Missing.' }], answer: 'one', error: null, costUsd: 0.002, model: 'claude-haiku-5-5' }
  ]
}

function app(): AppState {
  return {
    profiles: [{ ref: `mine:${ID}`, id: ID, scope: 'mine', def, published: true, publishedChanged: true, lastRun: run }],
    connectors: [],
    canPublishProfiles: true,
    teamProfilesProblem: null,
    workflows: [
      {
        ref: 'mine:22222222-2222-4222-8222-222222222222',
        id: '22222222-2222-4222-8222-222222222222',
        scope: 'mine',
        published: false,
        publishedChanged: false,
        def: parseWorkflowDef({
          name: 'Research and write',
          inputs: [{ name: 'topic', label: 'What topic?' }],
          steps: [
            { name: 'Research', prompt: 'Research {{topic}}', profileRef: `mine:${ID}` },
            { name: 'Review', prompt: 'Review {{step 1}}', gate: { check: { kind: 'review', criteria: 'it has sources' }, when: 'fails', then: 'stop' } }
          ]
        })
      }
    ],
    workflowsProblem: null,
    workflowRunning: null,
    account: { teams: [], currentTeamId: null },
    folder: '/tmp/work'
  } as unknown as AppState
}

describe('profiles dialog', () => {
  it('shows a profile’s settings, publishing and its last test run', async () => {
    const { ProfilesDialog } = await import('../../src/renderer/src/components/ProfilesDialog')
    const out = renderToStaticMarkup(<ProfilesDialog app={app()} onState={() => {}} skills={[]} onClose={() => {}} onRunWorkflow={() => {}} />)
    for (const text of ['Quick chores', 'Haiku 5.5', 'only read and search files', 'no shell commands', 'Publish changes', 'Run tests', '0 of 1 passed', 'Missing.']) {
      expect(out).toContain(text)
    }
  })

  it('has a Workflows tab listing workflows, their steps and checks', async () => {
    const { ProfilesDialog } = await import('../../src/renderer/src/components/ProfilesDialog')
    const out = renderToStaticMarkup(<ProfilesDialog app={app()} onState={() => {}} skills={[]} onClose={() => {}} onRunWorkflow={() => {}} initialTab="workflows" />)
    for (const text of ['Agent Studio', 'Research and write', '2 steps', 'Asks for: What topic?', 'Quick chores', 'If it’s not true that a reviewer agrees that it has sources, stop the workflow', 'Run…']) {
      expect(out).toContain(text)
    }
  })
})
