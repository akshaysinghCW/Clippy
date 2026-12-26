// Runs a workflow (Stage 35): each step is one message in the same chat, with
// its own profile; after a step, its check can stop the workflow or skip
// ahead. Kept free of Electron (sending a message, reviewing and looking for
// files are passed in) so it can be tested.

import { plainCheck, reviewPrompt, reviewResult, type CheckResult } from '@shared/profiles'
import { describeGate, fillPrompt, gateOutcome, stepMessage, type WorkflowDef } from '@shared/workflows'

export interface StepRun {
  ok: boolean
  stopped: boolean
  /** The agent's answer (its text). */
  answer: string
  helpersUsed: string[]
}

export interface WorkflowIO {
  /** Send one step's message in the workflow's chat with this profile; resolves when it finishes. */
  send(text: string, profileRef: string | null, index: number, connectors: string[] | null): Promise<StepRun>
  /** A second model's judgement (for "a reviewer agrees that …" checks). */
  review(prompt: string): Promise<{ output: unknown; error: string | null }>
  /** A file in the workflow's folder exists. */
  fileExists(path: string): boolean
  /** The step profile's name and instructions, or null for the default. */
  profile(ref: string | null): { name: string; instructions: string } | null
  /** Say what happened after a step (shown in the chat under the step). */
  note(index: number, text: string, outcome: 'passed' | 'stopped' | 'skipped' | 'failed'): void
}

export interface WorkflowResult {
  status: 'done' | 'stopped' | 'error'
  /** Why it ended early, or a summary. */
  note: string
  /** The steps that ran (0-based). */
  ran: number[]
}

export async function runWorkflow(def: WorkflowDef, inputs: Record<string, string>, io: WorkflowIO): Promise<WorkflowResult> {
  const answers: (string | undefined)[] = []
  const ran: number[] = []
  // The chat's own profile (the first step's) is in its system prompt; other steps get their profile's instructions in the message.
  const chatProfile = def.steps[0]!.profileRef
  let i = 0
  while (i < def.steps.length) {
    const step = def.steps[i]!
    const text = stepMessage(def, i, fillPrompt(step.prompt, inputs, answers), step.profileRef !== chatProfile ? io.profile(step.profileRef) : null)
    const r = await io.send(text, step.profileRef, i, step.connectors)
    ran.push(i)
    answers[i] = r.answer
    if (r.stopped) return { status: 'stopped', note: `Stopped during step ${i + 1} (${step.name}).`, ran }
    if (!r.ok) {
      io.note(i, `The workflow stopped: step ${i + 1} (${step.name}) finished with an error.`, 'failed')
      return { status: 'error', note: `Step ${i + 1} (${step.name}) finished with an error.`, ran }
    }
    if (step.gate) {
      let result: CheckResult
      if (step.gate.check.kind === 'review') {
        const rv = await io.review(reviewPrompt(step.gate.check.criteria, text, r.answer))
        result = rv.error ? { check: step.gate.check, pass: false, detail: `The reviewer couldn’t answer: ${rv.error}` } : reviewResult(step.gate.check, rv.output)
        if (rv.error) {
          io.note(i, `The workflow stopped: step ${i + 1}’s check couldn’t be made (${rv.error}).`, 'failed')
          return { status: 'error', note: `Step ${i + 1}’s check couldn’t be made.`, ran }
        }
      } else {
        result = plainCheck(step.gate.check, r.answer, io.fileExists, r.helpersUsed)
      }
      const outcome = gateOutcome(step.gate, result.pass, i)
      const rule = describeGate(step.gate)
      if (outcome.kind === 'stop') {
        io.note(i, `The workflow stopped after step ${i + 1} (${step.name}): ${result.detail} (${rule}.)`, 'stopped')
        return { status: 'stopped', note: `Stopped after step ${i + 1}: ${result.detail}`, ran }
      }
      if (outcome.kind === 'skip') {
        io.note(i, `Skipping to step ${outcome.to} (${def.steps[outcome.to - 1]!.name}): ${result.detail} (${rule}.)`, 'skipped')
        i = outcome.to - 1
        continue
      }
      io.note(i, `Check: ${result.detail} Carrying on.`, 'passed')
    }
    i++
  }
  return { status: 'done', note: `All ${ran.length} step${ran.length === 1 ? '' : 's'} done.`, ran }
}
