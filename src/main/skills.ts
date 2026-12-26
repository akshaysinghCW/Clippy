// The app's own skills library. Kept free of Electron so it can be
// unit-tested; the download goes through a fetch function the caller passes in.
//
// Skills live in one folder the app owns, laid out as a local plugin so the
// SDK can load it with `plugins`:
//
//   <root>/.claude-plugin/plugin.json
//   <root>/skills/<id>/SKILL.md (+ the skill's own files)
//
// Which skills are on is a list of ids kept in the app's settings; the SDK
// gets exactly those through its `skills` option. Nothing from ~/.claude is used.

import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SkillInfo } from '@shared/types'
import { isInside } from './folderGuard'

/** The plugin name the SDK sees; skills are addressed as `<PLUGIN_NAME>:<id>`. */
export const PLUGIN_NAME = 'clippy-skills'
/** The plugin name for skills a team publishes (Stage 14), kept apart from personal ones. */
export const TEAM_PLUGIN_NAME = 'clippy-team-skills'
/** Largest team skill archive (the team-skills bucket's limit). */
export const MAX_TEAM_SKILL_BYTES = 50 * 1024 * 1024

/** Anthropic's public skills repository, as a tarball of its main branch. */
export const PUBLIC_SKILLS_REPO = 'https://github.com/anthropics/skills'
export const PUBLIC_SKILLS_TARBALL = 'https://codeload.github.com/anthropics/skills/tar.gz/refs/heads/main'

const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024
const MAX_SKILL_BYTES = 50 * 1024 * 1024
const MAX_SKILL_FILES = 5000
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export type Fetch = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>

/**
 * Read a SKILL.md's front matter: simple `key: value` lines, quoted values,
 * and `>` / `|` block values. Enough for name, description and license.
 */
export function parseFrontmatter(text: string): Record<string, string> {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return {}
  const out: Record<string, string> = {}
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (line.trim() === '---') break
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (!m) continue
    const key = m[1]!
    let value = m[2]!.trim()
    if (value === '>' || value === '|' || value === '>-' || value === '|-') {
      const block: string[] = []
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1] ?? '')) block.push((lines[++i] ?? '').trim())
      value = block.join(value.startsWith('>') ? ' ' : '\n')
    } else if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      try {
        value = JSON.parse(value) as string
      } catch {
        value = value.slice(1, -1)
      }
    } else if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
      value = value.slice(1, -1).replace(/''/g, "'")
    }
    out[key] = value
  }
  return out
}

/**
 * Copy a skill folder, skipping symlinks (a skill can't point outside itself)
 * and refusing anything unreasonably large.
 */
function copySkill(src: string, dest: string): void {
  let bytes = 0
  let files = 0
  const walk = (from: string, to: string): void => {
    mkdirSync(to, { recursive: true })
    for (const d of readdirSync(from, { withFileTypes: true })) {
      const a = join(from, d.name)
      const b = join(to, d.name)
      const st = lstatSync(a)
      if (st.isSymbolicLink()) continue
      if (st.isDirectory()) walk(a, b)
      else if (st.isFile()) {
        bytes += st.size
        files += 1
        if (bytes > MAX_SKILL_BYTES || files > MAX_SKILL_FILES) throw new Error('That skill is too large to add.')
        copyFileSync(a, b)
      }
    }
  }
  walk(src, dest)
}

export class SkillLibrary {
  readonly root: string
  readonly skillsDir: string

  constructor(
    root: string,
    readonly pluginName: string = PLUGIN_NAME
  ) {
    this.root = root
    this.skillsDir = join(root, 'skills')
  }

  /**
   * Create the folder and its plugin manifest. The manifest is rewritten if
   * it's out of date (for example, a library from before the rename), since
   * the SDK addresses skills by the plugin name in it.
   */
  ensure(): void {
    mkdirSync(this.skillsDir, { recursive: true })
    const manifestDir = join(this.root, '.claude-plugin')
    const manifest = join(manifestDir, 'plugin.json')
    const wanted = JSON.stringify({ name: this.pluginName, description: 'Skills managed by the app.', version: '1.0.0' }, null, 2)
    const current = existsSync(manifest) ? readFileSync(manifest, 'utf8') : null
    if (current !== wanted) {
      mkdirSync(manifestDir, { recursive: true })
      writeFileSync(manifest, wanted)
    }
  }

