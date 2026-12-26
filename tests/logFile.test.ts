import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { LogFile } from '../src/main/logFile'

const dir = mkdtempSync(join(tmpdir(), 'clippy-log-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the app log', () => {
  it('removes keys as it writes, and keeps recent errors', () => {
    const log = new LogFile(join(dir, 'a'))
    log.write('info', 'started with key %s', 'sk-ant-' + 'api03-abcdefghijklmnop0123456789')
    log.write('error', new Error('[share] could not push'))
    const text = readFileSync(join(dir, 'a', 'app.log'), 'utf8')
    expect(text).not.toContain('sk-ant-api03')
    expect(text).toContain('[removed: an Anthropic API key]')
    expect(log.recent()).toHaveLength(2 + (text.match(/\n {4}/g)?.length ?? 0))
    expect(log.recentErrors()[0]).toMatch(/^ERROR Error: \[share\] could not push/)
  })

  it('rotates small files, keeps two old ones, and forgets old days', () => {
    let now = Date.parse('2026-10-01T00:00:00Z')
    const log = new LogFile(join(dir, 'b'), { maxBytes: 200, keep: 2, maxAgeDays: 5, now: () => now })
    for (let i = 0; i < 30; i++) log.write('info', `line ${i} ${'x'.repeat(40)}`)
    expect(existsSync(join(dir, 'b', 'app.2.log'))).toBe(true)
    expect(existsSync(join(dir, 'b', 'app.3.log'))).toBe(false)
    expect(log.recent().at(-1)).toContain('line 29')
    now += 10 * 86_400_000
    log.write('warn', 'today')
    expect(log.recent().map((l) => l.slice(25))).toEqual(['WARN today'])
  })

  it('copies the console into it', () => {
    const log = new LogFile(join(dir, 'c'))
    const seen: unknown[] = []
    const fake = { log: (...a: unknown[]) => seen.push(a), info: () => {}, warn: () => {}, error: (...a: unknown[]) => seen.push(a) }
    log.capture(fake)
    fake.error('[imports] failed', 42)
    fake.log('[ui:error] Something broke')
    fake.log('[ui] loaded')
    expect(seen).toEqual([['[imports] failed', 42], ['[ui:error] Something broke'], ['[ui] loaded']])
    expect(log.recentErrors()).toEqual(['ERROR [imports] failed 42', 'INFO [ui:error] Something broke'])
  })
})
