// Signing in to Google and Microsoft for email and calendars (Stage 32):
// OAuth 2.0 for installed apps, with PKCE and a redirect to this Mac. Kept
// free of Electron (fetch is passed in) so it can be tested.

import { createHash, randomBytes } from 'node:crypto'
import type { MailProvider } from '@shared/mail'

/** The app registrations in this build (see docs/EMAIL-CALENDAR.md). Google's desktop "secret" is not secret by Google's design. */
export interface MailConfig {
  google: { clientId: string; clientSecret: string } | null
  microsoft: { clientId: string; tenant: string } | null
}

export function parseMailConfig(env: Record<string, unknown>): MailConfig {
  const s = (k: string): string => (typeof env[k] === 'string' ? (env[k] as string).trim() : '')
  const gid = s('MAIN_VITE_GOOGLE_CLIENT_ID')
  const mid = s('MAIN_VITE_MICROSOFT_CLIENT_ID')
  return {
    google: /^[\w-]+\.apps\.googleusercontent\.com$/.test(gid) ? { clientId: gid, clientSecret: s('MAIN_VITE_GOOGLE_CLIENT_SECRET') } : null,
    microsoft: /^[0-9a-f-]{36}$/i.test(mid) ? { clientId: mid, tenant: /^[\w.-]{1,64}$/.test(s('MAIN_VITE_MICROSOFT_TENANT')) ? s('MAIN_VITE_MICROSOFT_TENANT') : 'common' } : null
  }
}

export const MAIL_CALLBACK_PORT = 48219
export const MAIL_CALLBACK_PATH = '/mail-callback'
/**
 * Where the browser comes back to: a listener on this Mac's loopback address,
 * only while a sign-in is waiting. Google (desktop app) and Microsoft
 * ("Mobile and desktop applications") both accept 127.0.0.1, which avoids
 * localhost resolving to an address nothing listens on.
 */
export function redirectFor(_provider: MailProvider): string {
  return `http://127.0.0.1:${MAIL_CALLBACK_PORT}${MAIL_CALLBACK_PATH}`
}

export const SCOPES: Record<MailProvider, string[]> = {
  google: [
    'openid',
    'email',
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/gmail.compose',
    'https://www.googleapis.com/auth/calendar.events'
  ],
  microsoft: ['openid', 'email', 'offline_access', 'User.Read', 'Mail.ReadWrite', 'Mail.Send', 'Calendars.ReadWrite']
}

function endpoints(provider: MailProvider, cfg: MailConfig): { auth: string; token: string } {
  if (provider === 'google') return { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' }
  const tenant = cfg.microsoft?.tenant ?? 'common'
  return {
    auth: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
    token: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`
  }
}

export interface Pkce {
  verifier: string
  challenge: string
  state: string
}

export function newPkce(): Pkce {
  const verifier = randomBytes(48).toString('base64url')
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url'), state: randomBytes(16).toString('base64url') }
}

/** The address that starts a sign-in in the browser. */
export function authUrl(provider: MailProvider, cfg: MailConfig, pkce: Pkce): string {
  const clientId = provider === 'google' ? cfg.google?.clientId : cfg.microsoft?.clientId
  if (!clientId) throw new Error('This build isn’t set up for that account (see docs/EMAIL-CALENDAR.md).')
  const u = new URL(endpoints(provider, cfg).auth)
  u.searchParams.set('client_id', clientId)
  u.searchParams.set('redirect_uri', redirectFor(provider))
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('scope', SCOPES[provider].join(' '))
  u.searchParams.set('code_challenge', pkce.challenge)
  u.searchParams.set('code_challenge_method', 'S256')
  u.searchParams.set('state', pkce.state)
  if (provider === 'google') {
    u.searchParams.set('access_type', 'offline')
    u.searchParams.set('prompt', 'consent')
  }
  return u.toString()
}

export interface Tokens {
  access_token: string
  refresh_token?: string
  /** When the access token stops working (ms). */
  expires_at: number
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

async function tokenRequest(provider: MailProvider, cfg: MailConfig, fetchFn: Fetch, body: Record<string, string>, now: number): Promise<Tokens> {
  const params = new URLSearchParams(body)
  if (provider === 'google') {
    params.set('client_id', cfg.google!.clientId)
    if (cfg.google!.clientSecret) params.set('client_secret', cfg.google!.clientSecret)
  } else params.set('client_id', cfg.microsoft!.clientId)
  const res = await fetchFn(endpoints(provider, cfg).token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params.toString()
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok || typeof data.access_token !== 'string') {
    throw new Error(`Signing in didn’t work: ${String(data.error_description ?? data.error ?? res.status)}`)
  }
  return {
    access_token: data.access_token,
    ...(typeof data.refresh_token === 'string' ? { refresh_token: data.refresh_token } : {}),
    expires_at: now + (typeof data.expires_in === 'number' ? data.expires_in : 3600) * 1000
  }
}

/** Trade the code from the browser for tokens, after checking it's the sign-in we started. */
export async function exchangeCode(provider: MailProvider, cfg: MailConfig, pkce: Pkce, callbackUrl: string, fetchFn: Fetch, now = Date.now()): Promise<Tokens> {
  const u = new URL(callbackUrl)
  const err = u.searchParams.get('error')
  if (err) throw new Error(err === 'access_denied' ? 'You didn’t allow access.' : `The sign-in failed: ${u.searchParams.get('error_description') ?? err}`)
  if (u.searchParams.get('state') !== pkce.state) throw new Error('That sign-in reply doesn’t match the sign-in Clippy started.')
  const code = u.searchParams.get('code')
  if (!code) throw new Error('The sign-in reply had no code.')
  return tokenRequest(provider, cfg, fetchFn, { grant_type: 'authorization_code', code, code_verifier: pkce.verifier, redirect_uri: redirectFor(provider) }, now)
}

/** New tokens from a refresh token (keeping the refresh token if a new one isn't given). */
export async function refreshTokens(provider: MailProvider, cfg: MailConfig, tokens: Tokens, fetchFn: Fetch, now = Date.now()): Promise<Tokens> {
  if (!tokens.refresh_token) throw new Error('Sign in again: the sign-in has expired.')
  const fresh = await tokenRequest(provider, cfg, fetchFn, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token }, now)
  return { ...fresh, refresh_token: fresh.refresh_token ?? tokens.refresh_token }
}
