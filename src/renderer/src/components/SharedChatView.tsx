import { useCallback, useEffect, useState } from 'react'
import { continueMessage } from '@shared/sharing'
import type { AppState, SharedChat } from '@shared/types'
import { errorMessage } from '../errors'
import { ChatView } from './ChatView'
import { LiveGuestPanel } from './LiveChat'
import { DiscussionNotice, TurnDiscussion, useDiscussion } from './Discussion'

const api = window.clippy

/** How often to check for changes when live updates don't arrive. */
const POLL_MS = 20_000

interface Props {
  sharedId: string
  app: AppState
  onState: (state: AppState) => void
  /** Start a new chat here with this message typed in. */
  onContinue: (message: string) => void
  onClose: () => void
  /** Stage 43: open this message's discussion (from a mention). */
  focusTurn?: string | null
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

/** A chat someone in the team shared: read-only, updating live. */
export function SharedChatView({ sharedId, app, onState, onContinue, onClose, focusTurn }: Props): React.JSX.Element {
  const [chat, setChat] = useState<SharedChat | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const discussion = useDiscussion(sharedId)
  const reloadDiscussion = discussion.reload

  // From a mention: show that message.
  useEffect(() => {
    if (!focusTurn || !chat) return
    document.querySelector(`[data-turn="${CSS.escape(focusTurn)}"]`)?.scrollIntoView({ block: 'start' })
  }, [focusTurn, chat])

  const load = useCallback(async () => {
    try {
      setChat(await api.getSharedChat(sharedId))
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [sharedId])

  // Live updates from Supabase Realtime, with a slow poll in case they don't arrive.
  useEffect(() => {
    void load()
    void api.watchSharedChat(sharedId)
    const off = api.onSharedChanged((id) => {
      if (id === sharedId) {
        void load()
        reloadDiscussion()
      }
    })
    const timer = setInterval(() => void load(), POLL_MS)
    return () => {
      off()
      clearInterval(timer)
      void api.watchSharedChat(null)
    }
  }, [sharedId, load, reloadDiscussion])

  if (chat === undefined) return <main className="chat"><p className="panel-empty">Loading the shared chat…</p></main>
  if (chat === null) {
    return (
      <main className="chat">
        <div className="empty">
          <p>This chat isn&apos;t shared any more.</p>
          <button onClick={onClose}>Back to your chats</button>
        </div>
      </main>
    )
  }

  return (
    <>
      <div className="shared-banner">
        <div>
          <strong>{chat.title}</strong>
          <small>
            Shared by {chat.mine ? 'you' : chat.sharedBy}
            {chat.projectName ? ` in ${chat.projectName}` : ''}
            {chat.folderName ? ` · folder “${chat.folderName}”` : ''} · updated {when(chat.updatedAt)} · read-only
          </small>
        </div>
        <div className="shared-actions no-print">
          <button
            className="approve"
            disabled={!app.folder}
            title={app.folder ? 'Start your own chat in your working folder, with a summary of this one to edit' : 'Choose a working folder first'}
            onClick={() => onContinue(continueMessage({ title: chat.title, sharedBy: chat.mine ? 'I' : chat.sharedBy, turns: chat.turns }))}
          >
            Continue as my own chat
          </button>
          {chat.canRemove && (
            <button
              className="reject"
              onClick={() =>
                void api
                  .removeSharedChat(chat.id)
                  .then(onState)
                  .catch((err) => setError(errorMessage(err)))
              }
            >
              {chat.mine ? 'Stop sharing' : 'Remove from team'}
            </button>
          )}
          <button onClick={onClose}>Close</button>
        </div>
      </div>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}
        </p>
      )}
      <DiscussionNotice state={discussion} />
      <ChatView
        turns={chat.turns}
        folder={null}
        onRespond={async () => {}}
        readOnly
        turnFooter={(t) => (t.status === 'running' ? null : <TurnDiscussion sharedId={chat.id} turn={t} state={discussion} initiallyOpen={t.id === focusTurn} />)}
      />
      {!chat.mine && <LiveGuestPanel sharedId={chat.id} onActivity={load} />}
    </>
  )
}
