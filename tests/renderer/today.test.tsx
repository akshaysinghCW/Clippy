import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import type { TodayWidget } from '../../src/shared/widgets'

beforeAll(() => {
  ;(globalThis as { window?: unknown }).window = { clippy: {} }
})

const noop = (): void => {}
const base: TodayWidget = {
  key: 'task:x', wide: false, name: 'Files added this week', source: 'task', taskId: 'x', kind: 'number', folder: '/f', schedule: 'Every day at 09:00',
  paused: false, state: 'ok', result: null, problem: null, at: Date.now() - 120_000, chatId: 'c1', previous: null
}

async function card(w: Partial<TodayWidget>): Promise<string> {
  const { WidgetCard } = await import('../../src/renderer/src/components/TodayView')
  return renderToStaticMarkup(
    <WidgetCard w={{ ...base, ...w }} busy={false} onRefresh={noop} onRemove={noop} onWide={noop} onMove={noop} onItem={noop} onOpenChat={noop} onEdit={noop} />
  )
}

describe('Today widgets', () => {
  it('show a number with its trend', async () => {
    const out = await card({ result: { kind: 'number', value: 12, label: 'files added', unit: 'files', note: '' }, previous: 10 })
    expect(out).toContain('12')
    expect(out).toContain('+20% since the last run')
    expect(out).toContain('Updated 2 min ago')
    expect(out).toContain('Open its chat')
  })

  it('show list items as buttons, and tables', async () => {
    expect(await card({ kind: 'list', result: { kind: 'list', items: [{ title: 'Why is the build slow?', detail: 'notes/build.md' }] } })).toContain('Ask about this in a new chat')
    const table = await card({ kind: 'table', result: { kind: 'table', columns: ['Name', 'Size'], rows: [['a.pdf', 1200]] } })
    expect(table).toContain('<th>Name</th>')
    expect(table).toContain('1,200')
  })

  it('say why there is no result, and that it’s running', async () => {
    expect(await card({ state: 'error', problem: 'The last run had an error: boom.' })).toContain('The last run had an error: boom.')
    expect(await card({ state: 'running' })).toContain('Running…')
    expect(await card({ state: 'never', at: null, chatId: null })).toContain('Press Refresh to run it now.')
  })
})
