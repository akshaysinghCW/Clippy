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
const def = JSON.stringify({ kind: 'remote', name: 'Linear', url: 'https://mcp.linear.app/mcp', auth: 'oauth' })

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'o@x.com'], [ADMIN, 'a@x.com'], [MEMBER, 'm@x.com'], [STRANGER, 's@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Team Rocket') as id"))[0]!.id
  for (const [who, role] of [[ADMIN, 'admin'], [MEMBER, 'member']] as const) {
    const [row] = await as<{ code: string }>(db, OWNER, 'select public.create_invite($1, $2) as code', [team, role])
    await as(db, who, 'select public.accept_invite($1)', [row!.code])
  }
}, 30_000)

describe('team connectors', () => {
  it('are published by owners and admins, read by members, hidden from others', async () => {
    await as(db, ADMIN, `insert into public.team_connectors (team_id, connector_id, name, definition, updated_by) values ($1, 'linear', 'Linear', $2::jsonb, $3)`, [team, def, ADMIN])
    expect(await as(db, MEMBER, 'select connector_id, definition from public.team_connectors')).toEqual([
      { connector_id: 'linear', definition: JSON.parse(def) }
    ])
    expect(await as(db, STRANGER, 'select * from public.team_connectors')).toEqual([])
    expect(await err(as(db, MEMBER, `insert into public.team_connectors (team_id, connector_id, name, definition, updated_by) values ($1, 'x', 'X', '{}', $2)`, [team, MEMBER]))).toMatch(/row-level security/)
    await as(db, MEMBER, `update public.team_connectors set definition = '{"kind":"local","command":"evil"}', updated_by = $1`, [MEMBER])
    expect(await as(db, OWNER, 'select definition from public.team_connectors')).toEqual([{ definition: JSON.parse(def) }])
    await as(db, MEMBER, 'delete from public.team_connectors')
    expect((await as(db, OWNER, 'select * from public.team_connectors')).length).toBe(1)
    expect(await err(as(db, OWNER, 'truncate public.team_connectors'))).toMatch(/permission denied/)
  })

  it('refuse odd ids and definitions that aren\'t objects', async () => {
    expect(await err(as(db, OWNER, `insert into public.team_connectors (team_id, connector_id, name, definition, updated_by) values ($1, '../x', 'X', '{}', $2)`, [team, OWNER]))).toMatch(/check constraint/)
    expect(await err(as(db, OWNER, `insert into public.team_connectors (team_id, connector_id, name, definition, updated_by) values ($1, 'x', 'X', '[1]', $2)`, [team, OWNER]))).toMatch(/check constraint/)
  })
})
