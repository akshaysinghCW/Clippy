// Connectors (Stage 15): MCP servers the agent can use. Kept free of Electron
// and the DOM so it can be unit-tested and shared with the UI.
//
// - A local connector is a program on this Mac (MCP over stdio). It runs with
//   your permissions, outside the sandbox, so it's only started after you've
//   seen and accepted its exact command.
// - A remote connector is an https URL (Streamable HTTP, or SSE), with no
//   sign-in, an API key sent as a header, or OAuth sign-in in the browser.
// - Secrets (environment values, API keys, OAuth tokens) are kept apart from
//   these definitions, encrypted with the Keychain, and never shared.

export type ConnectorKind = 'local' | 'remote'
export type RemoteTransport = 'http' | 'sse'
export type RemoteAuth = 'none' | 'header' | 'oauth'

export interface ConnectorDef {
  /** Short id: lowercase letters, digits and dashes. Tools are named mcp__<id>__<tool>. */
  id: string
  name: string
  kind: ConnectorKind
  /** Local: the program and its arguments. */
  command?: string
  args?: string[]
  /** Local: names of environment variables it needs (their values are secrets). */
  envNames?: string[]
  /** Remote. */
  url?: string
  transport?: RemoteTransport
  auth?: RemoteAuth
  /** For auth "header": the header to send the key in, such as "Authorization" or "X-API-Key". */
  headerName?: string
}

export interface ConnectorTool {
  name: string
  title: string
  description: string
  /** The server says the tool only reads (MCP's readOnlyHint). Unknown counts as not read-only. */
  readOnly: boolean
}

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/
/** Headers a connector key can't be sent in (they'd interfere with the connection itself). */
const RESERVED_HEADERS = new Set(['host', 'content-length', 'content-type', 'cookie', 'connection', 'transfer-encoding'])

/** A connector id from its name: "GitHub Issues" → "github-issues". */
export function connectorId(name: string): string {
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  if (RESERVED_IDS.has(id)) return `${id}-connector`
  return id || 'connector'
}

/** Names the app's own tools use (mcp__computer__*, mcp__email__*, and Stage 45's mcp__data__*): a new connector can't take them, and an old one with such a name isn't started. */
export const RESERVED_IDS: ReadonlySet<string> = new Set(['computer', 'email', 'data'])

/**
 * Split a command line the way a shell would, for simple cases: spaces
 * separate words, and single or double quotes keep spaces in a word. Pipes,
 * redirections and variables aren't supported (they'd need a shell).
 */
export function splitCommand(line: string): string[] {
  const words: string[] = []
  let cur = ''
  let quote: '"' | "'" | null = null
  let started = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (quote) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && i + 1 < line.length) cur += line[++i]
      else cur += c
    } else if (c === '"' || c === "'") {
      quote = c
      started = true
    } else if (c === '\\' && i + 1 < line.length) {
      cur += line[++i]
      started = true
    } else if (/\s/.test(c)) {
      if (started) words.push(cur)
      cur = ''
      started = false
    } else if ('|&;<>$`'.includes(c)) {
      throw new Error(`The command can't use "${c}". Give the program and its arguments only (no pipes, redirections or variables).`)
    } else {
      cur += c
      started = true
    }
  }
  if (quote) throw new Error('A quote in the command isn’t closed.')
  if (started) words.push(cur)
  return words
}

