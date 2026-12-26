import { Pin, Share, SquarePen, Users, X } from 'lucide-react'
import { Icon } from './Icon'
import { cleanTitle } from '@shared/chatTitle'
import { useState } from 'react'
import type { ChatSummary, PinnedChat, SharedChatSummary } from '@shared/types'

interface Props {
  chats: ChatSummary[]
  activeId: string | null
  running: boolean
  onOpen: (chatId: string) => void
  onDelete: (chatId: string) => void
  onNew: () => void
  /** The team's shared chats (empty when signed out or not in a team). */
  shared: SharedChatSummary[]
  teamName: string | null
  /** The project linked to this folder, if any. */
  projectName: string | null
  /** The shared chat being viewed, if any. */
  viewingShared: string | null
  /** Signed in and in a team, so chats can be shared. */
  canShare: boolean
  onShare: (chatId: string) => void
  onUnshare: (chatId: string) => void
  onOpenShared: (sharedId: string, turnId?: string) => void
  /** Stage 43: unread mentions and replies (null: not set up, or not in a team). */
  mentions?: { unread: number } | null
  /** The mentions list, shown under the heading (`close` hides it). */
  renderInbox?: (close: () => void) => React.ReactNode
  /** Pinned chats in every folder (Stage 29), the working folder, and pinning. */
  pinned: PinnedChat[]
  /** Offline (Stage 31): when the team's shared chats were last loaded. */
  teamAsOf?: number | null
  folder: string
  onPin: (chatId: string, pinned: boolean) => void
}

function folderName(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path
}

function when(ms: number): string {
  const d = new Date(ms)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const days = Math.floor((now.getTime() - ms) / 86_400_000)
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'short' })
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export function ChatList(props: Props): React.JSX.Element {
  const { chats: all, activeId, running, onOpen, onDelete, onNew, shared, teamName, projectName, viewingShared, canShare } = props
  const [inbox, setInbox] = useState(false)
  // A pinned chat is listed once, under Pinned.
  const chats = all.filter((c) => !c.pinned)
  return (
    <nav className="chat-list" aria-label="Saved chats">
      <div className="panel-head sidebar-top">
        <span className="panel-title" title={projectName ? `This folder is the project “${projectName}”` : undefined}>
          {projectName ?? 'Chats'}
        </span>
        <button className="toolbar-button" onClick={onNew} disabled={running} title="New chat (⌘N)" aria-label="New chat">
          <Icon icon={SquarePen} size={17} />
        </button>
      </div>
      {props.pinned.length > 0 && (
        <>
          <div className="step-heading pinned-head">Pinned</div>
          <ul>
            {props.pinned.map((c) => (
              <li key={c.id} className={c.id === activeId && !viewingShared ? 'active' : undefined}>
                <button
                  className="chat-item"
                  onClick={() => onOpen(c.id)}
                  disabled={running || (c.id === activeId && !viewingShared)}
                  title={running ? 'Stop the agent to switch chats.' : `${c.title} (${c.folder})`}
                >
                  <span className="chat-title">{cleanTitle(c.title)}</span>
                  <span className="chat-when">
                    {c.folder === props.folder ? when(c.updatedAt) : `${folderName(c.folder)} \u00b7 ${when(c.updatedAt)}`}
                  </span>
                </button>
                <button className="chat-pin on" onClick={() => props.onPin(c.id, false)} aria-label={`Unpin: ${c.title}`} title="Unpin">
                  <Icon icon={Pin} size={14} />
                </button>
              </li>
            ))}
          </ul>
          <div className="step-heading pinned-head">In this folder</div>
        </>
      )}
      {chats.length === 0 ? (
        <p className="panel-empty">{all.length ? 'Every chat in this folder is pinned.' : 'Chats in this folder are saved here.'}</p>
      ) : (
        <ul>
          {chats.map((c) => (
            <li key={c.id} className={c.id === activeId && !viewingShared ? 'active' : undefined}>
              <button
                className="chat-item"
                onClick={() => onOpen(c.id)}
                disabled={running || (c.id === activeId && !viewingShared)}
                title={running ? 'Stop the agent to switch chats.' : c.title}
                aria-current={c.id === activeId ? 'true' : undefined}
              >
                <span className="chat-title">{cleanTitle(c.title)}</span>
                <span className="chat-when">
                  {when(c.updatedAt)}
                  {c.shared && <span className="shared-tag"> · shared</span>}
                </span>
              </button>
              <button className="chat-pin" onClick={() => props.onPin(c.id, true)} aria-label={`Pin: ${c.title}`} title="Pin to the top, in every folder">
                <Icon icon={Pin} size={14} />
              </button>
              {canShare && (
                <button
                  className={`chat-share${c.shared ? ' on' : ''}`}
                  onClick={() => (c.shared ? props.onUnshare(c.id) : props.onShare(c.id))}
                  aria-label={c.shared ? `Stop sharing: ${c.title}` : `Share with ${teamName ?? 'your team'}: ${c.title}`}
                  title={c.shared ? 'Stop sharing' : `Share with ${teamName ?? 'your team'}`}
                >
                  <Icon icon={c.shared ? Users : Share} size={14} />
                </button>
              )}
              <button
                className="chat-delete"
                onClick={() => onDelete(c.id)}
                disabled={running && c.id === activeId}
                aria-label={`Delete chat: ${c.title}`}
                title="Delete chat"
              >
                <Icon icon={X} size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {teamName && (
        <>
          <div className="panel-head shared-head">
            <span className="panel-title">Shared in {teamName}</span>
            {props.teamAsOf && (
              <span className="panel-hint" title="You're offline: this is the list as it was last loaded">
                offline, as of {new Date(props.teamAsOf).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
              </span>
            )}
            {props.mentions && (
              <button className={`link mentions-button${props.mentions.unread ? ' has-unread' : ''}`} onClick={() => setInbox(!inbox)} aria-expanded={inbox} title="Mentions and replies in side threads">
                @ {props.mentions.unread ? props.mentions.unread : ''}
              </button>
            )}
          </div>
          {inbox && props.renderInbox?.(() => setInbox(false))}
          {shared.length === 0 ? (
            <p className="panel-empty">Chats you or your teammates share appear here.</p>
          ) : (
            <ul>
              {shared.map((c) => (
                <li key={c.id} className={c.id === viewingShared ? 'active' : undefined}>
                  <button className="chat-item" onClick={() => props.onOpenShared(c.id)} title={`${c.title}, shared by ${c.mine ? 'you' : c.sharedBy}`}>
                    <span className="chat-title">{cleanTitle(c.title)}</span>
                    <span className="chat-when">
                      {c.mine ? 'You' : c.sharedBy}
                      {c.projectName ? ` · ${c.projectName}` : ''} · {when(Date.parse(c.updatedAt))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </nav>
  )
}
