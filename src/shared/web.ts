// Web tools (Stage 24): the CLI's WebSearch and WebFetch, behind the user's
// settings, approvals and the team's rules. Kept free of Electron and the DOM
// so it can be unit-tested and used by the UI.

export const WEB_SEARCH = 'WebSearch'
export const WEB_FETCH = 'WebFetch'
export const WEB_TOOLS: ReadonlySet<string> = new Set([WEB_SEARCH, WEB_FETCH])

/** Each web tool: ask each time, allow without asking, or off. */
export type WebChoice = 'ask' | 'allow' | 'off'

export interface WebSettings {
  search: WebChoice
  fetch: WebChoice
}

export const DEFAULT_WEB: WebSettings = { search: 'ask', fetch: 'ask' }

export function parseWebSettings(raw: unknown): WebSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const choice = (v: unknown, d: WebChoice): WebChoice => (v === 'ask' || v === 'allow' || v === 'off' ? v : d)
  return { search: choice(r.search, DEFAULT_WEB.search), fetch: choice(r.fetch, DEFAULT_WEB.fetch) }
}

export function webChoice(settings: WebSettings, tool: string): WebChoice {
  return tool === WEB_SEARCH ? settings.search : settings.fetch
}

/** "*.example.com" or "example.com" (which also covers its subdomains), lowercased; or null if it isn't a site. */
export function normalSite(site: string): string | null {
  const s = site.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\*\./, '')
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : null
}

/** Whether `host` is `site` or one of its subdomains. */
export function siteMatches(host: string, site: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '')
  const s = normalSite(site)
  return Boolean(s) && (h === s || h.endsWith(`.${s}`))
}

/**
 * Hosts on this Mac or the local network, which a web page fetch must not
 * reach (WebFetch runs outside the sandbox, so it could reach a router's or
 * another device's admin page).
 */
export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || h.endsWith('.home.arpa')) return true
  if (!h.includes('.') && !h.includes(':')) return true // a bare name resolves on the local network
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  }
  if (h.includes(':')) return h === '::1' || h === '::' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('::ffff:')
  // Numeric forms that aren't dotted quads (e.g. 2130706433, 0x7f.1) are refused too.
  return /^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+))*$/i.test(h)
}

/** The team's site rules for web tools. */
export interface WebRules {
  /** Sites web tools may use; empty means any (except blocked ones). */
  allowedSites: string[]
  /** Sites web tools (and shell commands) can't reach. */
  blockedSites: string[]
}

/** Why a page fetch is refused, or null if it may go ahead (to approval). */
export function fetchProblem(input: unknown, rules: WebRules, teamName = 'your team'): string | null {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  if (typeof r.url !== 'string' || !r.url.trim()) return 'Refused: give the address of the page to read.'
  let url: URL
  try {
    url = new URL(r.url.trim())
  } catch {
    return `Refused: "${r.url}" isn’t a web address.`
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Refused: only http and https pages can be read.'
  if (url.username || url.password) return 'Refused: addresses with a user name or password in them can’t be read.'
  const host = url.hostname
  if (isPrivateHost(host)) return `Refused: ${host} is on this Mac or the local network, which web tools can’t reach.`
  const blocked = rules.blockedSites.find((s) => siteMatches(host, s))
  if (blocked) return `Refused: ${teamName} blocks ${blocked} for web tools.`
  if (rules.allowedSites.length && !rules.allowedSites.some((s) => siteMatches(host, s))) {
    return `Refused: ${teamName} only allows these sites for web tools: ${rules.allowedSites.join(', ')}.`
  }
  return null
}

/**
 * A search's input with the team's rules applied: limited to the allowed
 * sites when there are any, with blocked sites excluded. (The search API
 * takes allowed or blocked domains, not both.) `problem` is set if nothing
 * could be searched.
 */
export function searchWithRules(input: unknown, rules: WebRules, teamName = 'your team'): { input: Record<string, unknown>; problem: string | null } {
  const r = { ...((input && typeof input === 'object' ? input : {}) as Record<string, unknown>) }
  if (typeof r.query !== 'string' || !r.query.trim()) return { input: r, problem: 'Refused: give something to search for.' }
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(normalSite).filter((x): x is string => Boolean(x)) : [])
  const asked = list(r.allowed_domains)
  const blocked = [...new Set([...list(r.blocked_domains), ...rules.blockedSites.map(normalSite).filter((x): x is string => Boolean(x))])]
  const teamAllowed = rules.allowedSites.map(normalSite).filter((x): x is string => Boolean(x))
  let allowed: string[] = asked
  if (teamAllowed.length) allowed = asked.length ? asked.filter((d) => teamAllowed.some((t) => siteMatches(d, t))) : teamAllowed
  allowed = allowed.filter((d) => !blocked.some((b) => siteMatches(d, b)))
  delete r.allowed_domains
  delete r.blocked_domains
  if (allowed.length) r.allowed_domains = allowed
  else if (asked.length || teamAllowed.length) return { input: r, problem: `Refused: ${teamName}’s rules leave no sites to search.` }
  else if (blocked.length) r.blocked_domains = blocked
  return { input: r, problem: null }
}

/** The sources in a web search's result ("Links: [{title, url}]"), http(s) only. */
export function searchSources(result: string | undefined): { title: string; url: string }[] {
  if (!result) return []
  const out: { title: string; url: string }[] = []
  for (const m of result.matchAll(/^Links: (\[.*\])$/gm)) {
    try {
      for (const l of JSON.parse(m[1]!) as unknown[]) {
        const o = (l && typeof l === 'object' ? l : {}) as Record<string, unknown>
        if (typeof o.url === 'string' && /^https?:\/\//i.test(o.url) && !out.some((x) => x.url === o.url)) {
          out.push({ url: o.url, title: typeof o.title === 'string' && o.title.trim() ? o.title.trim() : o.url })
        }
      }
    } catch {
      // Not a list of links: skip it.
    }
  }
  return out.slice(0, 30)
}
