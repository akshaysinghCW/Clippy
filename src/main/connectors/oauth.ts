// Signing in to remote connectors that use OAuth (the MCP authorization
// spec): the MCP library does the discovery, client registration and PKCE;
// this keeps what it needs (client details, tokens, the PKCE verifier) in
// the connector's encrypted secrets, and sends the user to the browser.
// The browser comes back to a fixed address on this Mac, the same in
// development and in the installed app.

import { randomBytes } from 'node:crypto'
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import type { ConnectorStore } from './store'

export const CONNECTOR_CALLBACK_PORT = 48218
export const CONNECTOR_CALLBACK_PATH = '/connector-callback'
export const CONNECTOR_REDIRECT = `http://127.0.0.1:${CONNECTOR_CALLBACK_PORT}${CONNECTOR_CALLBACK_PATH}`

interface SavedTokens extends OAuthTokens {
  /** When they were saved (ms), to know when the access token expires. */
  saved_at?: number
}

export class ConnectorOAuthProvider implements OAuthClientProvider {
  /**
   * `interactive` is false while preparing a run: then a sign-in that would
   * need the browser fails instead (the connector is skipped with a note),
   * so a browser never opens by surprise.
   */
  constructor(
    private readonly id: string,
    private readonly store: ConnectorStore,
    private readonly openExternal: (url: string) => Promise<void>,
    private readonly interactive = true
  ) {}

  private key(k: string): string {
    return `${this.id}/oauth/${k}`
  }

  private readJson<T>(k: string): T | undefined {
    const raw = this.store.getSecret(this.key(k))
    if (!raw) return undefined
    try {
      return JSON.parse(raw) as T
    } catch {
      return undefined
    }
  }

  get redirectUrl(): string {
    return CONNECTOR_REDIRECT
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Clippy',
      redirect_uris: [CONNECTOR_REDIRECT],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none'
    }
  }

  /** A fresh random state for each sign-in, kept to check the callback. */
  state(): string {
    const s = randomBytes(24).toString('base64url')
    this.store.setSecret(this.key('state'), s)
    return s
  }

  expectedState(): string | null {
    return this.store.getSecret(this.key('state'))
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    return this.readJson<OAuthClientInformationMixed>('client')
  }

  saveClientInformation(info: OAuthClientInformationMixed): void {
    this.store.setSecret(this.key('client'), JSON.stringify(info))
  }

  tokens(): OAuthTokens | undefined {
    return this.readJson<SavedTokens>('tokens')
  }

  saveTokens(tokens: OAuthTokens): void {
    this.store.setSecret(this.key('tokens'), JSON.stringify({ ...tokens, saved_at: Date.now() } satisfies SavedTokens))
  }

  /** True if the saved access token has expired (or will within a minute). */
  tokensExpired(): boolean {
    const t = this.readJson<SavedTokens>('tokens')
    if (!t?.access_token) return true
    if (!t.expires_in || !t.saved_at) return false
    return t.saved_at + t.expires_in * 1000 - 60_000 < Date.now()
  }

  async redirectToAuthorization(url: URL): Promise<void> {
    if (!this.interactive) throw new Error('Sign in to this connector again (Connectors → Sign in).')
    if (url.protocol !== 'https:') throw new Error('The connector’s sign-in page isn’t https.')
    await this.openExternal(url.toString())
  }

  saveCodeVerifier(verifier: string): void {
    this.store.setSecret(this.key('verifier'), verifier)
  }

  codeVerifier(): string {
    const v = this.store.getSecret(this.key('verifier'))
    if (!v) throw new Error('No sign-in is in progress for this connector.')
    return v
  }

  invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): void {
    if (scope === 'all' || scope === 'client') this.store.setSecret(this.key('client'), null)
    if (scope === 'all' || scope === 'tokens') this.store.setSecret(this.key('tokens'), null)
    if (scope === 'all' || scope === 'verifier') this.store.setSecret(this.key('verifier'), null)
  }

  signOut(): void {
    this.invalidateCredentials('all')
    this.store.setSecret(this.key('state'), null)
  }
}
