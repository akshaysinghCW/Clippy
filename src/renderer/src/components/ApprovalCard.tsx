import { useEffect, useState } from 'react'
import { computerAction, isLookOnly } from '@shared/computerUse'
import { emailPreview, emailTool, isSendTool } from '@shared/mail'
import type { ApprovalDecision } from '@shared/types'
import type { TurnItem } from '@shared/chatState'
import { errorMessage } from '../errors'
import { DiffView } from './DiffView'
import { ClipboardList } from 'lucide-react'
import { Icon } from './Icon'
import { toolIcon } from './toolIcons'
import { Markdown } from './Markdown'

type Step = Extract<TurnItem, { type: 'step' }>

export type RespondApproval = (approvalId: string, decision: ApprovalDecision) => Promise<void>

interface Props {
  step: Step
  onRespond: RespondApproval
}

function asText(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

/** The parts of a file change worth reading before approving it. */
function Preview({ name, input }: { name: string; input: Record<string, unknown> }): React.JSX.Element {
  if (name === 'Write' && typeof input.content === 'string') {
    return (
      <>
        <div className="step-heading">New content of {asText(input.file_path)}</div>
        <pre>{input.content || '(empty file)'}</pre>
      </>
    )
  }
  if (name === 'Bash' && typeof input.command === 'string') {
    return (
      <>
        {typeof input.description === 'string' && input.description && (
          <p className="approval-desc">{input.description}</p>
        )}
        <div className="step-heading">Command (runs in the sandbox)</div>
        <pre>{input.command}</pre>
      </>
    )
  }
  if (name === 'Edit' && typeof input.old_string === 'string' && typeof input.new_string === 'string') {
    return (
      <>
        <div className="step-heading">
          Change in {asText(input.file_path)}
          {input.replace_all === true ? ' (every occurrence)' : ''}
        </div>
        <DiffView before={input.old_string} after={input.new_string} />
      </>
    )
  }
  return (
    <>
      <div className="step-heading">Input</div>
      <pre>{JSON.stringify(input, null, 2)}</pre>
    </>
  )
}

/** The plan card: approve the plan, or send feedback and let the agent keep planning. */
function PlanCard({ step, onRespond }: Props): React.JSX.Element {
  const [asking, setAsking] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const approvalId = step.approval?.id

  const respond = async (decision: ApprovalDecision): Promise<void> => {
    if (!approvalId || busy) return
    setBusy(true)
    setError(null)
    try {
      await onRespond(approvalId, decision)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <section className="approval approval-plan" aria-label="Plan waiting for approval">
      <div className="approval-head">
        <Icon icon={ClipboardList} size={18} className="approval-icon" />
        <div className="approval-titles">
          <div className="approval-title">Plan ready for review</div>
          <div className="approval-sub">Nothing in the folder has changed yet.</div>
        </div>
      </div>
      <div className="plan-text">{step.plan?.trim() ? <Markdown text={step.plan} /> : 'The agent didn\u2019t include a plan. Ask it to write one.'}</div>

      {asking && (
        <form
          className="approval-reason"
          onSubmit={(e) => {
            e.preventDefault()
            void respond({ behavior: 'reject', reason: feedback })
          }}
        >
          <input
            autoFocus
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="What should change? The agent revises the plan."
            aria-label="Feedback on the plan"
          />
        </form>
      )}

      {error && (
        <p className="approval-error" role="alert">
          {error}
        </p>
      )}

      <div className="approval-actions">
        {asking ? (
          <>
            <button className="reject" disabled={busy} onClick={() => void respond({ behavior: 'reject', reason: feedback })}>
              Send feedback
            </button>
            <button disabled={busy} onClick={() => setAsking(false)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <button className="approve" disabled={busy} onClick={() => void respond({ behavior: 'approve' })}>
              Approve plan
            </button>
            <button disabled={busy} onClick={() => setAsking(true)}>
              Keep planning…
            </button>
            <span className="approval-hint">Approving lets the agent start; file changes still follow your Approvals setting.</span>
          </>
        )}
      </div>
    </section>
  )
}

/** A sandboxed command wants to reach a host on the network. */
function NetworkCard({ step, onRespond }: Props): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = (step.input && typeof step.input === 'object' ? step.input : {}) as Record<string, unknown>
  const host = typeof input.host === 'string' ? input.host : 'an unknown host'
  const approvalId = step.approval?.id

  const respond = async (decision: ApprovalDecision): Promise<void> => {
    if (!approvalId || busy) return
    setBusy(true)
    setError(null)
    try {
      await onRespond(approvalId, decision)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <section className="approval" aria-label={`Network access needed: ${host}`}>
      <div className="approval-head">
        <span className="approval-badge">Network access</span>
        <span className="step-label">{host}</span>
      </div>
      <p className="approval-desc">
        A shell command wants to connect to <code>{host}</code>. If you allow it, this host stays allowed until this
        message finishes.
      </p>
      {error && (
        <p className="approval-error" role="alert">
          {error}
        </p>
      )}
      <div className="approval-actions">
        <button className="approve" disabled={busy} onClick={() => void respond({ behavior: 'approve' })}>
          Allow {host}
        </button>
        <button className="reject" disabled={busy} onClick={() => void respond({ behavior: 'reject', reason: '' })}>
          Block
        </button>
      </div>
    </section>
  )
}

export function ApprovalCard({ step, onRespond }: Props): React.JSX.Element {
  if (step.name === 'ExitPlanMode') return <PlanCard step={step} onRespond={onRespond} />
  if (step.name === 'SandboxNetworkAccess') return <NetworkCard step={step} onRespond={onRespond} />
  return <ToolApprovalCard step={step} onRespond={onRespond} />
}

/** The screenshot the agent last saw, with where it will click marked (computer use, Stage 25). */
function ComputerPreview({ input, action }: { input: Record<string, unknown>; action: string }): React.JSX.Element | null {
  const [shot, setShot] = useState<{ dataUrl: string; width: number; height: number } | null>(null)
  useEffect(() => {
    let live = true
    void window.clippy.computerShot().then((s) => live && setShot(s), () => {})
    return () => {
      live = false
    }
  }, [input])
  if (!shot) return action === 'screenshot' ? <p className="panel-empty">The agent will see your main display (Clippy&apos;s windows are hidden from it).</p> : null
  const marks: { x: number; y: number }[] = []
  if (typeof input.x === 'number' && typeof input.y === 'number') marks.push({ x: input.x, y: input.y })
  if (typeof input.to_x === 'number' && typeof input.to_y === 'number') marks.push({ x: input.to_x, y: input.to_y })
  return (
    <figure className="computer-preview">
      <div className="computer-shot">
        <img src={shot.dataUrl} alt="What the agent saw last" />
        {marks.map((m, i) => (
          <span key={i} className="computer-mark" style={{ left: `${(m.x / shot.width) * 100}%`, top: `${(m.y / shot.height) * 100}%` }} aria-hidden>
            {i === 0 ? '' : '→'}
          </span>
        ))}
      </div>
      <figcaption className="panel-empty">
        {marks.length ? 'The red ring is where it will act, on the last screenshot it took.' : 'The last screenshot it took.'}
        {typeof input.text === 'string' ? ` It will type the text shown above into the app it last clicked into.` : ''}
      </figcaption>
    </figure>
  )
}

function ToolApprovalCard({ step, onRespond }: Props): React.JSX.Element {
  const input = (step.input && typeof step.input === 'object' ? step.input : {}) as Record<string, unknown>
  const [mode, setMode] = useState<'ask' | 'edit' | 'reject'>('ask')
  const [alwaysAllow, setAlwaysAllow] = useState(false)
  const [draft, setDraft] = useState(() => JSON.stringify(input, null, 2))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const approvalId = step.approval?.id

  const respond = async (decision: ApprovalDecision): Promise<void> => {
    if (!approvalId || busy) return
    setBusy(true)
    setError(null)
    try {
      await onRespond(approvalId, decision)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  const saveEdit = (): void => {
    let parsed: unknown
    try {
      parsed = JSON.parse(draft)
    } catch {
      setError('That isn’t valid JSON.')
      return
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setError('The input must be a JSON object.')
      return
    }
    void respond({ behavior: 'edit', input: parsed as Record<string, unknown> })
  }

  return (
    <section className="approval" aria-label={`Approval needed: ${step.label}`}>
      <div className="approval-head">
        <Icon icon={toolIcon(step.name)} size={18} className="approval-icon" />
        <div className="approval-titles">
          <div className="approval-title">{step.label}</div>
          <div className="approval-sub">Clippy needs your OK to do this{step.agent ? ` (asked by the ${step.agent} helper)` : ''}.</div>
        </div>
      </div>

      {mode === 'edit' ? (
        <>
          <div className="step-heading">Edit the input (JSON), then approve</div>
          <textarea
            className="approval-json"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            spellCheck={false}
            rows={Math.min(20, Math.max(6, draft.split('\n').length + 1))}
            aria-label="Tool input as JSON"
          />
        </>
      ) : emailTool(step.name) && emailPreview(emailTool(step.name)!, input) !== null ? (
        <>
          {isSendTool(emailTool(step.name)!) && <p className="approval-desc">This goes to other people as soon as you approve it.</p>}
          <pre className="email-preview">{emailPreview(emailTool(step.name)!, input)}</pre>
        </>
      ) : computerAction(step.name) ? (
        <>
          {typeof input.text === 'string' && <pre className="computer-text">{input.text}</pre>}
          <ComputerPreview input={input} action={computerAction(step.name)!} />
        </>
      ) : (
        <Preview name={step.name} input={input} />
      )}

      {mode === 'reject' && (
        <form
          className="approval-reason"
          onSubmit={(e) => {
            e.preventDefault()
            void respond({ behavior: 'reject', reason })
          }}
        >
          <input
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why? The agent sees this (optional)"
            aria-label="Reason for rejecting"
          />
        </form>
      )}

      {error && (
        <p className="approval-error" role="alert">
          {error}
        </p>
      )}

      <div className="approval-actions">
        {mode === 'ask' && (
          <>
            <button className="approve" disabled={busy} onClick={() => void respond({ behavior: 'approve', alwaysAllow })}>
              Approve
            </button>
            <button disabled={busy} onClick={() => { setMode('edit'); setError(null) }}>
              Edit…
            </button>
            <button className="reject" disabled={busy} onClick={() => { setMode('reject'); setError(null) }}>
              Reject…
            </button>
            {(!computerAction(step.name) || isLookOnly(computerAction(step.name)!)) && !(emailTool(step.name) && isSendTool(emailTool(step.name)!)) && (
              <label className="approval-always">
                <input type="checkbox" checked={alwaysAllow} onChange={(e) => setAlwaysAllow(e.target.checked)} />
                {computerAction(step.name) ? 'Always allow screenshots for this chat' : `Always allow ${step.name} for this chat`}
              </label>
            )}
          </>
        )}
        {mode === 'edit' && (
          <>
            <button className="approve" disabled={busy} onClick={saveEdit}>
              Approve with edits
            </button>
            <button disabled={busy} onClick={() => { setMode('ask'); setError(null) }}>
              Cancel
            </button>
          </>
        )}
        {mode === 'reject' && (
          <>
            <button className="reject" disabled={busy} onClick={() => void respond({ behavior: 'reject', reason })}>
              Reject
            </button>
            <button disabled={busy} onClick={() => { setMode('ask'); setError(null) }}>
              Cancel
            </button>
          </>
        )}
      </div>
    </section>
  )
}
