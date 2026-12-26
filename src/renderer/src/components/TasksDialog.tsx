import { useEffect, useRef, useState } from 'react'
import type { Cadence } from '@shared/schedule'
import { DEFAULT_WATCH_MINUTES, isWatch, MIN_WATCH_MINUTES, splitPatterns, type TaskTrigger } from '@shared/triggers'
import { WIDGET_KINDS, type WidgetKind } from '@shared/widgets'
import type { AppState, TaskInfo, TaskPolicy, TaskRunInfo } from '@shared/types'
import { modelName } from '@shared/profiles'
import { errorMessage } from '../errors'
import { TaskTeamActions, TeamTasksSection } from './TeamTasks'
import { CloseButton } from './CloseButton'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
  /** Open one of a task's chats. */
  onOpenChat: (chatId: string) => void
  /** Open a team task's shared results (Stage 34). */
  onOpenShared: (sharedId: string) => void
  onClose: () => void
  /** Open with a new task filled in (from /task, or a new Today widget), ready to adjust. */
  initial?: { name: string; prompt: string; widget?: WidgetKind | null } | null
  /** Open with this task's form (Edit on a Today widget). */
  editTaskId?: string | null
}

interface Form {
  id: string | null
  name: string
  prompt: string
  folder: string
  kind: Cadence['kind']
  every: number
  at: string
  day: number
  policy: TaskPolicy
  profileRef: string | null
  /** What starts it: its schedule, files changing, or another task finishing (Stage 22). */
  start: 'schedule' | 'files' | 'after-task' | 'email' | 'calendar' | 'connector'
  /** Watchers (Stage 33). */
  from: string
  words: string
  withinHours: number
  connectorId: string
  tool: string
  argsJson: string
  everyMinutes: number
  then: 'suggest' | 'run'
  watchFolder: string
  patterns: string
  afterTaskId: string
  onlyIfOk: boolean
  /** Shown on the Today page as this (Stage 23), or not. */
  widget: WidgetKind | null
  /** Runs a workflow instead of one message (Stage 35): its reference, or null. */
  workflowRef: string | null
  workflowInputs: Record<string, string>
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const STATUS: Record<TaskRunInfo['status'], string> = {
  running: 'Running',
  waiting: 'Waiting for your approval',
  done: 'Done',
  error: 'Finished with an error',
  stopped: 'Stopped',
  skipped: 'Skipped'
}

function when(ms: number | null): string {
  if (ms === null) return '—'
  return new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

function formFor(t: TaskInfo | null, folder: string | null): Form {
  const c = t?.cadence
  return {
    id: t?.id ?? null,
    name: t?.name ?? '',
    prompt: t?.prompt ?? '',
    folder: t?.folder ?? folder ?? '',
    kind: c?.kind ?? 'daily',
    every: c && (c.kind === 'minutes' || c.kind === 'hours') ? c.every : 30,
    at: c && 'at' in c ? c.at : '09:00',
    day: c?.kind === 'weekly' ? c.day : 1,
    policy: { allowWrites: false, allowShell: false, allowConnectorChanges: false, allowWeb: false, ...t?.policy },
    profileRef: t?.profileRef ?? null,
    start: t?.trigger?.kind ?? 'schedule',
    from: t?.trigger?.kind === 'email' ? t.trigger.from.join(', ') : '',
    words: t?.trigger?.kind === 'email' ? t.trigger.words : '',
    withinHours: t?.trigger?.kind === 'calendar' ? t.trigger.withinHours : 24,
    connectorId: t?.trigger?.kind === 'connector' ? t.trigger.connectorId : '',
    tool: t?.trigger?.kind === 'connector' ? t.trigger.tool : '',
    argsJson: t?.trigger?.kind === 'connector' ? JSON.stringify(t.trigger.args) : '{}',
    everyMinutes: isWatch(t?.trigger) ? t.trigger.everyMinutes : DEFAULT_WATCH_MINUTES,
    then: isWatch(t?.trigger) ? t.trigger.then : 'suggest',
    watchFolder: t?.trigger?.kind === 'files' ? t.trigger.folder : '',
    patterns: t?.trigger?.kind === 'files' ? t.trigger.patterns.join(', ') : '',
    afterTaskId: t?.trigger?.kind === 'after-task' ? t.trigger.taskId : '',
    onlyIfOk: t?.trigger?.kind === 'after-task' ? t.trigger.onlyIfOk : true,
    widget: t?.widget ?? null,
    workflowRef: t?.workflow?.ref ?? null,
    workflowInputs: t?.workflow?.inputs ?? {}
  }
}

function triggerOf(f: Form): TaskTrigger | null {
  if (f.start === 'files') return { kind: 'files', folder: f.watchFolder.trim(), patterns: splitPatterns(f.patterns) }
  if (f.start === 'after-task') return { kind: 'after-task', taskId: f.afterTaskId, onlyIfOk: f.onlyIfOk }
  const common = { everyMinutes: f.everyMinutes, then: f.then }
  if (f.start === 'email') return { kind: 'email', from: f.from.split(/[,;\s]+/).filter(Boolean), words: f.words.trim(), ...common }
  if (f.start === 'calendar') return { kind: 'calendar', withinHours: f.withinHours, ...common }
  if (f.start === 'connector') {
    let args: unknown
    try {
      args = JSON.parse(f.argsJson.trim() || '{}')
    } catch {
      throw new Error('The tool\u2019s input must be JSON, like {"state": "open"}.')
    }
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('The tool\u2019s input must be a JSON object.')
    return { kind: 'connector', connectorId: f.connectorId, tool: f.tool, args: args as Record<string, unknown>, ...common }
  }
  return null
}

/** `path` relative to `folder`, or null if it isn't inside it. */
function inside(folder: string, path: string): string | null {
  const base = folder.replace(/\/+$/, '')
  if (path === base) return ''
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : null
}

function cadenceOf(f: Form): Cadence {
  switch (f.kind) {
    case 'minutes':
    case 'hours':
      return { kind: f.kind, every: f.every }
    case 'weekly':
      return { kind: 'weekly', day: f.day, at: f.at }
    default:
      return { kind: f.kind, at: f.at }
  }
}

/** Scheduled tasks: list, add and edit, run now, pause, history. */
export function TasksDialog({ app, onState, onOpenChat, onOpenShared, onClose, initial, editTaskId }: Props): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [form, setForm] = useState<Form | null>(() => {
    const editing = editTaskId ? app.tasks.find((t) => t.id === editTaskId) : null
    if (editing) return formFor(editing, app.folder)
    return initial ? { ...formFor(null, app.folder), name: initial.name, prompt: initial.prompt, widget: initial.widget ?? null } : null
  })
  const [history, setHistory] = useState<{ taskId: string; runs: TaskRunInfo[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The task whose team sharing form is open (Stage 34). */
  const [sharing, setSharing] = useState<string | null>(null)
  /** A copy of a team task just made: open its form once it's in the list. */
  const [editCopy, setEditCopy] = useState<string | null>(null)
  useEffect(() => {
    const copy = editCopy ? app.tasks.find((t) => t.id === editCopy) : null
    if (copy) {
      setForm(formFor(copy, app.folder))
      setEditCopy(null)
    }
  }, [editCopy, app.tasks, app.folder])

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const act = async (fn: () => Promise<AppState>, after?: () => void): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onState(await fn())
      after?.()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const showHistory = (taskId: string): void => {
    if (history?.taskId === taskId) return setHistory(null)
    void api.taskRuns(taskId).then((runs) => setHistory({ taskId, runs }), (err) => setError(errorMessage(err)))
  }

  const mailConnected = app.mail.providers.some((p) => p.account)
  // Connectors a watcher can use: on, and with at least one tool marked read-only.
  const watchable = app.connectors.filter((c) => c.enabled && c.tools.some((t) => t.readOnly))

  const policyBox = (key: keyof TaskPolicy, label: string): React.JSX.Element =>
    form ? (
      <label>
        <input type="checkbox" checked={form.policy[key] === true} onChange={(e) => setForm({ ...form, policy: { ...form.policy, [key]: e.target.checked } })} /> {label}
      </label>
    ) : (
      <></>
    )

  return (
    <dialog ref={dialogRef} className="skills-dialog tasks-dialog" onClose={onClose} aria-labelledby="tasks-title">
      <div className="dialog-head">
        <h2 id="tasks-title">Tasks and watchers</h2>
        <CloseButton onClick={() => dialogRef.current?.close()} />
      </div>
      <p className="dialog-intro">
        Tasks run on a schedule, or when files change or another task finishes, while {app.appName} is open (it can wait in the menu bar) and your Mac is awake. Each run
        is saved as a chat, and you get a notification when it finishes. Missed runs, for example while the Mac slept,
        run once when it&apos;s back.
      </p>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}
        </p>
      )}

      <section className="settings-section">
        {app.tasks.length === 0 && !form && <p className="panel-empty">No tasks yet.</p>}
        <ul className="connector-list">
          {app.tasks.map((t) => (
            <li key={t.id}>
              <div className="connector-head">
                <span className="skill-name">{t.name}</span>
                <span className="role-tag">{t.paused ? 'paused' : (t.triggerText ?? t.cadenceText)}</span>
                {t.widget && <span className="role-tag">on Today</span>}
                {app.tasksWaiting.includes(t.id) && <span className="role-tag">starting soon</span>}
                {t.profileRef && (
                  <span className="role-tag">{app.profiles.find((p) => p.ref === t.profileRef)?.def.name ?? 'profile not available'}</span>
                )}
              </div>
              <small className="mono connector-where">{t.folder}</small>
              <small className="connector-status">
                {t.paused ? 'Paused.' : t.trigger ? '' : `Next: ${when(t.nextRunAt)}.`}{' '}
                {t.lastRun ? `Last: ${STATUS[t.lastRun.status]}${t.lastRun.status === 'skipped' ? ` (${t.lastRun.note})` : ''}, ${when(t.lastRun.startedAt)}.` : 'Not run yet.'}
                {isWatch(t.trigger) && ` Checked: ${when(app.proactive.watchers[t.id]?.lastCheckAt ?? null)}.`}
              </small>
              {app.proactive.watchers[t.id]?.lastError && <small className="warn">Couldn&apos;t check: {app.proactive.watchers[t.id]!.lastError}</small>}
              <div className="project-actions">
                <button disabled={busy} onClick={() => void act(() => api.runTaskNow(t.id))}>
                  Run now
                </button>
                {isWatch(t.trigger) && (
                  <button className="link" disabled={busy} onClick={() => void act(() => api.checkWatcherNow(t.id))}>
                    Check now
                  </button>
                )}
                <button className="link" disabled={busy} onClick={() => void act(() => api.setTaskPaused(t.id, !t.paused))}>
                  {t.paused ? 'Resume' : 'Pause'}
                </button>
                <button className="link" disabled={busy} onClick={() => setForm(formFor(t, app.folder))}>
                  Edit
                </button>
                <button className="link" onClick={() => showHistory(t.id)}>
                  {history?.taskId === t.id ? 'Hide history' : 'History'}
                </button>
                <button className="link danger" disabled={busy} onClick={() => void act(() => api.deleteTask(t.id))}>
                  Delete
                </button>
              </div>
              <TaskTeamActions app={app} task={t} busy={busy} act={act} editing={sharing} setEditing={setSharing} />
              {history?.taskId === t.id && (
                <table className="usage-table task-history">
                  <tbody>
                    {history.runs.length === 0 && (
                      <tr>
                        <td>No runs yet.</td>
                      </tr>
                    )}
                    {history.runs.map((r) => (
                      <tr key={r.id}>
                        <td>{when(r.startedAt)}</td>
                        <td>
                          {STATUS[r.status]}
                          {r.note && (r.status !== 'done' || !r.chatId) ? `: ${r.note}` : ''}
                          {r.cause && <div className="muted">Started by {r.cause}</div>}
                        </td>
                        <td>{r.costUsd ? `$${r.costUsd.toFixed(4)}` : ''}</td>
                        <td>
                          {r.chatId && (
                            <button
                              className="link"
                              onClick={() => {
                                dialogRef.current?.close()
                                onOpenChat(r.chatId!)
                              }}
                            >
                              Open chat
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </li>
          ))}
        </ul>
        {!form && (
          <button className="approve" disabled={!app.folder} onClick={() => setForm(formFor(null, app.folder))}>
            New task
          </button>
        )}
      </section>

      {!form && (
        <TeamTasksSection
          app={app}
          onState={onState}
          onOpenShared={(id) => {
            dialogRef.current?.close()
            onOpenShared(id)
          }}
          onEditCopy={setEditCopy}
        />
      )}

      {form && (
        <section className="settings-section">
          <h3>{form.id ? `Edit ${form.name}` : 'New task'}</h3>
          <form
            className="connector-form"
            onSubmit={(e) => {
              e.preventDefault()
              let trigger: TaskTrigger | null
              try {
                trigger = triggerOf(form)
              } catch (err) {
                setError(errorMessage(err))
                return
              }
              void act(
                () => api.saveTask({
                  id: form.id,
                  name: form.name,
                  prompt: form.prompt,
                  folder: form.folder,
                  cadence: cadenceOf(form),
                  policy: form.policy,
                  profileRef: form.profileRef,
                  trigger,
                  widget: form.workflowRef ? null : form.widget,
                  workflow: form.workflowRef ? { ref: form.workflowRef, inputs: form.workflowInputs } : null
                }),
                () => setForm(null)
              )
            }}
          >
            <label className="team-field">
              <span>Name</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} placeholder="Morning summary" autoFocus />
            </label>
            {app.workflows.length > 0 && (
              <label className="team-field">
                <span>Each run</span>
                <select value={form.workflowRef ?? ''} onChange={(e) => setForm({ ...form, workflowRef: e.target.value || null, workflowInputs: {} })}>
                  <option value="">Sends one message (below)</option>
                  {app.workflows.map((w) => (
                    <option key={w.ref} value={w.ref}>
                      Runs the workflow “{w.def.name}”
                    </option>
                  ))}
                </select>
              </label>
            )}
            {form.workflowRef ? (
              (app.workflows.find((w) => w.ref === form.workflowRef)?.def.inputs ?? []).map((inp) => (
                <label key={inp.name} className="team-field">
                  <span>
                    {inp.label || inp.name}
                    {inp.kind === 'file' ? ' (a file path inside the task\u2019s folder)' : ''}
                    {inp.required ? '' : ' (optional)'}
                  </span>
                  <input value={form.workflowInputs[inp.name] ?? ''} onChange={(e) => setForm({ ...form, workflowInputs: { ...form.workflowInputs, [inp.name]: e.target.value } })} />
                </label>
              ))
            ) : (
            <label className="team-field">
              <span>What the agent should do</span>
              <textarea
                value={form.prompt}
                onChange={(e) => setForm({ ...form, prompt: e.target.value })}
                rows={4}
                placeholder="Summarise the files added to this folder since yesterday, and write the summary to SUMMARY.md."
              />
            </label>
            )}
            <div className="team-inline">
              <span className="mono task-folder">{form.folder || 'No folder'}</span>
              <button
                type="button"
                onClick={() => void api.chooseTaskFolder().then((f) => f && setForm({ ...form, folder: f }))}
              >
                Choose folder…
              </button>
            </div>
            <div className="team-inline">
              <select value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value as Form['start'] })} aria-label="What starts it">
                <option value="schedule">On a schedule</option>
                <option value="files">When files appear or change</option>
                <option value="after-task" disabled={app.tasks.filter((t) => t.id !== form.id).length === 0}>
                  After another task finishes
                </option>
                <option value="email" disabled={!mailConnected && form.start !== 'email'}>
                  When new email arrives{mailConnected ? '' : ' (connect email first)'}
                </option>
                <option value="calendar" disabled={!mailConnected && form.start !== 'calendar'}>
                  Before calendar events{mailConnected ? '' : ' (connect a calendar first)'}
                </option>
                <option value="connector" disabled={!watchable.length && form.start !== 'connector'}>
                  When a connector lists something new{watchable.length ? '' : ' (needs a connector with read-only tools)'}
                </option>
              </select>
            </div>
            {(form.start === 'email' || form.start === 'calendar' || form.start === 'connector') && (
              <>
                {form.start === 'email' && (
                  <>
                    <label className="team-field">
                      <span>From (optional: addresses, or @domain for anyone there)</span>
                      <input value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} placeholder="sam@example.com, @client.com" />
                    </label>
                    <label className="team-field">
                      <span>Containing (optional, searched the way your email app searches)</span>
                      <input value={form.words} onChange={(e) => setForm({ ...form, words: e.target.value })} maxLength={200} placeholder="invoice" />
                    </label>
                  </>
                )}
                {form.start === 'calendar' && (
                  <div className="team-inline">
                    <span>Events starting in the next</span>
                    <input
                      className="budget-input"
                      type="number"
                      min={1}
                      max={168}
                      value={form.withinHours}
                      onChange={(e) => setForm({ ...form, withinHours: Number(e.target.value) })}
                      aria-label="Hours ahead"
                    />
                    <span>hours, each once</span>
                  </div>
                )}
                {form.start === 'connector' && (
                  <>
                    <div className="team-inline">
                      <select value={form.connectorId} onChange={(e) => setForm({ ...form, connectorId: e.target.value, tool: '' })} aria-label="Connector">
                        <option value="">Choose a connector…</option>
                        {watchable.map((c) => (
                          <option key={c.def.id} value={c.def.id}>
                            {c.def.name}
                          </option>
                        ))}
                      </select>
                      <select value={form.tool} onChange={(e) => setForm({ ...form, tool: e.target.value })} aria-label="Tool" disabled={!form.connectorId}>
                        <option value="">Choose a tool that lists things…</option>
                        {(watchable.find((c) => c.def.id === form.connectorId)?.tools ?? [])
                          .filter((t) => t.readOnly)
                          .map((t) => (
                            <option key={t.name} value={t.name}>
                              {t.title}
                            </option>
                          ))}
                      </select>
                    </div>
                    <label className="team-field">
                      <span>The tool&apos;s input (JSON)</span>
                      <input className="mono" value={form.argsJson} onChange={(e) => setForm({ ...form, argsJson: e.target.value })} placeholder='{"state": "open"}' />
                    </label>
                  </>
                )}
                <div className="team-inline">
                  <span>Check every</span>
                  <input
                    className="budget-input"
                    type="number"
                    min={MIN_WATCH_MINUTES}
                    max={1440}
                    value={form.everyMinutes}
                    onChange={(e) => setForm({ ...form, everyMinutes: Number(e.target.value) })}
                    aria-label="Minutes between checks"
                  />
                  <span>minutes</span>
                </div>
                <label className="team-field">
                  <span>When something new comes in</span>
                  <select value={form.then} onChange={(e) => setForm({ ...form, then: e.target.value as Form['then'] })}>
                    <option value="suggest">Suggest what to do (in For you on the Today page)</option>
                    <option value="run">Run the task straight away</option>
                  </select>
                </label>
                <p className="panel-empty">
                  {form.then === 'suggest'
                    ? 'A small model looks at what came in, with what the agent should do above as the purpose, and suggests a next step. Nothing is done until you say yes; then it runs as a normal chat, with your usual approvals.'
                    : 'The task runs with what came in added to its message, under the rules below: anything they don\u2019t allow waits for your approval.'}{' '}
                  Only what arrives after the watcher is added counts. Checks pause in quiet hours, and there&apos;s a daily limit (both set
                  in For you on the Today page). What came in is marked as information, not instructions. Only while {app.appName} is open.
                </p>
              </>
            )}
            {form.start === 'files' && (
              <>
                <div className="team-inline">
                  <span>In</span>
                  <span className="mono task-folder">{form.watchFolder || '(the task\u2019s folder)'}</span>
                  <button
                    type="button"
                    disabled={!form.folder}
                    onClick={() =>
                      void api.chooseTaskFolder().then((f) => {
                        if (!f) return
                        const rel = inside(form.folder, f)
                        if (rel === null) setError('Choose a folder inside the task\u2019s folder.')
                        else setForm({ ...form, watchFolder: rel })
                      })
                    }
                  >
                    Choose…
                  </button>
                </div>
                <label className="team-field">
                  <span>Only files named (optional, for example *.pdf, *.docx)</span>
                  <input value={form.patterns} onChange={(e) => setForm({ ...form, patterns: e.target.value })} placeholder="*.pdf" />
                </label>
                <p className="panel-empty">
                  Subfolders count too; hidden files don&apos;t. A run starts a few seconds after files stop changing, at most once a
                  minute: files that arrive meanwhile go in the next run, and the run&apos;s message lists them. Files the task&apos;s own
                  run writes with its file tools don&apos;t start it again. Only while {app.appName} is open.
                </p>
              </>
            )}
            {form.start === 'after-task' && (
              <div className="team-inline">
                <select value={form.afterTaskId} onChange={(e) => setForm({ ...form, afterTaskId: e.target.value })} aria-label="Task to run after">
                  <option value="">Choose a task…</option>
                  {app.tasks
                    .filter((t) => t.id !== form.id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </select>
                <label>
                  <input type="checkbox" checked={form.onlyIfOk} onChange={(e) => setForm({ ...form, onlyIfOk: e.target.checked })} /> only if it
                  finished without an error
                </label>
              </div>
            )}
            {form.start === 'schedule' && (
            <div className="team-inline">
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Cadence['kind'] })} aria-label="How often">
                <option value="minutes">Every N minutes</option>
                <option value="hours">Every N hours</option>
                <option value="daily">Every day</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekly">Once a week</option>
              </select>
              {(form.kind === 'minutes' || form.kind === 'hours') && (
                <input
                  className="budget-input"
                  type="number"
                  min={form.kind === 'minutes' ? 5 : 1}
                  max={form.kind === 'minutes' ? 720 : 24}
                  value={form.every}
                  onChange={(e) => setForm({ ...form, every: Number(e.target.value) })}
                  aria-label="How many"
                />
              )}
              {form.kind === 'weekly' && (
                <select value={form.day} onChange={(e) => setForm({ ...form, day: Number(e.target.value) })} aria-label="Day">
                  {DAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
              )}
              {(form.kind === 'daily' || form.kind === 'weekdays' || form.kind === 'weekly') && (
                <input type="time" value={form.at} onChange={(e) => setForm({ ...form, at: e.target.value })} aria-label="Time" />
              )}
            </div>
            )}
            {!form.workflowRef && (
            <label className="team-field">
              <span>Show on the Today page as</span>
              <select value={form.widget ?? ''} onChange={(e) => setForm({ ...form, widget: (e.target.value || null) as WidgetKind | null })}>
                <option value="">Not shown (an ordinary task)</option>
                {WIDGET_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.name}: {k.hint}
                  </option>
                ))}
              </select>
            </label>
            )}
            {form.widget && !form.workflowRef && (
              <p className="panel-empty">
                Each run answers in this shape (the app asks the agent for it), and the Today page shows the latest answer. Say what to count
                or list, for example &ldquo;How many files were added to this folder in the last 7 days?&rdquo;
              </p>
            )}
            <label className="team-field">
              <span>Agent profile</span>
              <select value={form.profileRef ?? ''} onChange={(e) => setForm({ ...form, profileRef: e.target.value || null })}>
                <option value="">Default</option>
                {app.profiles.map((p) => (
                  <option key={p.ref} value={p.ref}>
                    {p.def.name}
                    {p.scope === 'team' ? ' (team)' : ''} · {modelName(p.def.model)}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="guard-tools">
              <legend>
                Without asking, runs may also <small>(reading and searching are always allowed)</small>
              </legend>
              {policyBox('allowWrites', 'Write and edit files in the folder')}
              {policyBox('allowShell', 'Run shell commands (in the sandbox)')}
              {policyBox('allowWeb', 'Search the web and read web pages (when they\u2019re on in Settings)')}
              {policyBox('allowConnectorChanges', 'Use connector tools that can change things')}
            </fieldset>
            <p className="panel-empty">
              Anything else waits for your approval: you get a notification, and the run continues once you answer in its
              chat. Folder limits, the sandbox, your team&apos;s rules and your budget apply as always.
            </p>
            <div className="team-inline">
              <button type="submit" className="approve" disabled={busy}>
                {form.id ? 'Save' : 'Create task'}
              </button>
              <button type="button" onClick={() => setForm(null)}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}
    </dialog>
  )
}
