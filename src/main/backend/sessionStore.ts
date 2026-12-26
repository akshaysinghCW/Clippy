// Where supabase-js keeps the sign-in session (access and refresh tokens, and
// the PKCE verifier during sign-in): one file in the app's data folder, each
// value encrypted with the Keychain through Electron safeStorage. Kept free of
// Electron (the cipher is passed in) so it can be unit-tested.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface Cipher {
  available(): boolean
  encrypt(text: string): Buffer
  decrypt(data: Buffer): string
}

/** The storage interface supabase-js accepts. */
export class EncryptedSessionStore {
  constructor(
    private readonly path: string,
    private readonly cipher: Cipher
  ) {}

  private load(): Record<string, string> {
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as unknown
      return raw && typeof raw === 'object' ? (raw as Record<string, string>) : {}
    } catch {
      return {}
    }
  }

  private save(data: Record<string, string>): void {
    if (Object.keys(data).length === 0) {
      rmSync(this.path, { force: true })
      return
    }
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 })
    renameSync(tmp, this.path)
  }

  getItem(key: string): string | null {
    const enc = this.load()[key]
    if (!enc || !this.cipher.available()) return null
    try {
      return this.cipher.decrypt(Buffer.from(enc, 'base64'))
    } catch {
      // Unreadable (for example after the Keychain item changed): treat as signed out.
      return null
    }
  }

  setItem(key: string, value: string): void {
    if (!this.cipher.available()) throw new Error('Secure storage isn’t available, so you can’t stay signed in.')
    const data = this.load()
    data[key] = this.cipher.encrypt(value).toString('base64')
    this.save(data)
  }

  removeItem(key: string): void {
    const data = this.load()
    delete data[key]
    this.save(data)
  }

  /** Forget everything (sign-out). */
  clear(): void {
    this.save({})
  }
}
