import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { FolderFiles, MAX_EDIT_BYTES, textHash } from '../src/main/files'
import { ChatStore } from '../src/main/chatStore'
import { commentsMessage } from '../src/shared/fileComments'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-edit-')))
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('editing files', () => {
  const folder = join(base, 'work')
  mkdirSync(join(folder, '.git'), { recursive: true })
  writeFileSync(join(folder, 'notes.md'), '# Notes\nfirst\n')
  writeFileSync(join(folder, 'run.sh'), 'echo hi\n')
  chmodSync(join(folder, 'run.sh'), 0o755)
  writeFileSync(join(folder, '.git', 'config'), '[core]\n')
  writeFileSync(join(folder, 'pic.bin'), Buffer.from([1, 0, 2]))
  writeFileSync(join(folder, 'big.txt'), 'x'.repeat(MAX_EDIT_BYTES + 1))
  writeFileSync(join(base, 'outside.md'), 'secret')
  const ff = new FolderFiles(folder)

  it('reads text files with a hash, and refuses what can’t be edited', () => {
    const f = ff.readText('notes.md')
    expect(f).toEqual({ path: 'notes.md', text: '# Notes\nfirst\n', hash: textHash('# Notes\nfirst\n') })
    expect(() => ff.readText('.git/config')).toThrow(/\.git/)
    expect(() => ff.readText('pic.bin')).toThrow(/text file/)
    expect(() => ff.readText('big.txt')).toThrow(/1 MB/)
    expect(() => ff.readText('../outside.md')).toThrow(/outside/)
    expect(() => ff.readText('')).toThrow()
  })

  it('saves in one step, keeping permissions, and leaves no temporary file', () => {
    const f = ff.readText('run.sh')
    const r = ff.writeText('run.sh', 'echo bye\n', f.hash)
    expect(r).toEqual({ ok: true, before: 'echo hi\n', hash: textHash('echo bye\n') })
    expect(readFileSync(join(folder, 'run.sh'), 'utf8')).toBe('echo bye\n')
    expect(statSync(join(folder, 'run.sh')).mode & 0o777).toBe(0o755)
    expect(readdirSync(folder).filter((n) => n.includes('.clippy-'))).toEqual([])
  })

  it('doesn’t overwrite a file that changed since it was opened, and returns its text', () => {
    const f = ff.readText('notes.md')
    writeFileSync(join(folder, 'notes.md'), '# Notes\nthe agent changed this\n')
    const r = ff.writeText('notes.md', '# Notes\nmine\n', f.hash)
    expect(r).toEqual({ ok: false, current: '# Notes\nthe agent changed this\n', currentHash: textHash('# Notes\nthe agent changed this\n') })
    expect(readFileSync(join(folder, 'notes.md'), 'utf8')).toBe('# Notes\nthe agent changed this\n')
    // Saving over it on purpose uses the current hash.
    expect(ff.writeText('notes.md', '# Notes\nmine\n', (r as { currentHash: string }).currentHash).ok).toBe(true)
    expect(() => ff.writeText('.git/config', 'x', textHash('[core]\n'))).toThrow(/\.git/)
    expect(() => ff.writeText('notes.md', 'x'.repeat(MAX_EDIT_BYTES + 1), 'h')).toThrow(/1 MB/)
  })
})

describe('your edits', () => {
  it('are kept per folder, newest first, and can be marked undone', () => {
    const s = new ChatStore(':memory:')
    s.recordUserEdit({ id: 'a', folder: '/f', path: 'a.md', before: '1', after: '2' }, 1)
    s.recordUserEdit({ id: 'b', folder: '/f', path: 'b.md', before: '3', after: '4' }, 2)
    s.recordUserEdit({ id: 'c', folder: '/g', path: 'c.md', before: '5', after: '6' }, 3)
    expect(s.userEdits('/f').map((e) => e.id)).toEqual(['b', 'a'])
    s.markUserEditUndone('a')
    expect(s.userEdit('a')).toMatchObject({ folder: '/f', undone: true, before: '1' })
  })
})

describe('comments for the agent', () => {
  it('become one message, each with the text it’s about', () => {
    expect(commentsMessage('report.md', [
      { quote: 'Q3 totals:   4,200', note: 'check these numbers' },
      { quote: 'x'.repeat(200), note: ' shorter please ' }
    ])).toBe(
      'I have 2 comments on report.md:\n1. Near “Q3 totals: 4,200”: check these numbers\n2. Near “' + 'x'.repeat(160) + '…”: shorter please\n\nPlease address each of them in the file.'
    )
    expect(commentsMessage('a.md', [{ quote: 'x', note: 'y' }])).toMatch(/^I have a comment on a\.md:[\s\S]*Please address it in the file\.$/)
  })
})
