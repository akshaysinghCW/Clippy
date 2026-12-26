// What a tool call may do given the chat's plan mode and safe mode, on top
// of the folder guard. Kept free of Electron so it can be unit-tested.
//
// Plan mode uses the SDK's own plan mode. The agent writes its plan to a plan
// file in the app's agent-config folder (outside the working folder), then
// calls ExitPlanMode for approval. Until the plan is approved, that plan file
// is the only thing it may write.

import { extname, isAbsolute, relative, sep } from 'node:path'
import { checkToolCall, isInside, isRiskyPattern, pathsForTool, realResolve } from '../folderGuard'
import { blockedCommandWord, blockedHost, blockedPathPattern, type Guardrails } from '@shared/guardrails'
import { parseToolName } from '@shared/connectors'
import { NETWORK_REQUEST, SHELL_TOOL, shellInputProblem } from './sandbox'
import { fetchProblem, searchWithRules, WEB_FETCH, WEB_TOOLS, webChoice, type WebSettings } from '@shared/web'
import { NO_GUARDRAILS, webRules } from '@shared/guardrails'
import { computerAction, isLookOnly } from '@shared/computerUse'
import { emailTool, isReadTool, parseAddresses, type EmailTool } from '@shared/mail'

export const PLAN_TOOL = 'ExitPlanMode'

/** Tools that change files. Refused in safe mode, and in plan mode before the plan is approved. */
export const WRITE_TOOLS = new Set(['Write', 'Edit'])

const PLAN_FILE_TOOLS = new Set(['Read', 'Write', 'Edit'])

/** Loads a skill's instructions. It touches no files of its own. */
export const SKILL_TOOL = 'Skill'

/** Tools that may look inside the skills library (read-only). */
const READ_TOOLS = new Set(['Read', 'Glob', 'Grep'])

export interface ModeContext {
  folder: string
  /** Where the SDK keeps plan files: `<CLAUDE_CONFIG_DIR>/plans`. */
  plansDir: string
  /** The run is in plan mode and its plan hasn't been approved yet. */
  planActive: boolean
  safe: boolean
  /** Shell commands are enabled (they always run sandboxed). */
  shell: boolean
  /** Sandboxed commands may ask to reach the network. */
  networkAsk: boolean
  /** The skills library, readable (not writable) while skills are on. Omitted when none are on. */
  skillsDir?: string
  /** The memory file: the agent may read it and, outside safe and plan mode, change it. */
  memoryFile?: string
  /** The current team's guardrails, and its name for refusal messages. */
  guardrails?: Guardrails
  teamName?: string
  /** Connectors switched on for this run, and which of their tools only read. */
  connectors?: ConnectorRunInfo
  /** Web tools for this run (Stage 24), after Settings and the profile. Omitted: off. */
  web?: WebSettings
  /** Computer use is on for this run (Stage 25). */
  computer?: boolean
  /** The email and calendar tools offered in this run (Stage 32). Omitted: none. */
  email?: ReadonlySet<EmailTool>
  /** Helpers the agent may hand work to in this run (Stage 27). */
  helpers?: readonly string[]
}

export interface ConnectorRunInfo {
  /** Ids of the connectors on for this run. */
  ids: ReadonlySet<string>
  /** Known tools (mcp__<id>__<tool>) and whether each only reads. A tool not listed counts as able to change things. */
  readOnly: ReadonlyMap<string, boolean>
}

/** For a connector tool: whether it only reads (false if unknown). Null for other tools. */
export function connectorReadOnly(ctx: Pick<ModeContext, 'connectors'>, tool: string): boolean | null {
  if (!parseToolName(tool)) return null
  return ctx.connectors?.readOnly.get(tool) === true
}

const GUARDED_FILE_TOOLS = new Set(['Read', 'Write', 'Edit', 'Glob', 'Grep'])

