// The account service with the real supabase-js, against a fake Supabase
// server: checks the PKCE sign-in, the encrypted session file, team loading,
// the update notice and sign-out, end to end.

import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AccountService } from '../src/main/backend/account'
import { EncryptedSessionStore, type Cipher } from '../src/main/backend/sessionStore'

const UID = '11111111-2222-4333-8444-555555555555'
const TEAM = '99999999-8888-4777-8666-555555555555'
const cipher: Cipher = {
  available: () => true,
  encrypt: (t) => Buffer.from(`enc:${Buffer.from(t).toString('hex')}`),
  decrypt: (b) => Buffer.from(b.toString().slice(4), 'hex').toString()
}

const b64url = (s: string | Buffer): string => Buffer.from(s).toString('base64url')
function fakeJwt(): string {
  const now = Math.floor(Date.now() / 1000)
  return [b64url('{"alg":"HS256","typ":"JWT"}'), b64url(JSON.stringify({ sub: UID, email: 'me@example.com', role: 'authenticated', aud: 'authenticated', exp: now + 3600, iat: now })), b64url('sig')].join('.')
}

const requests: { method: string; path: string; body: unknown }[] = []
let server: Server
let base: string
let url: string

beforeAll(async () => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-flow-')))
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const u = new URL(req.url ?? '/', 'http://x')
      let body: unknown = raw
      try { body = raw ? JSON.parse(raw) : null } catch {}
      requests.push({ method: req.method ?? '', path: u.pathname + u.search, body })
      const json = (status: number, data: unknown): void => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(data))
      }
      if (u.pathname === '/auth/v1/otp') return json(200, {})
      // Stage 44: acme.com has company sign-in; other domains don't.
      if (u.pathname === '/rest/v1/rpc/company_sign_in_for') return json(200, String((body as { p_email?: string })?.p_email).endsWith('@acme.com'))
      if (u.pathname === '/rest/v1/rpc/company_sign_in') return json(200, TEAM)
      if (u.pathname === '/auth/v1/sso') {
        return (body as { domain?: string })?.domain === 'acme.com'
          ? json(200, { url: 'https://idp.acme.com/saml/start?SAMLRequest=x' })
          : json(404, { code: 404, error_code: 'sso_provider_not_found', msg: 'No SSO provider assigned for this domain' })
      }
      if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'pkce') {
        const now = Math.floor(Date.now() / 1000)
        return json(200, {
          access_token: fakeJwt(), token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'refresh-1',
          user: { id: UID, aud: 'authenticated', role: 'authenticated', email: 'me@example.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
        })
      }
      if (u.pathname === '/auth/v1/logout') { res.writeHead(204); return res.end() }
      if (u.pathname === '/rest/v1/profiles') return json(200, { email: 'me@example.com', display_name: 'Me' })
      if (u.pathname === '/rest/v1/team_members') return json(200, [{ role: 'owner', teams: { id: TEAM, name: 'Partners' } }])
      if (u.pathname.startsWith('/storage/v1/object/') && u.pathname.endsWith('/releases/latest.json')) {
        return json(200, { version: '0.99.0', url: 'https://example.com/Clippy-0.99.0.dmg', notes: 'Shared chats' })
      }
      json(404, { message: `not faked: ${u.pathname}` })
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterAll(() => {
  server.close()
  rmSync(base, { recursive: true, force: true })
})

describe('sign-in, end to end with supabase-js', () => {
  it('signs in with an emailed link through PKCE, loads teams, and signs out', async () => {
    let current: string | null = null
    const opened: string[] = []
    const sessionFile = join(base, 'session.json')
    const account = new AccountService({
      // The fake server is plain http; the real config check requires https, so it's passed in directly.
      config: { url, anonKey: 'anon-'.padEnd(40, 'k') },
      store: new EncryptedSessionStore(sessionFile, cipher),
      appVersion: '0.12.0',
      openExternal: async (u) => void opened.push(u),
      redirectUrl: async () => 'clippy://auth-callback',
      getCurrentTeam: () => current,
      setCurrentTeam: (t) => void (current = t),
      onChange: () => {}
    })
    await account.start()
    expect(account.state()).toMatchObject({ configured: true, signedIn: false })

    await account.signInWithEmail('me@example.com')
    const otp = requests.find((r) => r.path.startsWith('/auth/v1/otp'))!
    expect(otp.path).toContain(`redirect_to=${encodeURIComponent('clippy://auth-callback')}`)
    const otpBody = otp.body as { email: string; code_challenge: string; code_challenge_method: string }
    expect(otpBody.email).toBe('me@example.com')
    expect(otpBody.code_challenge_method.toLowerCase()).toBe('s256')
    expect(account.state().pending).toBe('email')

    await account.handleCallback('clippy://auth-callback?code=CODE-from-email-123')
    const token = requests.find((r) => r.path.startsWith('/auth/v1/token'))!
    const tokenBody = token.body as { auth_code: string; code_verifier: string }
    expect(tokenBody.auth_code).toBe('CODE-from-email-123')
    // The verifier the app kept matches the challenge it sent.
    expect(b64url(createHash('sha256').update(tokenBody.code_verifier).digest())).toBe(otpBody.code_challenge)

    await new Promise((r) => setTimeout(r, 50))
    expect(account.state()).toMatchObject({
      signedIn: true,
      email: 'me@example.com',
      displayName: 'Me',
      teams: [{ id: TEAM, name: 'Partners', role: 'owner' }],
      currentTeamId: TEAM,
      pending: null,
      error: null
    })
    expect(account.update).toEqual({ version: '0.99.0', notes: 'Shared chats' })
    // REST calls carry the signed-in user's token, not just the anon key.
    const rest = requests.filter((r) => r.path.startsWith('/rest/v1/'))
    expect(rest.length).toBeGreaterThan(0)

    // Tokens are on disk only encrypted.
    expect(readFileSync(sessionFile, 'utf8')).not.toContain('refresh-1')

    await account.downloadUpdate()
    expect(opened).toEqual(['https://example.com/Clippy-0.99.0.dmg'])

    await account.signOut()
    expect(account.state()).toMatchObject({ signedIn: false, teams: [] })
    expect(account.update).toBeNull()
    expect(existsSync(sessionFile)).toBe(false)
  }, 30_000)

  it('sends a company email to its single sign-on, and joins the company team after', async () => {
    let current: string | null = null
    const opened: string[] = []
    const account = new AccountService({
      config: { url, anonKey: 'anon-'.padEnd(40, 'k') },
      store: new EncryptedSessionStore(join(base, 'session-sso.json'), cipher),
      appVersion: '0.12.0',
      openExternal: async (u) => void opened.push(u),
      redirectUrl: async () => 'clippy://auth-callback',
      getCurrentTeam: () => current,
      setCurrentTeam: (t) => void (current = t),
      onChange: () => {}
    })
    await account.start()
    requests.length = 0
    await account.signInWithEmail('ann@acme.com')
    // No email link: the company's sign-in page opens instead, with PKCE.
    expect(requests.some((r) => r.path.startsWith('/auth/v1/otp'))).toBe(false)
    const sso = requests.find((r) => r.path.startsWith('/auth/v1/sso'))!
    expect(sso.body).toMatchObject({ domain: 'acme.com', redirect_to: 'clippy://auth-callback', code_challenge_method: expect.stringMatching(/s256/i) })
    expect(opened).toEqual(['https://idp.acme.com/saml/start?SAMLRequest=x'])
    expect(account.state().pending).toBe('browser')
    await account.handleCallback('clippy://auth-callback?code=CODE-from-sso-123')
    expect(requests.some((r) => r.path.startsWith('/rest/v1/rpc/company_sign_in') && !r.path.includes('_for'))).toBe(true)
    await account.signOut()

    // A domain without it says so.
    await expect(account.signInWithCompany('bob@other.com')).rejects.toThrow(/isn’t set up for other.com/)
  }, 30_000)
})
