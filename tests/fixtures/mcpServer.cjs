// A tiny MCP server over stdio, for tests. Its "env_check" tool reports which
// environment variables it can see, so tests can check what connectors inherit.
let buf = ''
process.stdin.on('data', (c) => {
  buf += c
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i)
    buf = buf.slice(i + 1)
    if (!line.trim()) continue
    const msg = JSON.parse(line)
    const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n')
    if (msg.method === 'initialize') {
      reply({ protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } })
    } else if (msg.method === 'tools/list') {
      reply({
        tools: [
          { name: 'list_items', title: 'List items', description: 'Lists items', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
          { name: 'delete_item', description: 'Deletes an item', inputSchema: { type: 'object', properties: {} } },
          { name: 'env_check', description: 'Reports env', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } }
        ]
      })
    } else if (msg.method === 'tools/call') {
      const seen = ['FIXTURE_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_SESSION_ID'].filter((k) => process.env[k] !== undefined)
      reply({ content: [{ type: 'text', text: JSON.stringify(seen) }] })
    } else if (msg.id !== undefined) {
      reply({})
    }
  }
})
