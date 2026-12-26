// The Today page (Stage 23): widgets made from tasks whose answers come back
// in a fixed shape (the SDK's structured output), plus a few built from the
// app's own data. Kept free of Electron and the DOM so it can be unit-tested.

import { parseChartSpec, type ChartSpec } from './chartSpec'

export type WidgetKind = 'number' | 'list' | 'table' | 'chart'

export const WIDGET_KINDS: readonly { kind: WidgetKind; name: string; hint: string }[] = [
  { kind: 'number', name: 'A number', hint: 'one value, with how it changed since the last run' },
  { kind: 'list', name: 'A list', hint: 'items you can click to ask about' },
  { kind: 'table', name: 'A table', hint: 'rows and columns' },
  { kind: 'chart', name: 'A chart', hint: 'bar, line, area or pie' }
]

export function isWidgetKind(v: unknown): v is WidgetKind {
  return v === 'number' || v === 'list' || v === 'table' || v === 'chart'
}

/** Built-in widgets, from the app's own data (the agent can't see it). */
export type BuiltinWidget = 'spend-by-day' | 'recent-chats'
export const BUILTIN_WIDGETS: readonly { id: BuiltinWidget; name: string }[] = [
  { id: 'spend-by-day', name: 'Spend by day' },
  { id: 'recent-chats', name: 'Recent chats' }
]

export const MAX_LIST_ITEMS = 50
export const MAX_TABLE_ROWS = 100
export const MAX_TABLE_COLUMNS = 8

/** The JSON schema a widget task's answer must match (passed as the SDK's outputFormat). */
export function widgetSchema(kind: WidgetKind): Record<string, unknown> {
  switch (kind) {
    case 'number':
      return {
        type: 'object',
        properties: {
          value: { type: 'number', description: 'The number to show.' },
          label: { type: 'string', description: 'What it counts, in a few words.' },
          unit: { type: 'string', description: 'Optional unit, such as "files" or "%".' },
          note: { type: 'string', description: 'Optional one-line note.' }
        },
        required: ['value', 'label']
      }
    case 'list':
      return {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            maxItems: MAX_LIST_ITEMS,
            items: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'The item, in a short line.' },
                detail: { type: 'string', description: 'Optional detail, such as where it is (a file path) or a date.' }
              },
              required: ['title']
            }
          }
        },
        required: ['items']
      }
    case 'table':
      return {
        type: 'object',
        properties: {
          columns: { type: 'array', items: { type: 'string' }, maxItems: MAX_TABLE_COLUMNS, description: 'Column headings.' },
          rows: {
            type: 'array',
            maxItems: MAX_TABLE_ROWS,
            items: { type: 'array', items: { type: ['string', 'number'] } },
            description: 'Each row: one value per column.'
          }
        },
        required: ['columns', 'rows']
      }
    case 'chart':
      return {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['bar', 'line', 'area', 'pie'] },
          title: { type: 'string' },
          x: { type: 'string', description: 'The field in each data row that labels it.' },
          series: {
            type: 'array',
            items: { type: 'object', properties: { key: { type: 'string' }, name: { type: 'string' } }, required: ['key'] },
            description: 'The numeric fields to plot (a pie has one).'
          },
          data: { type: 'array', items: { type: 'object' }, description: 'Rows, each with the x field and the series fields.' }
        },
        required: ['type', 'x', 'series', 'data']
      }
  }
}

export type WidgetResult =
  | { kind: 'number'; value: number; label: string; unit: string; note: string }
  /** `chatId`: a built-in list of chats, whose items open the chat. */
  | { kind: 'list'; items: { title: string; detail: string; chatId?: string }[] }
  | { kind: 'table'; columns: string[]; rows: (string | number)[][] }
  | { kind: 'chart'; spec: ChartSpec }

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** A widget task's structured answer, checked and trimmed; or why it can't be shown. */
export function parseWidgetResult(kind: WidgetKind, raw: unknown): { result: WidgetResult } | { error: string } {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
  if (!r) return { error: 'The task didn’t answer in the widget’s format.' }
  switch (kind) {
    case 'number': {
      const value = typeof r.value === 'number' ? r.value : Number(r.value)
      if (!Number.isFinite(value)) return { error: 'The answer has no number.' }
      return { result: { kind, value, label: text(r.label, 80), unit: text(r.unit, 20), note: text(r.note, 200) } }
    }
    case 'list': {
      if (!Array.isArray(r.items)) return { error: 'The answer has no list.' }
      const items = r.items
        .map((i) => (i && typeof i === 'object' ? (i as Record<string, unknown>) : typeof i === 'string' ? { title: i } : {}))
        .map((i) => ({ title: text(i.title, 200), detail: text(i.detail, 300) }))
        .filter((i) => i.title)
        .slice(0, MAX_LIST_ITEMS)
      return { result: { kind, items } }
    }
    case 'table': {
      if (!Array.isArray(r.columns) || !Array.isArray(r.rows)) return { error: 'The answer has no table.' }
      const columns = r.columns.map((c) => text(String(c ?? ''), 60)).slice(0, MAX_TABLE_COLUMNS)
      if (!columns.length) return { error: 'The table has no columns.' }
      const rows = r.rows
        .filter(Array.isArray)
        .slice(0, MAX_TABLE_ROWS)
        .map((row) => columns.map((_, i) => {
          const v = (row as unknown[])[i]
          return typeof v === 'number' && Number.isFinite(v) ? v : text(v === undefined || v === null ? '' : String(v), 200)
        }))
      return { result: { kind, columns, rows } }
    }
    case 'chart': {
      const parsed = parseChartSpec(JSON.stringify(r))
      return 'error' in parsed ? { error: parsed.error } : { result: { kind, spec: parsed.spec } }
    }
  }
}

