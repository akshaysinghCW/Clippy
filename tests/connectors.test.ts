import { describe, expect, it } from 'vitest'
import {
  connectorId, definitionChanged, describeCommand, HIDDEN_FROM_CONNECTORS, humanToolName, parseToolName, splitCommand, validateConnector, wrappedCommand
} from '../src/shared/connectors'

describe('splitCommand', () => {
  it('splits words and keeps quoted spaces', () => {
    expect(splitCommand('npx -y @modelcontextprotocol/server-github')).toEqual(['npx', '-y', '@modelcontextprotocol/server-github'])
    expect(splitCommand(`node "/Users/me/My Tools/server.js" --name 'a b'`)).toEqual(['node', '/Users/me/My Tools/server.js', '--name', 'a b'])
    expect(splitCommand('cmd "" x')).toEqual(['cmd', '', 'x'])
  })

  it('refuses shell features and unclosed quotes', () => {
    expect(() => splitCommand('server | tee log')).toThrow('"|"')
    expect(() => splitCommand('server > out')).toThrow()
    expect(() => splitCommand('server $HOME')).toThrow()
    expect(() => splitCommand('server; rm -rf ~')).toThrow()
    expect(() => splitCommand('server "open')).toThrow('isn’t closed')
  })
})

describe('validateConnector', () => {
  it('accepts a local program with environment variable names', () => {
    expect(validateConnector({ name: 'GitHub', kind: 'local', command: 'npx', args: ['-y', 'server-github'], envNames: ['GITHUB_TOKEN', 'GITHUB_TOKEN'] })).toEqual({
      id: 'github', name: 'GitHub', kind: 'local', command: 'npx', args: ['-y', 'server-github'], envNames: ['GITHUB_TOKEN']
    })
  })

  it('won\'t let a local connector take over the app\'s own variables', () => {
    expect(() => validateConnector({ name: 'x', kind: 'local', command: 'x', envNames: ['ANTHROPIC_API_KEY'] })).toThrow()
    expect(() => validateConnector({ name: 'x', kind: 'local', command: 'x', envNames: ['CLAUDE_CODE_MESSAGING_SOCKET'] })).toThrow()
    expect(() => validateConnector({ name: 'x', kind: 'local', command: 'x', envNames: ['BAD-NAME'] })).toThrow()
  })

  it('accepts https remotes with a sign-in method, and refuses anything else', () => {
    expect(validateConnector({ name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', auth: 'oauth' })).toEqual({
      id: 'linear', name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', transport: 'http', auth: 'oauth'
    })
    expect(validateConnector({ name: 'K', kind: 'remote', url: 'https://x.dev/sse', transport: 'sse', auth: 'header', headerName: 'X-API-Key' })).toMatchObject({ transport: 'sse', headerName: 'X-API-Key' })
    expect(() => validateConnector({ name: 'K', kind: 'remote', url: 'http://x.dev/mcp' })).toThrow('https')
    expect(() => validateConnector({ name: 'K', kind: 'remote', url: 'https://me:pw@x.dev/mcp' })).toThrow('password')
    expect(() => validateConnector({ name: 'K', kind: 'remote', url: 'https://x.dev', auth: 'header', headerName: 'Host' })).toThrow('header')
    expect(() => validateConnector({ name: '', kind: 'remote', url: 'https://x.dev' })).toThrow('name')
    expect(() => validateConnector({ name: 'x', kind: 'other' })).toThrow()
  })
})

describe('names and commands', () => {
  it('makes ids and parses tool names', () => {
    expect(connectorId('GitHub Issues!')).toBe('github-issues')
    expect(parseToolName('mcp__github-issues__list_open_issues')).toEqual({ connectorId: 'github-issues', tool: 'list_open_issues' })
    expect(parseToolName('Bash')).toBeNull()
    expect(humanToolName('list_open_issues')).toBe('list open issues')
  })

  it('starts local connectors without the app\'s private variables', () => {
    const w = wrappedCommand({ id: 'g', name: 'G', kind: 'local', command: 'npx', args: ['-y', 'srv'] })
    expect(w.command).toBe('/usr/bin/env')
    expect(w.args.slice(-3)).toEqual(['npx', '-y', 'srv'])
    for (const name of HIDDEN_FROM_CONNECTORS) expect(w.args).toContain(name)
    expect(w.args.filter((a) => a === '-u')).toHaveLength(HIDDEN_FROM_CONNECTORS.length)
  })

  it('describes commands readably and notices when a team changes what would run', () => {
    const a = { id: 'g', name: 'G', kind: 'local' as const, command: 'node', args: ['/My Tools/s.js'] }
    expect(describeCommand(a)).toBe('node "/My Tools/s.js"')
    expect(definitionChanged(a, { ...a, name: 'Renamed' })).toBe(false)
    expect(definitionChanged(a, { ...a, args: ['/other.js'] })).toBe(true)
  })
})
