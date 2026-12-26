import { useEffect, useRef, useState } from 'react'
import { splitCommand, type ConnectorDef } from '@shared/connectors'
import type { AppState, ConnectorInfo } from '@shared/types'
import { errorMessage } from '../errors'
import { MailSection } from './MailSection'
import { CloseButton } from './CloseButton'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
  onClose: () => void
}

interface Form {
  editing: string | null
  kind: 'remote' | 'local'
  name: string
  url: string
  transport: 'http' | 'sse'
  auth: 'none' | 'header' | 'oauth'
  headerName: string
  headerValue: string
  commandLine: string
  /** "NAME=value" lines; a line with just NAME keeps the saved value. */
  envLines: string
}

const EMPTY: Form = {
  editing: null,
  kind: 'remote',
  name: '',
  url: '',
  transport: 'http',
  auth: 'oauth',
  headerName: 'Authorization',
  headerValue: '',
  commandLine: '',
  envLines: ''
}

function formFor(c: ConnectorInfo): Form {
  const d = c.def
  return {
    ...EMPTY,
    editing: d.id,
    kind: d.kind,
    name: d.name,
    url: d.url ?? '',
    transport: d.transport ?? 'http',
    auth: d.auth ?? 'none',
    headerName: d.headerName ?? 'Authorization',
    commandLine: c.command ?? '',
    envLines: (d.envNames ?? []).join('\n')
  }
}

/** What a connector needs before it can be switched on, in words. */
function status(c: ConnectorInfo): { text: string; warn: boolean } {
  if (c.blockedByTeam) return { text: c.blockedByTeam, warn: true }
  if (c.teamChanged) return { text: 'Your team changed this connector. Review the change to use it again.', warn: true }
  if (c.needsAccept) return { text: 'Its command needs your OK: press Edit, then Save.', warn: true }
  if (c.missingEnv.length) return { text: `Needs ${c.missingEnv.join(', ')}: press Edit to add.`, warn: true }
  if (c.def.auth === 'header' && !c.hasKey) return { text: 'Needs its key: press Edit to add it.', warn: true }
  if (c.def.auth === 'oauth' && !c.signedIn) return { text: c.signingIn ? 'Finish signing in in your browser…' : 'Not signed in.', warn: !c.signingIn }
  if (!c.toolsCheckedAt) return { text: 'Not tested yet.', warn: false }
  const ro = c.tools.filter((t) => t.readOnly).length
  return { text: `${c.tools.length} tools (${ro} read-only).`, warn: false }
}

