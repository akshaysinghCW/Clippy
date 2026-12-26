// Tasks for the team (Stage 34): what a published task holds, and the change
// history in words. Kept free of Electron and the DOM so it can be
// unit-tested and used by the UI.

import { describeCadence, parseCadence, type Cadence } from './schedule'
import { describeTrigger, parseTrigger, type TaskTrigger } from './triggers'
import { isWidgetKind, type WidgetKind } from './widgets'
import type { TaskPolicy } from './types'

/** What's published: no folder, key or anything secret. */
export interface TeamTaskDef {
  prompt: string
  cadence: Cadence
  /** A schedule (null), or a trigger. "After another task" isn't published (task ids are per Mac). */
  trigger: TaskTrigger | null
  policy: TaskPolicy
  widget: WidgetKind | null
  /** A team profile ("team:<id>"), or null for the default. Personal profiles aren't published. */
  profileRef: string | null
}

export function parseTeamTaskDef(raw: unknown): TeamTaskDef {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const prompt = typeof r.prompt === 'string' ? r.prompt.trim() : ''
  if (!prompt || prompt.length > 20_000) throw new Error('The task has no instructions.')
  let trigger: TaskTrigger | null = null
  try {
    trigger = parseTrigger(r.trigger)
  } catch {
    trigger = null
  }
  const p = r.policy && typeof r.policy === 'object' ? (r.policy as Record<string, unknown>) : {}
  return {
    prompt,
    cadence: parseCadence(r.cadence),
    trigger: trigger?.kind === 'after-task' ? null : trigger,
    policy: {
      allowWrites: p.allowWrites === true,
      allowShell: p.allowShell === true,
      allowConnectorChanges: p.allowConnectorChanges === true,
      allowWeb: p.allowWeb === true
    },
    widget: isWidgetKind(r.widget) ? r.widget : null,
    profileRef: typeof r.profileRef === 'string' && r.profileRef.startsWith('team:') ? r.profileRef : null
  }
}

/** The published form of a local task. */
export function teamTaskDef(t: { prompt: string; cadence: Cadence; trigger: TaskTrigger | null; policy: TaskPolicy; widget: WidgetKind | null; profileRef: string | null }): TeamTaskDef {
  return parseTeamTaskDef({ prompt: t.prompt, cadence: t.cadence, trigger: t.trigger, policy: t.policy, widget: t.widget, profileRef: t.profileRef })
}

/** "Fridays at 16:00" or the trigger in words. */
export function whenText(d: TeamTaskDef): string {
  return d.trigger ? describeTrigger(d.trigger, () => null) : describeCadence(d.cadence)
}

export interface TeamTaskVersion {
  version: number
  name: string
  def: TeamTaskDef
  projectName: string | null
  audienceAll: boolean
  changedBy: string
  changedAt: string
}

const POLICY_WORDS: Record<keyof TaskPolicy, string> = {
  allowWrites: 'changing files',
  allowShell: 'shell commands',
  allowConnectorChanges: 'connector changes',
  allowWeb: 'web tools'
}

/** What changed from one version to the next, in words ("Renamed to …", "New instructions", …). */
export function describeChange(prev: TeamTaskVersion | null, next: TeamTaskVersion): string[] {
  if (!prev) return ['Published']
  const out: string[] = []
  if (prev.name !== next.name) out.push(`Renamed to “${next.name}”`)
  if (prev.def.prompt !== next.def.prompt) out.push('New instructions')
  if (whenText(prev.def) !== whenText(next.def)) out.push(`Now runs: ${whenText(next.def)}`)
  for (const k of Object.keys(POLICY_WORDS) as (keyof TaskPolicy)[]) {
    if (prev.def.policy[k] !== next.def.policy[k]) out.push(`${next.def.policy[k] ? 'Allows' : 'No longer allows'} ${POLICY_WORDS[k]} without asking`)
  }
  if (prev.def.widget !== next.def.widget) out.push(next.def.widget ? `Shown on Today as a ${next.def.widget}` : 'No longer shown on Today')
  if (prev.def.profileRef !== next.def.profileRef) out.push('Different agent profile')
  if (prev.projectName !== next.projectName) out.push(`Results go to “${next.projectName ?? 'a removed project'}”`)
  if (prev.audienceAll !== next.audienceAll) out.push(next.audienceAll ? 'Shown to everyone in the team' : 'Shown to chosen people')
  return out.length ? out : ['Saved without changes']
}

/** A team task as this Mac sees it. */
export interface TeamTaskInfo {
  id: string
  name: string
  def: TeamTaskDef
  ownerId: string
  ownerName: string
  /** You run it (it's published from one of your tasks). */
  mine: boolean
  /** Your task on this Mac that it's published from, if any. */
  localTaskId: string | null
  projectId: string
  projectName: string
  audienceAll: boolean
  /** The chosen people (only known to the owner and admins). */
  audience: string[]
  version: number
  lastStatus: 'done' | 'error' | 'stopped' | 'skipped' | null
  lastRunAt: string | null
  lastResult: unknown
  /** The latest run's chat, shared to the project. */
  lastSharedChatId: string | null
  subscribed: boolean
}
