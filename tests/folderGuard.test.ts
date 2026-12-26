import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkToolCall, globStaticPrefix, isInside, isRiskyPattern, realResolve } from '../src/main/folderGuard'

let base: string
let root: string
let outside: string

beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-guard-')))
  root = join(base, 'work')
  outside = join(base, 'outside')
  mkdirSync(join(root, 'sub'), { recursive: true })
  mkdirSync(outside)
  writeFileSync(join(root, 'notes.md'), 'hi')
  writeFileSync(join(outside, 'secret.txt'), 'secret')
  symlinkSync(outside, join(root, 'escape-link'))
  symlinkSync(join(root, 'sub'), join(root, 'inner-link'))
})

afterAll(() => rmSync(base, { recursive: true, force: true }))

const ok = (tool: string, input: unknown) => expect(checkToolCall(root, tool, input).ok).toBe(true)
const refused = (tool: string, input: unknown) => expect(checkToolCall(root, tool, input).ok).toBe(false)

describe('isInside', () => {
  it('accepts the root and children, rejects siblings and parents', () => {
    expect(isInside('/a/b', '/a/b')).toBe(true)
    expect(isInside('/a/b', '/a/b/c/d')).toBe(true)
    expect(isInside('/a/b', '/a/bc')).toBe(false)
    expect(isInside('/a/b', '/a')).toBe(false)
    expect(isInside('/a/b', '/a/b/../c')).toBe(false)
  })
  it('accepts names that merely start with two dots', () => {
    expect(isInside('/a/b', '/a/b/..hidden')).toBe(true)
  })
})

describe('realResolve', () => {
  it('follows symlinks', () => {
    expect(realResolve('escape-link/secret.txt', root)).toBe(join(outside, 'secret.txt'))
  })
  it('handles files that do not exist yet', () => {
    expect(realResolve('sub/new/file.txt', root)).toBe(join(root, 'sub', 'new', 'file.txt'))
  })
  it('expands ~', () => {
    expect(realResolve('~/x.txt', root).startsWith(realpathSync(homedir()))).toBe(true)
  })
})

describe('checkToolCall: file tools', () => {
  it('allows paths inside the folder, absolute or relative', () => {
    ok('Read', { file_path: join(root, 'notes.md') })
    ok('Read', { file_path: 'notes.md' })
    ok('Write', { file_path: join(root, 'sub', 'new.md'), content: 'x' })
    ok('Edit', { file_path: join(root, 'inner-link', 'x.md'), old_string: 'a', new_string: 'b' })
  })
  it('refuses paths outside the folder', () => {
    refused('Read', { file_path: join(outside, 'secret.txt') })
    refused('Read', { file_path: '../outside/secret.txt' })
    refused('Write', { file_path: '/etc/hosts', content: 'x' })
    refused('Read', { file_path: '~/.ssh/id_rsa' })
  })
  it('refuses escapes through a symlink inside the folder', () => {
    refused('Read', { file_path: join(root, 'escape-link', 'secret.txt') })
    refused('Write', { file_path: 'escape-link/new.txt', content: 'x' })
  })
  it('explains the refusal', () => {
    const r = checkToolCall(root, 'Read', { file_path: '/etc/hosts' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toContain('outside the working folder')
  })
})

describe('checkToolCall: search tools', () => {
  it('allows searches inside the folder', () => {
    ok('Glob', { pattern: '**/*.md' })
    ok('Glob', { pattern: 'sub/*.md' })
    ok('Glob', { pattern: '*.md', path: join(root, 'sub') })
    ok('Grep', { pattern: 'TODO' })
    ok('Grep', { pattern: '\\.\\./', path: 'sub', glob: '*.ts' })
  })
  it('refuses searches that reach outside', () => {
    refused('Glob', { pattern: '/etc/*' })
    refused('Glob', { pattern: '../outside/*' })
    refused('Glob', { pattern: '**/*', path: outside })
    refused('Glob', { pattern: 'escape-link/*' })
    refused('Glob', { pattern: '{../outside/*,x}' })
    refused('Glob', { pattern: '{/etc/*,x}' })
    refused('Glob', { pattern: '~/Documents/*' })
    refused('Grep', { pattern: 'x', path: '/etc' })
    refused('Grep', { pattern: 'x', glob: '../**/*' })
  })
})

describe('checkToolCall: tool list', () => {
  it('allows task tools, which have no paths', () => {
    ok('TaskCreate', { subject: 'a', description: 'b' })
    ok('TaskUpdate', { taskId: '1', status: 'completed' })
  })
  it('refuses tools that are not enabled', () => {
    refused('Bash', { command: 'ls' })
    refused('WebFetch', { url: 'https://example.com' })
    refused('NotebookEdit', { notebook_path: 'a.ipynb' })
  })
})

describe('glob helpers', () => {
  it('finds the static prefix', () => {
    expect(globStaticPrefix('src/**/*.ts')).toBe('src')
    expect(globStaticPrefix('/etc/*')).toBe('/etc')
    expect(globStaticPrefix('*.md')).toBe('')
    expect(globStaticPrefix('/*')).toBe('/')
  })
  it('flags risky patterns', () => {
    expect(isRiskyPattern('../x')).toBe(true)
    expect(isRiskyPattern('a/../../x')).toBe(true)
    expect(isRiskyPattern('{a,/etc}')).toBe(true)
    expect(isRiskyPattern('{a,~/x}')).toBe(true)
    expect(isRiskyPattern('**/*.md')).toBe(false)
    expect(isRiskyPattern('..hidden/*')).toBe(false)
  })
})
