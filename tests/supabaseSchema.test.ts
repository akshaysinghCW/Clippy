import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const MEMBER = '00000000-0000-4000-8000-000000000003'
const STRANGER = '00000000-0000-4000-8000-000000000004'

let db: PGlite
let team: string

async function invite(by: string, role = 'member', maxUses = 1): Promise<string> {
  const [row] = await as<{ code: string }>(db, by, 'select public.create_invite($1, $2, $3) as code', [team, role, maxUses])
  return row!.code
}
async function join(who: string, code: string): Promise<void> {
  await as(db, who, 'select public.accept_invite($1)', [code])
}

beforeEach(async () => {
  db = await freshDatabase()
  await addUser(db, OWNER, 'owner@example.com', 'Olive Owner')
  await addUser(db, ADMIN, 'admin@example.com')
  await addUser(db, MEMBER, 'member@example.com')
  await addUser(db, STRANGER, 'stranger@example.com')
  const [row] = await as<{ id: string }>(db, OWNER, "select public.create_team('Partners') as id")
  team = row!.id
}, 30_000)

describe('teams', () => {
  it('makes the creator the owner, and keeps the team hidden from everyone else', async () => {
    expect(await as(db, OWNER, 'select name from public.teams')).toEqual([{ name: 'Partners' }])
    expect(await as(db, OWNER, 'select user_id, role from public.team_members')).toEqual([{ user_id: OWNER, role: 'owner' }])
    expect(await as(db, STRANGER, 'select * from public.teams')).toEqual([])
    expect(await as(db, STRANGER, 'select * from public.team_members')).toEqual([])
    expect(await as(db, null, 'select * from public.teams').catch((e) => e.message)).toMatch(/permission denied/)
  })

  it('creates profiles on sign-up, visible only to yourself and teammates', async () => {
    expect(await as(db, OWNER, 'select display_name, email from public.profiles')).toEqual([{ display_name: 'Olive Owner', email: 'owner@example.com' }])
    await join(MEMBER, await invite(OWNER))
    const seen = await as<{ email: string }>(db, MEMBER, 'select email from public.profiles order by email')
    expect(seen.map((p) => p.email)).toEqual(['member@example.com', 'owner@example.com'])
    expect((await as<{ email: string }>(db, STRANGER, 'select email from public.profiles')).map((p) => p.email)).toEqual(['stranger@example.com'])
  })

  it('refuses direct writes: changes only go through the functions', async () => {
    const err = (sql: string, uid = OWNER) => as(db, uid, sql).then(() => 'allowed', (e) => e.message)
    expect(await err(`insert into public.teams (name) values ('Sneaky')`)).toMatch(/permission denied/)
    expect(await err(`insert into public.team_members (team_id, user_id, role) values ('${team}', '${STRANGER}', 'owner')`, STRANGER)).toMatch(/permission denied/)
    expect(await err(`update public.team_members set role = 'owner'`)).toMatch(/permission denied/)
    expect(await err(`update public.profiles set email = 'x@example.com'`)).toMatch(/permission denied/)
    // Display names can be changed, but only your own.
    await as(db, MEMBER, `update public.profiles set display_name = 'Mo'`)
    await join(MEMBER, await invite(OWNER))
    expect(await as(db, OWNER, `select display_name from public.profiles where id = '${MEMBER}'`)).toEqual([{ display_name: 'Mo' }])
    await as(db, MEMBER, `update public.profiles set display_name = 'Hacked' where id = '${OWNER}'`)
    expect(await as(db, OWNER, `select display_name from public.profiles where id = '${OWNER}'`)).toEqual([{ display_name: 'Olive Owner' }])
  })

  it('needs a signed-in user for every function', async () => {
    expect(await as(db, null, "select public.create_team('x')").catch((e) => e.message)).toMatch(/permission denied/)
  })
})

