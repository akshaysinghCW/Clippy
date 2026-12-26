import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CompanySetup } from '../../src/shared/companySignIn'
;(globalThis as { window?: unknown }).window = { clippy: {} }

const base = { domain: '', setDomain: () => {}, token: null, setToken: () => {}, busy: false, error: null, act: () => {} }
const ready: CompanySetup = {
  status: 'ready',
  domains: [{ domain: 'acme.com', createdAt: '2026-10-14T10:00:00Z' }],
  directory: { enabled: true, tokenHint: 'ab12', createdAt: '2026-10-14T10:00:00Z', lastSyncAt: null },
  people: [
    { userName: 'ann@acme.com', displayName: 'Ann Lee', active: true },
    { userName: 'bob@acme.com', displayName: '', active: false }
  ],
  scimUrl: 'https://ref.supabase.co/functions/v1/scim/v2'
}

describe('the Team window’s company sign-in', async () => {
  const { CompanyView } = await import('../../src/renderer/src/components/CompanySection')

  it('says when it isn’t set up', () => {
    const html = renderToStaticMarkup(<CompanyView {...base} isOwner setup={{ ...ready, status: 'not-set-up', domains: [], directory: null, people: [] }} />)
    expect(html).toContain('Not set up')
    expect(html).toContain('docs/SSO.md')
    expect(html).not.toContain('Link domain')
  })

  it('shows domains and the directory, with changes for the owner only', () => {
    const owner = renderToStaticMarkup(<CompanyView {...base} isOwner setup={ready} />)
    expect(owner).toContain('acme.com')
    expect(owner).toContain('Link domain')
    expect(owner).toContain('token ending …ab12')
    expect(owner).toContain('1 assigned, 1 deactivated')
    expect(owner).toContain('https://ref.supabase.co/functions/v1/scim/v2')
    expect(owner).toContain('Replace token')
    const admin = renderToStaticMarkup(<CompanyView {...base} isOwner={false} setup={ready} />)
    expect(admin).toContain('acme.com')
    expect(admin).not.toContain('Link domain')
    expect(admin).not.toContain('Replace token')
    expect(admin).not.toContain('Unlink')
  })

  it('shows a new token once', () => {
    const html = renderToStaticMarkup(<CompanyView {...base} isOwner setup={ready} token="scim_0123" />)
    expect(html).toContain('shown only once')
    expect(html).toContain('scim_0123')
  })
})
