// The connected email and calendar account (Stage 32): signing in through the
// browser, the tokens (encrypted with the Keychain), refreshing them, and a
// client for the provider. One account at a time. Kept free of Electron (the
// store, fetch and opening the browser are passed in) so it can be tested.

import type { MailAccountInfo, MailProvider } from '@shared/mail'
import { PROVIDERS } from '@shared/mail'
import type { EncryptedSessionStore } from '../backend/sessionStore'
import { LoopbackCallback } from '../backend/loopback'
import { authUrl, exchangeCode, MAIL_CALLBACK_PATH, MAIL_CALLBACK_PORT, newPkce, refreshTokens, type MailConfig, type Tokens } from './oauth'
import { googleClient, microsoftClient, type MailClient } from './providers'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

/** How long a sign-in waits for the browser. */
const SIGN_IN_MS = 10 * 60 * 1000
/** Refresh this long before the access token expires. */
const REFRESH_EARLY_MS = 60 * 1000

export interface MailAccountsDeps {
  config: MailConfig
  /** Encrypted storage for the tokens and the address. */
  secrets: EncryptedSessionStore
  fetch: Fetch
  openExternal: (url: string) => Promise<void> | void
  onChange: () => void
  now?: () => number
  /** For tests: the callback listener's port. */
  callbackPort?: number
  /** For tests: the providers' API addresses. */
  apiBase?: { google?: { gmail: string; calendar: string }; microsoft?: string }
}

interface Connected {
  provider: MailProvider
  account: string
  tokens: Tokens
}

export class MailAccounts {
  private signIn: { provider: MailProvider; cancel: (why: string) => void } | null = null
  private problem: { provider: MailProvider; message: string } | null = null
  private refreshing: Promise<Tokens> | null = null

  constructor(private readonly deps: MailAccountsDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  configured(provider: MailProvider): boolean {
    return provider === 'google' ? this.deps.config.google !== null : this.deps.config.microsoft !== null
  }

  /** The connected account, if any (and only if this build can still use it). */
  private connected(): Connected | null {
    try {
      const raw = this.deps.secrets.getItem('account')
      if (!raw) return null
      const c = JSON.parse(raw) as Connected
      if ((c.provider !== 'google' && c.provider !== 'microsoft') || typeof c.account !== 'string' || typeof c.tokens?.access_token !== 'string') return null
      return this.configured(c.provider) ? c : null
    } catch {
      return null
    }
  }

  private save(c: Connected): void {
    this.deps.secrets.setItem('account', JSON.stringify(c))
  }

  /** The connected provider and address, or null. */
  get account(): { provider: MailProvider; account: string } | null {
    const c = this.connected()
    return c ? { provider: c.provider, account: c.account } : null
  }

  info(): MailAccountInfo[] {
    const c = this.connected()
    return PROVIDERS.map(({ id }) => ({
      provider: id,
      configured: this.configured(id),
      account: c?.provider === id ? c.account : null,
      signingIn: this.signIn?.provider === id,
      problem: this.problem?.provider === id ? this.problem.message : null
    }))
  }

  /** Sign in through the browser. Resolves when it's done; replaces any account connected before. */
  async connect(provider: MailProvider): Promise<void> {
    if (!this.configured(provider)) throw new Error('This copy of Clippy isn’t set up for that account yet (see docs/EMAIL-CALENDAR.md).')
    this.signIn?.cancel('Another sign-in started.')
    const cfg = this.deps.config
    const pkce = newPkce()
    let resolveUrl!: (url: string) => void
    let rejectUrl!: (err: Error) => void
    const callback = new Promise<string>((res, rej) => {
      resolveUrl = res
      rejectUrl = rej
    })
    const listener = new LoopbackCallback(
      (url) => {
        // Only the reply to this sign-in: anything else (a stale tab) is ignored.
        if (new URL(url).searchParams.get('state') === pkce.state) resolveUrl(url)
      },
      this.deps.callbackPort ?? MAIL_CALLBACK_PORT,
      MAIL_CALLBACK_PATH
    )
    const timer = setTimeout(() => rejectUrl(new Error('The sign-in timed out. Try again.')), SIGN_IN_MS)
    const mine = { provider, cancel: (why: string) => rejectUrl(new Error(why)) }
    this.signIn = mine
    this.problem = null
    this.deps.onChange()
    try {
      await listener.start()
      await this.deps.openExternal(authUrl(provider, cfg, pkce))
      const url = await callback
      const tokens = await exchangeCode(provider, cfg, pkce, url, this.deps.fetch, this.now())
      const account = await this.clientFor(provider, async () => tokens.access_token).me()
      if (!account) throw new Error('Couldn’t find the account’s email address.')
      this.save({ provider, account, tokens })
    } catch (err) {
      this.problem = { provider, message: (err as Error).message }
      throw err
    } finally {
      clearTimeout(timer)
      listener.stop()
      if (this.signIn === mine) this.signIn = null
      this.deps.onChange()
    }
  }

  /** Stop a sign-in that's waiting for the browser. */
  cancelSignIn(): void {
    this.signIn?.cancel('The sign-in was cancelled.')
  }

  /** Forget the account on this Mac (and, for Google, revoke the sign-in). */
  async disconnect(): Promise<void> {
    const c = this.connected()
    this.deps.secrets.removeItem('account')
    this.problem = null
    this.deps.onChange()
    if (c?.provider === 'google') {
      const token = c.tokens.refresh_token ?? c.tokens.access_token
      await this.deps
        .fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token }).toString()
        })
        .catch(() => {})
    }
  }

  /** A working access token, refreshed if it's about to expire. */
  private async token(): Promise<string> {
    const c = this.connected()
    if (!c) throw new Error('No email account is connected. The user can connect one in Connectors.')
    if (c.tokens.expires_at - REFRESH_EARLY_MS > this.now()) return c.tokens.access_token
    this.refreshing ??= refreshTokens(c.provider, this.deps.config, c.tokens, this.deps.fetch, this.now())
      .then((tokens) => {
        const still = this.connected()
        if (still && still.provider === c.provider && still.account === c.account) this.save({ ...still, tokens })
        return tokens
      })
      .catch((err: Error) => {
        this.problem = { provider: c.provider, message: `Sign in again: ${err.message}` }
        this.deps.onChange()
        throw new Error(`The ${c.provider === 'google' ? 'Google' : 'Microsoft'} sign-in needs renewing. The user can reconnect in Connectors.`)
      })
      .finally(() => {
        this.refreshing = null
      })
    return (await this.refreshing).access_token
  }

  private clientFor(provider: MailProvider, token: () => Promise<string>): MailClient {
    const base = this.deps.apiBase
    return provider === 'google' ? googleClient(this.deps.fetch, token, base?.google) : microsoftClient(this.deps.fetch, token, base?.microsoft)
  }

  /** A client for the connected account, or null if none. */
  client(): MailClient | null {
    const c = this.connected()
    return c ? this.clientFor(c.provider, () => this.token()) : null
  }
}