export function ConnectorsDialog({ app, onState, onClose }: Props): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [showTools, setShowTools] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const team = app.account.teams.find((t) => t.id === app.account.currentTeamId) ?? null
  const isAdmin = team?.role === 'owner' || team?.role === 'admin'

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const act = async (label: string, fn: () => Promise<AppState>, after?: () => void): Promise<void> => {
    setBusy(label)
    setError(null)
    try {
      onState(await fn())
      after?.()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const save = (f: Form): void => {
    try {
      let def: Partial<ConnectorDef>
      const env: Record<string, string> = {}
      if (f.kind === 'local') {
        const words = splitCommand(f.commandLine)
        if (!words.length) throw new Error('Give the program to run.')
        const envNames: string[] = []
        for (const line of f.envLines.split('\n').map((l) => l.trim()).filter(Boolean)) {
          const eq = line.indexOf('=')
          const name = (eq === -1 ? line : line.slice(0, eq)).trim()
          envNames.push(name)
          if (eq !== -1) env[name] = line.slice(eq + 1)
        }
        def = { id: f.editing ?? undefined, name: f.name, kind: 'local', command: words[0], args: words.slice(1), envNames }
      } else {
        def = { id: f.editing ?? undefined, name: f.name, kind: 'remote', url: f.url.trim(), transport: f.transport, auth: f.auth, headerName: f.headerName }
      }
      void act('save', () => api.saveConnector(def, { env, headerValue: f.headerValue }), () => setForm(null))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const teamToAdd = app.teamConnectors.filter((t) => !t.added)

  return (
    <dialog ref={dialogRef} className="skills-dialog connectors-dialog" onClose={onClose} aria-labelledby="connectors-title">
      <div className="dialog-head">
        <h2 id="connectors-title">Connectors</h2>
        <CloseButton onClick={() => dialogRef.current?.close()} />
      </div>
      <p className="dialog-intro">
        Connectors give the agent tools from other services (MCP servers). Their tools go through the same approvals as
        everything else; in safe mode and plan mode only tools the service marks as read-only can be used. Keys and
        sign-ins stay on this Mac, encrypted with your Keychain.
      </p>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}
        </p>
      )}

      <MailSection app={app} busy={busy} act={act} />

      <section className="settings-section">
        <h3>Your connectors</h3>
        {app.connectors.length === 0 && <p className="panel-empty">None yet. Add one below{teamToAdd.length ? ', or from your team' : ''}.</p>}
        <ul className="connector-list">
          {app.connectors.map((c) => {
            const st = status(c)
            const published = app.teamConnectors.some((t) => t.def.id === c.def.id)
            return (
              <li key={c.def.id}>
                <div className="connector-head">
                  <label className="skill-toggle">
                    <input
                      type="checkbox"
                      checked={c.enabled}
                      disabled={busy !== null}
                      onChange={(e) => void act(c.def.id, () => api.setConnectorEnabled(c.def.id, e.target.checked))}
                    />
                    <span className="skill-name">{c.def.name}</span>
                  </label>
                  {c.fromTeam && <span className="role-tag">from {team?.name ?? 'your team'}</span>}
                </div>
                <small className="mono connector-where">{c.def.kind === 'local' ? `Runs: ${c.command}` : c.def.url}</small>
                <small className={st.warn ? 'warn' : 'connector-status'}>{st.text}</small>
                <div className="project-actions">
                  {c.teamChanged ? (
                    <button disabled={busy !== null} onClick={() => void act(c.def.id, () => api.acceptTeamConnectorChange(c.def.id))}>
                      Review change…
                    </button>
                  ) : (
                    <>
                      {c.def.auth === 'oauth' &&
                        (c.signedIn ? (
                          <button className="link" disabled={busy !== null} onClick={() => void act(c.def.id, () => api.signOutConnector(c.def.id))}>
                            Sign out
                          </button>
                        ) : (
                          <button disabled={busy !== null} onClick={() => void act(c.def.id, () => api.signInConnector(c.def.id))}>
                            Sign in…
                          </button>
                        ))}
                      <button disabled={busy !== null} onClick={() => void act(`test-${c.def.id}`, () => api.testConnector(c.def.id))}>
                        {busy === `test-${c.def.id}` ? 'Testing…' : 'Test'}
                      </button>
                      <button className="link" disabled={busy !== null} onClick={() => setForm(formFor(c))}>
                        Edit
                      </button>
                    </>
                  )}
                  {c.tools.length > 0 && (
                    <button className="link" onClick={() => setShowTools(showTools === c.def.id ? null : c.def.id)}>
                      {showTools === c.def.id ? 'Hide tools' : 'Show tools'}
                    </button>
                  )}
                  {isAdmin &&
                    (published ? (
                      <button className="link" disabled={busy !== null} onClick={() => void act(c.def.id, () => api.unpublishConnector(c.def.id))}>
                        Stop publishing
                      </button>
                    ) : (
                      !c.fromTeam && (
                        <button className="link" disabled={busy !== null} onClick={() => void act(c.def.id, () => api.publishConnector(c.def.id))}>
                          Publish to team…
                        </button>
                      )
                    ))}
                  <button className="link danger" disabled={busy !== null} onClick={() => void act(c.def.id, () => api.removeConnector(c.def.id))}>
                    Remove
                  </button>
                </div>
                {showTools === c.def.id && (
                  <ul className="connector-tools">
                    {c.tools.map((t) => (
                      <li key={t.name}>
                        <strong>{t.title}</strong> {t.readOnly ? <span className="role-tag">read-only</span> : <span className="role-tag">can change things</span>}
                        {t.description && <small>{t.description}</small>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
        {!form && (
          <button className="approve" onClick={() => setForm({ ...EMPTY })}>
            Add a connector
          </button>
        )}
      </section>

      {form && (
        <section className="settings-section">
          <h3>{form.editing ? `Edit ${form.name}` : 'Add a connector'}</h3>
          <form
            className="connector-form"
            onSubmit={(e) => {
              e.preventDefault()
              save(form)
            }}
          >
            {!form.editing && (
              <div className="team-inline">
                <label>
                  <input type="radio" checked={form.kind === 'remote'} onChange={() => setForm({ ...form, kind: 'remote' })} /> Remote (an https address)
                </label>
                <label>
                  <input type="radio" checked={form.kind === 'local'} onChange={() => setForm({ ...form, kind: 'local' })} /> Local program
                </label>
              </div>
            )}
            <label className="team-field">
              <span>Name</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} placeholder="GitHub" autoFocus />
            </label>
            {form.kind === 'remote' ? (
              <>
                <label className="team-field">
                  <span>Address</span>
                  <input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://example.com/mcp" />
                </label>
                <div className="team-inline">
                  <label className="team-field">
                    <span>Connection</span>
                    <select value={form.transport} onChange={(e) => setForm({ ...form, transport: e.target.value as Form['transport'] })}>
                      <option value="http">Streamable HTTP (most servers)</option>
                      <option value="sse">SSE (older servers)</option>
                    </select>
                  </label>
                  <label className="team-field">
                    <span>Sign-in</span>
                    <select value={form.auth} onChange={(e) => setForm({ ...form, auth: e.target.value as Form['auth'] })}>
                      <option value="oauth">Sign in with the service (OAuth)</option>
                      <option value="header">An API key</option>
                      <option value="none">None</option>
                    </select>
                  </label>
                </div>
                {form.auth === 'header' && (
                  <div className="team-inline">
                    <label className="team-field">
                      <span>Header</span>
                      <input value={form.headerName} onChange={(e) => setForm({ ...form, headerName: e.target.value })} />
                    </label>
                    <label className="team-field">
                      <span>Key {form.editing ? '(leave empty to keep the saved one)' : ''}</span>
                      <input
                        type="password"
                        value={form.headerValue}
                        onChange={(e) => setForm({ ...form, headerValue: e.target.value })}
                        placeholder={form.headerName.toLowerCase() === 'authorization' ? 'Bearer …' : ''}
                        autoComplete="off"
                      />
                    </label>
                  </div>
                )}
              </>
            ) : (
              <>
                <label className="team-field">
                  <span>Command (the program and its arguments; it runs on your Mac, outside the sandbox)</span>
                  <input value={form.commandLine} onChange={(e) => setForm({ ...form, commandLine: e.target.value })} placeholder="npx -y @modelcontextprotocol/server-github" />
                </label>
                <label className="team-field">
                  <span>Environment values, one NAME=value per line ({form.editing ? 'just NAME keeps the saved value' : 'stored encrypted'})</span>
                  <textarea value={form.envLines} onChange={(e) => setForm({ ...form, envLines: e.target.value })} rows={3} placeholder="GITHUB_PERSONAL_ACCESS_TOKEN=ghp_…" spellCheck={false} />
                </label>
              </>
            )}
            <div className="team-inline">
              <button type="submit" className="approve" disabled={busy !== null}>
                {form.kind === 'local' ? 'Save…' : 'Save'}
              </button>
              <button type="button" onClick={() => setForm(null)}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {team && (
        <section className="settings-section">
          <h3>From {team.name}</h3>
          {app.teamConnectors.length === 0 ? (
            <p className="panel-empty">
              {isAdmin ? 'Publish one of your connectors to share it with the team (without your keys).' : 'Your team doesn’t publish any connectors yet.'}
            </p>
          ) : (
            <ul className="invites">
              {app.teamConnectors.map((t) => (
                <li key={t.def.id}>
                  <span>
                    <strong>{t.def.name}</strong> · {t.def.kind === 'local' ? 'local program' : t.def.url}
                  </span>
                  {t.added ? (
                    <span className="role-tag">added</span>
                  ) : (
                    <button disabled={busy !== null} onClick={() => void act(t.def.id, () => api.addTeamConnector(t.def.id))}>
                      Add…
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </dialog>
  )
}