describe('invites', () => {
  it('lets a person preview and join with a valid code, once', async () => {
    const code = await invite(OWNER)
    expect(code).toMatch(/^[0-9a-f]{40}$/)
    expect(await as(db, MEMBER, 'select * from public.invite_preview($1)', [code])).toEqual([{ team_name: 'Partners', role: 'member' }])
    await join(MEMBER, code)
    expect(await as(db, MEMBER, 'select name from public.teams')).toEqual([{ name: 'Partners' }])
    // Single use: the next person can't use it, and the preview shows nothing.
    expect(await as(db, STRANGER, 'select * from public.invite_preview($1)', [code])).toEqual([])
    expect(await join(STRANGER, code).catch((e) => e.message)).toMatch(/isn't valid any more/)
  })

  it('refuses revoked, expired and made-up codes', async () => {
    const code = await invite(OWNER, 'member', 5)
    const [row] = await as<{ id: string }>(db, OWNER, 'select id from public.team_invites')
    await as(db, OWNER, 'select public.revoke_invite($1)', [row!.id])
    expect(await join(MEMBER, code).catch((e) => e.message)).toMatch(/isn't valid/)
    const old = await invite(OWNER)
    await db.exec(`reset role; update public.team_invites set expires_at = now() - interval '1 minute' where code = '${old}'`)
    expect(await join(MEMBER, old).catch((e) => e.message)).toMatch(/isn't valid/)
    expect(await join(MEMBER, 'f'.repeat(40)).catch((e) => e.message)).toMatch(/isn't valid/)
  })

  it('shows invites only to owners and admins, and only the owner can invite admins', async () => {
    await join(ADMIN, await invite(OWNER, 'admin'))
    await join(MEMBER, await invite(ADMIN, 'member'))
    expect(await invite(ADMIN, 'admin').catch((e) => e.message)).toMatch(/Only the team's owner can invite admins/)
    expect(await invite(MEMBER).catch((e) => e.message)).toMatch(/owner or an admin/)
    expect((await as(db, ADMIN, 'select code from public.team_invites')).length).toBe(2)
    expect(await as(db, MEMBER, 'select code from public.team_invites')).toEqual([])
    expect(await invite(STRANGER).catch((e) => e.message)).toMatch(/owner or an admin/)
  })
})

describe('roles and leaving', () => {
  beforeEach(async () => {
    await join(ADMIN, await invite(OWNER, 'admin'))
    await join(MEMBER, await invite(OWNER))
  })

  it('lets only the owner change roles, never the owner\'s own', async () => {
    await as(db, OWNER, 'select public.set_member_role($1, $2, $3)', [team, MEMBER, 'admin'])
    expect(await as(db, OWNER, `select role from public.team_members where user_id = '${MEMBER}'`)).toEqual([{ role: 'admin' }])
    expect(await as(db, ADMIN, 'select public.set_member_role($1, $2, $3)', [team, MEMBER, 'member']).catch((e) => e.message)).toMatch(/Only the team's owner/)
    expect(await as(db, OWNER, 'select public.set_member_role($1, $2, $3)', [team, OWNER, 'member']).catch((e) => e.message)).toMatch(/owner's role can't be changed/)
    expect(await as(db, OWNER, 'select public.set_member_role($1, $2, $3)', [team, MEMBER, 'owner']).catch((e) => e.message)).toMatch(/admin or member/)
  })

  it('lets admins remove members (not admins or the owner), and anyone but the owner leave', async () => {
    expect(await as(db, MEMBER, 'select public.remove_member($1, $2)', [team, ADMIN]).catch((e) => e.message)).toMatch(/can't remove/)
    expect(await as(db, ADMIN, 'select public.remove_member($1, $2)', [team, OWNER]).catch((e) => e.message)).toMatch(/can't remove/)
    await as(db, ADMIN, 'select public.remove_member($1, $2)', [team, MEMBER])
    expect(await as(db, MEMBER, 'select * from public.teams')).toEqual([])
    await as(db, ADMIN, 'select public.remove_member($1, $2)', [team, ADMIN])
    expect(await as(db, OWNER, 'select role from public.team_members')).toEqual([{ role: 'owner' }])
    expect(await as(db, OWNER, 'select public.remove_member($1, $2)', [team, OWNER]).catch((e) => e.message)).toMatch(/owner can't leave/)
  })

  it('lets only the owner delete the team, which removes everything in it', async () => {
    expect(await as(db, ADMIN, 'select public.delete_team($1)', [team]).catch((e) => e.message)).toMatch(/Only the team's owner/)
    await as(db, OWNER, 'select public.delete_team($1)', [team])
    await db.exec('reset role;')
    expect((await db.query('select count(*)::int as n from public.team_members')).rows).toEqual([{ n: 0 }])
    expect((await db.query('select count(*)::int as n from public.team_invites')).rows).toEqual([{ n: 0 }])
  })

  it('lets admins rename, not members', async () => {
    await as(db, ADMIN, "select public.rename_team($1, ' Partners LLP ')", [team])
    expect(await as(db, MEMBER, 'select name from public.teams')).toEqual([{ name: 'Partners LLP' }])
    expect(await as(db, MEMBER, "select public.rename_team($1, 'x')", [team]).catch((e) => e.message)).toMatch(/owner or an admin/)
  })
})

describe('releases bucket', () => {
  it('lets team members read release files, and nobody else', async () => {
    await db.exec(`reset role; insert into storage.objects (bucket_id, name) values ('releases', 'latest.json')`)
    expect(await as(db, OWNER, 'select name from storage.objects')).toEqual([{ name: 'latest.json' }])
    expect(await as(db, STRANGER, 'select name from storage.objects')).toEqual([])
    expect(await as(db, null, 'select name from storage.objects')).toEqual([])
  })
})
