// Signing in, and teams, through your Supabase project. Lives in the main
// process: tokens never reach the UI. Kept free of Electron (the browser,
// redirect address and settings are passed in).
//
// Sign-in uses PKCE: the app makes a secret (the code verifier) and keeps it,
// the browser comes back with a code, and only this app can swap that code
// for a session. A callback is only accepted while a sign-in this app started
// is in progress.

import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { inviteLink, INVITE_CODE } from '@shared/deepLink'
import type { AccountState, InvitePreview, TeamInvite, TeamMember, TeamRole, TeamSummary, UpdateInfo } from '@shared/types'
import { isNewer, isVersion } from '@shared/version'
import type { BackendConfig } from './config'
import type { EncryptedSessionStore } from './sessionStore'

/** How long a sign-in may take (the emailed link has to be opened within this). */
export const SIGN_IN_WINDOW_MS = 30 * 60 * 1000
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const RELEASE_FILE = /^[A-Za-z0-9._ -]{1,120}\.dmg$/

export interface AccountDeps {
  config: BackendConfig
  store: EncryptedSessionStore
  appVersion: string
  /** Open a URL in the user's browser. */
  openExternal: (url: string) => Promise<void>
  /** Where the browser should come back to after sign-in (may start a local listener). */
  redirectUrl: () => Promise<string>
  /** Sign-in finished or stopped: the local listener (if any) can close. */
  signInEnded?: () => void
  getCurrentTeam: () => string | null
  setCurrentTeam: (teamId: string | null) => void
  /** Called whenever the state changes. */
  onChange: () => void
}

/** What came back from the browser: a code to exchange, an error to show, or nothing usable. */
export function parseCallback(raw: string): { code: string } | { error: string } | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  // Errors can come in the query or the fragment.
  const params = new URLSearchParams(url.search)
  new URLSearchParams(url.hash.replace(/^#/, '')).forEach((v, k) => params.set(k, v))
  const error = params.get('error_description') ?? params.get('error')
  if (error) return { error: error.slice(0, 300) }
  const code = params.get('code')
  return code && /^[A-Za-z0-9._~-]{8,200}$/.test(code) ? { code } : null
}

/**
 * The releases folder's latest.json. The download is either a `file` in the
 * same private bucket, or a `url` elsewhere (https only), for when the .dmg is
 * bigger than the Supabase plan's upload limit (50 MB on the free plan).
 */
export type LatestRelease = UpdateInfo & ({ file: string; url?: undefined } | { url: string; file?: undefined })

export function parseLatest(raw: unknown): LatestRelease | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!isVersion(r.version)) return null
  const notes = typeof r.notes === 'string' ? r.notes.slice(0, 2000) : ''
  if (typeof r.file === 'string' && RELEASE_FILE.test(r.file)) return { version: r.version, notes, file: r.file }
  if (typeof r.url === 'string') {
    try {
      if (new URL(r.url).protocol === 'https:' && r.url.length <= 2000) return { version: r.version, notes, url: r.url }
    } catch {
      // Not a URL.
    }
  }
  return null
}

function one<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null)
}

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message)
}

export class AccountService {
  private readonly client: SupabaseClient
  private session: Session | null = null
  private teams: TeamSummary[] = []
  private profile: { email: string; displayName: string } | null = null
  private pending: { kind: 'email' | 'browser'; since: number } | null = null
  private error: string | null = null
  private latest: LatestRelease | null = null

  constructor(private readonly deps: AccountDeps) {
    this.client = createClient(deps.config.url, deps.config.anonKey, {
      auth: {
        storage: deps.store,
        storageKey: 'clippy-auth',
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false
      }
    })
    this.client.auth.onAuthStateChange((_event, session) => {
      this.session = session
      // Supabase advises against awaiting its own calls inside this callback.
      setTimeout(() => void this.refresh(), 0)
    })
  }

  /** Load a saved session, if there is one. */
  async start(): Promise<void> {
    const { data } = await this.client.auth.getSession()
    this.session = data.session
    await this.refresh()
  }

  state(): AccountState {
    const current = this.deps.getCurrentTeam()
    return {
      configured: true,
      signedIn: Boolean(this.session),
      email: this.profile?.email ?? this.session?.user.email ?? null,
      displayName: this.profile?.displayName ?? null,
      userId: this.session?.user.id ?? null,
      teams: this.teams,
      currentTeamId: this.teams.some((t) => t.id === current) ? current : (this.teams[0]?.id ?? null),
      pending: this.pending && Date.now() - this.pending.since < SIGN_IN_WINDOW_MS ? this.pending.kind : null,
      error: this.error
    }
  }

  /** The Supabase client, for the team data service (same session, same row-level security). */
  get supabase(): SupabaseClient {
    return this.client
  }

  get userId(): string | null {
    return this.session?.user.id ?? null
  }

  get update(): UpdateInfo | null {
    return this.latest && { version: this.latest.version, notes: this.latest.notes }
  }

  private changed(): void {
    this.deps.onChange()
  }

  private uid(): string {
    const id = this.session?.user.id
    if (!id) throw new Error('Sign in first.')
    return id
  }

