import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AccountService, parseCallback, parseLatest } from '../src/main/backend/account'
import { parseBackendConfig } from '../src/main/backend/config'
import { LoopbackCallback } from '../src/main/backend/loopback'
import { EncryptedSessionStore, type Cipher } from '../src/main/backend/sessionStore'
import { inviteCodeFrom, inviteLink, parseDeepLink } from '../src/shared/deepLink'
import { isNewer, isVersion } from '../src/shared/version'

// Reversible stand-in for safeStorage: "encrypts" by reversing and tagging, so plaintext never lands on disk as-is.
const cipher: Cipher = {
  available: () => true,
  encrypt: (t) => Buffer.from(`enc:${[...t].reverse().join('')}`),
  decrypt: (b) => {
    const s = b.toString()
    if (!s.startsWith('enc:')) throw new Error('bad')
    return [...s.slice(4)].reverse().join('')
  }
}

let base: string
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-account-')))
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('sign-in callbacks', () => {
  it('reads the code, or the error, from the browser coming back', () => {
    expect(parseCallback('clippy://auth-callback?code=abcDEF123-._~xyz')).toEqual({ code: 'abcDEF123-._~xyz' })
    expect(parseCallback('http://127.0.0.1:48217/auth-callback?code=abcdefgh1234')).toEqual({ code: 'abcdefgh1234' })
    expect(parseCallback('clippy://auth-callback#error=access_denied&error_description=Email+link+is+invalid')).toEqual({
      error: 'Email link is invalid'
    })
    expect(parseCallback('clippy://auth-callback?code=<script>')).toBeNull()
    expect(parseCallback('clippy://auth-callback')).toBeNull()
    expect(parseCallback('nonsense')).toBeNull()
  })

  it('ignores a callback when no sign-in is in progress (a link from anywhere else does nothing)', async () => {
    let changes = 0
    const account = new AccountService({
      config: { url: 'https://example.invalid', anonKey: 'x'.repeat(40) },
      store: new EncryptedSessionStore(join(base, 'session.json'), cipher),
      appVersion: '0.12.0',
      openExternal: async () => {},
      redirectUrl: async () => 'clippy://auth-callback',
      getCurrentTeam: () => null,
      setCurrentTeam: () => {},
      onChange: () => changes++
    })
    await account.handleCallback('clippy://auth-callback?code=attackerscode123')
    expect(account.state()).toMatchObject({ signedIn: false, pending: null, error: null })
    expect(changes).toBe(0)
  })
})

describe('update notices', () => {
  it('accepts a well-formed latest.json only', () => {
    expect(parseLatest({ version: '0.12.0', file: 'Clippy-0.12.0-arm64.dmg', notes: 'Teams' })).toEqual({
      version: '0.12.0',
      file: 'Clippy-0.12.0-arm64.dmg',
      notes: 'Teams'
    })
    expect(parseLatest({ version: '0.12', file: 'x.dmg' })).toBeNull()
    expect(parseLatest({ version: '0.12.0', file: '../../evil.dmg' })).toBeNull()
    expect(parseLatest({ version: '0.12.0', file: 'evil.sh' })).toBeNull()
    expect(parseLatest(null)).toBeNull()
    // Or a download link elsewhere, https only.
    expect(parseLatest({ version: '0.12.0', url: 'https://drive.example.com/Clippy.dmg' })).toEqual({
      version: '0.12.0',
      notes: '',
      url: 'https://drive.example.com/Clippy.dmg'
    })
    expect(parseLatest({ version: '0.12.0', url: 'http://drive.example.com/x.dmg' })).toBeNull()
    expect(parseLatest({ version: '0.12.0', url: 'javascript:alert(1)' })).toBeNull()
  })

  it('compares versions numerically', () => {
    expect(isNewer('0.12.0', '0.11.1')).toBe(true)
    expect(isNewer('0.10.0', '0.9.9')).toBe(true)
    expect(isNewer('0.11.0', '0.11.0')).toBe(false)
    expect(isNewer('0.11.0', '0.12.0')).toBe(false)
    expect(isNewer('1.0', '0.1.0')).toBe(false)
    expect(isVersion('0.12.0')).toBe(true)
  })
})

