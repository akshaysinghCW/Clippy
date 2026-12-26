import { describe, expect, it } from 'vitest'
import { buildAgentEnv } from '../src/main/agent/agentEnv'

const opts = { apiKey: 'sk-ant-mine', configDir: '/app/agent-config', clientApp: 'clippy/0.1.0' }

describe('buildAgentEnv', () => {
  it('passes on what a normal process needs, and sets the app\'s own values', () => {
    const env = buildAgentEnv({ PATH: '/usr/bin', HOME: '/Users/me', LANG: 'en_GB.UTF-8', LC_CTYPE: 'UTF-8', HTTPS_PROXY: 'http://p:8080' }, opts)
    expect(env).toEqual({
      PATH: '/usr/bin',
      HOME: '/Users/me',
      LANG: 'en_GB.UTF-8',
      LC_CTYPE: 'UTF-8',
      HTTPS_PROXY: 'http://p:8080',
      ANTHROPIC_API_KEY: 'sk-ant-mine',
      CLAUDE_AGENT_SDK_CLIENT_APP: 'clippy/0.1.0',
      CLAUDE_CONFIG_DIR: '/app/agent-config',
      CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1'
    })
  })

  it('drops a parent Claude Code session\'s variables', () => {
    const env = buildAgentEnv(
      {
        PATH: '/usr/bin',
        CLAUDECODE: '1',
        CLAUDE_CODE_SESSION_ID: 'abc',
        CLAUDE_CODE_CHILD_SESSION: '1',
        CLAUDE_CODE_MESSAGING_SOCKET: '/tmp/sock',
        CLAUDE_CODE_MESSAGING_TOKEN: 'secret',
        CLAUDE_CODE_ENTRYPOINT: 'cli',
        CLAUDE_CODE_OAUTH_TOKEN: 'oauth',
        ANTHROPIC_AUTH_TOKEN: 'other',
        ANTHROPIC_BASE_URL: 'https://elsewhere.example',
        CLAUDE_CONFIG_DIR: '/Users/me/.claude'
      },
      opts
    )
    expect(Object.keys(env).sort()).toEqual([
      'ANTHROPIC_API_KEY',
      'CLAUDE_AGENT_SDK_CLIENT_APP',
      'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB',
      'CLAUDE_CONFIG_DIR',
      'PATH'
    ])
    expect(env.CLAUDE_CONFIG_DIR).toBe('/app/agent-config')
    expect(env.ANTHROPIC_API_KEY).toBe('sk-ant-mine')
  })

  it('drops unrelated secrets from our own environment', () => {
    const env = buildAgentEnv({ PATH: '/usr/bin', AWS_SECRET_ACCESS_KEY: 'x', GITHUB_TOKEN: 'y', npm_config_token: 'z' }, opts)
    expect(env).not.toHaveProperty('AWS_SECRET_ACCESS_KEY')
    expect(env).not.toHaveProperty('GITHUB_TOKEN')
    expect(env).not.toHaveProperty('npm_config_token')
  })
})

describe('buildAgentEnv: tools folder', () => {
  it('puts the npm wrappers first on PATH and points NODE_PATH and pip at the tools folder', () => {
    const env = buildAgentEnv({ PATH: '/usr/bin' }, { ...opts, toolsDir: '/app/agent-tools' })
    expect(env).toMatchObject({
      NODE_PATH: '/app/agent-tools/npm-global/lib/node_modules',
      PYTHONUSERBASE: '/app/agent-tools/python',
      PIP_CACHE_DIR: '/app/agent-tools/pip-cache',
      PATH: '/app/agent-tools/bin:/app/agent-tools/npm-global/bin:/app/agent-tools/python/bin:/usr/bin'
    })
  })
})

describe('the development stand-in API', () => {
  it('is only ever a loopback address', async () => {
    const { buildAgentEnv, loopbackUrl } = await import('../src/main/agent/agentEnv')
    expect(loopbackUrl('http://127.0.0.1:48299/x')).toBe('http://127.0.0.1:48299')
    expect(loopbackUrl('https://evil.example.com')).toBeNull()
    expect(loopbackUrl('http://127.0.0.1.evil.com')).toBeNull()
    expect(loopbackUrl('file:///etc/passwd')).toBeNull()
    const opts = { apiKey: 'k', configDir: '/c', clientApp: 'a' }
    expect(buildAgentEnv({ ANTHROPIC_BASE_URL: 'https://x.com' }, opts).ANTHROPIC_BASE_URL).toBeUndefined()
    expect(buildAgentEnv({}, { ...opts, devApiUrl: 'https://x.com' }).ANTHROPIC_BASE_URL).toBeUndefined()
    expect(buildAgentEnv({}, { ...opts, devApiUrl: 'http://localhost:1234' }).ANTHROPIC_BASE_URL).toBe('http://localhost:1234')
  })
})
