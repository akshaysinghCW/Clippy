// Workflows (Stage 35): a list of steps, each a message to the agent with its
// own profile, that can use the workflow's inputs and earlier steps' answers,
// and can stop the workflow or skip ahead depending on a check. Kept free of
// Electron and the DOM so it can be unit-tested and used by the UI.

import { connectorNames, parseProfileRef, type ProfileCheck } from './profiles'

export interface WorkflowInput {
  /** Used as {{name}} in steps: letters, digits and _. */
  name: string
  /** What the person running it is asked. */
  label: string
  kind: 'text' | 'file'
  required: boolean
}

/** After a step: if its check comes out a certain way, stop or skip ahead. */
export interface StepGate {
  check: ProfileCheck
  /** When the check passes, or when it fails. */
  when: 'passes' | 'fails'
  then: 'stop' | 'skip'
  /** For "skip": the step to go to (1-based, after this one). */
  skipTo?: number
}

export interface WorkflowStep {
  /** A short name: "Research". */
  name: string
  /** The message, with {{input}} and {{step N}} placeholders. */
  prompt: string
  /** The step's agent profile ("mine:…" or "team:…"), or null for the default. */
  profileRef: string | null
  gate: StepGate | null
  /** Stage 36: the connectors (ids) or connector tools this step may use, of its profile's. Null: all of them. */
  connectors: string[] | null
}

/** Stage 36: a test case for experiments: inputs to run with, and optionally a good final answer. */
export interface WorkflowTest {
  id: string
  inputs: Record<string, string>
  expected: string
}

export interface WorkflowDef {
  name: string
  description: string
  inputs: WorkflowInput[]
  steps: WorkflowStep[]
  /** Stage 36: test cases, and what a good final answer is (for scoring 1 to 5). */
  tests: WorkflowTest[]
  rubric: string
}

export const MAX_STEPS = 12
export const MAX_INPUTS = 8
/** Longest answer from an earlier step put into a later one. */
export const MAX_STEP_ANSWER = 20_000

const INPUT_NAME = /^[a-z][a-z0-9_]{0,29}$/

function str(v: unknown, max: number, what: string, required = false): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (required && !s) throw new Error(`${what} is empty.`)
  if (s.length > max) throw new Error(`${what} is too long (at most ${max} characters).`)
  return s
}

function parseGateCheck(raw: unknown): ProfileCheck {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  if (r.kind === 'contains') return { kind: 'contains', text: str(r.text, 500, 'The text to look for', true) }
  if (r.kind === 'review') return { kind: 'review', criteria: str(r.criteria, 2000, 'What the reviewer checks', true) }
  if (r.kind === 'file-exists') {
    const path = str(r.path, 300, 'The file', true)
    if (path.startsWith('/') || path.startsWith('~') || path.split(/[\\/]/).includes('..')) throw new Error('A file check names a file inside the folder, like drafts/article.md.')
    return { kind: 'file-exists', path }
  }
  throw new Error('Choose what the step checks.')
}

/** The placeholders in a prompt: inputs by name, and earlier steps by number. */
export function placeholders(prompt: string): { inputs: string[]; steps: number[] } {
  const inputs: string[] = []
  const steps: number[] = []
  for (const m of prompt.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
    const key = m[1]!.toLowerCase()
    const step = /^step\s+(\d{1,2})$/.exec(key)
    if (step) steps.push(Number(step[1]))
    else inputs.push(key)
  }
  return { inputs, steps }
}

