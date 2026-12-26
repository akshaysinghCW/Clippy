import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ensureToolsDir, findOnPath, shellQuote, toolPaths, wrapperScript } from '../src/main/agent/agentTools'

let base: string
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-tools-')))
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('agent tools folder', () => {
  it('quotes paths with spaces and quotes for the shell', () => {
    expect(shellQuote("/Users/me/Application Support/it's")).toBe("'/Users/me/Application Support/it'\\''s'")
  })

  it('writes an npmrc and npm/npx wrappers that call the real binaries', () => {
    const fakeBin = join(base, 'fake-bin')
    mkdirSync(fakeBin)
    for (const n of ['npm', 'npx']) writeFileSync(join(fakeBin, n), '#!/bin/sh\n', { mode: 0o755 })
    const paths = toolPaths(join(base, 'Application Support', 'agent-tools'))
    ensureToolsDir(paths, `${paths.bin}:${fakeBin}`)
    expect(readFileSync(paths.npmrc, 'utf8')).toContain(`prefix=${paths.npmGlobal}\ncache=${paths.npmCache}\n`)
    const npm = readFileSync(join(paths.bin, 'npm'), 'utf8')
    expect(npm).toBe(wrapperScript(join(fakeBin, 'npm'), paths.npmrc))
    expect(npm).toContain(`--userconfig ${shellQuote(paths.npmrc)} "$@"`)
    expect(statSync(join(paths.bin, 'npx')).mode & 0o111).not.toBe(0)
  })

  it('never wraps its own wrapper', () => {
    const paths = toolPaths(join(base, 'tools'))
    mkdirSync(paths.bin, { recursive: true })
    writeFileSync(join(paths.bin, 'npm'), '#!/bin/sh\n', { mode: 0o755 })
    expect(findOnPath('npm', paths.bin, paths.bin)).toBeNull()
  })
})
