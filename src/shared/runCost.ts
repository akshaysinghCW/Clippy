// What one run cost (Stage 27 fix). The CLI reports cost as a running total
// over the session, and a resumed chat continues from its saved total, so
// each run's own cost is the difference from the total before it. Kept free
// of Electron so it can be unit-tested.

import type { ModelCost } from './types'

/** The totals a chat had reached; `models` is null when they aren't known (chats from before this was tracked). */
export interface CostTotals {
  total: number
  models: Record<string, ModelCost> | null
}

export const NO_COST: CostTotals = { total: 0, models: {} }

/**
 * This run's cost, and the chat's new totals, from the running totals the
 * CLI reported. A total lower than before (the CLI started counting again)
 * counts as the whole run.
 */
export function runCost(before: CostTotals, reportedTotal: number, reportedModels?: Record<string, ModelCost>): {
  cost: number
  models: Record<string, ModelCost> | undefined
  after: CostTotals
} {
  const restarted = reportedTotal < before.total - 1e-12
  const base = restarted ? 0 : before.total
  const cost = Math.max(0, reportedTotal - base)
  let models: Record<string, ModelCost> | undefined
  if (reportedModels && (restarted || before.models)) {
    models = {}
    for (const [m, now] of Object.entries(reportedModels)) {
      const prev = restarted ? undefined : before.models?.[m]
      const d = {
        costUsd: Math.max(0, now.costUsd - (prev?.costUsd ?? 0)),
        inputTokens: Math.max(0, now.inputTokens - (prev?.inputTokens ?? 0)),
        outputTokens: Math.max(0, now.outputTokens - (prev?.outputTokens ?? 0))
      }
      if (d.costUsd > 0 || d.inputTokens > 0 || d.outputTokens > 0) models[m] = d
    }
  }
  return { cost, models, after: { total: reportedTotal, models: reportedModels ?? before.models } }
}

/**
 * Correct costs recorded as running totals (before this fix): in time order
 * within one chat, each run cost the difference from the highest total before it.
 */
export function correctRecorded(costs: number[]): number[] {
  let high = 0
  return costs.map((c) => {
    const run = Math.max(0, c - high)
    high = Math.max(high, c)
    return run
  })
}
