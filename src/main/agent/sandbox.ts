// Shell commands (the Bash tool) run inside the SDK's sandbox. Kept free of
// Electron so it can be unit-tested.
//
// What the sandbox allows:
// - Writes: the working folder, plus the system temp folders the sandbox
//   always allows (/tmp, /var/tmp). Everything else is read-only.
// - Reads: everywhere except the folders listed in `privateReadPaths`; inside
//   the app's data, only the skills library and the tools folder.
// - Package installs (npm -g, pip --user) go to the app's tools folder.
// - Network: none by default. In "ask" mode, each new host shows an approval
//   card (the SDK sends these to canUseTool as `SandboxNetworkAccess`).
// - Commands can't opt out of the sandbox, and never see the API key.

import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SandboxSettings } from '@anthropic-ai/claude-agent-sdk'
import type { NetworkMode } from '@shared/types'

export const SHELL_TOOL = 'Bash'

/** The name the SDK uses for a sandboxed command's network request. */
export const NETWORK_REQUEST = 'SandboxNetworkAccess'

/** Environment variables shell commands must never see. */
export const SECRET_ENV_VARS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'] as const

/**
 * Folders shell commands can't read even though reads are otherwise open:
 * credentials, and the app's own data (the stored key, chat transcripts).
 */
export function privateReadPaths(appDataDir: string, home: string = homedir()): string[] {
  return [
    appDataDir,
    join(home, '.ssh'),
    join(home, '.aws'),
    join(home, '.gnupg'),
    join(home, '.claude'),
    join(home, '.config', 'gh'),
    join(home, '.docker'),
    join(home, '.kube'),
    join(home, '.netrc'),
    join(home, '.npmrc'),
    join(home, 'Library', 'Keychains')
  ]
}

export interface SandboxOptions {
  network: NetworkMode
  appDataDir: string
  /** App folders inside `appDataDir` that commands may still read (the skills library, the tools folder). */
  readable?: string[]
  /** App folders commands may write to (the tools folder, for package installs). */
  writable?: string[]
  /** Hosts the team blocks: never reachable, even when the user allows network access. */
  deniedHosts?: string[]
  home?: string
}

export function sandboxSettings(opts: SandboxOptions): SandboxSettings {
  return {
    enabled: true,
    // Never fall back to running commands unsandboxed.
    failIfUnavailable: true,
    allowUnsandboxedCommands: false,
    // Commands still go through the app's approval cards.
    autoAllowBashIfSandboxed: false,
    network:
      opts.network === 'off'
        ? { allowedDomains: [], strictAllowlist: true, allowLocalBinding: false }
        : { allowedDomains: [], allowLocalBinding: false, ...(opts.deniedHosts?.length ? { deniedDomains: opts.deniedHosts } : {}) },
    filesystem: {
      denyRead: privateReadPaths(opts.appDataDir, opts.home),
      allowRead: [...(opts.readable ?? []), ...(opts.writable ?? [])],
      allowWrite: opts.writable ?? [],
      // Readable app folders (the skills library) are never writable, whatever else allows it.
      denyWrite: opts.readable ?? []
    },
    credentials: { envVars: SECRET_ENV_VARS.map((name) => ({ name, mode: 'deny' as const })) }
  }
}

/** Reasons a Bash call is refused before it reaches the sandbox, or null if it may go ahead. */
export function shellInputProblem(input: Record<string, unknown>): string | null {
  if (typeof input.command !== 'string' || !input.command.trim()) return 'Refused: the command is empty.'
  if (input.dangerouslyDisableSandbox === true) {
    return 'Refused: commands always run in the sandbox in this app. Run it without dangerouslyDisableSandbox.'
  }
  if (input.run_in_background === true) {
    return 'Refused: background commands aren\'t supported in this app. Run the command in the foreground.'
  }
  return null
}
