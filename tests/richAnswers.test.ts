import { describe, expect, it } from 'vitest'
import { parseChartSpec } from '../src/shared/chartSpec'
import { diffStats, lineDiff } from '../src/shared/textDiff'

describe('parseChartSpec', () => {
  it('reads a bar chart, coercing numeric strings', () => {
    const r = parseChartSpec(JSON.stringify({ type: 'bar', title: 'Sales', x: 'month', series: [{ key: 'sales', name: 'Sales' }], data: [{ month: 'Jan', sales: 10 }, { month: 'Feb', sales: '14' }] }))
    expect(r).toEqual({ spec: { type: 'bar', title: 'Sales', x: 'month', series: [{ key: 'sales', name: 'Sales' }], data: [{ month: 'Jan', sales: 10 }, { month: 'Feb', sales: 14 }] } })
  })

  it('explains what\'s wrong instead of guessing', () => {
    expect(parseChartSpec('{nope')).toEqual({ error: 'This chart isn’t valid JSON.' })
    expect(parseChartSpec('{"type":"radar","x":"a","series":[{"key":"b"}],"data":[{"a":1,"b":2}]}')).toMatchObject({ error: expect.stringContaining('bar, line, area or pie') })
    expect(parseChartSpec('{"type":"bar","x":"a","series":[{"key":"b"}],"data":[{"a":"x","b":"lots"}]}')).toMatchObject({ error: expect.stringContaining('numbers') })
    expect(parseChartSpec('{"type":"pie","x":"a","series":[{"key":"b"},{"key":"c"}],"data":[{"a":"x","b":1}]}')).toMatchObject({ error: expect.stringContaining('one series') })
    expect(parseChartSpec('{"type":"bar","x":"a","series":[{"key":"b"}],"data":[]}')).toMatchObject({ error: expect.stringContaining('rows') })
  })
})

describe('lineDiff', () => {
  it('shows changed lines with context, and folds long unchanged stretches', () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n')
    const after = before.replace('line 10', 'line ten')
    const rows = lineDiff(before, after)
    expect(rows[0]).toEqual({ type: 'gap', count: 6 })
    expect(rows.flatMap((r) => (r.type === 'gap' ? [] : [`${r.type}:${r.text}`]))).toEqual([
      'same:line 7', 'same:line 8', 'same:line 9', 'del:line 10', 'add:line ten', 'same:line 11', 'same:line 12', 'same:line 13'
    ])
    expect(rows.at(-1)).toEqual({ type: 'gap', count: 7 })
    expect(diffStats(rows)).toEqual({ added: 1, removed: 1 })
  })

  it('handles new text and identical text', () => {
    expect(lineDiff('', 'a\nb')).toEqual([{ type: 'add', text: 'a' }, { type: 'add', text: 'b' }])
    expect(lineDiff('same', 'same')).toEqual([{ type: 'gap', count: 1 }])
  })
})
