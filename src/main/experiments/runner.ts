// Experiments (Stage 36): run a profile's or a workflow's test set with one
// variant (a version, and maybe another model), then score each answer
// against the rubric and the expected answer. Kept free of Electron (running
// a test case and asking the scorer are passed in) so it can be tested.

import { closenessPrompt, parseScore, rubricPrompt, type ExperimentRow, type Score } from '@shared/experiments'

export interface CaseResult {
  answer: string
  costUsd: number
  ms: number
  error: string | null
  checksPass: boolean | null
}

export interface ExperimentCase {
  id: string
  /** What the test asks, in words (shown in the table, and given to the scorer as the task). */
  label: string
  task: string
  expected: string
}

export interface ScoreDeps {
  /** One structured answer from the scorer model, and what it cost. */
  score(prompt: string): Promise<{ output: unknown; costUsd: number; error: string | null }>
}

/** Score finished cases: the rubric (if any) and closeness to each expected answer (if any). */
export async function scoreCases(cases: ExperimentCase[], results: Map<string, CaseResult>, rubric: string, deps: ScoreDeps): Promise<ExperimentRow[]> {
  const rows: ExperimentRow[] = []
  for (const c of cases) {
    const r = results.get(c.id) ?? { answer: '', costUsd: 0, ms: 0, error: 'It didn’t run.', checksPass: null }
    let cost = r.costUsd
    const ask = async (prompt: string): Promise<Score | null> => {
      const s = await deps.score(prompt)
      cost += s.costUsd
      return s.error ? null : parseScore(s.output)
    }
    const scorable = !r.error && r.answer.trim().length > 0
    const rubricScore = rubric.trim() && scorable ? await ask(rubricPrompt(rubric, c.task, r.answer)) : null
    const closeness = c.expected.trim() && scorable ? await ask(closenessPrompt(c.expected, c.task, r.answer)) : null
    rows.push({
      testId: c.id,
      label: c.label,
      answer: r.answer.slice(0, 4000),
      rubric: rubricScore,
      closeness,
      checksPass: r.checksPass,
      costUsd: cost,
      ms: r.ms,
      error: r.error
    })
  }
  return rows
}
