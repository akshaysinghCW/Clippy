import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { AppState } from '@shared/types'
import { BUILTIN_WIDGETS, followUpPrompt, parseWidgetResult, trend, type TodayPage, type TodayWidget, type WidgetResult } from '@shared/widgets'
import { errorMessage } from '../errors'
import { ForYou } from './ForYou'

const api = window.clippy
const ChartBlock = lazy(() => import('./ChartBlock').then((m) => ({ default: m.ChartBlock })))

interface Props {
  app: AppState
  onState: (state: AppState) => void
  /** Changes when runs start, finish or wait, so results reload. */
  refreshKey: string
  /** Start a chat in `folder` with this message in the box. */
  onFollowUp: (folder: string, message: string) => void
  onOpenChat: (chatId: string) => void
  /** Add a widget: a new task, shown as `kind`. */
  onAddWidget: () => void
  onEditTask: (taskId: string) => void
  /** Start a chat in `folder` and send this message (a suggestion you said yes to). */
  onStart: (folder: string, message: string) => void
  /** Open a team task's shared results (Stage 34). */
  onOpenShared: (sharedId: string) => void
}

function ago(at: number | null): string {
  if (!at) return ''
  const mins = Math.round((Date.now() - at) / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  return hours < 24 ? `${hours} h ago` : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function ResultView({ w, result, onItem }: { w: TodayWidget; result: WidgetResult; onItem: (title: string, detail: string, chatId?: string) => void }): React.JSX.Element {
  switch (result.kind) {
    case 'number': {
      const t = trend(result.value, w.previous)
      return (
        <div className="widget-number">
          <div className="widget-value">
            {result.value.toLocaleString()}
            {result.unit && <span className="widget-unit"> {result.unit}</span>}
          </div>
          <div className="widget-label">{result.label}</div>
          {t && (
            <div className={`widget-trend trend-${t.direction}`}>
              {t.direction === 'up' ? '▲' : t.direction === 'down' ? '▼' : '•'} {t.text} since the last run
            </div>
          )}
          {result.note && <div className="widget-note">{result.note}</div>}
        </div>
      )
    }
    case 'list':
      return result.items.length ? (
        <ul className="widget-list">
          {result.items.map((it, i) => (
            <li key={i}>
              <button onClick={() => onItem(it.title, it.detail, it.chatId)} title={it.chatId ? 'Open this chat' : 'Ask about this in a new chat'}>
                <span className="widget-item">{it.title}</span>
                {it.detail && <span className="widget-detail">{it.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="panel-empty">Nothing on the list.</p>
      )
    case 'table':
      return (
        <div className="widget-table-wrap">
          <table className="widget-table">
            <thead>
              <tr>
                {result.columns.map((c, i) => (
                  <th key={i}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, i) => (
                <tr key={i} onClick={() => onItem(String(row[0] ?? ''), result.columns.map((c, j) => `${c}: ${row[j] ?? ''}`).join(', '))} title="Ask about this row in a new chat">
                  {row.map((v, j) => (
                    <td key={j} className={typeof v === 'number' ? 'num' : undefined}>
                      {typeof v === 'number' ? v.toLocaleString() : v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'chart':
      return (
        <Suspense fallback={<p className="panel-empty">Loading the chart…</p>}>
          <ChartBlock source={JSON.stringify(result.spec)} />
        </Suspense>
      )
  }
}

export function WidgetCard({
  w,
  busy,
  onRefresh,
  onRemove,
  onWide,
  onMove,
  onItem,
  onOpenChat,
  onEdit
}: {
  w: TodayWidget
  busy: boolean
  onRefresh: () => void
  onRemove: () => void
  onWide: () => void
  onMove: (by: number) => void
  onItem: (title: string, detail: string, chatId?: string) => void
  onOpenChat: () => void
  onEdit: () => void
}): React.JSX.Element {
  const status =
    w.state === 'running' ? 'Running…' : w.state === 'waiting' ? 'Waiting to run…' : w.state === 'never' ? 'Not run yet' : w.source === 'builtin' ? 'Live' : `Updated ${ago(w.at)}`
  return (
    <section className={`widget${w.wide ? ' wide' : ''}`} aria-label={w.name}>
      <header className="widget-head">
        <h3 title={w.schedule ?? undefined}>{w.name}</h3>
        <span className="widget-status">{w.paused ? 'Paused' : status}</span>
      </header>
      <div className="widget-body">
        {w.result ? <ResultView w={w} result={w.result} onItem={onItem} /> : !w.problem && <p className="panel-empty">{w.state === 'never' ? 'Press Refresh to run it now.' : 'No result yet.'}</p>}
        {w.problem && <p className={w.result ? 'widget-problem' : 'panel-empty'}>{w.problem}</p>}
      </div>
      <footer className="widget-foot">
        {w.source === 'query' && (
          <button className="link" disabled={busy || w.state === 'running'} onClick={onRefresh}>
            Refresh
          </button>
        )}
        {w.source === 'task' && (
          <>
            <button className="link" disabled={busy || w.state === 'running' || w.state === 'waiting'} onClick={onRefresh}>
              Refresh
            </button>
            {w.chatId && (
              <button className="link" onClick={onOpenChat}>
                Open its chat
              </button>
            )}
            <button className="link" onClick={onEdit}>
              Edit
            </button>
          </>
        )}
        <span className="widget-foot-end">
          <button className="link" aria-label="Move earlier" title="Move earlier" onClick={() => onMove(-1)}>
            ←
          </button>
          <button className="link" aria-label="Move later" title="Move later" onClick={() => onMove(1)}>
            →
          </button>
          <button className="link" onClick={onWide}>
            {w.wide ? 'Narrow' : 'Wide'}
          </button>
          <button className="link danger" onClick={onRemove} title={w.source === 'task' ? 'Take it off the page (the task stays)' : 'Take it off the page'}>
            Remove
          </button>
        </span>
      </footer>
    </section>
  )
}

/** The Today page: widgets from tasks and the app's own data, and team page templates. */
export function TodayView({ app, onState, refreshKey, onFollowUp, onOpenChat, onAddWidget, onEditTask, onStart, onOpenShared }: Props): React.JSX.Element {
  const [page, setPage] = useState<TodayPage | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [publishName, setPublishName] = useState<string | null>(null)

  const load = useCallback(() => {
    api.todayPage().then(setPage, (err) => setError(errorMessage(err)))
  }, [])

  useEffect(load, [load, refreshKey])
  // A run that's going keeps the page fresh.
  useEffect(() => {
    if (!page?.widgets.some((w) => w.state === 'running' || w.state === 'waiting')) return
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [page, load])

  const act = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r = await fn()
      if (r && typeof r === 'object' && 'appName' in r) onState(r as AppState)
      if (r && typeof r === 'object' && 'widgets' in r) setPage(r as TodayPage)
      else load()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const saveLayout = (widgets: TodayWidget[]): void => {
    setPage((p) => (p ? { ...p, widgets } : p))
    void api.saveTodayLayout(widgets.map((w) => ({ key: w.key, wide: w.wide }))).catch((err) => setError(errorMessage(err)))
  }

  const widgets = page?.widgets ?? []
  // Team tasks others run that show on Today (Stage 34), with a readable latest answer.
  const teamWidgets = app.teamTasks.tasks.flatMap((t) => {
    if (t.mine || !t.def.widget || !t.lastResult) return []
    const parsed = parseWidgetResult(t.def.widget, t.lastResult)
    return 'result' in parsed ? [{ t, result: parsed.result }] : []
  })
  const missingBuiltins = BUILTIN_WIDGETS.filter((b) => !widgets.some((w) => w.key === `builtin:${b.id}`))

  return (
    <main className="today">
      <div className="today-head">
        <h2>Today</h2>
        <div className="project-actions">
          <button className="approve" onClick={onAddWidget} disabled={!app.folder}>
            Add a widget
          </button>
          {missingBuiltins.map((b) => (
            <button key={b.id} disabled={busy} onClick={() => void act(() => api.addBuiltinWidget(b.id))}>
              Add {b.name.toLowerCase()}
            </button>
          ))}
          <button disabled={busy || !widgets.some((w) => w.source === 'task' || w.source === 'query')} onClick={() => void act(() => api.refreshAllWidgets())}>
            Refresh all
          </button>
        </div>
      </div>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}
        </p>
      )}
      <ForYou app={app} onState={onState} onStart={onStart} />
      {page && widgets.length === 0 && (
        <p className="panel-empty">
          Widgets are tasks whose answers show here, as a number, a list, a table or a chart, refreshed on the task&apos;s schedule or
          trigger. Add one, or a built-in one from {app.appName}&apos;s own data.
        </p>
      )}
      <div className="widget-grid">
        {widgets.map((w, i) => (
          <WidgetCard
            key={w.key}
            w={w}
            busy={busy}
            onRefresh={() => void act(() => (w.source === 'query' ? api.refreshQueryWidget(w.key.slice('query:'.length)) : api.refreshWidget(w.taskId!)))}
            onRemove={() => void act(() => api.removeWidget(w.key))}
            onWide={() => saveLayout(widgets.map((x) => (x.key === w.key ? { ...x, wide: !x.wide } : x)))}
            onMove={(by) => {
              const j = i + by
              if (j < 0 || j >= widgets.length) return
              const next = widgets.slice()
              ;[next[i], next[j]] = [next[j]!, next[i]!]
              saveLayout(next)
            }}
            onItem={(title, detail, chatId) => (chatId ? onOpenChat(chatId) : w.folder && onFollowUp(w.folder, followUpPrompt(w.name, title, detail)))}
            onOpenChat={() => w.chatId && onOpenChat(w.chatId)}
            onEdit={() => w.taskId && onEditTask(w.taskId)}
          />
        ))}
      </div>

      {teamWidgets.length > 0 && (
        <section className="today-team">
          <h3>From your team</h3>
          <div className="widget-grid">
            {teamWidgets.map(({ t, result }) => (
              <section key={t.id} className="widget" aria-label={t.name}>
                <header className="widget-head">
                  <h3>{t.name}</h3>
                  <span className="widget-status">
                    {t.ownerName}
                    {t.lastRunAt ? ` · ${ago(Date.parse(t.lastRunAt))}` : ''}
                  </span>
                </header>
                <div className="widget-body">
                  <ResultView
                    w={{ name: t.name, previous: null } as unknown as TodayWidget}
                    result={result}
                    onItem={() => t.lastSharedChatId && onOpenShared(t.lastSharedChatId)}
                  />
                </div>
                <footer className="widget-foot">
                  {t.lastSharedChatId && (
                    <button className="link" onClick={() => onOpenShared(t.lastSharedChatId!)}>
                      See the run
                    </button>
                  )}
                </footer>
              </section>
            ))}
          </div>
        </section>
      )}

      {(page?.templates.length || page?.canPublish || page?.templatesProblem) && (
        <section className="settings-section today-templates">
          <h3>Team pages</h3>
          {page.templatesProblem && <p className="panel-empty">{page.templatesProblem}</p>}
          {page.templates.length > 0 && (
            <ul className="connector-list">
              {page.templates.map((t) => (
                <li key={t.id}>
                  <div className="connector-head">
                    <span className="skill-name">{t.name}</span>
                    <span className="role-tag">
                      {t.widgets} widget{t.widgets === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="project-actions">
                    <button disabled={busy} onClick={() => void act(async () => (await api.applyTodayPage(t.id)) && onState(await api.getState()))}>
                      Add to my page…
                    </button>
                    {page.canPublish && (
                      <button className="link danger" disabled={busy} onClick={() => void act(() => api.unpublishTodayPage(t.id))}>
                        Unpublish
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {page.canPublish && widgets.length > 0 &&
            (publishName === null ? (
              <button onClick={() => setPublishName('')}>Publish this page to the team…</button>
            ) : (
              <form
                className="team-inline"
                onSubmit={(e) => {
                  e.preventDefault()
                  void act(() => api.publishTodayPage(publishName)).then(() => setPublishName(null))
                }}
              >
                <input value={publishName} onChange={(e) => setPublishName(e.target.value)} placeholder="Morning page" maxLength={60} autoFocus aria-label="Page name" />
                <button type="submit" className="approve" disabled={busy || !publishName.trim()}>
                  Publish
                </button>
                <button type="button" onClick={() => setPublishName(null)}>
                  Cancel
                </button>
              </form>
            ))}
        </section>
      )}
    </main>
  )
}
