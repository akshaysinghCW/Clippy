// Which Supabase project this build talks to. Read at build time from .env
// (MAIN_VITE_SUPABASE_URL and MAIN_VITE_SUPABASE_ANON_KEY). Without them the
// app works as before, with accounts and teams unavailable.
//
// Since Dec 2026 a project chosen in Settings (an address and its publishable
// key, kept in settings.json) wins over the built-in one, so the owner can
// switch projects without rebuilding. Teammates keep the built-in one.

export interface BackendConfig {
  url: string
  anonKey: string
}

/**
 * Whether `key` is a client-side (public) Supabase key. Secret keys bypass
 * row-level security, so a build must never contain one:
 * - new-style keys: `sb_publishable_…` is public, `sb_secret_…` is secret;
 * - legacy keys are JWTs whose payload says `"role": "anon"` (public) or
 *   `"role": "service_role"` (secret). The role is inside the base64-encoded
 *   payload, so it has to be decoded to tell them apart.
 */
export function isPublicKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return false
  if (key.startsWith('sb_publishable_')) return key.length > 'sb_publishable_'.length + 8
  const parts = key.split('.')
  if (parts.length !== 3) return false
  try {
    const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as { role?: unknown }
    return payload.role === 'anon'
  } catch {
    return false
  }
}

/** The project settings, or null if missing, not plausible, or a secret key (so a mistake never half-works). */
export function parseBackendConfig(url: unknown, anonKey: unknown): BackendConfig | null {
  if (typeof url !== 'string' || typeof anonKey !== 'string') return null
  const key = anonKey.trim()
  let u: URL
  try {
    u = new URL(url.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || !isPublicKey(key)) return null
  return { url: u.origin, anonKey: key }
}

/** The project built into this copy (from .env at build time), or null. */
export function builtInBackend(): BackendConfig | null {
  return parseBackendConfig(import.meta.env.MAIN_VITE_SUPABASE_URL, import.meta.env.MAIN_VITE_SUPABASE_ANON_KEY)
}

/** The project to use: the one chosen in Settings if it's usable, else the built-in one. */
export function backendConfig(chosen?: { url: string; key: string } | null, builtIn: BackendConfig | null = builtInBackend()): BackendConfig | null {
  return (chosen ? parseBackendConfig(chosen.url, chosen.key) : null) ?? builtIn
}

/** Why an address and key typed in Settings can't be used, in plain words, or null if they can. */
export function backendInputProblem(url: string, key: string): string | null {
  const u = url.trim()
  const k = key.trim()
  if (!u) return 'Enter the project\u2019s address, like https://abcd.supabase.co.'
  let parsed: URL
  try {
    parsed = new URL(u)
  } catch {
    return 'That address isn\u2019t a web address. It looks like https://abcd.supabase.co.'
  }
  if (parsed.protocol !== 'https:') return 'The address must start with https://.'
  if (!k) return 'Enter the project\u2019s publishable key.'
  if (k.startsWith('sb_secret_') || (k.split('.').length === 3 && !isPublicKey(k) && /service_role/.test(jwtRole(k)))) {
    return 'That\u2019s a secret key, and a secret key must never go in Clippy. Use the publishable key (it starts with sb_publishable_).'
  }
  if (!isPublicKey(k)) return 'That isn\u2019t a publishable key. It starts with sb_publishable_ (or it\u2019s the older \u201canon\u201d key).'
  return null
}

function jwtRole(key: string): string {
  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1]!, 'base64url').toString('utf8')) as { role?: unknown }
    return typeof payload.role === 'string' ? payload.role : ''
  } catch {
    return ''
  }
}

/** Whether the address answers as a Supabase project that accepts the key (its sign-in settings page). */
export async function checkBackend(config: BackendConfig, fetchFn: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const host = new URL(config.url).host
  try {
    const res = await fetchFn(`${config.url}/auth/v1/settings`, { headers: { apikey: config.anonKey }, signal: AbortSignal.timeout(10_000) })
    if (res.ok) return { ok: true, message: `Connected to ${host}.` }
    if (res.status === 401 || res.status === 403) return { ok: false, message: `${host} turned the key down. Check that the key belongs to this project.` }
    if (res.status === 404) return { ok: false, message: `${host} doesn\u2019t look like a Supabase project.` }
    return { ok: false, message: `${host} answered with an error (${res.status}). Try again in a moment.` }
  } catch {
    return { ok: false, message: `Couldn\u2019t reach ${host}. Check the address, and that you\u2019re online.` }
  }
}