/** A refusal that names the team rule, so the agent and the user know where it comes from. */
function teamRefusal(ctx: ModeContext, what: string): CallVerdict {
  return {
    decision: 'refuse',
    reason: `Refused by your team's rules${ctx.teamName ? ` (${ctx.teamName})` : ''}: ${what} Don't try to get around it; tell the user, who can ask a team owner or admin.`
  }
}

/** Team guardrails, checked before anything else. Null if they allow the call. */
function checkGuardrails(ctx: ModeContext, tool: string, args: Record<string, unknown>): CallVerdict | null {
  const g = ctx.guardrails
  if (!g) return null
  if ((g.blockedTools as readonly string[]).includes(tool)) return teamRefusal(ctx, `the ${tool} tool is turned off.`)
  const email = emailTool(tool)
  if (email && g.blockedTools.includes('Email')) return teamRefusal(ctx, 'email and calendar tools are turned off.')
  if (email && !isReadTool(email) && g.blockedTools.includes('Email changes')) return teamRefusal(ctx, 'email and calendars are read-only (no drafts, sending or calendar changes).')
  if (parseToolName(tool) && !email && g.blockedTools.includes('Connectors')) return teamRefusal(ctx, 'connectors are turned off.')
  if (WEB_TOOLS.has(tool) && g.blockedTools.includes('Web')) return teamRefusal(ctx, 'web tools are turned off.')
  if (computerAction(tool) && g.blockedTools.includes('Computer')) return teamRefusal(ctx, 'computer use is turned off.')
  if (tool === NETWORK_REQUEST && typeof args.host === 'string') {
    const hit = blockedHost(args.host, g.blockedHosts)
    if (hit) return teamRefusal(ctx, `connections to ${hit} are blocked.`)
  }
  if (tool === SHELL_TOOL && typeof args.command === 'string') {
    const hit = blockedCommandWord(args.command, g.blockedCommands)
    if (hit) return teamRefusal(ctx, `commands using \`${hit}\` are blocked.`)
  }
  if (GUARDED_FILE_TOOLS.has(tool) && g.blockedPaths.length) {
    const root = realResolve(ctx.folder, '/')
    for (const p of pathsForTool(tool, args) ?? []) {
      const rel = relative(root, realResolve(p, root))
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue // outside the folder: the folder guard decides
      const hit = blockedPathPattern(rel.split(sep).join('/'), g.blockedPaths)
      if (hit) return teamRefusal(ctx, `files matching \`${hit}\` are off limits.`)
    }
  }
  return null
}

const MEMORY_TOOLS = new Set(['Read', 'Write', 'Edit'])

/** True if `filePath` (relative paths are against the working folder) is the memory file itself. */
export function isMemoryFile(ctx: Pick<ModeContext, 'folder' | 'memoryFile'>, filePath: unknown): boolean {
  if (!ctx.memoryFile || typeof filePath !== 'string' || !filePath) return false
  return realResolve(filePath, ctx.folder) === realResolve(ctx.memoryFile, '/')
}

/** True if every path this read-only call touches is inside the skills library. */
function readsOnlySkills(ctx: ModeContext, tool: string, args: Record<string, unknown>): boolean {
  if (!ctx.skillsDir || !READ_TOOLS.has(tool)) return false
  for (const key of ['pattern', 'glob'] as const) {
    const v = args[key]
    if (typeof v === 'string' && !(tool === 'Grep' && key === 'pattern') && isRiskyPattern(v)) return false
  }
  const paths = pathsForTool(tool, args)
  if (!paths || paths.length === 0) return false
  const root = realResolve(ctx.skillsDir, '/')
  return paths.every((p) => isInside(root, realResolve(p, ctx.folder)))
}

export type CallVerdict =
  /** Passes the folder guard and the modes; may still need the user's approval. */
  | { decision: 'check-approval' }
  /** Reading or writing the plan file during plan mode: allowed without asking. */
  | { decision: 'plan-file' }
  /** ExitPlanMode: always shows the plan card. */
  | { decision: 'plan-approval' }
  /** A sandboxed command wants to reach a host: always shows a network card. */
  | { decision: 'network-approval' }
  | { decision: 'refuse'; reason: string }

