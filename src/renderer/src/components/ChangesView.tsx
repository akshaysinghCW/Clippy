import { useEffect, useState } from 'react'
import type { ChatFileChange, GitFileDiff, GitFileStatus, GitState, UserEditInfo } from '@shared/types'
import { errorMessage } from '../errors'
import { DiffView } from './DiffView'

const api = window.clippy

const CHANGE_LABEL: Record<ChatFileChange['status'], string> = {
  created: 'new',
  edited: 'edited',
  deleted: 'deleted',
  unchanged: 'as before'
}

const GIT_LABEL: Record<GitFileStatus['status'], string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U',
  conflicted: '!'
}

const GIT_TITLE: Record<GitFileStatus['status'], string> = {
  modified: 'Modified',
  added: 'Added',
  deleted: 'Deleted',
  renamed: 'Renamed',
  untracked: 'Not tracked by Git yet',
  conflicted: 'Conflict'
}

/** Scroll the chat to a message. */
function showTurn(turnId: string): void {
  document.querySelector(`[data-turn="${CSS.escape(turnId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function ChatChange({ change, turnOrder }: { change: ChatFileChange; turnOrder: string[] }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <li className="change-item">
      <button className="change-row" aria-expanded={open} onClick={() => setOpen(!open)} title={change.path}>
        <span className="tree-icon" aria-hidden>
          {open ? '▾' : '▸'}
        </span>
        <span className="change-path mono">{change.path}</span>
        <span className={`change-tag change-${change.status}`}>{CHANGE_LABEL[change.status]}</span>
      </button>
      {open && (
        <div className="change-body">
          <div className="change-turns">
            Changed in{' '}
            {change.turnIds.map((id, i) => (
              <span key={id}>
                {i > 0 && ', '}
                <button className="link inline-link" onClick={() => showTurn(id)}>
                  {turnOrder.includes(id) ? `message ${turnOrder.indexOf(id) + 1}` : 'a message'}
                </button>
              </span>
            ))}
          </div>
          {change.noDiff ? (
            <p className="panel-empty">Too large, or not text, to show the changes.</p>
          ) : change.status === 'unchanged' ? (
            <p className="panel-empty">It&apos;s back as it was before this chat changed it.</p>
          ) : change.status === 'deleted' ? (
            <p className="panel-empty">It has been deleted since (not by the agent&apos;s file tools).</p>
          ) : (
            <DiffView before={change.before ?? ''} after={change.after ?? ''} />
          )}
        </div>
      )}
    </li>
  )
}

function GitChange({ file, refreshKey }: { file: GitFileStatus; refreshKey: number }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [diff, setDiff] = useState<GitFileDiff | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let live = true
    api.gitDiff(file.path, file.from).then(
      (d) => live && (setDiff(d), setError(null)),
      (err) => live && setError(errorMessage(err))
    )
    return () => {
      live = false
    }
  }, [open, file.path, file.from, refreshKey])

  return (
    <li className="change-item">
      <button className="change-row" aria-expanded={open} onClick={() => setOpen(!open)} title={`${GIT_TITLE[file.status]}: ${file.path}`}>
        <span className="tree-icon" aria-hidden>
          {open ? '▾' : '▸'}
        </span>
        <span className="change-path mono">
          {file.from ? `${file.from} → ${file.path}` : file.path}
        </span>
        <span className={`git-tag git-${file.status}`} aria-label={GIT_TITLE[file.status]}>
          {GIT_LABEL[file.status]}
        </span>
      </button>
      {open && (
        <div className="change-body">
          {error ? (
            <p className="approval-error">{error}</p>
          ) : !diff ? (
            <p className="panel-empty">Loading…</p>
          ) : diff.noDiff ? (
            <p className="panel-empty">Too large, or not text, to show the changes.</p>
          ) : (
            <DiffView before={diff.before ?? ''} after={diff.after ?? ''} />
          )}
        </div>
      )}
    </li>
  )
}

interface Props {
  chatId: string | null
  git: GitState | null
  /** Changes when the chat's files or the folder may have changed. */
  refreshKey: number
  /** The chat's message ids, in order (to name and find them). */
  turnOrder: string[]
  /** Git on this Mac (Stage 31): without it, offer to install it. */
  gitTools?: { installed: boolean; installing: boolean }
}

/** The Changes tab: what the agent changed in this chat, and Git's view of the folder. */
/** Git isn't on this Mac (Stage 31): offer Apple's installer. */
function InstallGit({ installing, inRepo }: { installing: boolean; inRepo: boolean }): React.JSX.Element {
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="panel-empty">
      <p style={{ margin: 0 }}>
        {inRepo ? 'This folder is a Git repository, but Git isn\u2019t installed on this Mac.' : 'Git isn\u2019t installed on this Mac, so Git status can\u2019t show here.'}
      </p>
      {installing ? (
        <p style={{ margin: '4px 0 0' }}>Apple&apos;s installer is running. This updates when Git is ready.</p>
      ) : (
        <button onClick={() => void window.clippy.installGit().catch((err) => setError(errorMessage(err)))}>Install Git…</button>
      )}
      {error && <p className="approval-error">{error}</p>}
    </div>
  )
}

/** Your own saves in the editor (Stage 28), each with a diff and Undo. */
function UserEdits({ refreshKey }: { refreshKey: number }): React.JSX.Element | null {
  const [edits, setEdits] = useState<UserEditInfo[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = (): void => void api.userEdits().then(setEdits, (err) => setError(errorMessage(err)))
  useEffect(load, [refreshKey])
  if (!edits.length) return null
  return (
    <section aria-labelledby="changes-mine">
      <h3 id="changes-mine" className="changes-heading">
        Your edits
      </h3>
      {error && <p className="approval-error panel-error">{error}</p>}
      <ul className="change-list">
        {edits.map((e) => (
          <li key={e.id} className="change-item">
            <button className="change-row" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
              <span className="tree-icon" aria-hidden>
                {open === e.id ? '▾' : '▸'}
              </span>
              <span className="change-path mono">{e.path}</span>
              <span className="change-tag">{e.undone ? 'undone' : new Date(e.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
            </button>
            {open === e.id && (
              <div className="change-body">
                <DiffView before={e.before} after={e.after} />
                {!e.undone && (
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true)
                      setError(null)
                      api.undoUserEdit(e.id).then(load, (err) => setError(errorMessage(err))).finally(() => setBusy(false))
                    }}
                  >
                    Undo this edit
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ChangesView({ chatId, git, refreshKey, turnOrder, gitTools }: Props): React.JSX.Element {
  const [changes, setChanges] = useState<ChatFileChange[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    if (!chatId) {
      setChanges([])
      return
    }
    api.chatChanges().then(
      (c) => live && (setChanges(c), setError(null)),
      (err) => live && setError(errorMessage(err))
    )
    return () => {
      live = false
    }
  }, [chatId, refreshKey])

  return (
    <div className="changes-view">
      <section aria-labelledby="changes-chat">
        <h3 id="changes-chat" className="changes-heading">
          In this chat
        </h3>
        {error && <p className="approval-error panel-error">{error}</p>}
        {changes === null ? (
          <p className="panel-empty">Loading…</p>
        ) : changes.length === 0 ? (
          <p className="panel-empty">The agent hasn&apos;t created or edited any files in this chat.</p>
        ) : (
          <>
            <ul className="change-list">
              {changes.map((c) => (
                <ChatChange key={c.path} change={c} turnOrder={turnOrder} />
              ))}
            </ul>
            <p className="panel-empty">
              Compared with before this chat changed each file. To undo, use Undo under a message. Changes made by shell
              commands are only in the Git view.
            </p>
          </>
        )}
      </section>

      <UserEdits refreshKey={refreshKey} />

      {gitTools && !gitTools.installed && (!git || git.kind === 'none') && (
        <section aria-label="Git">
          <h3 className="changes-heading">Git</h3>
          <InstallGit installing={gitTools.installing} inRepo={false} />
        </section>
      )}

      {git && git.kind !== 'none' && (
        <section aria-labelledby="changes-git">
          <h3 id="changes-git" className="changes-heading">
            Git
            {git.kind === 'repo' && (
              <span className="git-branch mono">
                {git.info.detached ? `detached at ${git.info.branch}` : git.info.branch}
              </span>
            )}
          </h3>
          {git.kind === 'no-git' ? (
            <InstallGit installing={gitTools?.installing ?? false} inRepo />
          ) : git.kind === 'error' ? (
            <p className="panel-empty">Git couldn&apos;t read this folder: {git.message}</p>
          ) : git.info.files.length === 0 ? (
            <p className="panel-empty">No changes since the last commit.</p>
          ) : (
            <>
              <ul className="change-list">
                {git.info.files.map((f) => (
                  <GitChange key={f.path} file={f} refreshKey={refreshKey} />
                ))}
              </ul>
              <p className="panel-empty">
                {git.info.noCommits ? 'No commits yet: every file is new. ' : 'Compared with the last commit. '}
                {git.info.truncated ? `Showing the first ${git.info.files.length} files.` : ''}
              </p>
            </>
          )}
        </section>
      )}
    </div>
  )
}