/** Check a workflow from the UI, storage or the team. Throws with an explanation if it isn't usable. */
export function parseWorkflowDef(raw: unknown): WorkflowDef {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const name = str(r.name, 60, 'The workflow’s name', true)
  const rawInputs = Array.isArray(r.inputs) ? r.inputs : []
  if (rawInputs.length > MAX_INPUTS) throw new Error(`A workflow has at most ${MAX_INPUTS} inputs.`)
  const inputs: WorkflowInput[] = rawInputs.map((x, i) => {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
    const n = str(o.name, 30, `Input ${i + 1}’s name`, true).toLowerCase()
    if (!INPUT_NAME.test(n) || n === 'step') throw new Error(`Input names are short words like topic or style_guide (“${n}” isn’t).`)
    return { name: n, label: str(o.label, 200, `Input ${i + 1}’s question`) || n, kind: o.kind === 'file' ? 'file' : 'text', required: o.required !== false }
  })
  if (new Set(inputs.map((i) => i.name)).size !== inputs.length) throw new Error('Two inputs have the same name.')
  const rawSteps = Array.isArray(r.steps) ? r.steps : []
  if (!rawSteps.length) throw new Error('Add at least one step.')
  if (rawSteps.length > MAX_STEPS) throw new Error(`A workflow has at most ${MAX_STEPS} steps.`)
  const steps: WorkflowStep[] = rawSteps.map((x, i) => {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
    const n = i + 1
    const prompt = str(o.prompt, 8000, `Step ${n}’s message`, true)
    const used = placeholders(prompt)
    const unknown = used.inputs.find((u) => !inputs.some((inp) => inp.name === u))
    if (unknown) throw new Error(`Step ${n} uses {{${unknown}}}, which isn’t one of the inputs.`)
    const later = used.steps.find((s) => s < 1 || s >= n)
    if (later !== undefined) throw new Error(`Step ${n} can only use earlier steps’ answers ({{step ${later}}} isn’t earlier).`)
    const profileRef = o.profileRef ? (parseProfileRef(o.profileRef) ? (o.profileRef as string) : null) : null
    if (o.profileRef && !profileRef) throw new Error(`Step ${n}’s profile isn’t valid.`)
    let gate: StepGate | null = null
    if (o.gate && typeof o.gate === 'object') {
      const g = o.gate as Record<string, unknown>
      const then = g.then === 'skip' ? 'skip' : 'stop'
      gate = { check: parseGateCheck(g.check), when: g.when === 'passes' ? 'passes' : 'fails', then }
      if (then === 'skip') {
        const to = typeof g.skipTo === 'number' ? Math.floor(g.skipTo) : NaN
        if (!(to > n + 1 && to <= rawSteps.length)) throw new Error(`Step ${n} can skip ahead to a step after step ${n + 1} (up to ${rawSteps.length}).`)
        gate.skipTo = to
      }
    }
    const connectors = o.connectors === null || o.connectors === undefined ? null : connectorNames(o.connectors, `step ${n}’s connectors`)
    return { name: str(o.name, 60, `Step ${n}’s name`) || `Step ${n}`, prompt, profileRef, gate, connectors }
  })
  const rawTests = Array.isArray(r.tests) ? r.tests : []
  if (rawTests.length > 20) throw new Error('A workflow has at most 20 test cases.')
  const tests: WorkflowTest[] = rawTests.map((x, i) => {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
    const given = o.inputs && typeof o.inputs === 'object' ? (o.inputs as Record<string, unknown>) : {}
    const vals: Record<string, string> = {}
    for (const inp of inputs) vals[inp.name] = str(given[inp.name], 20_000, `Test ${i + 1}’s ${inp.name}`)
    const id = typeof o.id === 'string' && /^[a-z0-9][a-z0-9_.-]{0,39}$/i.test(o.id) ? o.id : `t${i + 1}`
    return { id, inputs: vals, expected: str(o.expected, 8000, `Test ${i + 1}’s expected answer`) }
  })
  return { name, description: str(r.description, 500, 'The description'), inputs, steps, tests, rubric: str(r.rubric, 4000, 'The rubric') }
}

/** Check what the person running it gave. Throws with an explanation. */
export function parseInputs(def: WorkflowDef, raw: unknown): Record<string, string> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: Record<string, string> = {}
  for (const input of def.inputs) {
    const v = typeof r[input.name] === 'string' ? (r[input.name] as string).trim() : ''
    if (!v && input.required) throw new Error(`Give “${input.label}”.`)
    if (v.length > 20_000) throw new Error(`“${input.label}” is too long.`)
    out[input.name] = v
  }
  return out
}

