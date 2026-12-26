import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseFrontmatter, PLUGIN_NAME, SkillLibrary } from '../src/main/skills'

let base: string

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-skills-test-')))
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

function skill(dir: string, id: string, front: string, extra: Record<string, string> = {}): void {
  mkdirSync(join(dir, id), { recursive: true })
  writeFileSync(join(dir, id, 'SKILL.md'), `---\n${front}\n---\n\n# ${id}\n`)
  for (const [name, body] of Object.entries(extra)) {
    mkdirSync(join(dir, id, name, '..'), { recursive: true })
    writeFileSync(join(dir, id, name), body)
  }
}

describe('parseFrontmatter', () => {
  it('reads plain, quoted and block values', () => {
    expect(
      parseFrontmatter('---\nname: docx\ndescription: "Use for \\"Word\\" docs"\nlicense: Proprietary. LICENSE.txt has complete terms\n---\nbody')
    ).toEqual({ name: 'docx', description: 'Use for "Word" docs', license: 'Proprietary. LICENSE.txt has complete terms' })
    expect(parseFrontmatter("---\nname: 'it''s'\ndescription: >\n  folded\n  text\n---")).toEqual({ name: "it's", description: 'folded text' })
    expect(parseFrontmatter('no front matter')).toEqual({})
  })
})

describe('SkillLibrary', () => {
  it('creates a plugin manifest and lists skills with their on/off state', () => {
    const lib = new SkillLibrary(join(base, 'lib'))
    lib.ensure()
    expect(JSON.parse(readFileSync(join(base, 'lib', '.claude-plugin', 'plugin.json'), 'utf8')).name).toBe(PLUGIN_NAME)
    skill(lib.skillsDir, 'pdf', 'name: pdf\ndescription: PDFs')
    skill(lib.skillsDir, 'docx', 'name: docx\ndescription: Word\nlicense: Proprietary')
    mkdirSync(join(lib.skillsDir, 'not-a-skill'))
    expect(lib.list(['docx'])).toEqual([
      { id: 'docx', name: 'docx', description: 'Word', license: 'Proprietary', enabled: true },
      { id: 'pdf', name: 'pdf', description: 'PDFs', license: undefined, enabled: false }
    ])
  })

  it('rewrites a manifest left over from the old app name', () => {
    const lib = new SkillLibrary(join(base, 'lib'))
    mkdirSync(join(base, 'lib', '.claude-plugin'), { recursive: true })
    writeFileSync(join(base, 'lib', '.claude-plugin', 'plugin.json'), '{"name":"agentdesk-skills"}')
    lib.ensure()
    expect(JSON.parse(readFileSync(join(base, 'lib', '.claude-plugin', 'plugin.json'), 'utf8')).name).toBe(PLUGIN_NAME)
  })

  it('gives the SDK plugin-qualified names for skills that are on and still present', () => {
    const lib = new SkillLibrary(join(base, 'lib'))
    lib.ensure()
    skill(lib.skillsDir, 'docx', 'name: docx')
    skill(lib.skillsDir, 'my-tool', 'name: My Tool')
    expect(lib.sdkNames(['docx', 'gone'])).toEqual([`${PLUGIN_NAME}:docx`])
    expect(lib.sdkNames(['my-tool'])).toEqual([`${PLUGIN_NAME}:my-tool`, `${PLUGIN_NAME}:My Tool`])
  })

  it('imports skill folders, replacing old copies and skipping symlinks', () => {
    const src = join(base, 'src')
    skill(src, 'docx', 'name: docx', { 'scripts/run.py': 'print(1)' })
    symlinkSync('/etc/hosts', join(src, 'docx', 'hosts-link'))
    mkdirSync(join(src, 'no-skill-md'))
    const lib = new SkillLibrary(join(base, 'lib'))
    lib.ensure()
    skill(lib.skillsDir, 'docx', 'name: docx', { 'old.txt': 'old' })
    expect(lib.importFrom(src)).toEqual(['docx'])
    expect(readFileSync(join(lib.skillsDir, 'docx', 'scripts', 'run.py'), 'utf8')).toBe('print(1)')
    expect(existsSync(join(lib.skillsDir, 'docx', 'old.txt'))).toBe(false)
    expect(existsSync(join(lib.skillsDir, 'docx', 'hosts-link'))).toBe(false)
    expect(existsSync(join(lib.skillsDir, 'no-skill-md'))).toBe(false)
  })

  it('refuses ids that could leave the library', () => {
    const lib = new SkillLibrary(join(base, 'lib'))
    lib.ensure()
    expect(() => lib.skillPath('../x')).toThrow('Invalid')
    expect(() => lib.skillPath('missing')).toThrow('isn')
  })

  it('downloads a repository tarball and adds the skills in it', async () => {
    const repo = join(base, 'skills-main')
    skill(join(repo, 'skills'), 'docx', 'name: docx\ndescription: Word')
    skill(join(repo, 'skills'), 'pdf', 'name: pdf')
    writeFileSync(join(repo, 'README.md'), 'not a skill')
    const tgz = join(base, 'repo.tgz')
    expect(spawnSync('/usr/bin/tar', ['-czf', tgz, '-C', base, 'skills-main']).status).toBe(0)
    const body = readFileSync(tgz)

    const lib = new SkillLibrary(join(base, 'lib'))
    const urls: string[] = []
    const added = await lib.downloadPublic(async (url) => {
      urls.push(url)
      return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) }
    })
    expect(urls).toEqual(['https://codeload.github.com/anthropics/skills/tar.gz/refs/heads/main'])
    expect(added.sort()).toEqual(['docx', 'pdf'])
    expect(lib.list([]).map((s) => s.id)).toEqual(['docx', 'pdf'])
  })

  it('reports a failed download', async () => {
    const lib = new SkillLibrary(join(base, 'lib'))
    await expect(lib.downloadPublic(async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }))).rejects.toThrow('404')
  })
})

describe('team skill archives', () => {
  it('packs a skill and installs it in another library, checking what\'s inside', () => {
    const personal = new SkillLibrary(join(base, 'personal'))
    personal.ensure()
    skill(personal.skillsDir, 'docx', 'name: docx\ndescription: Word', { 'scripts/run.py': 'print(1)' })
    symlinkSync('/etc/hosts', join(personal.skillsDir, 'docx', 'hosts-link'))
    const archive = personal.pack('docx')

    const team = new SkillLibrary(join(base, 'team'), 'clippy-team-skills')
    team.ensure()
    team.installArchive('docx', archive)
    expect(team.list([]).map((s) => s.id)).toEqual(['docx'])
    expect(readFileSync(join(team.skillsDir, 'docx', 'scripts', 'run.py'), 'utf8')).toBe('print(1)')
    expect(existsSync(join(team.skillsDir, 'docx', 'hosts-link'))).toBe(false)
    expect(team.sdkNames(['docx'])).toEqual(['clippy-team-skills:docx'])
    expect(JSON.parse(readFileSync(join(base, 'team', '.claude-plugin', 'plugin.json'), 'utf8')).name).toBe('clippy-team-skills')
    // An archive for a different skill than expected is refused.
    expect(() => team.installArchive('pdf', archive)).toThrow('expected skill')
    team.remove('docx')
    expect(team.ids()).toEqual([])
  })
})
