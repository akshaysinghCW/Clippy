// Live shared chats (Stage 42): the host's bar above a shared chat, and the
// guest's panel in the shared chat view.

import { useEffect, useRef, useState } from 'react'
import { hostAway, type LiveChatInfo } from '@shared/liveShare'
import type { AppState, TeamMember } from '@shared/types'
import { errorMessage } from '../errors'

const api = window.clippy

function useAct(): [string | null, (fn: () => Promise<unknown>) => void] {
  const [error, setError] = useState<string | null>(null)
  return [
    error,
    (fn) => {
      setError(null)
      void fn().catch((e) => setError(errorMessage(e)))
    }
  ]
}

const STATUS: Record<string, string> = { waiting: 'waiting', running: 'running now', done: 'done', cancelled: 'cancelled', refused: 'didn’t run' }

/** Above your own shared chat: make it live, and run it. */
export function LiveHostBar({ app, onState }: { app: AppState; onState: (s: AppState) => void }): React.JSX.Element | null {
  const [members, setMembers] = useState<TeamMember[]>([])
  const [inviting, setInviting] = useState(false)
  const [error, act] = useAct()
  const shared = app.chats.find((c) => c.id === app.chatId)?.shared === true
  const teamId = app.account.currentTeamId
  const live = app.live
  useEffect(() => {
    if (inviting && teamId) void api.listMembers(teamId).then(setMembers, () => setMembers([]))
  }, [inviting, teamId])
  if (!shared || !live.status) return null
  if (live.status === 'not-set-up') return <div className="live-bar muted">Live chat: not set up (it needs the Stage 42 database update, see docs/SUPABASE.md).</div>
  if (live.status === 'off') return <div className="live-bar muted">Live chat is off for this team. The owner or an admin can turn it on in Team settings.</div>
  const h = live.hosting
  if (!h) {
    return (
      <div className="live-bar">
        <span>Let teammates take part in this chat, live?</span>
        <button onClick={() => act(async () => onState(await api.startLiveChat()))}>Make live…</button>
        {error && <span className="approval-error">{error}</span>}
      </div>
    )
  }
  const here = new Set(live.presence.map((p) => p.userId))
  const typing = live.presence.filter((p) => p.typing && p.userId !== h.hostId).map((p) => p.name)
  const waiting = h.messages.filter((m) => m.status === 'waiting')
  const candidates = members.filter((m) => m.userId !== h.hostId && !h.participants.some((p) => p.userId === m.userId))
  return (
    <div className="live-bar live-on">
      <div className="live-head">
        <strong>Live</strong>
        {h.paused && <span className="role-tag">guests paused</span>}
        <span className="muted">
          {h.participants.length ? `${h.participants.length} ${h.participants.length === 1 ? 'guest' : 'guests'}` : 'No guests yet'}
          {waiting.length ? ` · ${waiting.length} message${waiting.length === 1 ? '' : 's'} waiting (they run while this chat is open and the agent is free)` : ''}
          {typing.length ? ` · ${typing.join(', ')} typing…` : ''}
        </span>
        <span className="live-actions">
          <button className="link" onClick={() => setInviting(!inviting)}>
            {inviting ? 'Done' : 'Invite…'}
          </button>
          <button className="link" onClick={() => act(async () => onState(await api.pauseLiveChat(!h.paused)))}>
            {h.paused ? 'Resume guests' : 'Pause guests'}
          </button>
          <button className="link danger" onClick={() => act(async () => onState(await api.endLiveChat()))}>
            End live
          </button>
        </span>
      </div>
      {h.participants.length > 0 && (
        <ul className="live-people">
          {h.participants.map((p) => (
            <li key={p.userId}>
              <span className={`live-dot${here.has(p.userId) ? ' here' : ''}`} title={here.has(p.userId) ? 'Here now' : 'Not here'} /> {p.name}
              <label>
                <input type="checkbox" checked={p.canApprove} onChange={(e) => act(async () => onState(await api.setLiveApprover(p.userId, e.target.checked)))} /> may approve reads
              </label>
              <button className="link danger" onClick={() => act(async () => onState(await api.removeFromLiveChat(p.userId)))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {inviting && (
        <ul className="live-people">
          {candidates.length === 0 && <li className="muted">Everyone in the team is already in.</li>}
          {candidates.map((m) => (
            <li key={m.userId}>
              {m.displayName || m.email}
              <button className="link" onClick={() => act(async () => onState(await api.inviteToLiveChat(m.userId, false)))}>
                Invite
              </button>
              <button className="link" onClick={() => act(async () => onState(await api.inviteToLiveChat(m.userId, true)))}>
                Invite, able to approve reads
              </button>
            </li>
          ))}
        </ul>
      )}
      <small className="muted">Their messages run here, with your key and budget. Shell commands, file changes, computer use, connector changes and sending always ask you.</small>
      {error && <p className="approval-error">{error}</p>}
    </div>
  )
}

/** In a shared chat that's live, for a guest: send, see your messages, answer approvals offered to you. */
export function LiveGuestPanel({ sharedId, onActivity }: { sharedId: string; onActivity: () => void }): React.JSX.Element | null {
  const [info, setInfo] = useState<LiveChatInfo | null>(null)
  const [presence, setPresence] = useState<{ userId: string; name: string; typing: boolean }[]>([])
  const [text, setText] = useState('')
  const [now, setNow] = useState(Date.now())
  const [error, act] = useAct()
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let live = true
    const load = (): void => void api.liveChat(sharedId).then((i) => live && setInfo(i), () => live && setInfo(null))
    load()
    void api.watchLiveChat(sharedId)
    const off = api.onLiveChanged((p) => {
      if (p.sharedId !== sharedId) return
      setPresence(p.presence)
      load()
      onActivity()
    })
    const t = setInterval(() => {
      setNow(Date.now())
      load()
    }, 15_000)
    return () => {
      live = false
      off()
      clearInterval(t)
      void api.watchLiveChat(null)
    }
  }, [sharedId, onActivity])

  if (!info || info.mine) return null
  const away = hostAway(info.hostSeenAt, now)
  const pending = info.approvals.filter((a) => a.decision === null)
  const mine = info.messages.filter((m) => m.status === 'waiting' || m.status === 'running' || m.status === 'refused')
  const typing = presence.filter((p) => p.typing).map((p) => p.name)
  const send = (): void => {
    const t = text.trim()
    if (!t) return
    act(async () => {
      await api.sendToLiveChat(sharedId, t)
      setText('')
      void api.liveTyping(false)
      setInfo(await api.liveChat(sharedId))
    })
  }
  return (
    <div className="live-guest">
      <div className="live-head">
        <strong>Live with {info.hostName}</strong>
        <span className="muted">
          {away ? `${info.hostName} is away: your messages wait until they’re back.` : info.paused ? `${info.hostName} has paused guests’ messages.` : `Your messages run on ${info.hostName}’s Mac, one at a time.`}
          {typing.length ? ` · ${typing.join(', ')} typing…` : ''}
        </span>
        <button className="link" onClick={() => act(() => api.leaveLiveChat(sharedId))}>
          Leave
        </button>
      </div>
      {pending.length > 0 && info.canApprove && (
        <ul className="live-approvals">
          {pending.map((a) => (
            <li key={a.approvalId}>
              Waiting for approval: <strong>{a.label}</strong>
              <button className="approve" onClick={() => act(() => api.answerLiveApproval(a.approvalId, 'approve', ''))}>
                Approve
              </button>
              <button className="reject" onClick={() => act(() => api.answerLiveApproval(a.approvalId, 'reject', ''))}>
                Reject
              </button>
            </li>
          ))}
        </ul>
      )}
      {mine.length > 0 && (
        <ul className="live-messages">
          {mine.map((m) => (
            <li key={m.id}>
              <span className="muted">{m.senderName}:</span> {m.text.length > 120 ? `${m.text.slice(0, 120)}…` : m.text} <span className="role-tag">{STATUS[m.status]}</span>
              {m.note && <small className="muted"> {m.note}</small>}
              {m.status === 'waiting' && (
                <button className="link" onClick={() => act(() => api.cancelLiveMessage(m.id))}>
                  Cancel
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="live-compose">
        <textarea
          value={text}
          rows={2}
          disabled={info.paused}
          placeholder={info.paused ? 'Paused by the host' : `Message for the agent in ${info.hostName}’s chat (Enter to send)`}
          onChange={(e) => {
            setText(e.target.value)
            void api.liveTyping(true)
            if (typingTimer.current) clearTimeout(typingTimer.current)
            typingTimer.current = setTimeout(() => void api.liveTyping(false), 3000)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
          aria-label="Message for the live chat"
        />
        <button className="approve" disabled={!text.trim() || info.paused} onClick={send}>
          Send
        </button>
      </div>
      {error && <p className="approval-error">{error}</p>}
    </div>
  )
}
