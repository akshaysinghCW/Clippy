// docs/ADMIN-GUIDE.md gives SQL for the Supabase project owner to transfer a
// team's ownership (there's no way in the app). This runs that exact block,
// read from the guide, against the real migrations.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const OUTSIDER = '00000000-0000-4000-8000-000000000003'

const guide = readFileSync(join(__dirname, '..', 'docs', 'ADMIN-GUIDE.md'), 'utf8')
const block = /<!-- transfer-sql: start -->\s*```sql\n([\s\S]*?)```\s*<!-- transfer-sql: end -->/.exec(guide)?.[1]
const transfer = (team: string, from: string, to: string): string =>
  block!.replace("'Partners'", `'${team}'`).replace("'current.owner@example.com'", `'${from}'`).replace("'new.owner@example.com'", `'${to}'`)

let db: PGlite
let team: string
const err = (p: Promise<unknown>): Promise<string> => p.then(() => 'allowed', (e: Error) => e.message)
// The SQL Editor runs as the database's administrator.
const asAdministrator = async (sql: string): Promise<void> => {
  await db.exec('reset role;')
  await db.exec(sql)
}
const roles = async (): Promise<Record<string, string>> =>
  Object.fromEntries((await as<{ user_id: string; role: string }>(db, OWNER, 'select user_id, role from public.team_members where team_id = $1', [team])).map((r) => [r.user_id, r.role]))

beforeEach(async () => {
  db = await freshDatabase()
  await addUser(db, OWNER, 'Owner@x.com')
  await addUser(db, ADMIN, 'admin@x.com')
  await addUser(db, OUTSIDER, 'out@x.com')
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Partners') as id"))[0]!.id
  const [inv] = await as<{ code: string }>(db, OWNER, "select public.create_invite($1, 'admin') as code", [team])
  await as(db, ADMIN, 'select public.accept_invite($1)', [inv!.code])
}, 30_000)

describe('the ownership transfer in ADMIN-GUIDE.md', () => {
  it('is in the guide', () => {
    expect(block).toMatch(/do \$\$/)
  })

  it('makes the new owner the owner, and the old one an admin, in the log too', async () => {
    // Nobody can do it through the app.
    expect(await err(as(db, OWNER, "select public.set_member_role($1, $2, 'admin')", [team, OWNER]))).toMatch(/can't be changed/)
    await asAdministrator(transfer('Partners', 'owner@x.com', 'ADMIN@x.com'))
    expect(await roles()).toEqual({ [OWNER]: 'admin', [ADMIN]: 'owner' })
    // The new owner can do owner things; the old one can't.
    await as(db, ADMIN, "select public.set_member_role($1, $2, 'member')", [team, OWNER])
    expect(await err(as(db, OWNER, 'select public.delete_team($1)', [team]))).toMatch(/Only the team's owner/)
    const log = await as<{ action: string }>(db, ADMIN, "select action from public.audit_log where team_id = $1 and action = 'member.role'", [team])
    expect(log.length).toBeGreaterThanOrEqual(2)
  })

  it('refuses wrong names, emails and roles, and changes nothing', async () => {
    expect(await err(asAdministrator(transfer('Nope', 'owner@x.com', 'admin@x.com')))).toMatch(/No team, or more than one/)
    expect(await err(asAdministrator(transfer('Partners', 'owner@x.com', 'nobody@x.com')))).toMatch(/exactly one account/)
    expect(await err(asAdministrator(transfer('Partners', 'admin@x.com', 'owner@x.com')))).toMatch(/isn't this team's owner/)
    expect(await err(asAdministrator(transfer('Partners', 'owner@x.com', 'out@x.com')))).toMatch(/must already be in the team/)
    await as(db, OUTSIDER, "select public.create_team('Partners')")
    expect(await err(asAdministrator(transfer('Partners', 'owner@x.com', 'admin@x.com')))).toMatch(/more than one team/)
    expect(await roles()).toEqual({ [OWNER]: 'owner', [ADMIN]: 'admin' })
  })
})
