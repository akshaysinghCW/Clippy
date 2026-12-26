import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EncryptedSessionStore, type Cipher } from '../src/main/backend/sessionStore'
import { commandKey, ConnectorStore } from '../src/main/connectors/store'

const cipher: Cipher = {
  available: () => true,
  encrypt: (t) => Buffer.from(`enc:${Buffer.from(t).toString('hex')}`),
  decrypt: (b) => Buffer.from(b.toString().slice(4), 'hex').toString()
}

let base: string
let store: ConnectorStore
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-connectors-')))
  store = new ConnectorStore(join(base, 'connectors.json'), new EncryptedSessionStore(join(base, 'secrets.json'), cipher))
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

const local = { id: 'gh', name: 'GitHub', kind: 'local' as const, command: 'npx', args: ['-y', 'server-github'], envNames: ['GITHUB_TOKEN'] }

describe('ConnectorStore', () => {
  it('keeps definitions in one file and secrets encrypted in another', () => {
    store.save(local)
    store.setSecret('gh/env/GITHUB_TOKEN', 'ghp_secret')
    expect(readFileSync(join(base, 'connectors.json'), 'utf8')).not.toContain('ghp_secret')
    expect(readFileSync(join(base, 'secrets.json'), 'utf8')).not.toContain('ghp_secret')
    expect(store.envFor(local)).toEqual({ env: { GITHUB_TOKEN: 'ghp_secret' }, missing: [] })
  })

  it('needs a changed command to be accepted again, and testing again after any change', () => {
    store.save(local)
    store.update('gh', { acceptedCommand: commandKey(local), tools: [{ name: 't', title: 't', description: '', readOnly: true }], toolsCheckedAt: 1, enabled: true })
    store.save({ ...local, name: 'GitHub (work)' })
    expect(store.get('gh')).toMatchObject({ acceptedCommand: commandKey(local), enabled: true, toolsCheckedAt: null, tools: [] })
    store.save({ ...local, args: ['-y', 'other-server'] })
    expect(store.get('gh')?.acceptedCommand).toBeNull()
  })

  it('removes a connector with its secrets', () => {
    store.save(local)
    store.setSecret('gh/env/GITHUB_TOKEN', 'x')
    store.setSecret('gh/oauth/tokens', '{}')
    store.remove('gh')
    expect(store.get('gh')).toBeNull()
    expect(store.getSecret('gh/env/GITHUB_TOKEN')).toBeNull()
    expect(store.getSecret('gh/oauth/tokens')).toBeNull()
  })
})
