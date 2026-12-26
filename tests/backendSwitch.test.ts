import { describe, expect, it } from 'vitest'
import { backendConfig, backendInputProblem, checkBackend, type BackendConfig } from '../src/main/backend/config'

// A fake legacy key: a JWT whose payload carries the role.
const jwt = (role: string): string =>
  ['e30', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'sig'].join('.')

const BUILT_IN: BackendConfig = { url: 'https://built-in.supabase.co', anonKey: 'sb_publishable_BuiltIn12345' }
const PUB = 'sb_publishable_AbCdEf123456_xyz'

describe('a Supabase project chosen in Settings', () => {
  it('wins over the built-in one when it can be used, and falls back when it can’t', () => {
    expect(backendConfig({ url: 'https://other.supabase.co/', key: PUB }, BUILT_IN)).toEqual({ url: 'https://other.supabase.co', anonKey: PUB })
    expect(backendConfig(null, BUILT_IN)).toBe(BUILT_IN)
    expect(backendConfig({ url: 'https://other.supabase.co', key: 'sb_secret_AbCdEf123456_xyz' }, BUILT_IN)).toBe(BUILT_IN)
    expect(backendConfig({ url: 'http://other.supabase.co', key: PUB }, BUILT_IN)).toBe(BUILT_IN)
    expect(backendConfig({ url: 'https://other.supabase.co', key: PUB }, null)?.url).toBe('https://other.supabase.co')
  })

  it('explains in plain words what’s wrong with what was typed', () => {
    expect(backendInputProblem('', PUB)).toMatch(/Enter the project’s address/)
    expect(backendInputProblem('abcd.supabase.co', PUB)).toMatch(/isn’t a web address/)
    expect(backendInputProblem('http://abcd.supabase.co', PUB)).toMatch(/https:\/\//)
    expect(backendInputProblem('https://abcd.supabase.co', ' ')).toMatch(/publishable key/)
    expect(backendInputProblem('https://abcd.supabase.co', 'sb_secret_AbCdEf123456_xyz')).toMatch(/secret key/)
    expect(backendInputProblem('https://abcd.supabase.co', jwt('service_role'))).toMatch(/secret key/)
    expect(backendInputProblem('https://abcd.supabase.co', 'hello')).toMatch(/isn’t a publishable key/)
    expect(backendInputProblem('https://abcd.supabase.co', PUB)).toBeNull()
    expect(backendInputProblem('https://abcd.supabase.co', jwt('anon'))).toBeNull()
  })

  it('checks the project with its sign-in settings page and the key', async () => {
    const config: BackendConfig = { url: 'https://abcd.supabase.co', anonKey: PUB }
    const seen: { url: string; apikey: string | null }[] = []
    const answer = (status: number) =>
      (async (url: string, init?: RequestInit) => {
        seen.push({ url, apikey: new Headers(init?.headers).get('apikey') })
        return new Response('{}', { status })
      }) as unknown as typeof fetch
    expect(await checkBackend(config, answer(200))).toEqual({ ok: true, message: 'Connected to abcd.supabase.co.' })
    expect(seen[0]).toEqual({ url: 'https://abcd.supabase.co/auth/v1/settings', apikey: PUB })
    expect((await checkBackend(config, answer(401))).message).toMatch(/turned the key down/)
    expect((await checkBackend(config, answer(404))).message).toMatch(/doesn’t look like a Supabase project/)
    expect((await checkBackend(config, answer(500))).message).toMatch(/\(500\)/)
    const offline = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    expect(await checkBackend(config, offline)).toEqual({ ok: false, message: 'Couldn’t reach abcd.supabase.co. Check the address, and that you’re online.' })
  })
})
