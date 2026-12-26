import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listConnectorTools } from '../src/main/connectors/probe'

const fixture = join(__dirname, 'fixtures', 'mcpServer.cjs')

describe('listConnectorTools', () => {
  it('starts a local connector through /usr/bin/env and lists its tools, with read-only flags', async () => {
    const tools = await listConnectorTools(
      { id: 'fixture', name: 'Fixture', kind: 'local', command: process.execPath, args: [fixture], envNames: ['FIXTURE_TOKEN'] },
      { env: { FIXTURE_TOKEN: 'secret' }, path: process.env.PATH, version: '0.15.0' }
    )
    expect(tools).toEqual([
      { name: 'list_items', title: 'List items', description: 'Lists items', readOnly: true },
      { name: 'delete_item', title: 'delete_item', description: 'Deletes an item', readOnly: false },
      { name: 'env_check', title: 'env_check', description: 'Reports env', readOnly: true }
    ])
  }, 30_000)

  it('gives a local connector its own secrets but not the app\'s private variables', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
    const { wrappedCommand } = await import('../src/shared/connectors')
    const w = wrappedCommand({ id: 'fixture', name: 'Fixture', kind: 'local', command: process.execPath, args: [fixture] })
    // As the CLI does: the connector starts with the CLI's environment plus its own values.
    const env = { PATH: process.env.PATH ?? '', FIXTURE_TOKEN: 'secret', CLAUDE_CODE_MESSAGING_SOCKET: '/tmp/sock', CLAUDE_CODE_SESSION_ID: 'abc', ANTHROPIC_API_KEY: 'sk-ant-x' }
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(new StdioClientTransport({ command: w.command, args: w.args, env, stderr: 'ignore' }))
    const result = await client.callTool({ name: 'env_check', arguments: {} })
    await client.close()
    expect(JSON.parse((result.content as { text: string }[])[0]!.text)).toEqual(['FIXTURE_TOKEN'])
  }, 30_000)

  it('explains a connector that can\'t be started', async () => {
    await expect(
      listConnectorTools({ id: 'x', name: 'X', kind: 'local', command: '/nonexistent/program', args: [] }, { version: '1' })
    ).rejects.toThrow()
  }, 40_000)
})
