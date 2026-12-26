// Company sign-in (SAML single sign-on) and directory sync (SCIM), Stage 44.

export interface CompanySetup {
  /** 'not-set-up': the Stage 44 database update isn't there. */
  status: 'ready' | 'not-set-up'
  domains: { domain: string; createdAt: string }[]
  directory: { enabled: boolean; tokenHint: string; createdAt: string; lastSyncAt: string | null } | null
  /** People the directory assigned (owners and admins see them). */
  people: { userName: string; displayName: string; active: boolean }[]
  /** Where the directory sends changes (the SCIM base address). */
  scimUrl: string
}

/** The SCIM endpoint for a Supabase project. */
export function scimUrl(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/scim/v2`
}

const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/

/** A domain as typed ("@Acme.com", "acme.com "), checked. */
export function cleanDomain(v: unknown): string {
  const d = typeof v === 'string' ? v.trim().toLowerCase().replace(/^@/, '') : ''
  if (!DOMAIN.test(d) || d.length > 253) throw new Error('Enter a domain, like acme.com.')
  return d
}

/** True if a database error means the Stage 44 update hasn't been run. */
export function companyMissing(message: string): boolean {
  return /(company_domains|directories|directory_users|add_company_domain|connect_directory)/.test(message) && /(does not exist|schema cache|could not find)/i.test(message)
}
