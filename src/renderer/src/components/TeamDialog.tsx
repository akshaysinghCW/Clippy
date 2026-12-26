import { useCallback, useEffect, useRef, useState } from 'react'
import { inviteCodeFrom } from '@shared/deepLink'
import type { AppState, InvitePreview, TeamInvite, TeamMember } from '@shared/types'
import { errorMessage } from '../errors'
import { AccountPanel } from './AccountPanel'
import { ProjectsSection } from './ProjectsSection'
import { TeamSettingsSection } from './TeamSettingsSection'
import { ActivitySection } from './ActivitySection'
import { CompanySection } from './CompanySection'
import { ReportsSection } from './ReportsSection'
import { CloseButton } from './CloseButton'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
  /** An invite code from a clippy://join link, to confirm. */
  joinCode: string | null
  onClose: () => void
}

const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', member: 'Member' } as const

function expires(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export function TeamDialog({ app, onState, joinCode, onClose }: Props): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const a = app.account
  const team = a.teams.find((t) => t.id === a.currentTeamId) ?? null
  const [members, setMembers] = useState<TeamMember[]>([])
  const [invites, setInvites] = useState<TeamInvite[]>([])
  const [newName, setNewName] = useState('')
  const [rename, setRename] = useState<string | null>(null)
  const [joinText, setJoinText] = useState(joinCode ?? '')
  const [preview, setPreview] = useState<{ code: string; info: InvitePreview | null } | null>(null)
  const [inviteRole, setInviteRole] = useState<'member' | 'admin'>('member')
  const [inviteUses, setInviteUses] = useState(1)
  const [created, setCreated] = useState<{ link: string; code: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canManage = team?.role === 'owner' || team?.role === 'admin'

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const load = useCallback(async () => {
    if (!team) {
      setMembers([])
      setInvites([])
      return
    }
    try {
      setMembers(await api.listMembers(team.id))
      setInvites(team.role === 'owner' || team.role === 'admin' ? await api.listInvites(team.id) : [])
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [team])

  useEffect(() => {
    void load()
  }, [load])

  const act = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const checkInvite = (text: string): void => {
    const code = inviteCodeFrom(text)
    if (!code) {
      setError('Paste an invite link (clippy://join?code=…) or its 40-character code.')
      return
    }
    void act(async () => setPreview({ code, info: await api.previewInvite(code) }))
  }

  // An invite link opened from outside: show what it's for straight away.
  useEffect(() => {
    if (joinCode && a.signedIn) checkInvite(joinCode)
  }, [joinCode, a.signedIn])

  return (
    <dialog ref={dialogRef} className="skills-dialog team-dialog" onClose={onClose} aria-labelledby="team-title">
      <div className="dialog-head">
        <h2 id="team-title">Team</h2>
        <CloseButton onClick={() => dialogRef.current?.close()} />
      </div>

      {!a.signedIn ? (
        <section className="settings-section">
          <AccountPanel app={app} onState={onState} />
        </section>
      ) : (
        <>
          {error && (
            <p className="approval-error memory-banner" role="alert">
              {error}
            </p>
          )}

          <section className="settings-section">
            <h3>Your teams</h3>
            {a.teams.length > 0 && (
              <label className="settings-row">
                <span>Showing</span>
                <select value={team?.id ?? ''} onChange={(e) => void act(async () => onState(await api.selectTeam(e.target.value)))}>
                  {a.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({ROLE_LABEL[t.role]})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <form
              className="team-inline"
              onSubmit={(e) => {
                e.preventDefault()
                if (newName.trim()) void act(async () => (onState(await api.createTeam(newName)), setNewName('')))
              }}
            >
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New team name" aria-label="New team name" maxLength={80} />
              <button type="submit" disabled={busy || !newName.trim()}>
                Create team
              </button>
            </form>
            <form
              className="team-inline"
              onSubmit={(e) => {
                e.preventDefault()
                if (joinText.trim()) checkInvite(joinText)
              }}
            >
              <input value={joinText} onChange={(e) => setJoinText(e.target.value)} placeholder="Paste an invite link or code" aria-label="Invite link or code" />
              <button type="submit" disabled={busy || !joinText.trim()}>
                Check invite
              </button>
            </form>
            {preview && (
              <div className="team-preview">
                {preview.info ? (
                  <>
                    <span>
                      Join <strong>{preview.info.teamName}</strong> as {preview.info.role === 'admin' ? 'an admin' : 'a member'}?
                    </span>
                    <button
                      className="approve"
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          onState(await api.acceptInvite(preview.code))
                          setPreview(null)
                          setJoinText('')
                        })
                      }
                    >
                      Join
                    </button>
                    <button onClick={() => setPreview(null)}>Not now</button>
                  </>
                ) : (
                  <span className="warn">This invite isn&apos;t valid any more (used, cancelled or expired). Ask for a new one.</span>
                )}
              </div>
            )}
          </section>

          {team && (
            <section className="settings-section">
              <h3>{team.name}</h3>
              {canManage && (
                <div className="team-inline">
                  {rename === null ? (
                    <button className="link" onClick={() => setRename(team.name)}>
                      Rename team
                    </button>
                  ) : (
                    <form
                      className="team-inline"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void act(async () => (onState(await api.renameTeam(team.id, rename)), setRename(null)))
                      }}
                    >
                      <input value={rename} onChange={(e) => setRename(e.target.value)} aria-label="Team name" maxLength={80} autoFocus />
                      <button type="submit" disabled={busy || !rename.trim()}>
                        Save
                      </button>
                      <button type="button" onClick={() => setRename(null)}>
                        Cancel
                      </button>
                    </form>
                  )}
                </div>
              )}

              <ul className="members">
                {members.map((m) => {
                  const self = m.userId === a.userId
                  const canRemove = !self && m.role !== 'owner' && (team.role === 'owner' || (team.role === 'admin' && m.role === 'member'))
                  return (
                    <li key={m.userId}>
                      <span className="member-who">
                        {m.displayName || m.email}
                        {self && ' (you)'}
                        <small>{m.email}</small>
                      </span>
                      {team.role === 'owner' && m.role !== 'owner' ? (
                        <select
                          value={m.role}
                          disabled={busy}
                          aria-label={`Role for ${m.displayName || m.email}`}
                          onChange={(e) => void act(async () => (await api.setMemberRole(team.id, m.userId, e.target.value as 'admin' | 'member'), await load()))}
                        >
                          <option value="member">Member</option>
                          <option value="admin">Admin</option>
                        </select>
                      ) : (
                        <span className="role-tag">{ROLE_LABEL[m.role]}</span>
                      )}
                      {canRemove && (
                        <button className="link danger" disabled={busy} onClick={() => void act(async () => (await api.removeMember(team.id, m.userId)) && load())}>
                          Remove
                        </button>
                      )}
                      {self && m.role !== 'owner' && (
                        <button
                          className="link danger"
                          disabled={busy}
                          onClick={() => void act(async () => (await api.removeMember(team.id, m.userId)) && onState(await api.getState()))}
                        >
                          Leave
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>

              {canManage && (
                <>
                  <div className="step-heading">Invite a teammate</div>
                  <div className="team-inline">
                    <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as 'member' | 'admin')} aria-label="Invite as">
                      <option value="member">as a member</option>
                      {team.role === 'owner' && <option value="admin">as an admin</option>}
                    </select>
                    <select value={inviteUses} onChange={(e) => setInviteUses(Number(e.target.value))} aria-label="How many people can use it">
                      <option value={1}>for 1 person</option>
                      <option value={5}>for up to 5 people</option>
                      <option value={20}>for up to 20 people</option>
                    </select>
                    <button
                      className="approve"
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          setCreated(await api.createInvite(team.id, inviteRole, inviteUses))
                          setCopied(false)
                          await load()
                        })
                      }
                    >
                      Create invite link
                    </button>
                  </div>
                  {created && (
                    <div className="invite-created">
                      <code>{created.link}</code>
                      <button onClick={() => void act(async () => (await api.copyText(created.link), setCopied(true)))}>{copied ? 'Copied' : 'Copy'}</button>
                      <p className="panel-empty">
                        Send it to your teammate. It works for 7 days. They need Clippy installed and to sign in, then they
                        open the link (or paste it in Team → Check invite).
                      </p>
                    </div>
                  )}
                  {invites.filter((i) => !i.revoked && i.uses < i.maxUses && new Date(i.expiresAt) > new Date()).length > 0 && (
                    <ul className="invites">
                      {invites
                        .filter((i) => !i.revoked && i.uses < i.maxUses && new Date(i.expiresAt) > new Date())
                        .map((i) => (
                          <li key={i.id}>
                            <span>
                              {ROLE_LABEL[i.role]} invite, used {i.uses} of {i.maxUses}, until {expires(i.expiresAt)}
                            </span>
                            <button className="link danger" disabled={busy} onClick={() => void act(async () => (await api.revokeInvite(i.id), await load()))}>
                              Cancel
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}
                </>
              )}

              {team.role === 'owner' && (
                <div className="team-danger">
                  <button className="link danger" disabled={busy} onClick={() => void act(async () => onState(await api.deleteTeam(team.id)))}>
                    Delete this team
                  </button>
                </div>
              )}
            </section>
          )}

          {team && <ProjectsSection app={app} onState={onState} />}
          {team && <TeamSettingsSection app={app} onState={onState} />}
          {team && (team.role === 'owner' || team.role === 'admin') && <CompanySection key={`company-${team.id}`} isOwner={team.role === 'owner'} />}
          {team && (team.role === 'owner' || team.role === 'admin') && <ReportsSection key={`reports-${team.id}`} />}
          {team && (team.role === 'owner' || team.role === 'admin') && <ActivitySection key={team.id} />}

          <section className="settings-section">
            <h3>Account</h3>
            <AccountPanel app={app} onState={onState} />
          </section>
        </>
      )}
    </dialog>
  )
}
