import { useEffect, useRef, useState } from 'react'
import type { NamedSkill } from '@shared/slashCommands'
import { MAX_HELPERS, MODELS, modelName, type ProfileCheck, type ProfileDef, type ProfileHelper, type ProfileInfo, type ProfileTestRun } from '@shared/profiles'
import type { AppState } from '@shared/types'
import { errorMessage } from '../errors'
import type { WorkflowInfo } from '@shared/workflows'
import { WorkflowsPanel } from './WorkflowsPanel'
import { ConnectorList, ConnectorToolsPicker, ExperimentsPanel, PlaygroundPanel, TeamVersionBar, VersionsPanel } from './StudioParts'
import { CloseButton } from './CloseButton'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
  /** Skills that are on (yours and the team's), to choose from. */
  skills: NamedSkill[]
  onClose: () => void
  /** Open with this profile selected. */
  initialRef?: string | null
  /** Open on this tab (Agent Studio, Stage 35). */
  initialTab?: 'profiles' | 'workflows'
  /** Run a workflow: ask for its inputs, then run it in a new chat. */
  onRunWorkflow: (w: WorkflowInfo) => void
}

const EMPTY: ProfileDef = {
  name: '',
  instructions: '',
  model: null,
  allowWrites: true,
  shell: true,
  web: true,
  skills: null,
  connectors: null,
  connectorTools: {},
  rubric: '',
  helpers: [],
  tests: []
}

const CHECK_LABEL: Record<ProfileCheck['kind'], string> = {
  contains: 'The answer mentions',
  'file-exists': 'This file exists',
  review: 'A reviewer agrees that',
  'helper-used': 'This helper was asked'
}

function newCheck(kind: ProfileCheck['kind']): ProfileCheck {
  if (kind === 'contains') return { kind, text: '' }
  if (kind === 'file-exists') return { kind, path: '' }
  if (kind === 'helper-used') return { kind, helper: '' }
  return { kind, criteria: '' }
}

function checkValue(c: ProfileCheck): string {
  return c.kind === 'contains' ? c.text : c.kind === 'file-exists' ? c.path : c.kind === 'helper-used' ? c.helper : c.criteria
}

function withValue(c: ProfileCheck, v: string): ProfileCheck {
  if (c.kind === 'contains') return { ...c, text: v }
  if (c.kind === 'file-exists') return { ...c, path: v }
  if (c.kind === 'helper-used') return { ...c, helper: v }
  return { ...c, criteria: v }
}

const NEW_HELPER: ProfileHelper = { name: '', description: '', instructions: '', model: null, allowWrites: false, shell: false, web: false, connectors: [] }

function usd(n: number): string {
  return `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)}`
}

/** Pick some ids out of a list, or "all of them" (null). */
function IdChooser({
  label,
  all,
  options,
  value,
  onChange,
  disabled
}: {
  label: string
  all: string
  options: { id: string; name: string }[]
  value: string[] | null
  onChange: (v: string[] | null) => void
  disabled: boolean
}): React.JSX.Element {
  return (
    <fieldset className="guard-tools">
      <legend>{label}</legend>
      <label>
        <input type="radio" checked={value === null} disabled={disabled} onChange={() => onChange(null)} /> {all}
      </label>
      <label>
        <input type="radio" checked={value !== null} disabled={disabled} onChange={() => onChange([])} /> Only these:
      </label>
      {value !== null &&
        (options.length ? (
          options.map((o) => (
            <label key={o.id}>
              <input
                type="checkbox"
                disabled={disabled}
                checked={value.includes(o.id)}
                onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((x) => x !== o.id))}
              />{' '}
              {o.name}
            </label>
          ))
        ) : (
          <small>None are on right now.</small>
        ))}
      {value?.some((id) => !options.some((o) => o.id === id)) && (
        <small>Some it names aren&apos;t on here: {value.filter((id) => !options.some((o) => o.id === id)).join(', ')}.</small>
      )}
    </fieldset>
  )
}

