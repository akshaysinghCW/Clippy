// The environment the agent process (the bundled Claude Code CLI) starts with.
// Kept free of Electron so it can be unit-tested.
//
// It's built from an allowlist, not a copy of our own environment. If the app
// was started from a shell inside another Claude Code session, that session's
// variables (CLAUDECODE, CLAUDE_CODE_SESSION_ID, its messaging socket, …)
// would otherwise make the agent behave as that session's child: it would add
// the parent's <system-reminder> notices to the user's messages and could talk
// to the parent session. Only what a normal process needs is passed on.

import { toolPaths, toolsPath } from './agentTools'

const ALLOWED_VARS = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'TMPDIR',
  'LANG',
  'TERM',
  'TZ',
  // Corporate proxies and certificates, so the API and allowed hosts stay reachable.
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR'
])

/** Locale variables (LC_ALL, LC_CTYPE, …) are passed on too. */
const ALLOWED_PREFIXES = ['LC_']

export interface AgentEnvOptions {
  apiKey: string
  configDir: string
  clientApp: string
  /**
   * Where sandboxed commands install packages (see agentTools.ts): its npm
   * wrappers come first on PATH, and NODE_PATH and pip's user folder point
   * into it, so installs work inside the sandbox and later commands find them.
   */
  toolsDir?: string
  /**
   * Development builds only: a stand-in for the Anthropic API on this Mac
   * (CLIPPY_DEV_API_URL), for trying the app end to end without a real key.
   * Anything but a loopback http address is ignored.
   */
  devApiUrl?: string
}

/** A loopback http(s) address, or null. */
export function loopbackUrl(raw: string | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    return (u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]') ? u.origin : null
  } catch {
    return null
  }
}

export function buildAgentEnv(
  base: Record<string, string | undefined>,
  opts: AgentEnvOptions
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(base)) {
    if (value === undefined) continue
    if (ALLOWED_VARS.has(name) || ALLOWED_PREFIXES.some((p) => name.startsWith(p))) env[name] = value
  }
  env.ANTHROPIC_API_KEY = opts.apiKey
  env.CLAUDE_AGENT_SDK_CLIENT_APP = opts.clientApp
  // Keep the app's sessions and config apart from the user's own ~/.claude.
  env.CLAUDE_CONFIG_DIR = opts.configDir
  // Strip credentials from the environment of commands the agent runs.
  env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB = '1'
  const dev = loopbackUrl(opts.devApiUrl)
  if (dev) env.ANTHROPIC_BASE_URL = dev
  if (opts.toolsDir) {
    const paths = toolPaths(opts.toolsDir)
    env.NODE_PATH = `${paths.npmGlobal}/lib/node_modules`
    env.PYTHONUSERBASE = paths.pythonUser
    env.PIP_CACHE_DIR = paths.pipCache
    env.PATH = toolsPath(paths, env.PATH)
  }
  return env
}