/** True if `filePath` is a Markdown file inside `plansDir`. */
export function isPlanFile(plansDir: string, filePath: unknown): boolean {
  // Only an absolute path: a relative one is in the working folder, not the plans folder.
  if (typeof filePath !== 'string' || !filePath || !isAbsolute(filePath)) return false
  const root = realResolve(plansDir, '/')
  const target = realResolve(filePath, root)
  return target !== root && isInside(root, target) && extname(target).toLowerCase() === '.md'
}

export function decideToolCall(ctx: ModeContext, tool: string, input: unknown): CallVerdict {
  const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>

  if (tool === PLAN_TOOL) {
    return ctx.planActive
      ? { decision: 'plan-approval' }
      : { decision: 'refuse', reason: 'Plan mode is off, so there is no plan to approve. Carry on with the task.' }
  }

  const team = checkGuardrails(ctx, tool, args)
  if (team) return team

  if (tool === 'Agent') {
    const helpers = ctx.helpers ?? []
    if (!helpers.length) return { decision: 'refuse', reason: 'This chat\u2019s agent profile has no helpers, so work can\u2019t be handed to one.' }
    if (typeof args.subagent_type !== 'string' || !helpers.includes(args.subagent_type)) {
      return { decision: 'refuse', reason: `Refused: ask one of this profile\u2019s helpers by name (subagent_type): ${helpers.join(', ')}.` }
    }
    if (args.isolation !== undefined) return { decision: 'refuse', reason: 'Refused: helpers work in the working folder; isolation isn\u2019t available in this app.' }
    return { decision: 'check-approval' }
  }

  const computer = computerAction(tool)
  if (computer) {
    if (!ctx.computer) return { decision: 'refuse', reason: 'Computer use is off. The user can turn it on in Settings.' }
    if (!isLookOnly(computer)) {
      if (ctx.safe) return { decision: 'refuse', reason: 'Refused: safe mode is on, so computer use can only take screenshots.' }
      if (ctx.planActive) return { decision: 'refuse', reason: 'Refused: plan mode is on. Take screenshots to plan, put the steps in your plan, then call ExitPlanMode.' }
    }
    return { decision: 'check-approval' }
  }

  const email = emailTool(tool)
  if (email) {
    if (!ctx.email?.has(email)) {
      return {
        decision: 'refuse',
        reason: ctx.email?.size
          ? 'Refused: the access level set for email and calendars doesn\u2019t allow this. The user can change it in Connectors.'
          : 'No email account is connected. The user can connect one in Connectors.'
      }
    }
    if (!isReadTool(email)) {
      if (ctx.safe) return { decision: 'refuse', reason: 'Refused: safe mode is on, so email and calendars can only be read. Tell the user what you would write.' }
      if (ctx.planActive) return { decision: 'refuse', reason: 'Refused: plan mode is on. Put the email or event in your plan, then call ExitPlanMode.' }
      // Bad addresses are refused before the user is asked.
      try {
        if (email === 'mail_draft' || email === 'mail_send') {
          parseAddresses(args.to, 'to')
          parseAddresses(args.cc, 'cc', false)
        }
        if (email === 'calendar_create_event') parseAddresses(args.attendees, 'attendees', false)
      } catch (err) {
        return { decision: 'refuse', reason: (err as Error).message }
      }
    }
    return { decision: 'check-approval' }
  }

  if (WEB_TOOLS.has(tool)) {
    const which = tool === WEB_FETCH ? 'Reading web pages' : 'Web search'
    if (!ctx.web || webChoice(ctx.web, tool) === 'off') {
      return { decision: 'refuse', reason: `${which} is off. The user can turn it on in Settings (or in the chat\u2019s agent profile).` }
    }
    const rules = webRules(ctx.guardrails ?? NO_GUARDRAILS)
    const team = ctx.teamName ? `your team (${ctx.teamName})` : 'your team'
    const problem = tool === WEB_FETCH ? fetchProblem(args, rules, team) : searchWithRules(args, rules, team).problem
    // Searches and pages can carry information out, so they're checked (and approved) like changes.
    return problem ? { decision: 'refuse', reason: problem } : { decision: 'check-approval' }
  }

  const mcp = parseToolName(tool)
  if (mcp) {
    if (!ctx.connectors?.ids.has(mcp.connectorId)) {
      return { decision: 'refuse', reason: `The "${mcp.connectorId}" connector isn't switched on. The user can turn it on in Connectors.` }
    }
    const readOnly = connectorReadOnly(ctx, tool)
    if (!readOnly && ctx.safe) {
      return { decision: 'refuse', reason: 'Refused: safe mode is on, and this connector tool can change things. Only tools its server marks as read-only can be used.' }
    }
    if (!readOnly && ctx.planActive) {
      return { decision: 'refuse', reason: 'Refused: plan mode is on, and this connector tool can change things. Include it in your plan, then call ExitPlanMode.' }
    }
    return { decision: 'check-approval' }
  }

  if (tool === NETWORK_REQUEST) {
    return ctx.shell && ctx.networkAsk
      ? { decision: 'network-approval' }
      : { decision: 'refuse', reason: 'Network access is off for shell commands. The user can allow it in the shell settings.' }
  }

  if (tool === SHELL_TOOL) {
    if (!ctx.shell) {
      return { decision: 'refuse', reason: 'Shell commands are turned off in this app. Use the file tools instead.' }
    }
    if (ctx.safe) {
      return {
        decision: 'refuse',
        reason: 'Refused: safe mode is on, so shell commands can\'t run. Use the read-only file tools instead.'
      }
    }
    if (ctx.planActive) {
      return {
        decision: 'refuse',
        reason:
          'Refused: plan mode is on, so commands can\'t run yet. Use the read-only file tools to explore, ' +
          'write your plan to the plan file, then call ExitPlanMode.'
      }
    }
    const problem = shellInputProblem(args)
    return problem ? { decision: 'refuse', reason: problem } : { decision: 'check-approval' }
  }

  if (tool === SKILL_TOOL) {
    return ctx.skillsDir
      ? { decision: 'check-approval' }
      : { decision: 'refuse', reason: 'No skills are switched on. The user can turn skills on in the Skills panel.' }
  }

  if (readsOnlySkills(ctx, tool, args)) return { decision: 'check-approval' }

  if (MEMORY_TOOLS.has(tool) && isMemoryFile(ctx, args.file_path)) {
    if (WRITE_TOOLS.has(tool) && ctx.safe) {
      return { decision: 'refuse', reason: 'Refused: safe mode is on, so the memory file can\'t be changed. Ask the user to turn safe mode off.' }
    }
    if (WRITE_TOOLS.has(tool) && ctx.planActive) {
      return { decision: 'refuse', reason: 'Refused: plan mode is on. Include the memory update in your plan, then call ExitPlanMode.' }
    }
    return { decision: 'check-approval' }
  }

  if (ctx.planActive && PLAN_FILE_TOOLS.has(tool) && isPlanFile(ctx.plansDir, args.file_path)) {
    return { decision: 'plan-file' }
  }

  const guard = checkToolCall(ctx.folder, tool, args)
  if (!guard.ok) return { decision: 'refuse', reason: guard.reason }

  if (WRITE_TOOLS.has(tool)) {
    if (ctx.safe) {
      return {
        decision: 'refuse',
        reason:
          'Refused: safe mode is on, so only read-only tools can be used. ' +
          'Tell the user what you would change, or ask them to turn safe mode off.'
      }
    }
    if (ctx.planActive) {
      return {
        decision: 'refuse',
        reason:
          'Refused: plan mode is on, so files in the working folder can\'t be changed yet. ' +
          'Write your plan to the plan file, then call ExitPlanMode so the user can approve it.'
      }
    }
  }
  return { decision: 'check-approval' }
}