function TestRunView({ run, onReveal }: { run: ProfileTestRun; onReveal: () => void }): React.JSX.Element {
  const passed = run.results.filter((r) => r.pass).length
  return (
    <div className="profile-run">
      <p className={run.pass ? 'run-pass' : 'run-fail'}>
        {run.pass ? 'All tests passed' : `${passed} of ${run.results.length} passed`} · {new Date(run.at).toLocaleString()} · {usd(run.costUsd)}{' '}
        <button className="link" onClick={onReveal}>
          Show test folders
        </button>
      </p>
      <ol className="profile-results">
        {run.results.map((r) => (
          <li key={r.testId} className={r.pass ? 'run-pass' : 'run-fail'}>
            <div className="result-head">
              <strong>{r.pass ? 'Pass' : 'Fail'}</strong> <span className="result-prompt">{r.prompt}</span>
              <span className="palette-meta">
                {modelName(r.model)} · {usd(r.costUsd)}
              </span>
            </div>
            {r.error && <div className="approval-error">{r.error}</div>}
            <ul>
              {r.checks.map((c, i) => (
                <li key={i}>
                  {c.pass ? '✓' : '✗'} {CHECK_LABEL[c.check.kind]} {checkValue(c.check)}: <span className="muted">{c.detail}</span>
                </li>
              ))}
              {r.checks.length === 0 && <li className="muted">No checks: it passes if it runs without an error.</li>}
            </ul>
            {r.answer && (
              <details>
                <summary>The answer</summary>
                <pre className="preview-text">{r.answer}</pre>
              </details>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Agent profiles: yours and the team's, their settings, and test prompts. */
export function ProfilesDialog({ app, onState, skills, onClose, initialRef, initialTab, onRunWorkflow }: Props): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [selected, setSelected] = useState<string | null>(initialRef ?? app.profiles[0]?.ref ?? null)
  const [tab, setTab] = useState<'profiles' | 'workflows'>(initialTab ?? 'profiles')
  const [detailTab, setDetailTab] = useState<'details' | 'versions' | 'experiments' | 'playground'>('details')
  /** The form: a new profile (ref null) or one of yours. */
  const [form, setForm] = useState<{ id: string | null; def: ProfileDef } | null>(null)
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState<{ ref: string; done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
    void api.refreshProfiles().then(onState, () => {})
  }, [onState])

  useEffect(() => api.onProfileTestProgress((p) => setTesting((t) => (t && t.ref === p.ref ? p : t))), [])

  const current = app.profiles.find((p) => p.ref === selected) ?? null
  const mine = app.profiles.filter((p) => p.scope === 'mine')
  const team = app.profiles.filter((p) => p.scope === 'team')
  // Stage 45: the data tools count as a connector here, so a profile can include or leave them out.
  const connectorOptions = [...app.connectors.filter((c) => c.enabled).map((c) => ({ id: c.def.id, name: c.def.name })), { id: 'data', name: 'Data tools (Data Studio, read-only)' }]

  const act = async (fn: () => Promise<AppState>, after?: (s: AppState) => void): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const s = await fn()
      onState(s)
      after?.(s)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const runTests = async (p: ProfileInfo): Promise<void> => {
    setError(null)
    setTesting({ ref: p.ref, done: 0, total: p.def.tests.length })
    try {
      await api.runProfileTests(p.ref)
      onState(await api.getState())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setTesting(null)
    }
  }

  const edit = (p: ProfileInfo): void => setForm({ id: p.id, def: structuredClone(p.def) })
  const set = (patch: Partial<ProfileDef>): void => setForm((f) => (f ? { ...f, def: { ...f.def, ...patch } } : f))
  const setTest = (i: number, patch: Partial<ProfileDef['tests'][number]>): void => {
    if (form) set({ tests: form.def.tests.map((t, j) => (j === i ? { ...t, ...patch } : t)) })
  }

  const listItem = (p: ProfileInfo): React.JSX.Element => (
    <li key={p.ref}>
      <button
        className={`chat-item${selected === p.ref && !form ? ' active' : ''}`}
        onClick={() => {
          setForm(null)
          setSelected(p.ref)
          setDetailTab('details')
        }}
      >
        <span className="chat-title">{p.def.name}</span>
        <span className="chat-when">
          {modelName(p.def.model)}
          {p.scope === 'mine' && p.published ? (p.publishedChanged ? ' · published (changed since)' : ' · published') : ''}
          {p.lastRun ? (p.lastRun.pass ? ' · tests pass' : ' · tests fail') : ''}
        </span>
      </button>
    </li>
  )

  return (
    <dialog ref={dialogRef} className="skills-dialog profiles-dialog" onClose={onClose} aria-labelledby="profiles-title">
      <div className="dialog-head">
        <h2 id="profiles-title">Agent Studio</h2>
        <CloseButton onClick={() => dialogRef.current?.close()} />
      </div>
      <div className="view-tabs studio-tabs" role="tablist" aria-label="Agent Studio">
        <button role="tab" aria-selected={tab === 'profiles'} className={tab === 'profiles' ? 'active' : ''} onClick={() => setTab('profiles')}>
          Profiles and helpers
        </button>
        <button role="tab" aria-selected={tab === 'workflows'} className={tab === 'workflows' ? 'active' : ''} onClick={() => setTab('workflows')}>
          Workflows
        </button>
      </div>
      {tab === 'workflows' ? (
        <WorkflowsPanel
          app={app}
          onState={onState}
          onRun={(w) => {
            dialogRef.current?.close()
            onRunWorkflow(w)
          }}
        />
      ) : (
      <>
      <p className="dialog-intro">
        A profile sets the agent&apos;s instructions, model, and what it may use, including helpers it can hand work to. Pick one for a chat
        (under the message box), a scheduled task or a workflow&apos;s step. Test prompts check a profile before you rely on it.
      </p>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}
        </p>
      )}
      {app.teamProfilesProblem && <p className="panel-empty">{app.teamProfilesProblem}</p>}
      <div className="profiles-body">
        <nav className="profiles-list" aria-label="Profiles">
          <div className="step-heading">Yours</div>
          <ul>{mine.map(listItem)}</ul>
          {mine.length === 0 && <p className="panel-empty">None yet.</p>}
          <button className="approve" disabled={busy} onClick={() => setForm({ id: null, def: structuredClone(EMPTY) })}>
            New profile
          </button>
          {team.length > 0 && (
            <>
              <div className="step-heading">Your team&apos;s</div>
              <ul>{team.map(listItem)}</ul>
            </>
          )}
        </nav>

        <section className="profiles-detail">
          {form ? (
            <form
              className="connector-form"
              onSubmit={(e) => {
                e.preventDefault()
                void act(
                  () => api.saveProfile(form.id, form.def),
                  (s) => {
                    const saved = form.id ? `mine:${form.id}` : s.profiles.find((p) => p.scope === 'mine' && p.def.name === form.def.name.trim())?.ref
                    setForm(null)
                    if (saved) setSelected(saved)
                  }
                )
              }}
            >
              <h3>{form.id ? `Edit ${form.def.name}` : 'New profile'}</h3>
              <label className="team-field">
                <span>Name</span>
                <input value={form.def.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} placeholder="Quick chores" autoFocus />
              </label>
              <label className="team-field">
                <span>Instructions for the agent (given to chats that start with this profile)</span>
                <textarea rows={4} value={form.def.instructions} maxLength={8000} onChange={(e) => set({ instructions: e.target.value })} placeholder="Be brief. Use British English." />
              </label>
              <label className="team-field">
                <span>Model</span>
                <select value={form.def.model ?? ''} onChange={(e) => set({ model: e.target.value || null })}>
                  <option value="">Default</option>
                  {MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.note ? ` (${m.note})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="guard-tools">
                <legend>The agent may</legend>
                <label>
                  <input type="checkbox" checked={form.def.allowWrites} onChange={(e) => set({ allowWrites: e.target.checked })} /> Create and edit files
                </label>
                <label>
                  <input type="checkbox" checked={form.def.shell} onChange={(e) => set({ shell: e.target.checked })} /> Run shell commands{' '}
                  <small>(when they&apos;re on in Settings)</small>
                </label>
                <label>
                  <input type="checkbox" checked={form.def.web} onChange={(e) => set({ web: e.target.checked })} /> Search the web and read pages{' '}
                  <small>(when they&apos;re on in Settings)</small>
                </label>
              </fieldset>
              <IdChooser label="Skills" all="All skills that are on" options={skills} value={form.def.skills} onChange={(v) => set({ skills: v })} disabled={busy} />
              <IdChooser
                label="Connectors"
                all="All connectors that are on"
                options={connectorOptions}
                value={form.def.connectors}
                onChange={(v) => set({ connectors: v })}
                disabled={busy}
              />
              <ConnectorToolsPicker app={app} connectors={form.def.connectors} value={form.def.connectorTools} onChange={(v) => set({ connectorTools: v })} />

              <div className="step-heading">Helpers</div>
              <p className="panel-empty">
                Helpers are smaller agents the agent can hand work to, each with its own instructions and model (a cheaper one for simple
                jobs). They use only the tools you tick here, and only those the profile allows too. Their steps show inside the chat, and
                still ask for your approval as usual.
              </p>
              {form.def.helpers.map((h, i) => {
                const setHelper = (patch: Partial<ProfileHelper>): void => set({ helpers: form.def.helpers.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
                return (
                  <div key={i} className="profile-test">
                    <div className="team-inline">
                      <label className="team-field">
                        <span>Name</span>
                        <input value={h.name} maxLength={30} placeholder="reviewer" onChange={(e) => setHelper({ name: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} />
                      </label>
                      <label className="team-field">
                        <span>Model</span>
                        <select value={h.model ?? ''} onChange={(e) => setHelper({ model: e.target.value || null })}>
                          <option value="">Same as the agent</option>
                          {MODELS.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="team-field">
                      <span>When the agent should use it</span>
                      <input value={h.description} maxLength={500} placeholder="Checks a draft against the style guide before it's finished" onChange={(e) => setHelper({ description: e.target.value })} />
                    </label>
                    <label className="team-field">
                      <span>Its instructions</span>
                      <textarea rows={3} value={h.instructions} maxLength={8000} placeholder="Read the draft and list anything that breaks the style guide in STYLE.md. Don't change files." onChange={(e) => setHelper({ instructions: e.target.value })} />
                    </label>
                    <fieldset className="guard-tools">
                      <legend>
                        It may also <small>(reading and searching files is always allowed)</small>
                      </legend>
                      <label>
                        <input type="checkbox" checked={h.allowWrites} onChange={(e) => setHelper({ allowWrites: e.target.checked })} /> Create and edit files
                      </label>
                      <label>
                        <input type="checkbox" checked={h.shell} onChange={(e) => setHelper({ shell: e.target.checked })} /> Run shell commands
                      </label>
                      <label>
                        <input type="checkbox" checked={h.web} onChange={(e) => setHelper({ web: e.target.checked })} /> Use the web
                      </label>
                    </fieldset>
                    <ConnectorList app={app} label="It may also use these connectors (those the profile allows)" value={h.connectors} onChange={(v) => setHelper({ connectors: v ?? [] })} />
                    <button type="button" className="link danger" onClick={() => set({ helpers: form.def.helpers.filter((_, j) => j !== i) })}>
                      Remove helper
                    </button>
                  </div>
                )
              })}
              <button type="button" className="link" disabled={form.def.helpers.length >= MAX_HELPERS} onClick={() => set({ helpers: [...form.def.helpers, { ...NEW_HELPER }] })}>
                Add a helper
              </button>

              <div className="step-heading">Test prompts</div>
              <label className="team-field">
                <span>Rubric for experiments (optional): what a good answer is, scored 1 to 5</span>
                <textarea rows={2} value={form.def.rubric} maxLength={4000} onChange={(e) => set({ rubric: e.target.value })} placeholder="Accurate, cites where each fact comes from, under 200 words, plain language." />
              </label>
              {form.def.tests.map((t, i) => (
                <div key={t.id} className="profile-test">
                  <label className="team-field">
                    <span>Test {i + 1}: the message</span>
                    <textarea rows={2} value={t.prompt} onChange={(e) => setTest(i, { prompt: e.target.value })} placeholder="Summarise these notes in SUMMARY.md: …" />
                  </label>
                  <label className="team-field">
                    <span>A good answer (optional, for scoring how close answers come)</span>
                    <textarea rows={2} value={t.expected} onChange={(e) => setTest(i, { expected: e.target.value })} />
                  </label>
                  {t.checks.map((c, j) => (
                    <div key={j} className="team-inline">
                      <select
                        value={c.kind}
                        aria-label="Check"
                        onChange={(e) => setTest(i, { checks: t.checks.map((x, k) => (k === j ? newCheck(e.target.value as ProfileCheck['kind']) : x)) })}
                      >
                        {Object.entries(CHECK_LABEL).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <input
                        value={checkValue(c)}
                        aria-label="What it checks"
                        placeholder={
                          c.kind === 'contains' ? 'a word or phrase' : c.kind === 'file-exists' ? 'SUMMARY.md' : c.kind === 'helper-used' ? 'reviewer' : 'it lists three action items'
                        }
                        onChange={(e) => setTest(i, { checks: t.checks.map((x, k) => (k === j ? withValue(x, e.target.value) : x)) })}
                      />
                      <button type="button" className="link" onClick={() => setTest(i, { checks: t.checks.filter((_, k) => k !== j) })}>
                        Remove
                      </button>
                    </div>
                  ))}
                  <div className="team-inline">
                    <button type="button" className="link" disabled={t.checks.length >= 6} onClick={() => setTest(i, { checks: [...t.checks, newCheck('contains')] })}>
                      Add a check
                    </button>
                    <button type="button" className="link danger" onClick={() => set({ tests: form.def.tests.filter((_, k) => k !== i) })}>
                      Remove test
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="link"
                disabled={form.def.tests.length >= 20}
                onClick={() => set({ tests: [...form.def.tests, { id: `t${Date.now().toString(36)}`, prompt: '', checks: [], expected: '' }] })}
              >
                Add a test prompt
              </button>
              <p className="panel-empty">
                Each test runs in its own empty folder, without you: the agent may write files and run sandboxed commands there,
                and anything that would need your approval is refused. Tests cost what their runs cost, plus a small amount for each
                reviewer check.
              </p>
              <div className="team-inline">
                <button type="submit" className="approve" disabled={busy}>
                  Save
                </button>
                <button type="button" onClick={() => setForm(null)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : current ? (
            <>
              <h3>
                {current.def.name} {current.scope === 'team' && <span className="role-tag">team</span>} <span className="role-tag">v{current.version}</span>
              </h3>
              {current.scope === 'team' && (
                <TeamVersionBar kind="profile" id={current.id} version={current.version} teamVersion={current.teamVersion} updateAvailable={current.updateAvailable} followLatest={current.followLatest} onState={onState} />
              )}
              <div className="view-tabs detail-tabs" role="tablist">
                {(current.scope === 'mine' ? (['details', 'versions', 'experiments', 'playground'] as const) : (['details', 'playground'] as const)).map((t) => (
                  <button key={t} role="tab" aria-selected={detailTab === t} className={detailTab === t ? 'active' : ''} onClick={() => setDetailTab(t)}>
                    {t === 'details' ? 'Details and tests' : t === 'versions' ? 'Versions' : t === 'experiments' ? 'Experiments' : 'Playground'}
                  </button>
                ))}
              </div>
              {detailTab === 'versions' && current.scope === 'mine' && (
                <VersionsPanel kind="profile" id={current.id} current={current.version} teamVersion={current.teamVersion} canPublish={app.canPublishProfiles} onState={onState} publish={(v) => api.publishProfile(current.id, v)} />
              )}
              {detailTab === 'experiments' && current.scope === 'mine' && (
                <ExperimentsPanel kind="profile" id={current.id} name={current.def.name} ownModel={current.def.model} latest={current.version} hasTests={current.def.tests.length > 0} hasScorers={Boolean(current.def.rubric.trim()) || current.def.tests.some((t) => t.expected.trim())} />
              )}
              {detailTab === 'playground' && <PlaygroundPanel key={current.ref} def={current.def} />}
              {detailTab === 'details' && (
              <>
              <dl className="profile-summary">
                <dt>Model</dt>
                <dd>{modelName(current.def.model)}</dd>
                <dt>May</dt>
                <dd>
                  {current.def.allowWrites ? 'create and edit files' : 'only read and search files'}; {current.def.shell ? 'run shell commands (when on in Settings)' : 'no shell commands'};{' '}
                  {current.def.web ? 'use the web (when on in Settings)' : 'no web tools'}
                </dd>
                <dt>Skills</dt>
                <dd>{current.def.skills === null ? 'all that are on' : current.def.skills.join(', ') || 'none'}</dd>
                <dt>Connectors</dt>
                <dd>{current.def.connectors === null ? 'all that are on' : current.def.connectors.join(', ') || 'none'}</dd>
                <dt>Helpers</dt>
                <dd>{current.def.helpers.length ? current.def.helpers.map((h) => `${h.name} (${modelName(h.model ?? current.def.model)})`).join(', ') : 'none'}</dd>
                <dt>Instructions</dt>
                <dd className="profile-instructions">{current.def.instructions || '(none)'}</dd>
                <dt>Tests</dt>
                <dd>{current.def.tests.length ? `${current.def.tests.length} test prompt${current.def.tests.length === 1 ? '' : 's'}` : 'none'}</dd>
              </dl>
              <div className="project-actions">
                {current.scope === 'mine' ? (
                  <>
                    <button disabled={busy} onClick={() => edit(current)}>
                      Edit
                    </button>
                    {app.canPublishProfiles &&
                      (!current.published || current.publishedChanged ? (
                        <button disabled={busy} onClick={() => void act(() => api.publishProfile(current.id))}>
                          {current.published ? 'Publish changes' : 'Publish to team'}
                        </button>
                      ) : null)}
                    {app.canPublishProfiles && current.published && (
                      <button className="link" disabled={busy} onClick={() => void act(() => api.unpublishProfile(current.id))}>
                        Unpublish
                      </button>
                    )}
                    <button className="link danger" disabled={busy} onClick={() => void act(() => api.deleteProfile(current.id))}>
                      Delete
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void act(
                          async () => {
                            const { state, id } = await api.copyProfile(current.ref)
                            setSelected(`mine:${id}`)
                            return state
                          },
                          () => {}
                        )
                      }
                    >
                      Make a copy to change
                    </button>
                    {app.canPublishProfiles && (
                      <button className="link" disabled={busy} onClick={() => void act(() => api.unpublishProfile(current.id))}>
                        Unpublish
                      </button>
                    )}
                  </>
                )}
                <button
                  className="approve"
                  disabled={busy || testing !== null || current.def.tests.length === 0}
                  title={current.def.tests.length ? undefined : 'Add test prompts first (Edit)'}
                  onClick={() => void runTests(current)}
                >
                  {testing?.ref === current.ref ? `Running ${Math.min(testing.done + 1, testing.total)} of ${testing.total}…` : 'Run tests'}
                </button>
              </div>
              {current.lastRun && <TestRunView run={current.lastRun} onReveal={() => void api.revealProfileTests(current.ref)} />}
              </>
              )}
            </>
          ) : (
            <p className="panel-empty">Make a profile to choose a model and what the agent may do, for chats or tasks.</p>
          )}
        </section>
      </div>
      </>
      )}
    </dialog>
  )
}
