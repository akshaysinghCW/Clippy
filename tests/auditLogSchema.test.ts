import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const MEMBER = '00000000-0000-4000-8000-000000000003'
const STRANGER = '00000000-0000-4000-8000-000000000004'

let db: PGlite
let team: string
const err = (p: Promise<unknown>): Promise<string> => p.then(() => 'allowed', (e: Error) => e.message)
const log = (who = OWNER) => as<{ action: string; target: string; actor_id: string | null; details: Record<string, unknown> }>(db, who, 'select action, target, actor_id, details from public.audit_log order by id')

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'o@x.com'], [ADMIN, 'a@x.com'], [MEMBER, 'm@x.com'], [STRANGER, 's@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Partners') as id"))[0]!.id
  for (const [who, role] of [[ADMIN, 'admin'], [MEMBER, 'member']] as const) {
    const [row] = await as<{ code: string }>(db, OWNER, 'select public.create_invite($1, $2) as code', [team, role])
    await as(db, who, 'select public.accept_invite($1)', [row!.code])
  }
}, 30_000)

describe('the audit log', () => {
  it('records who joined, through which invite, and who did it', async () => {
    const entries = await log()
    expect(entries.map((e) => e.action)).toEqual(['member.joined', 'invite.created', 'member.joined', 'invite.used', 'invite.created', 'member.joined', 'invite.used'])
    // People are shown by name (the test accounts' names are the start of their addresses).
    expect(entries[2]).toMatchObject({ action: 'member.joined', target: 'a', actor_id: ADMIN, details: { role: 'admin' } })
    expect(entries[1]).toMatchObject({ action: 'invite.created', actor_id: OWNER })
  })

  it('records settings with their old and new values, publishing, roles, budgets and removals', async () => {
    await as(db, OWNER, "insert into public.team_settings (team_id, instructions, updated_by) values ($1, 'Be brief.', $2)", [team, OWNER])
    await as(db, ADMIN, "update public.team_settings set instructions = 'Be very brief.', updated_by = $2 where team_id = $1", [team, ADMIN])
    await as(db, ADMIN, "insert into public.team_profiles (team_id, profile_id, name, definition, updated_by) values ($1, gen_random_uuid(), 'Writer', '{}'::jsonb, $2)", [team, ADMIN])
    await as(db, ADMIN, 'delete from public.team_profiles')
    await as(db, OWNER, "select public.set_member_role($1, $2, 'admin')", [team, MEMBER])
    await as(db, OWNER, 'insert into public.member_budgets (team_id, user_id, monthly_usd, updated_by) values ($1, $2, 25, $3)', [team, MEMBER, OWNER])
    await as(db, OWNER, 'select public.remove_member($1, $2)', [team, MEMBER])
    await as(db, OWNER, "select public.rename_team($1, 'Partners Ltd')", [team])
    const rest = (await log()).slice(7)
    expect(rest.map((e) => [e.action, e.target])).toEqual([
      ['settings.changed', ''],
      ['settings.changed', ''],
      ['profile.published', 'Writer'],
      ['profile.unpublished', 'Writer'],
      ['member.role', 'm'],
      ['budget.set', 'm'],
      ['member.removed', 'm'],
      ['team.renamed', 'Partners Ltd']
    ])
    expect(rest[1]!.details).toEqual({ instructions: { from: 'Be brief.', to: 'Be very brief.' } })
    expect(rest[4]!.details).toEqual({ from: 'member', to: 'admin' })
  })

  it('records a shared chat taken down by an admin, but not one unshared by its owner', async () => {
    const share = (who: string, title: string) => as(db, who, 'insert into public.shared_chats (team_id, owner_id, title) values ($1, $2, $3)', [team, who, title])
    await share(MEMBER, 'Mine')
    await share(MEMBER, 'Taken')
    await as(db, MEMBER, "delete from public.shared_chats where title = 'Mine'")
    await as(db, ADMIN, "delete from public.shared_chats where title = 'Taken'")
    const taken = (await log()).filter((e) => e.action.startsWith('shared_chat'))
    expect(taken).toEqual([{ action: 'shared_chat.taken_down', target: 'Taken', actor_id: ADMIN, details: { owner: 'm' } }])
  })

  it('is read by owners and admins only, and nobody can change it', async () => {
    expect((await log(ADMIN)).length).toBeGreaterThan(0)
    expect(await log(MEMBER)).toEqual([])
    expect(await log(STRANGER)).toEqual([])
    for (const sql of [
      "insert into public.audit_log (team_id, action) values ($1, 'fake')",
      'update public.audit_log set action = $1',
      'delete from public.audit_log where team_id = $1',
      'truncate public.audit_log'
    ]) {
      expect(await err(as(db, OWNER, sql, sql.includes('$1') ? [team] : []))).toMatch(/permission denied/)
    }
    expect(await err(as(db, OWNER, "select public.audit_write($1, 'fake', '', '{}')", [team]))).toMatch(/permission denied/)
  })

  it('goes with the team, and doesn’t stop it being deleted', async () => {
    expect((await log()).length).toBeGreaterThan(0)
    await as(db, OWNER, 'select public.delete_team($1)', [team])
    expect(await as(db, OWNER, 'select count(*)::int as n from public.teams')).toEqual([{ n: 0 }])
    expect(await log()).toEqual([])
  })
})
