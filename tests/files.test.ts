import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FolderFiles, uniqueName } from '../src/main/files'

let base: string
let root: string
let outside: string

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-files-')))
  root = join(base, 'work')
  outside = join(base, 'outside')
  mkdirSync(join(root, 'sub'), { recursive: true })
  mkdirSync(outside)
  writeFileSync(join(root, 'b.md'), '# hi')
  writeFileSync(join(root, 'a10.txt'), 'ten')
  writeFileSync(join(root, 'a2.txt'), 'two')
  writeFileSync(join(root, '.DS_Store'), 'x')
  writeFileSync(join(root, 'sub', 'inner.txt'), 'inner')
  writeFileSync(join(outside, 'secret.txt'), 'secret')
  symlinkSync(outside, join(root, 'escape'))
})

afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('FolderFiles.list', () => {
  it('lists folders first, then files in natural order, hiding .DS_Store', () => {
    const f = new FolderFiles(root)
    expect(f.list('').map((e) => [e.name, e.kind])).toEqual([
      ['sub', 'dir'],
      ['a2.txt', 'file'],
      ['a10.txt', 'file'],
      ['b.md', 'file'],
      ['escape', 'link']
    ])
    expect(f.list('sub').map((e) => e.path)).toEqual(['sub/inner.txt'])
  })

  it('refuses paths outside the folder, including through symlinks', () => {
    const f = new FolderFiles(root)
    expect(() => f.list('..')).toThrow('outside')
    expect(() => f.list('/etc')).toThrow('outside')
    expect(() => f.list('escape')).toThrow('outside')
    expect(() => f.resolve('escape/secret.txt')).toThrow('outside')
    expect(() => f.resolve('a\0b')).toThrow('Invalid')
    expect(() => f.resolveItem('')).toThrow()
  })
})

describe('FolderFiles.preview', () => {
  it('previews text, flags binary files, and inlines images', async () => {
    const f = new FolderFiles(root)
    expect(await f.preview('b.md')).toEqual({ kind: 'text', text: '# hi', truncated: false, size: 4 })
    writeFileSync(join(root, 'bin.dat'), Buffer.from([1, 0, 2]))
    expect(await f.preview('bin.dat')).toEqual({ kind: 'binary', size: 3 })
    writeFileSync(join(root, 'dot.png'), Buffer.from([0x89, 0x50]))
    expect(await f.preview('dot.png')).toMatchObject({ kind: 'image', dataUrl: 'data:image/png;base64,iVA=' })
    expect(await f.preview('sub')).toEqual({ kind: 'dir' })
  })

  it('asks the thumbnailer for documents, and survives it failing', async () => {
    const f = new FolderFiles(root)
    writeFileSync(join(root, 'doc.pdf'), '%PDF-1.4')
    expect(await f.preview('doc.pdf', async () => 'data:image/png;base64,AA==')).toMatchObject({ kind: 'document', thumbnail: 'data:image/png;base64,AA==' })
    expect(await f.preview('doc.pdf', async () => { throw new Error('no') })).toMatchObject({ kind: 'document', thumbnail: null })
  })

  it('truncates long text files', async () => {
    const f = new FolderFiles(root)
    writeFileSync(join(root, 'long.txt'), 'x'.repeat(300 * 1024))
    const p = await f.preview('long.txt')
    expect(p).toMatchObject({ kind: 'text', truncated: true })
    expect(p.kind === 'text' && p.text.length).toBe(256 * 1024)
  })
})

describe('FolderFiles.addFiles', () => {
  it('copies dropped files into the folder without overwriting', () => {
    const f = new FolderFiles(root)
    const src = join(outside, 'b.md')
    writeFileSync(src, 'dropped')
    expect(f.addFiles([src], '')).toEqual(['b 2.md'])
    expect(readFileSync(join(root, 'b.md'), 'utf8')).toBe('# hi')
    expect(readFileSync(join(root, 'b 2.md'), 'utf8')).toBe('dropped')
    expect(f.addFiles([join(outside, 'secret.txt')], 'sub')).toEqual(['sub/secret.txt'])
  })

  it('copies folders, but not into themselves or outside the working folder', () => {
    const f = new FolderFiles(root)
    expect(f.addFiles([outside], '')).toEqual(['outside'])
    expect(readFileSync(join(root, 'outside', 'secret.txt'), 'utf8')).toBe('secret')
    expect(() => f.addFiles([join(root, 'sub')], 'sub')).toThrow('into itself')
    expect(() => f.addFiles([join(outside, 'secret.txt')], '..')).toThrow('outside')
  })
})

describe('uniqueName', () => {
  it('numbers taken names, keeping the extension', () => {
    expect(uniqueName(root, 'new.txt')).toBe('new.txt')
    expect(uniqueName(root, 'b.md')).toBe('b 2.md')
    expect(uniqueName(root, 'sub')).toBe('sub 2')
  })
})
