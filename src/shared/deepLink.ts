// clippy:// links. Any web page or app can open one, so they can only do
// harmless things: prefill a new chat's message (never send it), open a saved
// chat, show an invite to confirm, or finish a sign-in this app started (the
// main process checks that, and PKCE means a code from anywhere else can't be used).

export const LINK_SCHEME = 'clippy'
const MAX_PROMPT_CHARS = 10_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type DeepLink =
  /** clippy://new?prompt=… : start a new chat with this message typed in, ready to check and send. */
  | { kind: 'new-chat'; prompt: string }
  /** clippy://chat/<id> : open a saved chat. */
  | { kind: 'open-chat'; chatId: string }
  /** clippy://join?code=… : an invite to a team. The app asks before joining. */
  | { kind: 'join-team'; code: string }
  /** clippy://auth-callback?… : the browser coming back from sign-in. Handled in the main process only. */
  | { kind: 'auth-callback'; url: string }

/** Invite codes are 40 hex characters (see the create_invite database function). */
export const INVITE_CODE = /^[0-9a-f]{40}$/

/** The invite link for a code. */
export function inviteLink(code: string): string {
  return `${LINK_SCHEME}://join?code=${code}`
}

/** An invite code from a pasted link or a bare code, or null. */
export function inviteCodeFrom(text: string): string | null {
  const t = text.trim()
  if (INVITE_CODE.test(t.toLowerCase())) return t.toLowerCase()
  const link = parseDeepLink(t)
  return link?.kind === 'join-team' ? link.code : null
}

/** Parse a link, or null if it isn't one the app understands. */
export function parseDeepLink(raw: unknown): DeepLink | null {
  if (typeof raw !== 'string' || raw.length > 20_000) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== `${LINK_SCHEME}:`) return null
  const route = url.hostname.toLowerCase()
  if (route === 'new') {
    const prompt = (url.searchParams.get('prompt') ?? '')
      // Keep line breaks and tabs; drop other control characters.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .slice(0, MAX_PROMPT_CHARS)
    return { kind: 'new-chat', prompt }
  }
  if (route === 'join') {
    const code = (url.searchParams.get('code') ?? '').toLowerCase()
    return INVITE_CODE.test(code) ? { kind: 'join-team', code } : null
  }
  if (route === 'auth-callback') return { kind: 'auth-callback', url: raw }
  if (route === 'chat') {
    const chatId = url.pathname.replace(/^\/+|\/+$/g, '')
    return UUID.test(chatId) ? { kind: 'open-chat', chatId } : null
  }
  return null
}