/** A step's message with its placeholders filled in. */
export function fillPrompt(prompt: string, inputs: Record<string, string>, answers: readonly (string | undefined)[]): string {
  return prompt.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (whole, raw: string) => {
    const key = raw.toLowerCase()
    const step = /^step\s+(\d{1,2})$/.exec(key)
    if (step) {
      const a = answers[Number(step[1]) - 1]
      if (a === undefined) return '(that step was skipped)'
      return a.length > MAX_STEP_ANSWER ? `${a.slice(0, MAX_STEP_ANSWER)}\n[…the rest is cut]` : a
    }
    return key in inputs ? inputs[key]! : whole
  })
}

/** The message the agent gets for a step: where it is in the workflow, then the step (and the step profile's instructions, when they aren't the chat's). */
export function stepMessage(def: WorkflowDef, index: number, filled: string, profile: { name: string; instructions: string } | null): string {
  const head = `Workflow “${def.name}”, step ${index + 1} of ${def.steps.length}: ${def.steps[index]!.name}`
  const extra = profile?.instructions.trim() ? `\n\nFor this step, follow the instructions of the “${profile.name}” profile:\n<profile-instructions>\n${profile.instructions.trim()}\n</profile-instructions>` : ''
  return `${head}${extra}\n\n${filled}`
}

/** What a gate decides after a step, given whether its check passed. */
export function gateOutcome(gate: StepGate | null, pass: boolean | null, current: number): { kind: 'next' } | { kind: 'stop' } | { kind: 'skip'; to: number } {
  if (!gate || pass === null) return { kind: 'next' }
  const fires = gate.when === 'passes' ? pass : !pass
  if (!fires) return { kind: 'next' }
  return gate.then === 'stop' ? { kind: 'stop' } : { kind: 'skip', to: gate.skipTo ?? current + 2 }
}

/** "If the reviewer says no, stop" in words, for the editor and notes. */
export function describeGate(g: StepGate): string {
  const what =
    g.check.kind === 'contains'
      ? `the answer mentions “${g.check.text}”`
      : g.check.kind === 'file-exists'
        ? `${g.check.path} exists`
        : g.check.kind === 'review'
          ? `a reviewer agrees that ${g.check.criteria}`
          : `the ${g.check.helper} helper was asked`
  return `If ${g.when === 'passes' ? '' : 'it’s not true that '}${what}, ${g.then === 'stop' ? 'stop the workflow' : `skip to step ${g.skipTo}`}`
}

/** A workflow reference: "mine:<id>" or "team:<id>", like profiles. */
export function workflowRef(scope: 'mine' | 'team', id: string): string {
  return `${scope}:${id}`
}

export interface WorkflowInfo {
  ref: string
  id: string
  scope: 'mine' | 'team'
  def: WorkflowDef
  /** Yours, published to the team (and whether it changed since). */
  published: boolean
  publishedChanged: boolean
  /** Stage 36: as for profiles (see ProfileInfo). */
  version: number
  teamVersion: number | null
  updateAvailable: boolean
  followLatest: boolean
}

/** The workflow /run names (by name, ignoring case, spaces and dashes). */
export function findWorkflow(list: readonly WorkflowInfo[], word: string): WorkflowInfo | undefined {
  const norm = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, '')
  const w = norm(word)
  return list.find((x) => norm(x.def.name) === w) ?? list.find((x) => norm(x.def.name).startsWith(w))
}

/** "/run research draft about tea" → the workflow named by the longest run of words, and the rest. */
export function matchRun(list: readonly WorkflowInfo[], rest: string): { workflow: WorkflowInfo; text: string } | null {
  const words = rest.trim().split(/\s+/).filter(Boolean)
  const norm = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, '')
  for (let k = words.length; k >= 1; k--) {
    const name = norm(words.slice(0, k).join(' '))
    const w = list.find((x) => norm(x.def.name) === name)
    if (w) return { workflow: w, text: words.slice(k).join(' ') }
  }
  return null
}
