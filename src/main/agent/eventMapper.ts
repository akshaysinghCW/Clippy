// Turns the Agent SDK's message stream into the UI's step timeline.
// Kept free of Electron so it can be unit-tested with synthetic messages.

import { accountProblem } from '@shared/accountErrors'
import { isAbsolute, relative } from 'node:path'
import { computerAction, describeAction } from '@shared/computerUse'
import { describeEmailCall, emailTool } from '@shared/mail'
import { humanToolName, parseToolName } from '@shared/connectors'
import { isMemoryFile, isPlanFile } from './modePolicy'
import type { AgentEvent, AgentTask, HelperStats, ModelCost, TaskStatus } from '@shared/types'

const MAX_RESULT_CHARS = 20_000

type Json = Record<string, unknown>

const asObj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {})
const asStr = (v: unknown): string => (typeof v === 'string' ? v : '')
const asNum = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export class EventMapper {
  private messageId = ''
  /** Set once the agent reports an account problem (a rejected key, billing); the run's exit error is then left out. */
  accountProblem: string | null = null
  /**
   * Text streamed so far, per message, in order. The CLI then sends the
   * complete message as one assistant message per block, each with the block
   * at position 0, so a complete block is matched to the streamed one by its
   * text (not its position) to avoid showing it twice.
   */
  private readonly streamed = new Map<string, { key: string; text: string; matched: boolean }[]>()
  /** Complete text blocks per message that had no streamed counterpart, for unique keys. */
  private readonly unstreamedCount = new Map<string, number>()
  private readonly toolNames = new Map<string, { name: string; input: Json }>()
  private readonly tasks = new Map<string, AgentTask>()

  constructor(
    private readonly turnId: string,
    private readonly folder: string,
    /** The SDK's plan-file folder, so plan-file steps can be labelled as such. */
    private readonly plansDir?: string,
    /** The skills library, so reads of skill files can be labelled as such. */
    private readonly skillsDir?: string,
    /** The memory file, so its reads and edits can be labelled as such. */
    private readonly memoryFile?: string,
    /** Labels for connector tools ("GitHub: List issues"), if known. */
    private readonly connectorLabel?: (tool: string) => string | null
  ) {}

  /** Map one SDK message to zero or more UI events. */
  map(message: unknown): AgentEvent[] {
    const m = asObj(message)
    switch (m.type) {
      case 'system':
        return m.subtype === 'init'
          ? [{ kind: 'started', turnId: this.turnId, model: asStr(m.model) || undefined }]
          : []
      case 'stream_event':
        // A helper's partial output isn't shown as it streams (its whole messages arrive too).
        return m.parent_tool_use_id ? [] : this.mapStreamEvent(asObj(m.event))
      case 'assistant': {
        // The key was turned down or the account can't pay: one clear line, not the CLI's wording.
        const problem = m.parent_tool_use_id ? null : accountProblem(m.error)
        if (problem) {
          if (this.accountProblem) return []
          this.accountProblem = problem
          return [{ kind: 'error', turnId: this.turnId, message: problem }]
        }
        return this.mapAssistant(asObj(m.message), this.helperOf(m))
      }
      case 'user':
        return this.mapUser(asObj(m.message), m.tool_use_result)
      case 'result':
        return [this.mapResult(m)]
      default:
        return []
    }
  }

  /** Short human label for a tool call, with paths shown relative to the folder. */
  label(name: string, input: Json): string {
    const rel = (p: string): string => {
      if (!p) return ''
      if (!isAbsolute(p)) return p
      const r = relative(this.folder, p)
      return r && !r.startsWith('..') && !isAbsolute(r) ? r : p
    }
    const where = asStr(input.path) ? ` in ${rel(asStr(input.path))}` : ''
    if (this.plansDir && (name === 'Read' || name === 'Write' || name === 'Edit') && isPlanFile(this.plansDir, input.file_path)) {
      return name === 'Read' ? 'Read the plan' : name === 'Write' ? 'Write the plan' : 'Revise the plan'
    }
    const computer = computerAction(name)
    if (computer) return describeAction(computer, input)
    const email = emailTool(name)
    if (email) return describeEmailCall(email, input)
    const mcp = parseToolName(name)
    if (mcp) return this.connectorLabel?.(name) ?? `${mcp.connectorId}: ${humanToolName(mcp.tool)}`
    const fp = asStr(input.file_path)
    if (this.memoryFile && fp && (name === 'Read' || name === 'Write' || name === 'Edit') && isMemoryFile({ folder: this.folder, memoryFile: this.memoryFile }, fp)) {
      return name === 'Read' ? 'Read memory' : 'Update memory'
    }
    if (this.skillsDir && name === 'Read' && fp && isAbsolute(fp)) {
      // Personal skills are in <root>/skills/<id>, the team's in <root>/teams/<team>/skills/<id>.
      const r = relative(this.skillsDir, fp)
      if (r && !r.startsWith('..') && !isAbsolute(r)) return `Read skill file ${r.replace(/^(teams\/[^/]+\/)?skills\//, '')}`
    }
    switch (name) {
      case 'Read':
        return `Read ${rel(asStr(input.file_path))}`
      case 'Write':
        return `Write ${rel(asStr(input.file_path))}`
      case 'Edit':
        return `Edit ${rel(asStr(input.file_path))}`
      case 'Glob':
        return `Find files matching ${asStr(input.pattern)}${where}`
      case 'Grep':
        return `Search for "${asStr(input.pattern)}"${where}`
      case 'TaskCreate':
        return `Add task: ${asStr(input.subject)}`
      case 'TaskUpdate': {
        const status = asStr(input.status)
        return status ? `Mark task ${asStr(input.taskId)} ${status.replace('_', ' ')}` : `Update task ${asStr(input.taskId)}`
      }
      case 'Skill':
        return `Use the ${asStr(input.skill).replace(/^[^:]+:/, '') || 'requested'} skill`
      case 'ExitPlanMode':
        return 'Propose the plan'
      case 'Bash': {
        const cmd = asStr(input.command).trim().replace(/\s+/g, ' ')
        return `Run ${cmd.length > 120 ? `${cmd.slice(0, 120)}…` : cmd}`
      }
      case 'SandboxNetworkAccess':
        return `Connect to ${asStr(input.host)}${typeof input.port === 'number' ? `:${input.port}` : ''}`
      case 'TaskList':
      case 'TaskGet':
        return 'Check tasks'
      case 'Agent':
        return `Ask the ${asStr(input.subagent_type) || 'helper'}: ${asStr(input.description) || 'a task'}`
      case 'WebSearch':
        return `Search the web for "${asStr(input.query)}"`
      case 'WebFetch': {
        const url = asStr(input.url)
        return `Read ${url.length > 120 ? `${url.slice(0, 120)}…` : url}`
      }
      case 'StructuredOutput':
        return 'Give the answer for the Today page'
      default:
        return name
    }
  }

  private mapStreamEvent(ev: Json): AgentEvent[] {
    if (ev.type === 'message_start') {
      this.messageId = asStr(asObj(ev.message).id)
      return []
    }
    if (ev.type === 'content_block_delta') {
      const delta = asObj(ev.delta)
      if (delta.type !== 'text_delta') return []
      const blockKey = `${this.messageId}:${asNum(ev.index)}`
      const blocks = this.streamed.get(this.messageId) ?? []
      let block = blocks.find((b) => b.key === blockKey)
      if (!block) {
        block = { key: blockKey, text: '', matched: false }
        blocks.push(block)
        this.streamed.set(this.messageId, blocks)
      }
      block.text += asStr(delta.text)
      return [{ kind: 'text-delta', turnId: this.turnId, blockKey, text: asStr(delta.text) }]
    }
    return []
  }

  /** For a helper's message (Stage 27): the step that asked it, and the helper's name. */
  private helperOf(m: Json): { parent: string; agent: string } | null {
    const parent = asStr(m.parent_tool_use_id)
    return parent ? { parent, agent: asStr(m.subagent_type) || this.toolNames.get(parent)?.input.subagent_type?.toString() || 'helper' } : null
  }

  private mapAssistant(msg: Json, helper: { parent: string; agent: string } | null = null): AgentEvent[] {
    const id = asStr(msg.id)
    const content = Array.isArray(msg.content) ? msg.content : []
    const out: AgentEvent[] = []
    for (const raw of content) {
      const block = asObj(raw)
      if (helper && block.type === 'text') {
        const text = asStr(block.text)
        if (text) out.push({ kind: 'text', turnId: this.turnId, blockKey: `${id}:helper:${out.length}`, text, parent: helper.parent })
        continue
      }
      if (block.type === 'text') {
        const text = asStr(block.text)
        if (!text) continue
        // The streamed block with this text (or the start of it, if streaming was cut short).
        const streamed = (this.streamed.get(id) ?? []).find((b) => !b.matched && b.text && text.startsWith(b.text))
        if (streamed) {
          streamed.matched = true
          if (streamed.text !== text) out.push({ kind: 'text', turnId: this.turnId, blockKey: streamed.key, text })
          continue
        }
        const n = this.unstreamedCount.get(id) ?? 0
        this.unstreamedCount.set(id, n + 1)
        out.push({ kind: 'text', turnId: this.turnId, blockKey: `${id}:complete:${n}`, text })
      } else if (block.type === 'tool_use') {
        const toolUseId = asStr(block.id)
        const name = asStr(block.name)
        const input = asObj(block.input)
        this.toolNames.set(toolUseId, { name, input })
        out.push({
          kind: 'tool-call',
          turnId: this.turnId,
          toolUseId,
          name,
          label: this.label(name, input),
          input,
          ...(helper ? { parent: helper.parent, agent: helper.agent } : {})
        })
      }
    }
    return out
  }

  private mapUser(msg: Json, structured: unknown): AgentEvent[] {
    const content = Array.isArray(msg.content) ? msg.content : []
    const out: AgentEvent[] = []
    for (const raw of content) {
      const block = asObj(raw)
      if (block.type !== 'tool_result') continue
      const toolUseId = asStr(block.tool_use_id)
      const isError = block.is_error === true
      const call = this.toolNames.get(toolUseId)
      const helper = call?.name === AGENT_TOOL && !isError ? helperStats(structured, call.input) : undefined
      out.push({ kind: 'tool-result', turnId: this.turnId, toolUseId, isError, text: resultText(block.content), ...(helper ? { helper } : {}) })
      if (!isError) {
        const tasksEvent = this.updateTasks(toolUseId, structured)
        if (tasksEvent) out.push(tasksEvent)
      }
    }
    return out
  }

  private updateTasks(toolUseId: string, structured: unknown): AgentEvent | null {
    const call = this.toolNames.get(toolUseId)
    if (!call) return null
    const result = asObj(structured)
    let changed = false
    if (call.name === 'TaskCreate') {
      const task = asObj(result.task)
      const id = asStr(task.id)
      if (id) {
        this.tasks.set(id, { id, subject: asStr(task.subject) || asStr(call.input.subject), status: 'pending' })
        changed = true
      }
    } else if (call.name === 'TaskUpdate') {
      const id = asStr(result.taskId) || asStr(call.input.taskId)
      const existing = this.tasks.get(id)
      if (result.success !== false && id) {
        const status = asStr(call.input.status)
        if (status === 'deleted') {
          changed = this.tasks.delete(id)
        } else {
          const next: AgentTask = {
            id,
            subject: asStr(call.input.subject) || existing?.subject || `Task ${id}`,
            status: isTaskStatus(status) ? status : (existing?.status ?? 'pending')
          }
          this.tasks.set(id, next)
          changed = true
        }
      }
    } else if (call.name === 'TaskList' && Array.isArray(result.tasks)) {
      this.tasks.clear()
      for (const raw of result.tasks) {
        const t = asObj(raw)
        const id = asStr(t.id)
        const status = asStr(t.status)
        if (id) this.tasks.set(id, { id, subject: asStr(t.subject), status: isTaskStatus(status) ? status : 'pending' })
      }
      changed = true
    }
    return changed ? { kind: 'tasks', turnId: this.turnId, tasks: [...this.tasks.values()] } : null
  }

  private mapResult(m: Json): AgentEvent {
    const usage = asObj(m.usage)
    return {
      kind: 'done',
      turnId: this.turnId,
      ok: m.subtype === 'success' && m.is_error !== true,
      stopped: false,
      durationMs: asNum(m.duration_ms),
      numTurns: asNum(m.num_turns),
      inputTokens:
        asNum(usage.input_tokens) + asNum(usage.cache_creation_input_tokens) + asNum(usage.cache_read_input_tokens),
      outputTokens: asNum(usage.output_tokens),
      costUsd: asNum(m.total_cost_usd),
      errors: Array.isArray(m.errors) ? m.errors.map(asStr).filter(Boolean) : [],
      ...(m.structured_output !== undefined ? { output: m.structured_output } : {}),
      ...(Object.keys(asObj(m.modelUsage)).length ? { modelTotals: modelTotals(asObj(m.modelUsage)) } : {})
    }
  }
}

