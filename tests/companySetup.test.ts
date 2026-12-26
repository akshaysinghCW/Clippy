import { describe, expect, it } from 'vitest'
import { cleanDomain, companyMissing, scimUrl } from '../src/shared/companySignIn'
import { auditKind, describeAudit } from '../src/shared/audit'

describe('company sign-in setup', () => {
  it('checks domains as typed', () => {
    expect(cleanDomain(' @Acme.COM ')).toBe('acme.com')
    expect(cleanDomain('eu.acme.co.uk')).toBe('eu.acme.co.uk')
    for (const bad of ['acme', 'ann@acme.com', '-acme.com', 'acme..com', '', 42]) expect(() => cleanDomain(bad)).toThrow(/Enter a domain/)
  })
  it('knows the SCIM address and a missing database update', () => {
    expect(scimUrl('https://ref.supabase.co/')).toBe('https://ref.supabase.co/functions/v1/scim/v2')
    expect(companyMissing('relation "public.company_domains" does not exist')).toBe(true)
    expect(companyMissing("Could not find the function public.connect_directory(p_team) in the schema cache")).toBe(true)
    expect(companyMissing('Only the team\'s owner can link a company domain.')).toBe(false)
  })
  it('describes its audit entries', () => {
    expect(describeAudit({ action: 'directory.removed', target: 'Ann', details: {} })).toBe('removed Ann from the team')
    expect(describeAudit({ action: 'sso.signed_in', target: 'Ann', details: {} })).toBe('Ann signed in through company sign-in')
    expect(auditKind('directory.added')).toBe('directory')
  })
})
