import { Command } from 'cmdk'
import { useEffect, useRef, useState } from 'react'
import type { AppState, SearchResults } from '@shared/types'
import { errorMessage } from '../errors'

const api = window.clippy

/** Where the palette can take you; App does the work. */
export interface PaletteActions {
  openChat: (chatId: string) => void
  openShared: (sharedId: string) => void
  newChat: () => void
  newChatIn: (folder: string) => void
  chooseFolder: () => void
  openProject: (projectId: string) => void
  runTask: (taskId: string) => void
  /** Run a workflow (Stage 35): ask for its inputs, then run it in a new chat. */
  runWorkflow: (ref: string) => void
  show: (what: 'settings' | 'memory' | 'skills' | 'tasks' | 'connectors' | 'usage' | 'team' | 'capture' | 'profiles' | 'today' | 'workflows' | 'data') => void
}

interface Props {
  app: AppState
  /** The agent is running: actions that would leave this chat are left out. */
  locked: boolean
  actions: PaletteActions
  onClose: () => void
}

/** The last part of a folder path. */
function folderName(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path
}

/** A snippet with its matches (between \u0002 and \u0003) marked. */
export function Snippet({ text }: { text: string }): React.JSX.Element {
  const parts = text.split(/(\u0002[^\u0003]*\u0003)/)
  return (
    <span className="palette-snippet">
      {parts.map((p, i) => (p.startsWith('\u0002') ? <mark key={i}>{p.slice(1, -1)}</mark> : <span key={i}>{p.replace(/[\u0002\u0003]/g, '')}</span>))}
    </span>
  )
}

/** True if every word of `query` starts a word in `text` (or appears in it). */
export function matches(text: string, query: string): boolean {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const hay = text.toLowerCase()
  return words.every((w) => hay.includes(w))
}

const SEARCH_DELAY_MS = 150

