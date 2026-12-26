import { useState } from 'react'
import type { ProfileCheck } from '@shared/profiles'
import { describeGate, MAX_INPUTS, MAX_STEPS, type StepGate, type WorkflowDef, type WorkflowInfo, type WorkflowInput, type WorkflowStep } from '@shared/workflows'
import type { AppState } from '@shared/types'
import { errorMessage } from '../errors'
import { ConnectorList, ExperimentsPanel, TeamVersionBar, VersionsPanel } from './StudioParts'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
  /** Ask for the inputs and run it in a new chat. */
  onRun: (w: WorkflowInfo) => void
}

const EMPTY: WorkflowDef = {
  name: '',
  description: '',
  inputs: [{ name: 'topic', label: 'What topic?', kind: 'text', required: true }],
  steps: [{ name: 'Research', prompt: 'Research {{topic}} and list the main points, with sources.', profileRef: null, gate: null, connectors: null }],
  tests: [],
  rubric: ''
}

const CHECKS: { kind: Exclude<ProfileCheck['kind'], 'helper-used'>; label: string }[] = [
  { kind: 'contains', label: 'the answer mentions' },
  { kind: 'file-exists', label: 'this file exists' },
  { kind: 'review', label: 'a reviewer agrees that' }
]

function checkValue(c: ProfileCheck): string {
  return c.kind === 'contains' ? c.text : c.kind === 'file-exists' ? c.path : c.kind === 'review' ? c.criteria : c.helper
}

function withCheck(kind: Exclude<ProfileCheck['kind'], 'helper-used'>, v: string): ProfileCheck {
  return kind === 'contains' ? { kind, text: v } : kind === 'file-exists' ? { kind, path: v } : { kind, criteria: v }
}

