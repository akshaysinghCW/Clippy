import { describe, expect, it } from 'vitest'
import { cleanReport, diagnosticsText, scrubSecrets, stillPrivate } from '../src/shared/problemReport'

describe('scrubbing', () => {
  it('removes keys, tokens and passwords, and says what', () => {
    const s = scrubSecrets(
      [
        'key sk-ant-' + 'api03-abcdefghijklmnopqrstuvwxyz0123456789 used', // split, so the handover check doesn't take it for a real key
        'Authorization: Bearer opaque0123456789token',
        'session eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl',
        'connector env GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123',
        'password: hunter22',
        '{"client_secret": "s3cr3t-value"}',
        'callback clippy://auth-callback?code=abcdef123456&state=x',
        'sb_secret_abcdefghijklmnop and scim_0123456789abcdef0123456789abcdef'
      ].join('\n')
    )
    expect(s.text).not.toMatch(/sk-ant-api03|eyJhbGci|opaque0123|ghp_abc|hunter22|s3cr3t|abcdef123456|sb_secret_abc|scim_0123/)
    expect(s.text).toContain('[removed: an Anthropic API key]')
    expect(s.text).toContain('Authorization: Bearer [removed: a token]')
    expect(s.text).toContain('password: [removed: a password or secret]')
    expect(s.text).toContain('code=[removed: a code in an address]&state=x')
    expect(s.removed.map((r) => r.reason)).toEqual(expect.arrayContaining(['an Anthropic API key', 'a sign-in token', 'a GitHub token', 'a Supabase key', 'a directory token']))
  })

  it('leaves ordinary text alone', () => {
    const t = '[agent] run finished in 2.3 s; 1,234 tokens; chat 9f1c2e3a-1111-4111-8111-111111111111; /Users/me/Work/report.csv'
    expect(scrubSecrets(t)).toEqual({ text: t, removed: [] })
  })

  it('flags what still looks private, without removing it', () => {
    expect(stillPrivate('signed in as ann@acme.com\nall good').map((f) => f.reason)).toEqual(['an email address'])
  })
})

describe('a report', () => {
  it('is checked and scrubbed again', () => {
    const r = cleanReport({ whatHappened: ' It crashed with sk-ant-abcdefghijklmnop1234 ', expected: '', diagnostics: 'App: 0.46.0', log: '  ', screenshot: null })
    expect(r).toEqual({ whatHappened: 'It crashed with [removed: an Anthropic API key]', expected: '', diagnostics: 'App: 0.46.0', log: null, screenshot: null })
    expect(() => cleanReport({ whatHappened: '  ' })).toThrow(/what happened/)
    expect(() => cleanReport({ whatHappened: 'x', screenshot: 'data:text/html;base64,AAAA' })).toThrow(/screenshot/)
  })

  it('has a diagnostics summary', () => {
    const t = diagnosticsText({
      appVersion: '0.46.0',
      electron: '44.7.0',
      macOS: '26.5',
      arch: 'arm64',
      databaseVersion: 18,
      features: { 'Signed in': true, Connectors: 2, 'Data tools in chats': false },
      recentErrors: ['[share] could not push: token=abcdefgh12345']
    })
    expect(t).toContain('App: Clippy 0.46.0')
    expect(t).toContain('- Signed in: on')
    expect(t).toContain('- Connectors: 2')
    expect(t).toContain('token=[removed: a password or secret]')
  })
})
