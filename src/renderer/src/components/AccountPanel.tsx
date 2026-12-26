import { useState } from 'react'
import type { AppState } from '@shared/types'
import { errorMessage } from '../errors'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
}

/** Sign in (emailed link, Google or company sign-in), see who you're signed in as, sign out. */
export function AccountPanel({ app, onState }: Props): React.JSX.Element {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const a = app.account

  const act = async (fn: () => Promise<AppState>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onState(await fn())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (!a.configured) {
    return (
      <p className="panel-empty account-note">
        Accounts aren&apos;t set up in this build. The app&apos;s owner connects it to a Supabase project (see docs/SUPABASE.md),
        then builds it again.
      </p>
    )
  }

  const shownError = error ?? a.error
  return (
    <div className="account-panel">
      {a.signedIn ? (
        <div className="settings-row">
          <span>
            Signed in as {a.displayName || a.email}
            <small>{a.email}</small>
          </span>
          <button disabled={busy} onClick={() => void act(() => api.signOut())}>
            Sign out
          </button>
        </div>
      ) : a.pending ? (
        <div className="settings-row">
          <span>
            {a.pending === 'email' ? 'Check your email' : 'Finish signing in in your browser'}
            <small>
              {a.pending === 'email'
                ? 'Open the sign-in link on this Mac. It comes back to this app.'
                : 'When you’re done, the browser comes back to this app.'}
            </small>
          </span>
          <button onClick={() => void act(() => api.cancelSignIn())}>Cancel</button>
        </div>
      ) : (
        <>
          <p className="account-note">
            Sign in to create a team or join your teammates&apos; team. Your chats, files and API key stay on this Mac.
          </p>
          <form
            className="account-email"
            onSubmit={(e) => {
              e.preventDefault()
              if (email.trim()) void act(() => api.signInWithEmail(email))
            }}
          >
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              aria-label="Email address"
              autoComplete="email"
            />
            <button type="submit" disabled={busy || !email.trim()}>
              Email me a sign-in link
            </button>
          </form>
          <button className="account-google" disabled={busy} onClick={() => void act(() => api.signInWithGoogle())}>
            Continue with Google
          </button>
          <button
            className="link account-company"
            disabled={busy || !email.trim()}
            title={email.trim() ? 'Sign in through your company (Okta, Microsoft Entra ID or Google Workspace)' : 'Type your work email above first'}
            onClick={() => void act(() => api.signInWithCompany(email))}
          >
            Use my company’s sign-in (SSO)
          </button>
        </>
      )}
      {shownError && (
        <p className="approval-error" role="alert">
          {shownError}
        </p>
      )}
    </div>
  )
}
