// Company sign-in and directory sync (Stage 44), in the Team window: owners
// and admins see it; only the owner changes it.

import { useEffect, useState } from 'react'
import type { CompanySetup } from '@shared/companySignIn'
import { errorMessage } from '../errors'

const api = window.clippy

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

export function CompanySection({ isOwner }: { isOwner: boolean }): React.JSX.Element {
  const [setup, setSetup] = useState<CompanySetup | null>(null)
  const [domain, setDomain] = useState('')
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void api.companySetup().then(setSetup, (e) => setError(errorMessage(e)))
  }, [])

  const act = (fn: () => Promise<CompanySetup | null | undefined>): void => {
    setBusy(true)
    setError(null)
    void fn()
      .then((s) => s && setSetup(s))
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setBusy(false))
  }

  return <CompanyView setup={setup} isOwner={isOwner} domain={domain} setDomain={setDomain} token={token} setToken={setToken} busy={busy} error={error} act={act} />
}

/** The section itself, given its data (rendered in tests). */
export function CompanyView(p: {
  setup: CompanySetup | null
  isOwner: boolean
  domain: string
  setDomain: (v: string) => void
  token: string | null
  setToken: (v: string | null) => void
  busy: boolean
  error: string | null
  act: (fn: () => Promise<CompanySetup | null | undefined>) => void
}): React.JSX.Element {
  const { setup, isOwner, busy, act } = p
  const dir = setup?.directory ?? null
  const active = setup?.people.filter((x) => x.active).length ?? 0
  return (
    <section className="settings-section company-section">
      <h3>Company sign-in</h3>
      {!setup ? (
        <p className="panel-empty">{p.error ?? 'Loading…'}</p>
      ) : setup.status === 'not-set-up' ? (
        <p className="connector-status">Not set up. Company sign-in (Okta, Microsoft Entra ID or Google Workspace) and directory sync need Supabase’s single sign-on and the Stage 44 database update; docs/SSO.md explains each step. Sign-in works as before.</p>
      ) : (
        <>
          <p className="panel-empty">People with a linked domain sign in through their company. The project’s owner adds the company to Supabase first (docs/SSO.md, step 2).</p>
          {setup.domains.length === 0 ? (
            <p className="panel-empty">No company domain linked.</p>
          ) : (
            <ul className="company-domains">
              {setup.domains.map((d) => (
                <li key={d.domain}>
                  <strong>{d.domain}</strong> <span className="muted">since {when(d.createdAt)}</span>
                  {isOwner && (
                    <button className="link danger" disabled={busy} onClick={() => act(() => api.removeCompanyDomain(d.domain))}>
                      Unlink
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {isOwner && (
            <form
              className="team-inline"
              onSubmit={(e) => {
                e.preventDefault()
                act(async () => {
                  const next = await api.addCompanyDomain(p.domain)
                  p.setDomain('')
                  return next
                })
              }}
            >
              <input value={p.domain} onChange={(e) => p.setDomain(e.target.value)} placeholder="acme.com" aria-label="Company domain" />
              <button type="submit" disabled={busy || !p.domain.trim()}>
                Link domain
              </button>
            </form>
          )}

          <h4>Directory sync</h4>
          {!dir ? (
            <>
              <p className="panel-empty">Not connected. Connect it to let your directory add people to the team, and remove those it deactivates.</p>
              {isOwner && (
                <button
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      const r = await api.connectDirectory()
                      if (!r) return null
                      p.setToken(r.token)
                      return r.setup
                    })
                  }
                >
                  Connect a directory…
                </button>
              )}
            </>
          ) : (
            <>
              <p className="panel-empty">
                {dir.enabled ? 'On' : 'Off'} · token ending …{dir.tokenHint} · {dir.lastSyncAt ? `last heard from ${when(dir.lastSyncAt)}` : 'not heard from yet'} · {active} assigned
                {setup.people.length > active ? `, ${setup.people.length - active} deactivated` : ''}
              </p>
              <p className="panel-empty">
                SCIM address: <code>{setup.scimUrl}</code>
              </p>
              {isOwner && (
                <div className="team-inline">
                  <button disabled={busy} onClick={() => act(() => api.setDirectoryEnabled(!dir.enabled))}>
                    {dir.enabled ? 'Turn off' : 'Turn on'}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      act(async () => {
                        const r = await api.connectDirectory()
                        if (!r) return null
                        p.setToken(r.token)
                        return r.setup
                      })
                    }
                  >
                    Replace token…
                  </button>
                  <button className="link danger" disabled={busy} onClick={() => act(() => api.disconnectDirectory())}>
                    Disconnect
                  </button>
                </div>
              )}
              {setup.people.length > 0 && (
                <details>
                  <summary>Who the directory assigned</summary>
                  <ul className="company-people">
                    {setup.people.map((x) => (
                      <li key={x.userName} className={x.active ? undefined : 'muted'}>
                        {x.displayName || x.userName} <small>{x.userName}</small>
                        {!x.active && ' (deactivated)'}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
          {p.token && (
            <div className="company-token" role="status">
              <p>
                <strong>Copy this token now.</strong> It’s shown only once. Paste it, with the SCIM address above, into your directory’s provisioning settings (docs/SSO.md, step 4).
              </p>
              <code>{p.token}</code>
              <div className="team-inline">
                <button onClick={() => void navigator.clipboard.writeText(p.token!)}>Copy</button>
                <button onClick={() => p.setToken(null)}>Done</button>
              </div>
            </div>
          )}
        </>
      )}
      {p.error && setup && <p className="approval-error">{p.error}</p>}
    </section>
  )
}
