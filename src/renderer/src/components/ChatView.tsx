import { useEffect, useRef, useState } from 'react'
import {
  Ban,
  Check,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDot,
  CircleExclamationPoint,
  Clock,
  Copy,
  FileDown,
  FolderOpen,
  GitFork,
  Hand,
  ListChecks,
  Minus,
  PenLine,
  ScanSearch,
  Square,
  TextSearch,
  Volume2,
  X
} from 'lucide-react'
import { toolIcon } from './toolIcons'
import { Icon } from './Icon'
import type { AgentTask } from '@shared/types'
import type { StepApproval, StepStatus, Turn, TurnItem } from '@shared/chatState'
import { ApprovalCard, type RespondApproval } from './ApprovalCard'
import { DiffView } from './DiffView'
import { modelName } from '@shared/profiles'
import { searchSources } from '@shared/web'
import { Markdown } from './Markdown'
import { isKeyRejected } from '@shared/accountErrors'

type Step = Extract<TurnItem, { type: 'step' }>

/** How each step ended (Round 4): a spinner while it runs, otherwise a small icon. */
const STATUS_ICON: Record<Exclude<StepStatus, 'running'>, Parameters<typeof Icon>[0]['icon']> = {
  awaiting: Clock,
  ok: Check,
  error: X,
  refused: Ban,
  rejected: Hand,
  cancelled: Minus
}

const STATUS_TEXT: Record<StepStatus, string> = {
  awaiting: 'Waiting for you',
  running: 'Running',
  ok: 'Done',
  error: 'Failed',
  refused: 'Refused',
  rejected: 'Rejected',
  cancelled: 'Cancelled'
}

const APPROVAL_NOTE: Partial<Record<StepApproval['state'], string>> = {
  approved: 'You approved this.',
  edited: 'You approved this with edits.'
}