  /** Every skill in the library, sorted by name. `enabled` comes from the app's settings. */
  list(enabled: readonly string[]): SkillInfo[] {
    if (!existsSync(this.skillsDir)) return []
    const on = new Set(enabled)
    const skills: SkillInfo[] = []
    for (const d of readdirSync(this.skillsDir, { withFileTypes: true })) {
      if (!d.isDirectory() || !ID.test(d.name)) continue
      const file = join(this.skillsDir, d.name, 'SKILL.md')
      if (!existsSync(file)) continue
      let meta: Record<string, string> = {}
      try {
        meta = parseFrontmatter(readFileSync(file, 'utf8'))
      } catch {
        // Unreadable SKILL.md: still list it, by folder name.
      }
      skills.push({
        id: d.name,
        name: meta.name || d.name,
        description: meta.description ?? '',
        license: meta.license || undefined,
        enabled: on.has(d.name)
      })
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name))
  }

  /** The names to pass as the SDK's `skills` option for these enabled ids. */
  sdkNames(enabled: readonly string[]): string[] {
    const names = new Set<string>()
    for (const s of this.list(enabled)) {
      if (!s.enabled) continue
      names.add(`${this.pluginName}:${s.id}`)
      if (s.name !== s.id) names.add(`${this.pluginName}:${s.name}`)
    }
    return [...names]
  }

  /**
   * Add every `<dir>/<id>/SKILL.md` skill found in `dir`, replacing older
   * copies of the same skills. Returns the ids added.
   */
  importFrom(dir: string): string[] {
    this.ensure()
    const added: string[] = []
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (!d.isDirectory() || !ID.test(d.name)) continue
      const src = join(dir, d.name)
      if (!existsSync(join(src, 'SKILL.md'))) continue
      // Copy next to the library first, then swap, so a failed copy leaves the old skill in place.
      const staging = join(this.root, `.staging-${d.name}`)
      rmSync(staging, { recursive: true, force: true })
      try {
        copySkill(src, staging)
        const target = join(this.skillsDir, d.name)
        rmSync(target, { recursive: true, force: true })
        renameSync(staging, target)
        added.push(d.name)
      } finally {
        rmSync(staging, { recursive: true, force: true })
      }
    }
    return added
  }

  /** The folder of one skill, checked to be inside the library. */
  skillPath(id: string): string {
    if (!ID.test(id)) throw new Error('Invalid skill.')
    const p = join(this.skillsDir, id)
    if (!existsSync(join(p, 'SKILL.md'))) throw new Error('That skill isn’t in the library.')
    return p
  }

  /** Pack one skill as a .tar.gz (symlinks are left out), to publish it to a team. */
  pack(id: string): Buffer {
    const dir = this.skillPath(id)
    const work = mkdtempSync(join(tmpdir(), 'clippy-pack-'))
    try {
      // Copy first (skipping symlinks and checking size), so the archive holds only plain files.
      copySkill(dir, join(work, id))
      const tar = spawnSync('/usr/bin/tar', ['-czf', '-', '-C', work, id], { maxBuffer: MAX_TEAM_SKILL_BYTES + 1, timeout: 60_000 })
      if (tar.status !== 0 || !tar.stdout) throw new Error('Couldn\u2019t pack the skill.')
      if (tar.stdout.length > MAX_TEAM_SKILL_BYTES) throw new Error('That skill is too large to share with the team (50 MB at most).')
      return tar.stdout
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }

  /**
   * Install a skill archive made by pack(): it must contain exactly the
   * skill `id`. Unpacked into an empty temporary folder; symlinks are skipped.
   */
  installArchive(id: string, data: Buffer): void {
    if (!ID.test(id)) throw new Error('Invalid skill.')
    const work = mkdtempSync(join(tmpdir(), 'clippy-skill-'))
    try {
      const archive = join(work, 'skill.tar.gz')
      const out = join(work, 'unpacked')
      mkdirSync(out)
      writeFileSync(archive, data)
      const tar = spawnSync('/usr/bin/tar', ['-xzf', archive, '-C', out], { encoding: 'utf8', timeout: 60_000 })
      if (tar.status !== 0) throw new Error('Couldn\u2019t unpack the skill.')
      const entries = readdirSync(out)
      if (entries.length !== 1 || entries[0] !== id || !existsSync(join(out, id, 'SKILL.md'))) {
        throw new Error('The skill archive doesn\u2019t contain the expected skill.')
      }
      this.importFrom(out)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }

  /** Remove a skill folder outright (team skills the team no longer publishes). */
  remove(id: string): void {
    if (!ID.test(id)) return
    rmSync(join(this.skillsDir, id), { recursive: true, force: true })
  }

  /** The ids of the skills in the library. */
  ids(): string[] {
    return this.list([]).map((s) => s.id)
  }

  /**
   * Download Anthropic's public skills and add them all (switched off).
   * The archive is unpacked into a new empty temporary folder, and only
   * skill folders are copied out of it.
   */
  async downloadPublic(fetchFn: Fetch, url = PUBLIC_SKILLS_TARBALL): Promise<string[]> {
    const res = await fetchFn(url)
    if (!res.ok) throw new Error(`The download failed (HTTP ${res.status}).`)
    const data = Buffer.from(await res.arrayBuffer())
    if (data.length > MAX_DOWNLOAD_BYTES) throw new Error('The download is larger than expected.')

    const work = mkdtempSync(join(tmpdir(), 'clippy-skills-'))
    try {
      const archive = join(work, 'skills.tar.gz')
      const out = join(work, 'unpacked')
      mkdirSync(out)
      writeFileSync(archive, data)
      // bsdtar refuses absolute paths and ".." entries unless -P is given.
      const tar = spawnSync('/usr/bin/tar', ['-xzf', archive, '-C', out], { encoding: 'utf8', timeout: 60_000 })
      if (tar.status !== 0) throw new Error(`Couldn’t unpack the download: ${tar.stderr || tar.error?.message || 'unknown error'}`)
      const skillsDir = findSkillsDir(out)
      if (!skillsDir) throw new Error('The download doesn’t contain a skills folder.')
      return this.importFrom(skillsDir)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }
}

/** The `skills/` folder inside an unpacked repository (`<repo>-<branch>/skills`), kept inside `root`. */
function findSkillsDir(root: string): string | null {
  const realRoot = realpathSync.native(root)
  for (const d of readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    const candidate = join(root, d.name, 'skills')
    if (existsSync(candidate) && lstatSync(candidate).isDirectory() && isInside(realRoot, realpathSync.native(candidate))) {
      return candidate
    }
  }
  return null
}
