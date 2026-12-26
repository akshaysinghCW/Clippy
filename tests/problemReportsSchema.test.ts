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
const send = (who: string, extra = '') =>
  as(db, who, `insert into public.problem_reports (team_id, reporter_id, app_version, what_happened${extra ? ', status' : ''}) values ($1, $2, '0.46.0', 'It froze'${extra ? `, '${extra}'` : ''})`, [team, who])

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'o@x.com'], [ADMIN, 'a@x.com'], [MEMBER, 'm@x.com'], [STRANGER, 's@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Partners') as id"))[0]!.id
  for (const [who, role] of [[ADMIN, 'admin'], [MEMBER, 'member']] as const) {
    const [row] = await as<{ code: string }>(db, OWNER, 'select public.create_invite($1, $2) as code', [team, role])
    await as(db, who, 'select public.accept_invite($1)', [row!.code])
  }
}, 30_000)

describe('problem reports', () => {
  it('are sent by members as themselves, and read by owners, admins and the sender', async () => {
    await send(MEMBER)
    expect(await err(send(STRANGER))).toMatch(/row-level security/)
    expect(await err(as(db, MEMBER, "insert into public.problem_reports (team_id, reporter_id, app_version, what_happened) values ($1, $2, '1', 'x')", [team, OWNER]))).toMatch(/row-level security/)
    expect(await err(send(MEMBER, 'done'))).toMatch(/row-level security/)
    await send(ADMIN)
    expect((await as(db, OWNER, 'select count(*)::int as n from public.problem_reports'))[0]).toEqual({ n: 2 })
    expect((await as(db, ADMIN, 'select count(*)::int as n from public.problem_reports'))[0]).toEqual({ n: 2 })
    expect((await as(db, MEMBER, 'select count(*)::int as n from public.problem_reports'))[0]).toEqual({ n: 1 })
    expect((await as(db, STRANGER, 'select count(*)::int as n from public.problem_reports'))[0]).toEqual({ n: 0 })
  })

  it('can be marked by owners and admins, but not rewritten', async () => {
    await send(MEMBER)
    await as(db, MEMBER, "update public.problem_reports set status = 'done'")
    expect((await as(db, OWNER, 'select status from public.problem_reports'))[0]).toEqual({ status: 'new' })
    await as(db, ADMIN, "update public.problem_reports set status = 'seen'")
    expect((await as(db, OWNER, 'select status from public.problem_reports'))[0]).toEqual({ status: 'seen' })
    expect(await err(as(db, OWNER, "update public.problem_reports set what_happened = 'nothing'"))).toMatch(/permission denied/)
    await as(db, MEMBER, 'delete from public.problem_reports')
    expect((await as(db, OWNER, 'select count(*)::int as n from public.problem_reports'))[0]).toEqual({ n: 1 })
    await as(db, OWNER, 'delete from public.problem_reports')
    expect((await as(db, OWNER, 'select count(*)::int as n from public.problem_reports'))[0]).toEqual({ n: 0 })
  })

  it('check screenshots, and limit a day’s reports', async () => {
    expect(await err(as(db, MEMBER, "insert into public.problem_reports (team_id, reporter_id, app_version, what_happened, screenshot) values ($1, $2, '1', 'x', 'javascript:alert(1)')", [team, MEMBER]))).toMatch(/check constraint/)
    for (let i = 0; i < 20; i++) await send(MEMBER)
    expect(await err(send(MEMBER))).toMatch(/20 reports today/)
  }, 30_000)
})
