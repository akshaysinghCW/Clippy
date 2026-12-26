// The team's audit log (Stage 40), as the Team window shows it: each entry in
// words, filters, and CSV. Kept free of Electron and the DOM so it can be
// unit-tested.

import { toCsv } from './dataStudio'

export interface AuditEntry {
  id: number
  at: string
  actor: string
  action: string
  target: string
  details: Record<string, unknown>
}

const PUBLISHED: Record<string, string> = {
  skill: 'skill',
  connector: 'connector',
  profile: 'agent profile',
  workflow: 'workflow',
  page: 'Today page',
  team_task: 'team task'
}

const short = (v: unknown, n = 80): string => {
  const s = typeof v === 'string' ? v : JSON.stringify(v ?? '')
  return s.length > n ? `${s.slice(0, n)}…` : s
}

/** What an entry says happened, in words (without who or when). */
export function describeAudit(e: Pick<AuditEntry, 'action' | 'target' | 'details'>): string {
  const d = e.details
  const [kind, verb] = e.action.split('.') as [string, string]
  switch (e.action) {
    case 'member.joined':
      return `${e.target} joined as ${d.role === 'admin' ? 'an admin' : d.role === 'owner' ? 'the owner' : 'a member'}`
    case 'member.left':
      return `${e.target} left the team`
    case 'member.removed':
      return `removed ${e.target} from the team`
    case 'member.role':
      return `changed ${e.target}’s role from ${String(d.from)} to ${String(d.to)}`
    case 'invite.created':
      return `made an invite for ${d.role === 'admin' ? 'an admin' : 'a member'}${Number(d.max_uses) > 1 ? ` (up to ${String(d.max_uses)} people)` : ''}`
    case 'invite.used':
      return `an invite for ${e.target === 'admin' ? 'an admin' : 'a member'} was used`
    case 'invite.revoked':
      return 'revoked an invite'
    case 'team.renamed':
      return `renamed the team from “${String(d.from)}” to “${String(d.to)}”`
    case 'settings.changed': {
      const parts: string[] = []
      if (d.instructions) parts.push('the team instructions')
      if (d.guardrails) parts.push('the guardrails')
      return `changed ${parts.join(' and ') || 'the team settings'}`
    }
    case 'shared_chat.taken_down':
      return `took down “${e.target}”, shared by ${String(d.owner ?? 'someone')}`
    case 'budget.set':
      return `set ${e.target}’s monthly budget to $${String(d.to)}${d.from != null ? ` (was $${String(d.from)})` : ''}`
    case 'budget.removed':
      return `removed ${e.target}’s monthly budget`
    case 'live.invited':
      return `invited ${e.target} into the live chat “${String(d.chat ?? '')}”${d.can_approve ? ', able to approve' : ''}`
    case 'live.removed':
      return `removed ${e.target} from the live chat “${String(d.chat ?? '')}”`
    case 'live.left':
      return `${e.target} left the live chat “${String(d.chat ?? '')}”`
    case 'sso.domain_added':
      return `linked the company domain ${e.target}`
    case 'sso.domain_removed':
      return `unlinked the company domain ${e.target}`
    case 'sso.signed_in':
      return `${e.target} signed in through company sign-in`
    case 'sso.not_assigned':
      return `${e.target} signed in through company sign-in, but the directory hasn’t assigned them, so they didn’t join`
    case 'directory.connected':
      return 'connected the company directory'
    case 'directory.token_replaced':
      return 'replaced the company directory’s token'
    case 'directory.turned_on':
      return 'turned the company directory on'
    case 'directory.turned_off':
      return 'turned the company directory off'
    case 'directory.disconnected':
      return 'disconnected the company directory'
    case 'directory.added':
      return `added ${e.target} to the team`
    case 'directory.removed':
      return `removed ${e.target} from the team`
    case 'directory.kept_owner':
      return `tried to remove ${e.target}, the team’s owner, who stays`
  }
  const thing = PUBLISHED[kind]
  if (thing) {
    const words = verb === 'published' ? 'published' : verb === 'unpublished' || verb === 'removed' ? 'removed' : 'updated'
    return `${words} the ${thing} “${e.target}”${d.version ? ` (version ${String(d.version)})` : ''}`
  }
  return `${e.action}${e.target ? ` ${e.target}` : ''}`
}

/** The change itself, for entries that keep the before and after (settings). */
export function auditChange(e: Pick<AuditEntry, 'details'>): { what: string; from: string; to: string }[] {
  const out: { what: string; from: string; to: string }[] = []
  for (const [what, v] of Object.entries(e.details)) {
    if (v && typeof v === 'object' && 'to' in (v as Record<string, unknown>)) {
      const c = v as { from?: unknown; to?: unknown }
      out.push({ what, from: c.from === undefined || c.from === null ? '' : short(c.from, 2000), to: short(c.to, 2000) })
    }
  }
  return out
}

/** The kinds of entry, for the filter. */
export const AUDIT_KINDS: readonly { id: string; name: string }[] = [
  { id: 'member', name: 'People' },
  { id: 'invite', name: 'Invites' },
  { id: 'settings', name: 'Settings and guardrails' },
  { id: 'published', name: 'Published things' },
  { id: 'shared_chat', name: 'Shared chats' },
  { id: 'live', name: 'Live chats' },
  { id: 'sso', name: 'Company sign-in' },
  { id: 'directory', name: 'Directory sync' },
  { id: 'budget', name: 'Budgets' },
  { id: 'team', name: 'The team' }
]

export function auditKind(action: string): string {
  const kind = action.split('.')[0]!
  return kind in PUBLISHED ? 'published' : kind
}

/** The entries as CSV: when, who, what, and the details. */
export function auditCsv(entries: AuditEntry[]): string {
  return toCsv(
    ['When', 'Who', 'What', 'Details'],
    entries.map((e) => [e.at, e.actor, describeAudit(e), JSON.stringify(e.details)])
  )
}
