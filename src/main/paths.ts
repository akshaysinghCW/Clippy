// Folders the app owns, all under its user-data folder
// (~/Library/Application Support/Clippy).

import { createRequire } from 'node:module'
import { join, sep } from 'node:path'
import { app } from 'electron'

/** The agent's own config folder (CLAUDE_CONFIG_DIR), kept apart from the user's ~/.claude. */
export function agentConfigDir(): string {
  return join(app.getPath('userData'), 'agent-config')
}

/** Where the SDK writes plan files in plan mode. */
export function plansDir(): string {
  return join(agentConfigDir(), 'plans')
}

/** The skills library, laid out as a local plugin. */
export function skillsRoot(): string {
  return join(app.getPath('userData'), 'skills')
}

/** Where sandboxed commands install packages (npm -g, pip --user), so installs last between runs. */
export function toolsDir(): string {
  return join(app.getPath('userData'), 'agent-tools')
}

/** The agent's memory file, loaded into every chat. */
export function memoryFile(): string {
  return join(app.getPath('userData'), 'memory.md')
}

/**
 * The Claude Code CLI binary the SDK runs. In development the SDK finds it
 * itself; in the packaged app it lives in `app.asar.unpacked` (a process can't
 * be started from inside the archive), so it's given explicitly.
 */
export function claudeExecutable(): string | undefined {
  if (!app.isPackaged) return undefined
  const require = createRequire(import.meta.url)
  const inArchive = require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`)
  return inArchive.replace(`${sep}app.asar${sep}`, `${sep}app.asar.unpacked${sep}`)
}