/** Agent Studio's workflows (Stage 35): list, edit, run, publish. */
export function WorkflowsPanel({ app, onState, onRun }: Props): React.JSX.Element {
  const [selected, setSelected] = useState<string | null>(app.workflows[0]?.ref ?? null)
  const [form, setForm] = useState<{ id: string | null; def: WorkflowDef } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const team = app.account.teams.find((t) => t.id === app.account.currentTeamId) ?? null
  const isAdmin = team?.role === 'owner' || team?.role === 'admin'
  const current = app.workflows.find((w) => w.ref === selected) ?? null
  const [detailTab, setDetailTab] = useState<'details' | 'versions' | 'experiments'>('details')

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

  const set = (patch: Partial<WorkflowDef>): void => setForm((f) => (f ? { ...f, def: { ...f.def, ...patch } } : f))
  const setStep = (i: number, patch: Partial<WorkflowStep>): void => void (form && set({ steps: form.def.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))
  const setInput = (i: number, patch: Partial<WorkflowInput>): void => void (form && set({ inputs: form.def.inputs.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))
  const moveStep = (i: number, by: number): void => {
    if (!form) return
    const j = i + by
    if (j < 0 || j >= form.def.steps.length) return
    const steps = form.def.steps.slice()
    ;[steps[i], steps[j]] = [steps[j]!, steps[i]!]
    set({ steps })
  }

  const gateEditor = (s: WorkflowStep, i: number): React.JSX.Element => {
    const g = s.gate
    const update = (patch: Partial<StepGate>): void => setStep(i, { gate: { ...(g ?? { check: { kind: 'contains', text: '' }, when: 'fails', then: 'stop' }), ...patch } })
    return (
      <div className="team-inline workflow-gate">
        <label>
          <input type="checkbox" checked={g !== null} onChange={(e) => setStep(i, { gate: e.target.checked ? { check: { kind: 'review', criteria: '' }, when: 'fails', then: 'stop' } : null })} /> Check
          the result
        </label>
        {g && (
          <>
            <select value={g.when} onChange={(e) => update({ when: e.target.value as StepGate['when'] })} aria-label="When">
              <option value="fails">if it&apos;s not true that</option>
              <option value="passes">if</option>
            </select>
            <select value={g.check.kind} onChange={(e) => update({ check: withCheck(e.target.value as 'contains', checkValue(g.check)) })} aria-label="Check">
              {CHECKS.map((c) => (
                <option key={c.kind} value={c.kind}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              value={checkValue(g.check)}
              onChange={(e) => update({ check: withCheck(g.check.kind as 'contains', e.target.value) })}
              placeholder={g.check.kind === 'review' ? 'the article follows the style guide' : g.check.kind === 'file-exists' ? 'drafts/article.md' : 'APPROVED'}
              aria-label="What to check"
            />
            <select value={g.then} onChange={(e) => update({ then: e.target.value as StepGate['then'], ...(e.target.value === 'skip' ? { skipTo: i + 3 } : {}) })} aria-label="Then">
              <option value="stop">stop the workflow</option>
              <option value="skip" disabled={form!.def.steps.length < i + 3}>
                skip to step
              </option>
            </select>
            {g.then === 'skip' && (
              <input
                className="budget-input"
                type="number"
                min={i + 3}
                max={form!.def.steps.length}
                value={g.skipTo ?? i + 3}
                onChange={(e) => update({ skipTo: Number(e.target.value) })}
                aria-label="Step to skip to"
              />
            )}
          </>
        )}
      </div>
    )
  }

  if (form) {
    return (
      <section className="settings-section">
        <h3>{form.id ? `Edit ${form.def.name}` : 'New workflow'}</h3>
        {error && (
          <p className="approval-error" role="alert">
            {error}
          </p>
        )}
        <form
          className="connector-form"
          onSubmit={(e) => {
            e.preventDefault()
            void act(() => api.saveWorkflow(form.id, form.def), (s) => {
              setForm(null)
              setSelected(s.workflows.find((w) => w.def.name === form.def.name && w.scope === 'mine')?.ref ?? null)
            })
          }}
        >
          <label className="team-field">
            <span>Name</span>
            <input value={form.def.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} placeholder="Research and write" autoFocus />
          </label>
          <label className="team-field">
            <span>What it&apos;s for (optional)</span>
            <input value={form.def.description} onChange={(e) => set({ description: e.target.value })} maxLength={500} />
          </label>

          <div className="step-heading">Inputs, asked when it starts (use them in steps as {'{{name}}'})</div>
          {form.def.inputs.map((inp, i) => (
            <div key={i} className="team-inline">
              <input className="mono" value={inp.name} onChange={(e) => setInput(i, { name: e.target.value.toLowerCase() })} placeholder="topic" aria-label="Input name" size={12} />
              <input value={inp.label} onChange={(e) => setInput(i, { label: e.target.value })} placeholder="What topic?" aria-label="Question" />
              <select value={inp.kind} onChange={(e) => setInput(i, { kind: e.target.value as WorkflowInput['kind'] })} aria-label="Kind">
                <option value="text">text</option>
                <option value="file">a file in the folder</option>
              </select>
              <label>
                <input type="checkbox" checked={inp.required} onChange={(e) => setInput(i, { required: e.target.checked })} /> required
              </label>
              <button type="button" className="link danger" onClick={() => set({ inputs: form.def.inputs.filter((_, j) => j !== i) })}>
                Remove
              </button>
            </div>
          ))}
          {form.def.inputs.length < MAX_INPUTS && (
            <button type="button" className="link" onClick={() => set({ inputs: [...form.def.inputs, { name: `input_${form.def.inputs.length + 1}`, label: '', kind: 'text', required: true }] })}>
              Add an input
            </button>
          )}

          <div className="step-heading">Steps, in order (a step can use earlier answers as {'{{step 1}}'}, {'{{step 2}}'}…)</div>
          <ol className="workflow-steps">
            {form.def.steps.map((s, i) => (
              <li key={i}>
                <div className="workflow-step-head">
                  <strong>{i + 1}.</strong>
                  <input value={s.name} onChange={(e) => setStep(i, { name: e.target.value })} maxLength={60} placeholder="Draft" aria-label="Step name" />
                  <select value={s.profileRef ?? ''} onChange={(e) => setStep(i, { profileRef: e.target.value || null })} aria-label="Profile">
                    <option value="">Default profile</option>
                    {app.profiles.map((p) => (
                      <option key={p.ref} value={p.ref}>
                        {p.def.name}
                        {p.scope === 'team' ? ' (team)' : ''}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="link" disabled={i === 0} onClick={() => moveStep(i, -1)} aria-label="Move up">
                    ↑
                  </button>
                  <button type="button" className="link" disabled={i === form.def.steps.length - 1} onClick={() => moveStep(i, 1)} aria-label="Move down">
                    ↓
                  </button>
                  <button type="button" className="link danger" disabled={form.def.steps.length === 1} onClick={() => set({ steps: form.def.steps.filter((_, j) => j !== i) })}>
                    Remove
                  </button>
                </div>
                <textarea
                  value={s.prompt}
                  onChange={(e) => setStep(i, { prompt: e.target.value })}
                  rows={3}
                  placeholder={i === 0 ? 'Research {{topic}}…' : `Using this:\n{{step ${i}}}\n…`}
                  aria-label={`Step ${i + 1} message`}
                />
                {gateEditor(s, i)}
                <ConnectorList app={app} label="Connectors this step may use" allLabel="All its profile allows" value={s.connectors} onChange={(v) => setStep(i, { connectors: v })} />
              </li>
            ))}
          </ol>
          {form.def.steps.length < MAX_STEPS && (
            <button type="button" className="link" onClick={() => set({ steps: [...form.def.steps, { name: `Step ${form.def.steps.length + 1}`, prompt: '', profileRef: null, gate: null, connectors: null }] })}>
              Add a step
            </button>
          )}
          <p className="panel-empty">
            Each step is a message in the same chat, with its profile&apos;s model, tools and helpers, and the usual approvals. The first step&apos;s profile
            is the chat&apos;s; later steps with another profile get its instructions in their message.
          </p>

          <div className="step-heading">Test cases, for experiments (optional)</div>
          <label className="team-field">
            <span>Rubric: what a good final answer is, scored 1 to 5</span>
            <textarea rows={2} value={form.def.rubric} maxLength={4000} onChange={(e) => set({ rubric: e.target.value })} placeholder="A clear article under 500 words that cites its sources." />
          </label>
          {form.def.tests.map((t, i) => (
            <div key={t.id} className="profile-test">
              {form.def.inputs.map((inp) => (
                <label key={inp.name} className="team-field">
                  <span>
                    Test {i + 1}: {inp.label || inp.name}
                  </span>
                  <input value={t.inputs[inp.name] ?? ''} onChange={(e) => set({ tests: form.def.tests.map((x, j) => (j === i ? { ...x, inputs: { ...x.inputs, [inp.name]: e.target.value } } : x)) })} />
                </label>
              ))}
              <label className="team-field">
                <span>A good final answer (optional)</span>
                <textarea rows={2} value={t.expected} onChange={(e) => set({ tests: form.def.tests.map((x, j) => (j === i ? { ...x, expected: e.target.value } : x)) })} />
              </label>
              <button type="button" className="link danger" onClick={() => set({ tests: form.def.tests.filter((_, j) => j !== i) })}>
                Remove test case
              </button>
            </div>
          ))}
          {form.def.tests.length < 20 && (
            <button type="button" className="link" onClick={() => set({ tests: [...form.def.tests, { id: `t${Date.now().toString(36)}`, inputs: {}, expected: '' }] })}>
              Add a test case
            </button>
          )}
          <div className="team-inline">
            <button type="submit" className="approve" disabled={busy}>
              Save
            </button>
            <button type="button" onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </form>
      </section>
    )
  }

  return (
    <div className="profiles-body">
      <nav className="profiles-list" aria-label="Workflows">
        <ul>
          {app.workflows.map((w) => (
            <li key={w.ref}>
              <button className={`chat-item${selected === w.ref ? ' active' : ''}`} onClick={() => { setSelected(w.ref); setDetailTab('details') }}>
                <span className="chat-title">{w.def.name}</span>
                <span className="chat-when">
                  {w.def.steps.length} step{w.def.steps.length === 1 ? '' : 's'}
                  {w.scope === 'team' ? ' · team' : w.published ? (w.publishedChanged ? ' · published (changed since)' : ' · published') : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <button className="approve" onClick={() => setForm({ id: null, def: structuredClone(EMPTY) })}>
          New workflow
        </button>
      </nav>
      <section className="profiles-detail">
        {error && (
          <p className="approval-error" role="alert">
            {error}
          </p>
        )}
        {app.workflowsProblem && <p className="panel-empty">{app.workflowsProblem}</p>}
        {!current ? (
          <p className="panel-empty">
            A workflow is a list of steps, each a message to the agent with its own profile. Steps can use the workflow&apos;s inputs and earlier
            steps&apos; answers, and a check after a step can stop the workflow or skip ahead. Run one from here, from ⌘K, with /run, or as a task.
          </p>
        ) : (
          <>
            <h3>
              {current.def.name} <span className="role-tag">v{current.version}</span>
            </h3>
            {current.scope === 'team' && (
              <TeamVersionBar kind="workflow" id={current.id} version={current.version} teamVersion={current.teamVersion} updateAvailable={current.updateAvailable} followLatest={current.followLatest} onState={onState} />
            )}
            {current.scope === 'mine' && (
              <div className="view-tabs detail-tabs" role="tablist">
                {(['details', 'versions', 'experiments'] as const).map((t) => (
                  <button key={t} role="tab" aria-selected={detailTab === t} className={detailTab === t ? 'active' : ''} onClick={() => setDetailTab(t)}>
                    {t === 'details' ? 'Steps' : t === 'versions' ? 'Versions' : 'Experiments'}
                  </button>
                ))}
              </div>
            )}
            {detailTab === 'versions' && current.scope === 'mine' && (
              <VersionsPanel kind="workflow" id={current.id} current={current.version} teamVersion={current.teamVersion} canPublish={isAdmin} onState={onState} publish={(v) => api.publishWorkflow(current.id, v)} />
            )}
            {detailTab === 'experiments' && current.scope === 'mine' && (
              <ExperimentsPanel kind="workflow" id={current.id} name={current.def.name} ownModel={null} latest={current.version} hasTests={current.def.tests.length > 0} hasScorers={Boolean(current.def.rubric.trim()) || current.def.tests.some((t) => t.expected.trim())} />
            )}
            {(detailTab === 'details' || current.scope === 'team') && (
            <>
            {current.def.description && <p>{current.def.description}</p>}
            {current.def.inputs.length > 0 && (
              <p className="muted">
                Asks for: {current.def.inputs.map((i) => `${i.label || i.name}${i.kind === 'file' ? ' (a file)' : ''}`).join(', ')}
              </p>
            )}
            <ol>
              {current.def.steps.map((s, i) => (
                <li key={i}>
                  <strong>{s.name}</strong>
                  {s.profileRef && <span className="role-tag">{app.profiles.find((p) => p.ref === s.profileRef || p.id === s.profileRef!.split(':')[1])?.def.name ?? 'profile not available'}</span>}
                  {s.gate && <div className="muted">{describeGate(s.gate)}.</div>}
                </li>
              ))}
            </ol>
            <div className="project-actions">
              <button className="approve" disabled={busy || !app.folder || app.workflowRunning !== null} onClick={() => onRun(current)}>
                Run…
              </button>
              {current.scope === 'mine' ? (
                <button disabled={busy} onClick={() => setForm({ id: current.id, def: structuredClone(current.def) })}>
                  Edit
                </button>
              ) : (
                <button disabled={busy} onClick={() => setForm({ id: null, def: { ...structuredClone(current.def), name: `${current.def.name} (copy)`.slice(0, 60) } })}>
                  Make my own copy
                </button>
              )}
              {isAdmin && current.scope === 'mine' && (
                <button className="link" disabled={busy} onClick={() => void act(() => api.publishWorkflow(current.id))}>
                  {current.published ? (current.publishedChanged ? 'Publish changes' : 'Published') : `Publish to ${team!.name}…`}
                </button>
              )}
              {isAdmin && current.published && (
                <button className="link" disabled={busy} onClick={() => void act(() => api.unpublishWorkflow(current.id))}>
                  Unpublish
                </button>
              )}
              {current.scope === 'mine' && (
                <button className="link danger" disabled={busy} onClick={() => void act(() => api.deleteWorkflow(current.id), () => setSelected(null))}>
                  Delete
                </button>
              )}
            </div>
            </>
            )}
          </>
        )}
      </section>
    </div>
  )
}

/** Asks for a workflow's inputs before it runs. */
export function WorkflowInputsForm({ w, onRun, onCancel, busy }: { w: WorkflowInfo; onRun: (inputs: Record<string, string>) => void; onCancel: () => void; busy: boolean }): React.JSX.Element {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(w.def.inputs.map((i) => [i.name, ''])))
  const [error, setError] = useState<string | null>(null)
  return (
    <form
      className="connector-form"
      onSubmit={(e) => {
        e.preventDefault()
        const missing = w.def.inputs.find((i) => i.required && !values[i.name]?.trim())
        if (missing) return setError(`Give “${missing.label || missing.name}”.`)
        onRun(values)
      }}
    >
      {w.def.inputs.length === 0 && <p className="panel-empty">It needs nothing to start.</p>}
      {w.def.inputs.map((i, n) => (
        <label key={i.name} className="team-field">
          <span>
            {i.label || i.name}
            {i.required ? '' : ' (optional)'}
          </span>
          {i.kind === 'file' ? (
            <span className="team-inline">
              <span className="mono task-folder">{values[i.name] || 'No file chosen'}</span>
              <button
                type="button"
                onClick={() =>
                  void api.chooseWorkflowFile().then(
                    (f) => f && setValues((v) => ({ ...v, [i.name]: f })),
                    (err) => setError(errorMessage(err))
                  )
                }
              >
                Choose…
              </button>
            </span>
          ) : (
            <textarea rows={2} value={values[i.name] ?? ''} autoFocus={n === 0} onChange={(e) => setValues((v) => ({ ...v, [i.name]: e.target.value }))} />
          )}
        </label>
      ))}
      {error && (
        <p className="approval-error" role="alert">
          {error}
        </p>
      )}
      <div className="team-inline">
        <button type="submit" className="approve" disabled={busy}>
          Run in a new chat
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