  async signInWithEmail(email: string): Promise<void> {
    const e = email.trim()
    if (!EMAIL.test(e)) throw new Error('That doesn’t look like an email address.')
    this.error = null
    // Stage 44: a company domain signs in through the company's sign-in.
    if (await this.usesCompanySignIn(e)) return this.signInWithCompany(e)
    const redirect = await this.deps.redirectUrl()
    const { error } = await this.client.auth.signInWithOtp({ email: e, options: { emailRedirectTo: redirect, shouldCreateUser: true } })
    if (error) {
      this.deps.signInEnded?.()
      throw new Error(error.message)
    }
    this.pending = { kind: 'email', since: Date.now() }
    this.changed()
  }

  async signInWithGoogle(): Promise<void> {
    this.error = null
    const redirect = await this.deps.redirectUrl()
    const { data, error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: redirect, skipBrowserRedirect: true }
    })
    if (error || !data.url) {
      this.deps.signInEnded?.()
      throw new Error(error?.message ?? 'Google sign-in isn’t available.')
    }
    if (new URL(data.url).protocol !== 'https:') throw new Error('Unexpected sign-in address.')
    this.pending = { kind: 'browser', since: Date.now() }
    await this.deps.openExternal(data.url)
    this.changed()
  }

  /** True if the email's domain is linked to a team's company sign-in (false if that isn't set up). */
  private async usesCompanySignIn(email: string): Promise<boolean> {
    try {
      const { data, error } = await this.client.rpc('company_sign_in_for', { p_email: email })
      return !error && data === true
    } catch {
      return false
    }
  }

  /** Stage 44: sign in through the company's single sign-on (SAML), found by the email's domain. */
  async signInWithCompany(email: string): Promise<void> {
    const e = email.trim()
    if (!EMAIL.test(e)) throw new Error('Enter your work email address.')
    const domain = e.split('@')[1]!.toLowerCase()
    this.error = null
    const redirect = await this.deps.redirectUrl()
    const { data, error } = await this.client.auth.signInWithSSO({ domain, options: { redirectTo: redirect, skipBrowserRedirect: true } })
    if (error || !data?.url) {
      this.deps.signInEnded?.()
      const why = error?.message ?? ''
      throw new Error(
        /not found|no sso provider|not enabled|disabled|404|sso_provider_not_found/i.test(why) || (error as { status?: number } | null)?.status === 404
          ? `Company sign-in isn’t set up for ${domain}. Use an email link or Google, or ask your team’s owner (see docs/SSO.md).`
          : `Company sign-in didn’t start: ${why || 'no address came back'}`
      )
    }
    if (new URL(data.url).protocol !== 'https:') throw new Error('Unexpected sign-in address.')
    this.pending = { kind: 'browser', since: Date.now() }
    await this.deps.openExternal(data.url)
    this.changed()
  }

  cancelSignIn(): void {
    this.pending = null
    this.deps.signInEnded?.()
    this.changed()
  }

  /** The browser came back (clippy://auth-callback or the local listener). */
  async handleCallback(raw: string): Promise<void> {
    const pending = this.pending
    if (!pending || Date.now() - pending.since > SIGN_IN_WINDOW_MS) return
    const result = parseCallback(raw)
    if (!result) return
    this.pending = null
    this.deps.signInEnded?.()
    if ('error' in result) {
      this.error = `Sign-in didn’t finish: ${result.error}`
      this.changed()
      return
    }
    const { error } = await this.client.auth.exchangeCodeForSession(result.code)
    this.error = error ? `Sign-in didn’t finish: ${error.message}. Start again from Settings.` : null
    // Stage 44: through company sign-in, join the company's team (and it's recorded). Nothing happens otherwise, or before its database update.
    if (!error) {
      try {
        await this.client.rpc('company_sign_in')
      } catch {
        // not set up
      }
    }
    await this.refresh()
  }

  async signOut(): Promise<void> {
    await this.client.auth.signOut({ scope: 'local' })
    this.deps.store.clear()
    this.session = null
    this.deps.setCurrentTeam(null)
    await this.refresh()
  }

  /** Reload the profile, teams and update notice. */
  async refresh(): Promise<void> {
    if (!this.session) {
      this.teams = []
      this.profile = null
      this.latest = null
      this.changed()
      return
    }
    try {
      const uid = this.uid()
      const [profile, teams] = await Promise.all([
        this.client.from('profiles').select('email, display_name').eq('id', uid).maybeSingle(),
        this.client.from('team_members').select('role, teams(id, name)').eq('user_id', uid)
      ])
      fail(profile.error)
      fail(teams.error)
      this.profile = profile.data ? { email: profile.data.email, displayName: profile.data.display_name } : null
      this.teams = (teams.data ?? [])
        .map((row) => {
          const t = one(row.teams as { id: string; name: string } | { id: string; name: string }[] | null)
          return t ? { id: t.id, name: t.name, role: row.role as TeamRole } : null
        })
        .filter((t): t is TeamSummary => t !== null)
        .sort((a, b) => a.name.localeCompare(b.name))
      this.error = null
      await this.checkForUpdate()
    } catch (err) {
      this.error = `Couldn’t load your teams: ${(err as Error).message}`
    }
    this.changed()
  }

  selectTeam(teamId: string): void {
    if (!this.teams.some((t) => t.id === teamId)) throw new Error('You aren’t in that team.')
    this.deps.setCurrentTeam(teamId)
    this.changed()
  }

  async createTeam(name: string): Promise<void> {
    const n = name.trim()
    if (!n || n.length > 80) throw new Error('A team name is 1 to 80 characters.')
    const { data, error } = await this.client.rpc('create_team', { p_name: n })
    fail(error)
    this.deps.setCurrentTeam(data as string)
    await this.refresh()
  }

  async renameTeam(teamId: string, name: string): Promise<void> {
    const { error } = await this.client.rpc('rename_team', { p_team: teamId, p_name: name.trim() })
    fail(error)
    await this.refresh()
  }

  async members(teamId: string): Promise<TeamMember[]> {
    const { data, error } = await this.client
      .from('team_members')
      .select('user_id, role, joined_at, profiles(email, display_name)')
      .eq('team_id', teamId)
      .order('joined_at')
    fail(error)
    return (data ?? []).map((row) => {
      const p = one(row.profiles as { email: string; display_name: string } | { email: string; display_name: string }[] | null)
      return {
        userId: row.user_id as string,
        email: p?.email ?? '',
        displayName: p?.display_name ?? '',
        role: row.role as TeamRole,
        joinedAt: row.joined_at as string
      }
    })
  }

  async invites(teamId: string): Promise<TeamInvite[]> {
    const { data, error } = await this.client
      .from('team_invites')
      .select('id, code, role, uses, max_uses, expires_at, revoked')
      .eq('team_id', teamId)
      .order('created_at', { ascending: false })
      .limit(50)
    fail(error)
    return (data ?? []).map((r) => ({
      id: r.id as string,
      code: r.code as string,
      role: r.role as 'admin' | 'member',
      uses: r.uses as number,
      maxUses: r.max_uses as number,
      expiresAt: r.expires_at as string,
      revoked: r.revoked as boolean
    }))
  }

  async createInvite(teamId: string, role: 'admin' | 'member', maxUses: number): Promise<{ code: string; link: string }> {
    const { data, error } = await this.client.rpc('create_invite', { p_team: teamId, p_role: role, p_max_uses: maxUses })
    fail(error)
    const code = String(data)
    return { code, link: inviteLink(code) }
  }

  async revokeInvite(inviteId: string): Promise<void> {
    const { error } = await this.client.rpc('revoke_invite', { p_invite: inviteId })
    fail(error)
  }

  async previewInvite(code: string): Promise<InvitePreview | null> {
    if (!INVITE_CODE.test(code)) return null
    this.uid()
    const { data, error } = await this.client.rpc('invite_preview', { p_code: code })
    fail(error)
    const row = one(data as { team_name: string; role: 'admin' | 'member' }[] | null)
    return row ? { teamName: row.team_name, role: row.role } : null
  }

  async acceptInvite(code: string): Promise<void> {
    if (!INVITE_CODE.test(code)) throw new Error('That isn’t an invite code.')
    const { data, error } = await this.client.rpc('accept_invite', { p_code: code })
    fail(error)
    this.deps.setCurrentTeam(data as string)
    await this.refresh()
  }

  async setMemberRole(teamId: string, userId: string, role: 'admin' | 'member'): Promise<void> {
    const { error } = await this.client.rpc('set_member_role', { p_team: teamId, p_user: userId, p_role: role })
    fail(error)
  }

  async removeMember(teamId: string, userId: string): Promise<void> {
    const { error } = await this.client.rpc('remove_member', { p_team: teamId, p_user: userId })
    fail(error)
    await this.refresh()
  }

  async deleteTeam(teamId: string): Promise<void> {
    const { error } = await this.client.rpc('delete_team', { p_team: teamId })
    fail(error)
    if (this.deps.getCurrentTeam() === teamId) this.deps.setCurrentTeam(null)
    await this.refresh()
  }

  /** Look for a newer version in the team's releases folder. Silent if there's none or it can't be read. */
  private async checkForUpdate(): Promise<void> {
    this.latest = null
    if (this.teams.length === 0) return
    const { data, error } = await this.client.storage.from('releases').download('latest.json')
    if (error || !data) return
    try {
      const latest = parseLatest(JSON.parse(await data.text()))
      if (latest && isNewer(latest.version, this.deps.appVersion)) this.latest = latest
    } catch {
      // Not valid JSON: no notice.
    }
  }

  /** Open a short-lived download link for the newer version in the browser. */
  async downloadUpdate(): Promise<void> {
    const latest = this.latest
    if (!latest) throw new Error('There’s no update to download.')
    if (latest.url !== undefined) {
      await this.deps.openExternal(latest.url)
      return
    }
    const { data, error } = await this.client.storage.from('releases').createSignedUrl(latest.file, 10 * 60)
    fail(error)
    if (!data?.signedUrl || new URL(data.signedUrl).protocol !== 'https:') throw new Error('The download link isn’t available.')
    await this.deps.openExternal(data.signedUrl)
  }
}
