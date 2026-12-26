// "Test connection": connect to a connector the way the agent will, and list
// its tools (with whether each only reads, from MCP's readOnlyHint).

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { wrappedCommand, type ConnectorDef, type ConnectorTool } from '@shared/connectors'

const PROBE_TIMEOUT_MS = 30_000

function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`The connector didn’t answer in time (${what}).`)), PROBE_TIMEOUT_MS)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e))
    )
  })
}

export interface ProbeOptions {
  /** For a local connector: its environment values. */
  env?: Record<string, string>
  /** PATH to start a local connector with (so npx, uvx and similar are found). */
  path?: string
  /** For a remote connector: headers (an API key, or an OAuth bearer token). */
  headers?: Record<string, string>
  version: string
}

async function withClient<T>(def: ConnectorDef, opts: ProbeOptions, fn: (client: Client) => Promise<T>): Promise<T> {
  let transport: Transport
  if (def.kind === 'local') {
    const w = wrappedCommand(def)
    transport = new StdioClientTransport({
      command: w.command,
      args: w.args,
      env: { ...getDefaultEnvironment(), ...(opts.path ? { PATH: opts.path } : {}), ...(opts.env ?? {}) },
      stderr: 'ignore'
    })
  } else if (def.transport === 'sse') {
    transport = new SSEClientTransport(new URL(def.url!), { requestInit: { headers: opts.headers ?? {} } })
  } else {
    transport = new StreamableHTTPClientTransport(new URL(def.url!), { requestInit: { headers: opts.headers ?? {} } })
  }
  const client = new Client({ name: 'Clippy', version: opts.version })
  try {
    await withTimeout(client.connect(transport), 'connecting')
    return await fn(client)
  } finally {
    await client.close().catch(() => {})
  }
}

export async function listConnectorTools(def: ConnectorDef, opts: ProbeOptions): Promise<ConnectorTool[]> {
  return withClient(def, opts, async (client) => {
    const tools: ConnectorTool[] = []
    let cursor: string | undefined
    do {
      const page = await withTimeout(client.listTools(cursor ? { cursor } : {}), 'listing tools')
      for (const t of page.tools) {
        tools.push({
          name: t.name,
          title: (t.title ?? t.annotations?.title ?? t.name).slice(0, 120),
          description: (t.description ?? '').slice(0, 500),
          readOnly: t.annotations?.readOnlyHint === true
        })
      }
      cursor = page.nextCursor
    } while (cursor && tools.length < 500)
    return tools
  })
}

/** Longest tool answer a watcher looks at. */
const MAX_RESULT_CHARS = 200_000

/** Call one tool (Stage 33's watchers; the caller makes sure it only reads). Returns its text, or throws with its error. */
export async function callConnectorTool(def: ConnectorDef, opts: ProbeOptions, tool: string, args: Record<string, unknown>): Promise<string> {
  return withClient(def, opts, async (client) => {
    const r = (await withTimeout(client.callTool({ name: tool, arguments: args }), 'running the tool')) as {
      content?: { type: string; text?: string }[]
      structuredContent?: unknown
      isError?: boolean
    }
    const text = r.structuredContent !== undefined ? JSON.stringify(r.structuredContent) : (r.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n')
    if (r.isError) throw new Error(`The tool failed: ${text.slice(0, 500)}`)
    return text.slice(0, MAX_RESULT_CHARS)
  })
}