describe('backend config', () => {
  const jwt = (role: string): string =>
    ['{"alg":"HS256","typ":"JWT"}', JSON.stringify({ iss: 'supabase', ref: 'abc', role, iat: 1, exp: 2 })]
      .map((p) => Buffer.from(p).toString('base64url'))
      .concat('signature')
      .join('.')

  it('accepts public keys: new publishable keys and legacy anon JWTs', () => {
    expect(parseBackendConfig('https://abc.supabase.co/', 'sb_publishable_AbCdEf123456_xyz')).toEqual({
      url: 'https://abc.supabase.co',
      anonKey: 'sb_publishable_AbCdEf123456_xyz'
    })
    expect(parseBackendConfig('https://abc.supabase.co', jwt('anon'))?.anonKey).toBe(jwt('anon'))
  })

  it('refuses secret keys of both kinds, even though a legacy one never says service_role in plain text', () => {
    expect(parseBackendConfig('https://abc.supabase.co', 'sb_secret_AbCdEf123456_xyz')).toBeNull()
    const serviceRole = jwt('service_role')
    expect(serviceRole).not.toContain('service_role')
    expect(parseBackendConfig('https://abc.supabase.co', serviceRole)).toBeNull()
    expect(parseBackendConfig('https://abc.supabase.co', jwt('authenticated'))).toBeNull()
  })

  it('needs an https URL and something that is actually a key', () => {
    expect(parseBackendConfig('http://abc.supabase.co', 'sb_publishable_AbCdEf123456_xyz')).toBeNull()
    expect(parseBackendConfig('https://abc.supabase.co', 'x'.repeat(40))).toBeNull()
    expect(parseBackendConfig('https://abc.supabase.co', 'sb_publishable_')).toBeNull()
    expect(parseBackendConfig('https://abc.supabase.co', 'a.notbase64json.c')).toBeNull()
    expect(parseBackendConfig(undefined, undefined)).toBeNull()
  })
})

describe('EncryptedSessionStore', () => {
  it('keeps values encrypted on disk, and forgets them on sign-out', () => {
    const path = join(base, 'session.json')
    const store = new EncryptedSessionStore(path, cipher)
    store.setItem('clippy-auth', '{"access_token":"secret-token"}')
    expect(readFileSync(path, 'utf8')).not.toContain('secret-token')
    expect(new EncryptedSessionStore(path, cipher).getItem('clippy-auth')).toBe('{"access_token":"secret-token"}')
    store.removeItem('clippy-auth')
    expect(store.getItem('clippy-auth')).toBeNull()
    store.setItem('a', '1')
    store.clear()
    expect(() => readFileSync(path)).toThrow()
  })

  it('treats an unreadable value as signed out', () => {
    const path = join(base, 'session.json')
    new EncryptedSessionStore(path, cipher).setItem('k', 'v')
    const other: Cipher = { ...cipher, decrypt: () => { throw new Error('different Keychain item') } }
    expect(new EncryptedSessionStore(path, other).getItem('k')).toBeNull()
  })
})

describe('LoopbackCallback', () => {
  it('answers only its one path, hands over the full URL, and stops', async () => {
    const seen: string[] = []
    const cb = new LoopbackCallback((u) => seen.push(u), 48299)
    const url = await cb.start()
    expect(url).toBe('http://127.0.0.1:48299/auth-callback')
    expect((await fetch('http://127.0.0.1:48299/other')).status).toBe(404)
    const res = await fetch(`${url}?code=abcdefgh1234`)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('go back to Clippy')
    expect(seen).toEqual(['http://127.0.0.1:48299/auth-callback?code=abcdefgh1234'])
    cb.stop()
    await expect(fetch(url)).rejects.toThrow()
  })
})

describe('invite links', () => {
  const code = '0123456789abcdef0123456789abcdef01234567'
  it('makes and reads invite links and bare codes', () => {
    expect(inviteLink(code)).toBe(`clippy://join?code=${code}`)
    expect(parseDeepLink(inviteLink(code))).toEqual({ kind: 'join-team', code })
    expect(inviteCodeFrom(`  ${inviteLink(code)} `)).toBe(code)
    expect(inviteCodeFrom(code.toUpperCase())).toBe(code)
    expect(inviteCodeFrom('clippy://join?code=short')).toBeNull()
    expect(parseDeepLink('clippy://auth-callback?code=x')).toEqual({ kind: 'auth-callback', url: 'clippy://auth-callback?code=x' })
  })
})