function ModeTags({ turn }: { turn: Turn }): React.JSX.Element | null {
  if (!turn.modes?.plan && !turn.modes?.safe && !turn.profile && !turn.model) return null
  return (
    <div className="mode-tags">
      {turn.modes?.plan && <span className="mode-tag">Plan mode</span>}
      {turn.modes?.safe && <span className="mode-tag">Safe mode</span>}
      {turn.profile && <span className="mode-tag">Profile: {turn.profile}</span>}
      {turn.model && <span className="mode-tag model-tag" title={turn.model}>{modelName(turn.model)}</span>}
    </div>
  )
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`
  const s = ms / 1000
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
}

/** An Edit step's before and after text, if its input has them. */
function editTexts(input: unknown): { before: string; after: string } | null {
  const i = input && typeof input === 'object' ? (input as Record<string, unknown>) : null
  return i && typeof i.old_string === 'string' && typeof i.new_string === 'string' ? { before: i.old_string, after: i.new_string } : null
}

function StatusMark({ status }: { status: StepStatus }): React.JSX.Element {
  if (status === 'running') return <span className="spinner" role="img" aria-label={STATUS_TEXT.running} />
  return <Icon icon={STATUS_ICON[status]} size={13} className="step-mark" label={STATUS_TEXT[status]} />
}

/** A step's label, with a command in the code font ("Run" + the command). */
function StepLabel({ step }: { step: Pick<Step, 'name' | 'label'> }): React.JSX.Element {
  if (step.name === 'Bash' && step.label.startsWith('Run ')) {
    return (
      <span className="step-label">
        Run <code>{step.label.slice(4)}</code>
      </span>
    )
  }
  return <span className="step-label">{step.label}</span>
}

/** One step's row: what kind of step, what it did, how it ended; click for the details. */
function StepSummary({ step, extra }: { step: Step; extra?: string }): React.JSX.Element {
  return (
    <summary>
      <Icon icon={toolIcon(step.name)} size={15} className="step-tool" />
      <StepLabel step={step} />
      {(extra || step.status !== 'ok') && (
        <span className="step-status">
          {extra}
          {extra && step.status !== 'ok' ? ' \u00b7 ' : ''}
          {step.status !== 'ok' ? STATUS_TEXT[step.status] : ''}
        </span>
      )}
      <StatusMark status={step.status} />
      <Icon icon={ChevronRight} size={12} className="step-chevron" />
    </summary>
  )
}

function StepView({ step }: { step: Step }): React.JSX.Element {
  const note = step.approval ? APPROVAL_NOTE[step.approval.state] : undefined
  return (
    <details className={`step step-${step.status}`}>
      <StepSummary step={step} />
      <div className="step-body">
        {step.reason && <p className="step-reason">{step.reason}</p>}
        {note && <p className="step-note">{note}</p>}
        {step.name === 'WebSearch' && searchSources(step.result).length > 0 && (
          <>
            <div className="step-heading">Sources</div>
            <div className="web-sources">
              <Markdown text={searchSources(step.result).map((l) => `- [${l.title.replace(/[[\]]/g, '')}](${l.url.replace(/[()\s]/g, encodeURIComponent)})`).join('\n')} />
            </div>
          </>
        )}
        {step.plan !== undefined && (
          <>
            <div className="step-heading">Plan</div>
            <div className="plan-text">
              <Markdown text={step.plan} />
            </div>
          </>
        )}
        {step.name === 'Edit' && editTexts(step.editedInput ?? step.input) && (
          <>
            <div className="step-heading">Change</div>
            <DiffView before={editTexts(step.editedInput ?? step.input)!.before} after={editTexts(step.editedInput ?? step.input)!.after} />
          </>
        )}
        {step.editedInput !== undefined && (
          <>
            <div className="step-heading">Input (as you edited it)</div>
            <pre>{JSON.stringify(step.editedInput, null, 2)}</pre>
          </>
        )}
        {step.input !== undefined && (
          <>
            <div className="step-heading">{step.editedInput !== undefined ? 'Input (as the agent asked)' : 'Input'}</div>
            <pre>{JSON.stringify(step.input, null, 2)}</pre>
          </>
        )}
        {step.result !== undefined && (
          <>
            <div className="step-heading">Result</div>
            <pre>{step.result || '(empty)'}</pre>
          </>
        )}
      </div>
    </details>
  )
}


/** A step that handed work to a helper (Stage 27): what the helper did, nested and collapsed. */
function HelperStepView({ step, children }: { step: Step; children: Step[] }): React.JSX.Element {
  const h = step.helper
  return (
    <details className={`step step-${step.status} helper-step`}>
      <StepSummary step={step} extra={children.length ? `${children.length} step${children.length === 1 ? '' : 's'}` : undefined} />
      <div className="step-body">
        {h && (
          <p className="step-note">
            {modelName(h.model)} · {h.tokens.toLocaleString()} tokens · {h.toolUses} tool use{h.toolUses === 1 ? '' : 's'} · {formatDuration(h.durationMs)}
          </p>
        )}
        {step.reason && <p className="step-reason">{step.reason}</p>}
        {(step.notes ?? []).map((n, i) => (
          <div key={i} className="helper-note">
            <Markdown text={n} />
          </div>
        ))}
        <div className="helper-steps">
          {children.map((c) => (
            <StepView key={c.id} step={c} />
          ))}
        </div>
      </div>
    </details>
  )
}

/** The agent's to-do list for this message, as a checklist (Round 4). */
function TaskList({ tasks }: { tasks: AgentTask[] }): React.JSX.Element | null {
  if (tasks.length === 0) return null
  const done = tasks.filter((t) => t.status === 'completed').length
  return (
    <div className="tasks">
      <div className="tasks-title">
        <Icon icon={ListChecks} size={14} /> To-do <span className="tasks-count">{done} of {tasks.length} done</span>
      </div>
      <ul>
        {tasks.map((t) => (
          <li key={t.id} className={`task task-${t.status}`}>
            <Icon icon={t.status === 'completed' ? CircleCheck : t.status === 'in_progress' ? CircleDot : Circle} size={15} className="task-mark" />
            {t.subject}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Steps of one kind in a row fold into one line once there are a few (Round 4). Edits and writes never fold: you see every change. */
const FOLDED: Record<string, (n: number) => string> = {
  Read: (n) => `Read ${n} files`,
  Grep: (n) => `Searched the files ${n} times`,
  Glob: (n) => `Looked for files ${n} times`,
  WebFetch: (n) => `Read ${n} web pages`,
  WebSearch: (n) => `Searched the web ${n} times`,
  Bash: (n) => `Ran ${n} commands`
}
const FOLD_FROM = 3

type Entry = { kind: 'item'; item: TurnItem } | { kind: 'fold'; name: string; steps: Step[] }

function foldable(item: TurnItem): item is Step {
  return item.type === 'step' && !item.parent && item.status === 'ok' && !item.approval && item.name in FOLDED
}

export function foldSteps(items: TurnItem[]): Entry[] {
  const out: Entry[] = []
  for (const item of items) {
    const last = out[out.length - 1]
    if (foldable(item) && last?.kind === 'fold' && last.name === item.name) last.steps.push(item)
    else if (foldable(item)) out.push({ kind: 'fold', name: item.name, steps: [item] })
    else out.push({ kind: 'item', item })
  }
  return out.flatMap((e) => (e.kind === 'fold' && e.steps.length < FOLD_FROM ? e.steps.map((s) => ({ kind: 'item' as const, item: s })) : [e]))
}

function FoldedSteps({ name, steps }: { name: string; steps: Step[] }): React.JSX.Element {
  return (
    <details className="step step-ok step-fold">
      <summary>
        <Icon icon={toolIcon(name)} size={15} className="step-tool" />
        <span className="step-label">{FOLDED[name]!(steps.length)}</span>
        <StatusMark status="ok" />
        <Icon icon={ChevronRight} size={12} className="step-chevron" />
      </summary>
      <div className="step-fold-body">
        {steps.map((s) => (
          <StepView key={s.id} step={s} />
        ))}
      </div>
    </details>
  )
}

/** Copy the answer's text (Round 4). */
function CopyReply({ text }: { text: string }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="turn-action"
      aria-label={copied ? 'Copied' : 'Copy the answer'}
      title={copied ? 'Copied' : 'Copy the answer'}
      onClick={() =>
        void window.clippy.copyText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }
    >
      <Icon icon={copied ? Check : Copy} size={15} />
    </button>
  )
}

interface TurnViewProps {
  turn: Turn
  onRespond: RespondApproval
  readOnly?: boolean
  onExport?: (turnId: string) => void
  onUndo?: (turnId: string) => void
  /** Stage 39: start a new chat from this message (not given while the agent runs). */
  onFork?: (turnId: string) => void
  /** A later message also changed files (so undoing this one undoes those too). */
  laterChanges: boolean
  /** Read the answer aloud, or stop (Stage 26). */
  onSpeak?: (turnId: string) => void
  speaking?: boolean
  /** Stage 43: shown under the message (a shared chat's side threads and notes). */
  footer?: React.ReactNode
  /** Opens the API key window: offered when Anthropic rejected the key. */
  onChangeKey?: () => void
}

/** "Changed 3 files · Undo" under a message whose agent created or edited files. */
function ChangedFiles({ turn, onUndo, laterChanges }: Pick<TurnViewProps, 'turn' | 'onUndo' | 'laterChanges'>): React.JSX.Element | null {
  const files = turn.changedFiles ?? []
  if (!files.length) return null
  const label = `Changed ${files.length === 1 ? '1 file' : `${files.length} files`}`
  return (
    <>
      {' · '}
      <span title={files.join('\n')}>{label}</span>
      {turn.undone ? (
        ' (undone)'
      ) : turn.fromFork ? (
        <span title="Forked chats can’t undo changes made before the fork. Undo them in the original chat."> (before the fork)</span>
      ) : (
        onUndo && (
          <>
            {' · '}
            <button
              className="link inline-link no-print"
              onClick={() => onUndo(turn.id)}
              title={laterChanges ? 'Put files back as they were before this message (later messages\u2019 changes are undone too)' : 'Put the files back as they were before this message'}
            >
              {laterChanges ? 'Undo from here' : 'Undo'}
            </button>
          </>
        )
      )}
    </>
  )
}

function TurnView({ turn, onRespond, readOnly, onExport, onUndo, onFork, laterChanges, onSpeak, speaking, footer, onChangeKey }: TurnViewProps): React.JSX.Element {
  // What shows at the top level: answers, approvals (even a helper's, so you see them), and steps that aren't a helper's.
  const shown = turn.items.filter((i) => i.type === 'text' || (i.status === 'awaiting' && i.approval && !readOnly) || !i.parent)
  const steps = turn.items.filter((i): i is Step => i.type === 'step')
  const busy = steps.some((s) => s.status === 'running' || s.status === 'awaiting')
  const answer = turn.items.flatMap((i) => (i.type === 'text' ? [i.text] : [])).join('\n\n')
  const cost = turn.summary
    ? `${turn.summary.inputTokens.toLocaleString()} in / ${turn.summary.outputTokens.toLocaleString()} out tokens` +
      (turn.summary.models && Object.keys(turn.summary.models).length > 1
        ? ` (${Object.entries(turn.summary.models)
            .map(([m, c]) => `${modelName(m)} $${c.costUsd.toFixed(4)}`)
            .join(', ')})`
        : '')
    : undefined
  return (
    <div className="turn" data-turn={turn.id}>
      <ModeTags turn={turn} />
      {turn.attachments && turn.attachments.length > 0 && (
        <div className="turn-attachments">
          {turn.attachments.map((a, i) => (
            <img key={i} src={a.thumbnail} alt={a.name} title={a.name} />
          ))}
        </div>
      )}
      <div className="user-msg">{turn.prompt}</div>
      <div className="agent">
        {foldSteps(shown).map((entry) => {
          if (entry.kind === 'fold') return <FoldedSteps key={entry.steps[0]!.id} name={entry.name} steps={entry.steps} />
          const item = entry.item
          return item.type === 'text' ? (
            <div key={item.key} className="agent-text">
              <Markdown text={item.text} />
            </div>
          ) : item.status === 'awaiting' && item.approval && !readOnly ? (
            <ApprovalCard key={item.id} step={item} onRespond={onRespond} />
          ) : item.name === 'Agent' ? (
            <HelperStepView
              key={item.id}
              step={item}
              children={turn.items.filter((c): c is Step => c.type === 'step' && c.parent === item.id && !(c.status === 'awaiting' && c.approval && !readOnly))}
            />
          ) : (
            <StepView key={item.id} step={item} />
          )
        })}
        <TaskList tasks={turn.tasks} />
        {turn.status === 'running' && !busy && (
          <div className="working" role="status">
            <span className="spinner" aria-hidden />
            {readOnly ? 'Still working…' : 'Thinking…'}
          </div>
        )}
        {turn.errors.map((e, i) => (
          <div key={i} className="turn-error" role="alert">
            <Icon icon={CircleExclamationPoint} size={15} />
            <span>{e}</span>
            {isKeyRejected(e) && onChangeKey && !readOnly && (
              <button type="button" className="turn-error-fix" onClick={onChangeKey}>
                Change key
              </button>
            )}
          </div>
        ))}
        {turn.workflowNote && <div className={`workflow-note workflow-${turn.workflowNote.outcome}`}>{turn.workflowNote.text}</div>}
        {turn.status !== 'running' && (
          <div className="turn-footer">
            <span className="turn-summary" title={cost}>
              {turn.status === 'stopped' ? 'Stopped' : turn.status === 'error' ? 'Finished with an error' : 'Done'}
              {turn.summary && ` \u00b7 ${formatDuration(turn.summary.durationMs)} \u00b7 $${turn.summary.costUsd.toFixed(4)}`}
              <ChangedFiles turn={turn} onUndo={readOnly ? undefined : onUndo} laterChanges={laterChanges} />
            </span>
            <span className="turn-actions no-print">
              {answer && <CopyReply text={answer} />}
              {onSpeak && answer && (
                <button className="turn-action" onClick={() => onSpeak(turn.id)} aria-label={speaking ? 'Stop reading' : 'Read aloud'} title={speaking ? 'Stop reading' : 'Read aloud'}>
                  <Icon icon={speaking ? Square : Volume2} size={15} />
                </button>
              )}
              {onFork && !readOnly && (
                <button
                  className="turn-action"
                  onClick={() => onFork(turn.id)}
                  aria-label="Fork from here"
                  title="Fork from here: start a new chat with everything up to this message, to try another way. This chat stays as it is."
                >
                  <Icon icon={GitFork} size={15} />
                </button>
              )}
              {onExport && (
                <button className="turn-action" onClick={() => onExport(turn.id)} aria-label="Save as PDF" title="Save this answer as a PDF">
                  <Icon icon={FileDown} size={15} />
                </button>
              )}
            </span>
          </div>
        )}
        {footer}
      </div>
    </div>
  )
}

/** A new chat's starting points (Round 2): each puts its text in the message box, to read and send. */
const SUGGESTIONS = [
  { icon: TextSearch, label: 'Summarize this folder', text: 'Look through the files in this folder and give me a short summary of what is here.' },
  { icon: ScanSearch, label: 'Check my files for problems', text: 'Check the files in this folder for errors, duplicates or anything that looks wrong, and list what you find.' },
  { icon: PenLine, label: 'Write a README', text: 'Write a README.md that explains what this folder contains and how it is organised.' }
]

interface ChatViewProps {
  turns: Turn[]
  folder: string | null
  onRespond: RespondApproval
  /** A shared chat: shown as it is, with nothing to answer. */
  readOnly?: boolean
  /** Save one answer (a turn) as a PDF. */
  onExport?: (turnId: string) => void
  /** Undo a message's file changes (and later ones). Not given while the agent runs. */
  onUndo?: (turnId: string) => void
  /** Fork the chat from a message (Stage 39). Not given while the agent runs. */
  onFork?: (turnId: string) => void
  /** Read an answer aloud, or stop; `speakingTurn` is the one being read. */
  onSpeak?: (turnId: string) => void
  speakingTurn?: string | null
  /** A new chat's suggestions: puts the text in the message box (it isn't sent). */
  onSuggest?: (text: string) => void
  /** Stage 43: something under each message (a shared chat's side threads and notes). */
  turnFooter?: (turn: Turn) => React.ReactNode
  /** Opens the API key window, from a "key was rejected" message. */
  onChangeKey?: () => void
}

export function ChatView({ turns, folder, onRespond, readOnly, onExport, onUndo, onFork, onSpeak, speakingTurn, turnFooter, onSuggest, onChangeKey }: ChatViewProps): React.JSX.Element {
  const endRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const last = turns[turns.length - 1]
  const lastSize = last ? last.items.length + (last.items.at(-1)?.type === 'text' ? (last.items.at(-1) as { text: string }).text.length : 0) : 0

  // Follow new output only if the user is already near the bottom.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160
    if (nearBottom) endRef.current?.scrollIntoView({ block: 'end' })
  }, [turns.length, lastSize, last?.status, last?.tasks, last?.items])

  return (
    <main className="chat" ref={scrollRef}>
      {turns.length === 0 ? (
        <div className="empty">
          {folder ? (
            <>
              <Icon icon={FolderOpen} size={36} className="empty-icon" />
              <h2 className="empty-title">{folder.split('/').filter(Boolean).pop()}</h2>
              <p className="empty-sub" title={folder}>
                Clippy works only inside this folder, {folder.replace(/^\/Users\/[^/]+/, '~')}
              </p>
              {onSuggest && (
                <div className="suggestions">
                  {SUGGESTIONS.map((s) => (
                    <button key={s.label} className="suggestion" onClick={() => onSuggest(s.text)}>
                      <Icon icon={s.icon} />
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <Icon icon={FolderOpen} size={36} className="empty-icon" />
              <h2 className="empty-title">Choose a folder to begin</h2>
              <p className="empty-sub">Clippy works inside one folder you choose. Use the folder button at the top left.</p>
            </>
          )}
        </div>
      ) : (
        turns.map((t, i) => (
          <TurnView
            key={t.id}
            turn={t}
            onRespond={onRespond}
            readOnly={readOnly}
            onExport={onExport}
            onUndo={onUndo}
            onFork={onFork}
            onSpeak={onSpeak}
            speaking={speakingTurn === t.id}
            footer={turnFooter?.(t)}
            onChangeKey={onChangeKey}
            laterChanges={turns.slice(i + 1).some((later) => later.changedFiles?.length && !later.undone)}
          />
        ))
      )}
      <div ref={endRef} />
    </main>
  )
}
