// Charts in the agent's answers (Stage 18). The agent writes a fenced block
// with the language "chart" and a JSON body; the app draws it. Kept free of
// the DOM so it can be unit-tested. Anything invalid is shown as the JSON it
// was, with a note, never guessed at.
//
//   ```chart
//   { "type": "bar", "title": "Sales", "x": "month",
//     "series": [{ "key": "sales", "name": "Sales" }],
//     "data": [{ "month": "Jan", "sales": 10 }, { "month": "Feb", "sales": 14 }] }
//   ```
//
// For "pie", use one series: its values are the slices, labelled by "x".

export type ChartType = 'bar' | 'line' | 'area' | 'pie'

export interface ChartSpec {
  type: ChartType
  title: string
  /** The field in each row that labels it (the x axis, or the pie slice). */
  x: string
  series: { key: string; name: string }[]
  data: Record<string, string | number>[]
}

export const MAX_CHART_ROWS = 500
export const MAX_CHART_SERIES = 8

/** The chart a block describes, or why it can't be drawn. */
export function parseChartSpec(source: string): { spec: ChartSpec } | { error: string } {
  let raw: unknown
  try {
    raw = JSON.parse(source)
  } catch {
    return { error: 'This chart isn’t valid JSON.' }
  }
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
  if (!r) return { error: 'A chart is a JSON object.' }
  const type = r.type
  if (type !== 'bar' && type !== 'line' && type !== 'area' && type !== 'pie') return { error: 'A chart’s type is bar, line, area or pie.' }
  const x = typeof r.x === 'string' ? r.x : ''
  if (!x) return { error: 'A chart needs "x": the field that labels each row.' }
  if (!Array.isArray(r.data) || r.data.length === 0) return { error: 'A chart needs some rows in "data".' }
  if (r.data.length > MAX_CHART_ROWS) return { error: `A chart can have up to ${MAX_CHART_ROWS} rows.` }
  const series = Array.isArray(r.series)
    ? r.series
        .map((s) => (s && typeof s === 'object' ? (s as Record<string, unknown>) : {}))
        .filter((s) => typeof s.key === 'string' && s.key)
        .map((s) => ({ key: s.key as string, name: typeof s.name === 'string' && s.name ? s.name : (s.key as string) }))
    : []
  if (series.length === 0) return { error: 'A chart needs at least one entry in "series".' }
  if (series.length > MAX_CHART_SERIES) return { error: `A chart can have up to ${MAX_CHART_SERIES} series.` }
  if (type === 'pie' && series.length !== 1) return { error: 'A pie chart has exactly one series.' }
  const data: Record<string, string | number>[] = []
  for (const row of r.data) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return { error: 'Each row in "data" is an object.' }
    const out: Record<string, string | number> = {}
    const label = (row as Record<string, unknown>)[x]
    if (typeof label !== 'string' && typeof label !== 'number') return { error: `Each row needs a "${x}" label.` }
    out[x] = typeof label === 'string' ? label.slice(0, 80) : label
    for (const s of series) {
      const v = (row as Record<string, unknown>)[s.key]
      if (v === undefined || v === null) continue
      const n = typeof v === 'number' ? v : Number(v)
      if (!Number.isFinite(n)) return { error: `"${s.key}" values are numbers.` }
      out[s.key] = n
    }
    data.push(out)
  }
  const title = typeof r.title === 'string' ? r.title.slice(0, 120) : ''
  return { spec: { type, title, x, series, data } }
}