/** Check a definition from the UI or the team. Throws with an explanation if it isn't usable. */
export function validateConnector(raw: unknown): ConnectorDef {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!name || name.length > 60) throw new Error('Give the connector a name (up to 60 characters).')
  const id = typeof r.id === 'string' && r.id ? r.id : connectorId(name)
  if (!ID.test(id)) throw new Error('Invalid connector id.')
  if (r.kind === 'local') {
    const command = typeof r.command === 'string' ? r.command.trim() : ''
    if (!command || command.length > 500) throw new Error('Give the program to run.')
    const args = Array.isArray(r.args) ? r.args.filter((a): a is string => typeof a === 'string') : []
    if (args.length > 50 || args.some((a) => a.length > 1000)) throw new Error('Too many or too long arguments.')
    const envNames = Array.isArray(r.envNames) ? r.envNames.filter((n): n is string => typeof n === 'string') : []
    const bad = envNames.find((n) => !ENV_NAME.test(n) || /^(ANTHROPIC_|CLAUDE)/.test(n))
    if (bad) throw new Error(`"${bad}" can't be used as an environment variable name here.`)
    return { id, name, kind: 'local', command, args, envNames: [...new Set(envNames)] }
  }
  if (r.kind === 'remote') {
    let url: URL
    try {
      url = new URL(String(r.url ?? ''))
    } catch {
      throw new Error('Give the connector’s full https address.')
    }
    if (url.protocol !== 'https:') throw new Error('Remote connectors must use https.')
    if (url.username || url.password) throw new Error('Don’t put a user name or password in the address; use the sign-in options instead.')
    const transport: RemoteTransport = r.transport === 'sse' ? 'sse' : 'http'
    const auth: RemoteAuth = r.auth === 'header' || r.auth === 'oauth' ? r.auth : 'none'
    const headerName = auth === 'header' ? String(r.headerName ?? 'Authorization').trim() : undefined
    if (headerName !== undefined && (!HEADER_NAME.test(headerName) || RESERVED_HEADERS.has(headerName.toLowerCase()))) {
      throw new Error('That header name can’t be used for the key.')
    }
    return { id, name, kind: 'remote', url: url.toString(), transport, auth, ...(headerName ? { headerName } : {}) }
  }
  throw new Error('A connector is either a local program or a remote address.')
}

/** The connector and tool a tool name refers to ("mcp__github__list_issues"), or null if it isn't a connector tool. */
export function parseToolName(name: string): { connectorId: string; tool: string } | null {
  const m = /^mcp__([a-z0-9-]+)__(.+)$/.exec(name)
  return m ? { connectorId: m[1]!, tool: m[2]! } : null
}

/** "list_open_issues" → "list open issues". */
export function humanToolName(tool: string): string {
  return tool.replace(/[_-]+/g, ' ').trim()
}

/**
 * Environment variables a local connector must never see. The CLI already
 * removes credentials; these are its own session channel and identifiers.
 */
export const HIDDEN_FROM_CONNECTORS = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDECODE',
  'CLAUDE_AGENT_SDK_CLIENT_APP',
  'CLAUDE_AGENT_SDK_VERSION',
  'CLAUDE_PROJECT_DIR',
  'CLAUDE_CONFIG_DIR'
]

/** Start a local connector through /usr/bin/env, so it doesn't inherit the variables above. */
export function wrappedCommand(def: ConnectorDef): { command: string; args: string[] } {
  if (def.kind !== 'local' || !def.command) throw new Error('Not a local connector.')
  return { command: '/usr/bin/env', args: [...HIDDEN_FROM_CONNECTORS.flatMap((n) => ['-u', n]), def.command, ...(def.args ?? [])] }
}

/** A definition as one readable line, for confirmations ("npx -y @modelcontextprotocol/server-github"). */
export function describeCommand(def: ConnectorDef): string {
  const quote = (w: string): string => (/[\s'"]/.test(w) ? JSON.stringify(w) : w)
  return [def.command ?? '', ...(def.args ?? [])].map(quote).join(' ')
}

/** True if two definitions would run something different (a changed command, address or sign-in method). */
export function definitionChanged(a: ConnectorDef, b: ConnectorDef): boolean {
  const key = (d: ConnectorDef): string =>
    JSON.stringify([d.kind, d.command, d.args ?? [], d.envNames ?? [], d.url, d.transport, d.auth, d.headerName])
  return key(a) !== key(b)
}
