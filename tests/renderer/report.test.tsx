import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ReceivedReport, ReportDraft } from '../../src/shared/problemReport'
;(globalThis as { window?: unknown }).window = { clippy: {} }

const draft: ReportDraft = {
  diagnostics: 'App: Clippy 0.46.0\nRecent errors:\n- [share] push failed: token=[removed: a password or secret]',
  log: '2026-10-14T10:00:00.000Z INFO started\n2026-10-14T10:00:01.000Z INFO signed in as ann@acme.com',
  screenshot: 'data:image/png;base64,iVBORw0KGgo=',
  destination: { kind: 'team', teamName: 'Partners' }
}

describe('Report a problem', async () => {
  const { ReportForm } = await import('../../src/renderer/src/components/ReportProblemDialog')
  const { ReportsView } = await import('../../src/renderer/src/components/ReportsSection')

  it('shows what was removed, what may be private, the screenshot, and where it goes', () => {
    const html = renderToStaticMarkup(<ReportForm draft={draft} onDone={() => {}} />)
    expect(html).toContain('Removed before sending: 1 × a password or secret.')
    expect(html).toContain('an email address')
    expect(html).toContain('data:image/png;base64,iVBORw0KGgo=')
    expect(html).toContain('Send to Partners')
    expect(html).toContain('2 lines')
  })

  it('saves a file outside a team', () => {
    const html = renderToStaticMarkup(<ReportForm draft={{ ...draft, destination: { kind: 'file' }, screenshot: null }} onDone={() => {}} />)
    expect(html).toContain('Save as a file…')
    expect(html).toContain('saved as a .zip file')
  })

  it('lists the team’s reports, or says they aren’t set up', () => {
    const r: ReceivedReport = { id: '1', reporter: 'Ann', createdAt: '2026-10-14T10:00:00Z', appVersion: '0.46.0', whatHappened: 'Data Studio froze', expected: '', diagnostics: '', log: null, screenshot: null, status: 'new' }
    const html = renderToStaticMarkup(<ReportsView list={[r]} busy={false} error={null} onLoad={() => {}} act={() => {}} />)
    expect(html).toContain('Reports (1 new)')
    expect(html).toContain('Data Studio froze')
    expect(html).toContain('Ann')
    expect(renderToStaticMarkup(<ReportsView list={null} busy={false} error={null} onLoad={() => {}} act={() => {}} />)).toContain('Stage 46 database update')
  })
})
