import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const MEMBER = '00000000-0000-4000-8000-000000000003'
const STRANGER = '00000000-0000-4000-8000-000000000004'
const WORKFLOW = '11111111-1111-4111-8111-111111111111'

let db: PGlite
let team: string
let otherTeam: string
const err = (p: Promise<unknown>): Promise<string> => p.then(() => 'allowed', (e: Error) => e.message)
const def = JSON.stringify({ name: 'Quick chores', description: '', inputs: [{ name: 'topic', label: 'Topic', kind: 'text', required: true }], steps: [{ name: 'Research', prompt: 'Research {{topic}}', profileRef: null, gate: null }] })
const publish = (who: string, t = team) =>
  as(db, who, 'insert into public.team_workflows (team_id, workflow_id, name, definition, updated_by) values ($1, $2, $3, $4::jsonb, $5)', [t, WORKFLOW, 'Quick chores', def, who])

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'o@x.com'], [ADMIN, 'a@x.com'], [MEMBER, 'm@x.com'], [STRANGER, 's@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Partners') as id"))[0]!.id
  otherTeam = (await as<{ id: string }>(db, STRANGER, "select public.create_team('Elsewhere') as id"))[0]!.id
  for (const [who, role] of [[ADMIN, 'admin'], [MEMBER, 'member']] as const) {
    const [row] = await as<{ code: string }>(db, OWNER, 'select public.create_invite($1, $2) as code', [team, role])
    await as(db, who, 'select public.accept_invite($1)', [row!.code])
  }
}, 30_000)

describe('team workflows', () => {
  it('are published by owners and admins, read by members, hidden from other teams', async () => {
    await publish(ADMIN)
    expect(await as(db, MEMBER, 'select workflow_id, name, definition from public.team_workflows')).toEqual([
      { workflow_id: WORKFLOW, name: 'Quick chores', definition: JSON.parse(def) }
    ])
    expect(await as(db, STRANGER, 'select * from public.team_workflows')).toEqual([])
    expect(await as(db, null, 'select * from public.team_workflows').catch(() => 'denied')).toBe('denied')
  })

  it('can’t be published or changed by members, or put in another team', async () => {
    expect(await err(publish(MEMBER))).toMatch(/row-level security/)
    expect(await err(publish(OWNER, otherTeam))).toMatch(/row-level security/)
    await publish(OWNER)
    await as(db, MEMBER, `update public.team_workflows set definition = '{"name":"x","shell":true}', updated_by = $1`, [MEMBER])
    await as(db, MEMBER, 'delete from public.team_workflows')
    expect(await as(db, OWNER, 'select definition from public.team_workflows')).toEqual([{ definition: JSON.parse(def) }])
    expect(await err(as(db, OWNER, `update public.team_workflows set team_id = $1`, [otherTeam]))).toMatch(/permission denied/)
    // Changes record who made them.
    expect(await err(as(db, ADMIN, `update public.team_workflows set name = 'Chores', updated_by = $1`, [OWNER]))).toMatch(/row-level security/)
    await as(db, ADMIN, `update public.team_workflows set name = 'Chores', updated_by = $1`, [ADMIN])
    expect(await as(db, MEMBER, 'select name from public.team_workflows')).toEqual([{ name: 'Chores' }])
    expect(await err(as(db, OWNER, 'truncate public.team_workflows'))).toMatch(/permission denied/)
    await as(db, ADMIN, 'delete from public.team_workflows')
    expect(await as(db, OWNER, 'select * from public.team_workflows')).toEqual([])
  })

  it('refuse definitions that aren’t objects, and empty names', async () => {
    expect(await err(as(db, OWNER, 'insert into public.team_workflows (team_id, workflow_id, name, definition, updated_by) values ($1, $2, $3, $4::jsonb, $5)', [team, WORKFLOW, 'x', '[1]', OWNER]))).toMatch(/check/)
    expect(await err(as(db, OWNER, 'insert into public.team_workflows (team_id, workflow_id, name, definition, updated_by) values ($1, $2, $3, $4::jsonb, $5)', [team, WORKFLOW, '', def, OWNER]))).toMatch(/check/)
  })
})