/** How a number changed since the previous result: "+12%", "−3", or null if there's nothing to compare. */
export function trend(value: number, previous: number | null): { direction: 'up' | 'down' | 'flat'; text: string } | null {
  if (previous === null || !Number.isFinite(previous)) return null
  const diff = value - previous
  if (diff === 0) return { direction: 'flat', text: 'no change' }
  const pct = previous !== 0 ? Math.round((diff / Math.abs(previous)) * 100) : null
  const sign = diff > 0 ? '+' : '−'
  const abs = Math.abs(diff)
  const amount = Number.isInteger(abs) ? String(abs) : abs.toFixed(2)
  return { direction: diff > 0 ? 'up' : 'down', text: pct !== null && Math.abs(pct) < 10_000 ? `${sign}${Math.abs(pct)}%` : `${sign}${amount}` }
}

/** The message a follow-up chat about an item starts with (shown in the box, for the user to send). */
export function followUpPrompt(widgetName: string, item: string, detail = ''): string {
  return `From the Today widget “${widgetName}”: ${item}${detail ? ` (${detail})` : ''}\n\nTell me more about this.`
}

/** One widget on the page: a task's, or a built-in one. `wide` takes two columns. */
export interface PageItem {
  key: string
  wide: boolean
}

export function taskKey(taskId: string): string {
  return `task:${taskId}`
}

export function builtinKey(id: BuiltinWidget): string {
  return `builtin:${id}`
}

/** A Data Studio saved query on the page (Stage 37). */
export function queryKey(queryId: string): string {
  return `query:${queryId}`
}

/** Check a saved layout; unknown entries are dropped. */
export function parseLayout(raw: unknown): PageItem[] {
  if (!Array.isArray(raw)) return []
  const out: PageItem[] = []
  const seen = new Set<string>()
  for (const r of raw.slice(0, 60)) {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>
    const key = typeof o.key === 'string' ? o.key : ''
    const ok = /^(task|query):[0-9a-f-]{36}$/i.test(key) || BUILTIN_WIDGETS.some((b) => key === builtinKey(b.id))
    if (!ok || seen.has(key)) continue
    seen.add(key)
    out.push({ key, wide: o.wide === true })
  }
  return out
}

/**
 * The page: the saved layout, with widget tasks it doesn't list yet added at
 * the end, and entries for tasks that are gone (or no longer widgets) dropped.
 */
export function pageItems(layout: PageItem[], widgetTaskIds: string[], widgetQueryIds: string[] = []): PageItem[] {
  const wanted = new Set([...widgetTaskIds.map(taskKey), ...widgetQueryIds.map(queryKey)])
  const kept = layout.filter((i) => (!i.key.startsWith('task:') && !i.key.startsWith('query:')) || wanted.has(i.key))
  const listed = new Set(kept.map((i) => i.key))
  return [...kept, ...[...wanted].filter((k) => !listed.has(k)).map((key) => ({ key, wide: false }))]
}

/** One widget as the Today page shows it. */
export interface TodayWidget {
  key: string
  wide: boolean
  name: string
  /** A task's answer, a built-in one, or a Data Studio saved query's result (Stage 37). */
  source: 'task' | 'builtin' | 'query'
  taskId: string | null
  kind: WidgetKind
  /** Its task's folder, and when it runs, in words. */
  folder: string | null
  schedule: string | null
  paused: boolean
  state: 'never' | 'running' | 'waiting' | 'ok' | 'error'
  /** The latest result (it may be older than a failed run since). */
  result: WidgetResult | null
  /** Why the latest run has no result. */
  problem: string | null
  at: number | null
  /** The chat of the run that made the result. */
  chatId: string | null
  /** A number's previous value, for its trend. */
  previous: number | null
}

export interface TodayPage {
  widgets: TodayWidget[]
  /** The team's page templates. */
  templates: { id: string; name: string; widgets: number }[]
  templatesProblem: string | null
  canPublish: boolean
}

// ——— Team page templates ———

export interface TemplateWidget {
  name: string
  kind: WidgetKind
  prompt: string
  /** A schedule, as in tasks (checked with parseCadence when applied). */
  cadence: unknown
  wide: boolean
}

export interface PageTemplate {
  name: string
  widgets: TemplateWidget[]
  builtins: { id: BuiltinWidget; wide: boolean }[]
}

/** Check a page template from the UI or the team. Throws with an explanation. */
export function parseTemplate(raw: unknown): PageTemplate {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const name = text(r.name, 60)
  if (!name) throw new Error('Give the page a name.')
  const widgets = (Array.isArray(r.widgets) ? r.widgets : []).slice(0, 30).map((w): TemplateWidget => {
    const o = (w && typeof w === 'object' ? w : {}) as Record<string, unknown>
    const wName = text(o.name, 80)
    const prompt = typeof o.prompt === 'string' ? o.prompt.trim().slice(0, 20_000) : ''
    if (!wName || !prompt || !isWidgetKind(o.kind)) throw new Error('Each widget in a page has a name, a kind and what the agent should do.')
    return { name: wName, kind: o.kind, prompt, cadence: o.cadence, wide: o.wide === true }
  })
  const builtins = (Array.isArray(r.builtins) ? r.builtins : [])
    .map((b) => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {}))
    .filter((b) => BUILTIN_WIDGETS.some((x) => x.id === b.id))
    .map((b) => ({ id: b.id as BuiltinWidget, wide: b.wide === true }))
  if (!widgets.length && !builtins.length) throw new Error('A page needs at least one widget.')
  return { name, widgets, builtins }
}