/** ⌘K: search every chat, jump anywhere, run a task, start a chat in another folder. */
export function Palette({ app, locked, actions, onClose }: Props): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResults | null>(null)
  const [folders, setFolders] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
    void api.chatFolders().then(setFolders, () => setFolders([]))
  }, [])

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) {
      setResults(null)
      return
    }
    let live = true
    const timer = setTimeout(() => {
      api.searchChats(q).then(
        (r) => live && (setResults(r), setError(null)),
        (err) => live && setError(errorMessage(err))
      )
    }, SEARCH_DELAY_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query])

  /** Do something, then close. */
  const go = (fn: () => void) => (): void => {
    dialogRef.current?.close()
    fn()
  }

  const q = query.trim()
  const show = (label: string): boolean => !q || matches(label, q)

  // Shared chats: text matches from the team's database, plus title matches from the list.
  const sharedHits = new Map<string, { title: string; snippet: string }>()
  for (const s of results?.shared ?? []) sharedHits.set(s.sharedId, { title: s.title, snippet: s.snippet })
  if (q.length >= 2) for (const s of app.shared) if (!sharedHits.has(s.id) && matches(`${s.title} ${s.sharedBy}`, q)) sharedHits.set(s.id, { title: s.title, snippet: '' })

  const otherFolders = folders.filter((f) => f !== app.folder)
  const places: { id: string; label: string; what: Parameters<PaletteActions['show']>[0] }[] = [
    { id: 'today', label: 'Today page', what: 'today' },
    { id: 'data', label: 'Data Studio', what: 'data' },
    { id: 'settings', label: 'Settings', what: 'settings' },
    { id: 'memory', label: 'Memory', what: 'memory' },
    { id: 'skills', label: 'Skills', what: 'skills' },
    { id: 'profiles', label: 'Agent Studio: profiles and helpers', what: 'profiles' },
    { id: 'workflows', label: 'Agent Studio: workflows', what: 'workflows' },
    { id: 'tasks', label: 'Tasks and watchers', what: 'tasks' },
    { id: 'connectors', label: 'Connectors', what: 'connectors' },
    { id: 'usage', label: 'Usage and budget', what: 'usage' },
    { id: 'capture', label: 'Screen capture settings', what: 'capture' },
    ...(app.account.configured ? [{ id: 'team', label: app.account.signedIn ? 'Team and partners' : 'Sign in', what: 'team' as const }] : [])
  ]

  return (
    <dialog ref={dialogRef} className="palette-dialog" onClose={onClose} aria-label="Command palette">
      <Command shouldFilter={false} label="Command palette" loop>
        <Command.Input value={query} onValueChange={setQuery} placeholder="Search chats, or jump to…" autoFocus />
        <Command.List className="palette-list">
          {error && <div className="palette-note">{error}</div>}
          <Command.Empty>{q.length >= 2 && !results ? 'Searching…' : 'Nothing found.'}</Command.Empty>

          {app.pinnedChats.some((c) => show(c.title)) && !(results && results.chats.length) && (
            <Command.Group heading="Pinned">
              {app.pinnedChats
                .filter((c) => show(c.title))
                .map((c) => (
                  <Command.Item key={c.id} value={`pinned:${c.id}`} disabled={locked && c.id !== app.chatId} onSelect={go(() => actions.openChat(c.id))}>
                    <div className="palette-item">
                      <span className="palette-title">{c.title}</span>
                      <span className="palette-meta">{c.folder === app.folder ? 'this folder' : folderName(c.folder)}</span>
                    </div>
                  </Command.Item>
                ))}
            </Command.Group>
          )}

          {results && results.chats.length > 0 && (
            <Command.Group heading="Chats">
              {results.chats.map((c) => (
                <Command.Item key={c.chatId} value={`chat:${c.chatId}`} disabled={locked && c.chatId !== app.chatId} onSelect={go(() => actions.openChat(c.chatId))}>
                  <div className="palette-item">
                    <span className="palette-title">{c.title}</span>
                    <span className="palette-meta">{c.folder === app.folder ? 'this folder' : folderName(c.folder)}</span>
                  </div>
                  {c.snippet && <Snippet text={c.snippet} />}
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {sharedHits.size > 0 && (
            <Command.Group heading="Shared with your team">
              {[...sharedHits].map(([id, s]) => (
                <Command.Item key={id} value={`shared:${id}`} onSelect={go(() => actions.openShared(id))}>
                  <div className="palette-item">
                    <span className="palette-title">{s.title}</span>
                    <span className="palette-meta">shared</span>
                  </div>
                  {s.snippet && <Snippet text={s.snippet} />}
                </Command.Item>
              ))}
              {results?.sharedProblem && <div className="palette-note">{results.sharedProblem}</div>}
            </Command.Group>
          )}

          {!locked && (
            <Command.Group heading="Chats in folders">
              {app.folder && show('New chat') && (
                <Command.Item value="new-chat" onSelect={go(actions.newChat)}>
                  New chat <span className="palette-meta">{folderName(app.folder)}</span>
                </Command.Item>
              )}
              {otherFolders
                .filter((f) => show(`New chat in ${f}`))
                .slice(0, q ? 20 : 5)
                .map((f) => (
                  <Command.Item key={f} value={`folder:${f}`} onSelect={go(() => actions.newChatIn(f))}>
                    New chat in {folderName(f)} <span className="palette-meta mono">{f}</span>
                  </Command.Item>
                ))}
              {show('New chat in another folder choose') && (
                <Command.Item value="choose-folder" onSelect={go(actions.chooseFolder)}>
                  New chat in another folder…
                </Command.Item>
              )}
            </Command.Group>
          )}

          {!locked && app.projects.some((p) => show(`Project ${p.name}`)) && (
            <Command.Group heading="Projects">
              {app.projects
                .filter((p) => show(`Project ${p.name}`))
                .map((p) => (
                  <Command.Item key={p.id} value={`project:${p.id}`} onSelect={go(() => actions.openProject(p.id))}>
                    {p.name} <span className="palette-meta">{p.localFolder ? folderName(p.localFolder) : 'no folder on this Mac'}</span>
                  </Command.Item>
                ))}
            </Command.Group>
          )}

          {app.tasks.some((t) => show(`Run task ${t.name}`)) && (
            <Command.Group heading="Tasks">
              {app.tasks
                .filter((t) => show(`Run task ${t.name}`))
                .map((t) => (
                  <Command.Item key={t.id} value={`task:${t.id}`} disabled={app.backgroundChatIds.length > 0} onSelect={go(() => actions.runTask(t.id))}>
                    Run {t.name} now <span className="palette-meta">{t.paused ? 'paused' : (t.triggerText ?? t.cadenceText)}</span>
                  </Command.Item>
                ))}
            </Command.Group>
          )}

          {(app.workflows ?? []).some((w) => show(`Run workflow ${w.def.name}`)) && (
            <Command.Group heading="Workflows">
              {app.workflows
                .filter((w) => show(`Run workflow ${w.def.name}`))
                .map((w) => (
                  <Command.Item key={w.ref} value={`workflow:${w.ref}`} disabled={locked || !app.folder} onSelect={go(() => actions.runWorkflow(w.ref))}>
                    Run {w.def.name}{' '}
                    <span className="palette-meta">
                      workflow · {w.def.steps.length} step{w.def.steps.length === 1 ? '' : 's'}
                      {w.scope === 'team' ? ' · team' : ''}
                    </span>
                  </Command.Item>
                ))}
            </Command.Group>
          )}

          {app.connectors.some((c) => show(`Connector ${c.def.name}`)) && q && (
            <Command.Group heading="Connectors">
              {app.connectors
                .filter((c) => show(`Connector ${c.def.name}`))
                .map((c) => (
                  <Command.Item key={c.def.id} value={`connector:${c.def.id}`} onSelect={go(() => actions.show('connectors'))}>
                    {c.def.name} <span className="palette-meta">{c.enabled ? 'on' : 'off'}</span>
                  </Command.Item>
                ))}
            </Command.Group>
          )}

          {places.some((p) => show(p.label)) && (
            <Command.Group heading="Go to">
              {places
                .filter((p) => show(p.label))
                .map((p) => (
                  <Command.Item key={p.id} value={`place:${p.id}`} onSelect={go(() => actions.show(p.what))}>
                    {p.label}
                  </Command.Item>
                ))}
            </Command.Group>
          )}
        </Command.List>
        <div className="palette-foot">↑↓ to move · Enter to open · Esc to close</div>
      </Command>
    </dialog>
  )
}
