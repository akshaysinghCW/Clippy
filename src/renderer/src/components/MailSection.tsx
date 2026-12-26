import { ACCESS_LEVELS, PROVIDERS, type MailAccess } from '@shared/mail'
import type { AppState } from '@shared/types'

const api = window.clippy

interface Props {
  app: AppState
  busy: string | null
  act: (label: string, fn: () => Promise<AppState>) => Promise<void>
}

/** Email and calendars (Stage 32), in Connectors: connect one account and choose what the agent may do. */
export function MailSection({ app, busy, act }: Props): React.JSX.Element {
  const { providers, access } = app.mail
  const blocked = app.teamSettings?.guardrails.blockedTools ?? []
  const teamOff = blocked.includes('Email')
  const teamReadOnly = blocked.includes('Email changes')
  const connected = providers.find((p) => p.account)
  const anyConfigured = providers.some((p) => p.configured)

  return (
    <section className="settings-section mail-section">
      <h3>Email and calendars</h3>
      <p className="panel-empty">
        Lets the agent search and read your email and calendar, write drafts and, if you allow it, send email and
        invitations. Sending always shows you the whole email first, whatever your approval settings. The sign-in stays
        on this Mac, encrypted with your Keychain.
      </p>
      {teamOff && <p className="warn">Your team has turned email and calendar tools off.</p>}
      {!teamOff && teamReadOnly && <p className="warn">Your team allows reading only: no drafts, sending or calendar changes.</p>}
      {!anyConfigured ? (
        <p className="connector-status">
          Not set up in this copy of Clippy. To use it, register the app with Google or Microsoft and add the details
          to the build (see docs/EMAIL-CALENDAR.md in Clippy&apos;s source folder).
        </p>
      ) : (
        <ul className="connector-list">
          {PROVIDERS.map((p) => {
            const info = providers.find((x) => x.provider === p.id)!
            return (
              <li key={p.id}>
                <div className="connector-head">
                  <span className="skill-name">{p.name}</span>
                  <small className="connector-where">{p.services}</small>
                </div>
                {!info.configured ? (
                  <small className="connector-status">Not set up in this copy of Clippy (see docs/EMAIL-CALENDAR.md).</small>
                ) : info.account ? (
                  <small className="connector-status">Connected as {info.account}.</small>
                ) : info.signingIn ? (
                  <small className="connector-status">Finish signing in in your browser…</small>
                ) : (
                  <small className="connector-status">Not connected.</small>
                )}
                {info.problem && <small className="warn">{info.problem}</small>}
                {info.configured && (
                  <div className="project-actions">
                    {info.account ? (
                      <button className="link danger" disabled={busy !== null} onClick={() => void act('mail', () => api.disconnectMail())}>
                        Disconnect
                      </button>
                    ) : info.signingIn ? (
                      <button className="link" disabled={busy !== null} onClick={() => void act('mail', () => api.cancelMailSignIn())}>
                        Cancel
                      </button>
                    ) : (
                      <button disabled={busy !== null || teamOff} onClick={() => void act('mail', () => api.connectMail(p.id))}>
                        {connected ? `Switch to ${p.name}…` : 'Connect…'}
                      </button>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {anyConfigured && (
        <fieldset className="mail-access" disabled={busy !== null || teamOff}>
          <legend>The agent may</legend>
          {ACCESS_LEVELS.map((l) => (
            <label key={l.id}>
              <input
                type="radio"
                name="mail-access"
                checked={access === l.id}
                onChange={() => void act('mail', () => api.setMailAccess(l.id as MailAccess))}
              />
              {l.name} <small>({l.hint})</small>
            </label>
          ))}
        </fieldset>
      )}
    </section>
  )
}
