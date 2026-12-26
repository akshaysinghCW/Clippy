import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const MEMBER = '00000000-0000-4000-8000-000000000003'
const ITEM = '11111111-1111-4111-8111-111111111111'

let db: PGlite
let team: string
const err = (p: Promise<unknown>): Promise<string> => p.then(() => 'allowed', (e: Error) => e.message)

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'o@x.com'], [ADMIN, 'a@x.com'], [MEMBER, 'm@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Partners') as id"))[0]!.id
  for (const [who, role] of [[ADMIN, 'admin'], [MEMBER, 'member']] as const) {
    const [row] = await as<{ code: string }>(db, OWNER, 'select public.create_invite($1, $2) as code', [team, role])
    await as(db, who, 'select public.accept_invite($1)', [row!.code])
  }
}, 30_000)

describe('team versions', () => {
  for (const table of ['team_profiles', 'team_workflows']) {
    const key = table === 'team_profiles' ? 'profile_id' : 'workflow_id'
    it(`are kept with ${table}, set by owners and admins only`, async () => {
      await as(db, ADMIN, `insert into public.${table} (team_id, ${key}, name, definition, updated_by, version) values ($1, $2, 'X', '{}'::jsonb, $3, 2)`, [team, ITEM, ADMIN])
      expect(await as(db, MEMBER, `select version from public.${table}`)).toEqual([{ version: 2 }])
      await as(db, ADMIN, `update public.${table} set version = 3, updated_by = $1`, [ADMIN])
      await as(db, MEMBER, `update public.${table} set version = 9, updated_by = $1`, [MEMBER])
      expect(await as(db, OWNER, `select version from public.${table}`)).toEqual([{ version: 3 }])
      expect(await err(as(db, ADMIN, `update public.${table} set version = 0, updated_by = $1`, [ADMIN]))).toMatch(/check/)
    })
  }

  it('default to 1 for what was published before', async () => {
    await as(db, ADMIN, "insert into public.team_profiles (team_id, profile_id, name, definition, updated_by) values ($1, $2, 'X', '{}'::jsonb, $3)", [team, ITEM, ADMIN])
    expect(await as(db, MEMBER, 'select version from public.team_profiles')).toEqual([{ version: 1 }])
  })
})