/** The CLI's tool for handing work to a helper (Stage 27). */
export const AGENT_TOOL = 'Agent'

/** What a helper did, from the Agent tool's structured result. */
function helperStats(structured: unknown, input: Json): HelperStats | undefined {
  const r = asObj(structured)
  if (!r.agentType && !r.agentId) return undefined
  const usage = asObj(r.usage)
  return {
    name: asStr(r.agentType) || asStr(input.subagent_type) || 'helper',
    model: asStr(r.resolvedModel) || null,
    tokens: asNum(r.totalTokens) || asNum(usage.input_tokens) + asNum(usage.output_tokens),
    toolUses: asNum(r.totalToolUseCount),
    durationMs: asNum(r.totalDurationMs)
  }
}

/** The CLI's per-model usage (running totals for the session). */
function modelTotals(usage: Json): Record<string, ModelCost> {
  const out: Record<string, ModelCost> = {}
  for (const [model, raw] of Object.entries(usage)) {
    const u = asObj(raw)
    out[model] = {
      costUsd: asNum(u.costUSD),
      inputTokens: asNum(u.inputTokens) + asNum(u.cacheReadInputTokens) + asNum(u.cacheCreationInputTokens),
      outputTokens: asNum(u.outputTokens)
    }
  }
  return out
}

function isTaskStatus(s: string): s is TaskStatus {
  return s === 'pending' || s === 'in_progress' || s === 'completed'
}

/** Flatten a tool_result's content (string or content blocks) to text. */
export function resultText(content: unknown): string {
  let text: string
  if (typeof content === 'string') text = content
  else if (Array.isArray(content)) {
    text = content
      .map((b) => {
        const block = asObj(b)
        if (block.type === 'text') return asStr(block.text)
        if (block.type === 'image') return '[image]'
        return ''
      })
      .filter(Boolean)
      .join('\n')
  } else text = ''
  return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n… (${text.length - MAX_RESULT_CHARS} more characters)` : text
}
