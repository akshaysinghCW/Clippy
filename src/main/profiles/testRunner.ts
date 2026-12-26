// Runs a profile's test prompts (Stage 21): each in its own empty folder, in a
// fresh session with the profile, unattended (anything that needs approval is
// refused), then checks the answer and the folder. Kept free of Electron (the
// session and the reviewer are passed in) so it can be tested.

import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join, relative, resolve, isAbsolute } from 'node:path'
import { chatReducer, initialChat } from '@shared/chatState'
import { plainCheck, REVIEW_MODEL, reviewResult, type CheckResult, type ProfileDef, type ProfileTestRun, type TestResult } from '@shared/profiles'
import type { AgentEvent } from '@shared/types'

export interface TestSession {
  run(text: string, apiKey: string, emit: (event: AgentEvent) => void, turnId: string): Promise<void>
}

export interface ReviewOutcome {
  output: unknown
  costUsd: number
  inputTokens: number
  outputTokens: number
  error: string | null
}

export interface TestRunnerDeps {
  /** A session for one test, in `folder`, with the profile, unattended. */
  open(folder: string): TestSession
  review(criteria: string, task: string, answer: string, folder: string): Promise<ReviewOutcome>
  apiKey: string
  /** Each run's and each review's cost, to record. */
  onUsage(u: { costUsd: number; inputTokens: number; outputTokens: number; model: string | null }): void
  onProgress?(done: number, total: number): void
  /** Each test's whole answer and how long it took (for experiments, Stage 36). */
  onAnswer?(testId: string, answer: string, ms: number): void
  now?: () => number
}

/** The folder a profile's tests run in (emptied before each run, kept afterwards to look at). */
export function testsFolder(root: string, profileId: string): string {
  return join(root, profileId)
}

const ANSWER_EXCERPT = 2000

export async function runProfileTests(profileId: string, def: ProfileDef, root: string, deps: TestRunnerDeps): Promise<ProfileTestRun> {
  const base = testsFolder(root, profileId)
  rmSync(base, { recursive: true, force: true })
  mkdirSync(base, { recursive: true })
  const results: TestResult[] = []
  let total = 0
  for (const [i, test] of def.tests.entries()) {
    const folder = join(base, `${i + 1}-${test.id}`)
    mkdirSync(folder, { recursive: true })
    const turnId = randomUUID()
    let chat = chatReducer(initialChat, { type: 'user-sent', turnId, prompt: test.prompt })
    let cost = 0
    let model: string | null = null
    const helpersUsed = new Set<string>()
    let error: string | null = null
    const started = Date.now()
    try {
      const session = deps.open(folder)
      await session.run(test.prompt, deps.apiKey, (event) => {
        chat = chatReducer(chat, { type: 'event', event })
        if (event.kind === 'started' && event.model) model = event.model
        if (event.kind === 'tool-call' && event.name === 'Agent' && !event.parent) {
          const helper = (event.input as { subagent_type?: unknown } | null)?.subagent_type
          if (typeof helper === 'string') helpersUsed.add(helper)
        }
        if (event.kind === 'done') {
          cost += event.costUsd
          deps.onUsage({ costUsd: event.costUsd, inputTokens: event.inputTokens, outputTokens: event.outputTokens, model })
          if (!event.ok && !error) error = event.errors.join(' ') || 'The run ended with an error.'
        }
      }, turnId)
    } catch (err) {
      error = (err as Error).message
    }
    const turn = chat.turns[0]!
    if (!error && turn.errors.length) error = turn.errors.join(' ')
    const answer = turn.items.flatMap((it) => (it.type === 'text' ? [it.text] : [])).join('\n\n')
    deps.onAnswer?.(test.id, answer, Date.now() - started)
    const exists = (p: string): boolean => {
      const abs = resolve(folder, p)
      const rel = relative(folder, abs)
      return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel) && existsSync(abs)
    }
    const checks: CheckResult[] = []
    for (const check of test.checks) {
      if (check.kind !== 'review') {
        checks.push(plainCheck(check, answer, exists, [...helpersUsed]))
        continue
      }
      if (!answer.trim()) {
        checks.push({ check, pass: false, detail: 'There was no answer to review.' })
        continue
      }
      const r = await deps.review(check.criteria, test.prompt, answer, folder)
      cost += r.costUsd
      deps.onUsage({ costUsd: r.costUsd, inputTokens: r.inputTokens, outputTokens: r.outputTokens, model: REVIEW_MODEL })
      checks.push(r.error && r.output === null ? { check, pass: false, detail: r.error } : reviewResult(check, r.output))
    }
    total += cost
    results.push({
      testId: test.id,
      prompt: test.prompt,
      pass: !error && checks.every((c) => c.pass),
      checks,
      answer: answer.slice(0, ANSWER_EXCERPT),
      error,
      costUsd: cost,
      model
    })
    deps.onProgress?.(i + 1, def.tests.length)
  }
  return { at: deps.now?.() ?? Date.now(), pass: results.length > 0 && results.every((r) => r.pass), results, costUsd: total, folder: base }
}
