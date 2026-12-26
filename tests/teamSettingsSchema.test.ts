import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const MEMBER = '00000000-0000-4000-8000-000000000003'
const STRANGER = '00000000-0000-4000-8000-000000000004'
const SHA = 'a'.repeat(64)

let db: PGlite
let team: string
let otherTeam: string
const err = (p: Promise<unknown>): Promise<string> => p.then(() => 'allowed', (e: Error) => e.message)

async function joinTeam(who: string, role = 'member'): Promise<void> {
  const [row] = await as<{ code: string }>(db, OWNER, 'select public.create_invite($1, $2) as code', [team, role])
  await as(db, who, 'select public.accept_invite($1)', [row!.code])
}

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'o@x.com'], [ADMIN, 'a@x.com'], [MEMBER, 'm@x.com'], [STRANGER, 's@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Team Rocket') as id"))[0]!.id
  otherTeam = (await as<{ id: string }>(db, STRANGER, "select public.create_team('Elsewhere') as id"))[0]!.id
  await joinTeam(ADMIN, 'admin')
  await joinTeam(MEMBER)
}, 30_000)

describe('team settings', () => {
  it('are written by owners and admins and read by every member, nobody else', async () => {
    await as(db, ADMIN, `insert into public.team_settings (team_id, instructions, guardrails, updated_by) values ($1, 'British English', '{"blockedCommands":["curl"]}', $2)`, [team, ADMIN])
    expect(await as(db, MEMBER, 'select instructions, guardrails from public.team_settings')).toEqual([
      { instructions: 'British English', guardrails: { blockedCommands: ['curl'] } }
    ])
    expect(await as(db, STRANGER, 'select * from public.team_settings')).toEqual([])
    await as(db, MEMBER, `update public.team_settings set instructions = 'Hacked', updated_by = $1`, [MEMBER])
    expect(await as(db, OWNER, 'select instructions from public.team_settings')).toEqual([{ instructions: 'British English' }])
    expect(await err(as(db, MEMBER, `insert into public.team_settings (team_id, updated_by) values ($1, $2)`, [team, MEMBER]))).toMatch(/row-level security|duplicate/)
    await as(db, OWNER, `update public.team_settings set instructions = 'Metric units', updated_by = $1`, [OWNER])
    expect(await as(db, MEMBER, 'select instructions from public.team_settings')).toEqual([{ instructions: 'Metric units' }])
    expect(await err(as(db, OWNER, `update public.team_settings set team_id = '${otherTeam}'`))).toMatch(/permission denied/)
  })

  it('refuse guardrails that aren\'t a JSON object', async () => {
    expect(await err(as(db, OWNER, `insert into public.team_settings (team_id, guardrails, updated_by) values ($1, '["curl"]', $2)`, [team, OWNER]))).toMatch(/check constraint/)
  })
})

describe('team skills', () => {
  it('are listed for members, managed by owners and admins', async () => {
    await as(db, ADMIN, `insert into public.team_skills (team_id, skill_id, name, sha256, size_bytes, updated_by) values ($1, 'docx', 'docx', $2, 1000, $3)`, [team, SHA, ADMIN])
    expect(await as(db, MEMBER, 'select skill_id from public.team_skills')).toEqual([{ skill_id: 'docx' }])
    expect(await as(db, STRANGER, 'select * from public.team_skills')).toEqual([])
    expect(await err(as(db, MEMBER, `insert into public.team_skills (team_id, skill_id, name, sha256, size_bytes, updated_by) values ($1, 'pdf', 'pdf', $2, 1, $3)`, [team, SHA, MEMBER]))).toMatch(/row-level security/)
    await as(db, MEMBER, 'delete from public.team_skills')
    expect((await as(db, OWNER, 'select * from public.team_skills')).length).toBe(1)
    expect(await err(as(db, OWNER, `insert into public.team_skills (team_id, skill_id, name, sha256, size_bytes, updated_by) values ($1, '../evil', 'x', $2, 1, $3)`, [team, SHA, OWNER]))).toMatch(/check constraint/)
  })

  it('keep their files readable by the team and writable by owners and admins only', async () => {
    const put = (who: string, t: string) => as(db, who, `insert into storage.objects (bucket_id, name) values ('team-skills', $1)`, [`${t}/docx.tar.gz`])
    expect(await err(put(MEMBER, team))).toMatch(/row-level security/)
    expect(await err(put(ADMIN, otherTeam))).toMatch(/row-level security/)
    await put(ADMIN, team)
    expect(await as(db, MEMBER, `select name from storage.objects where bucket_id = 'team-skills'`)).toEqual([{ name: `${team}/docx.tar.gz` }])
    expect(await as(db, STRANGER, `select name from storage.objects where bucket_id = 'team-skills'`)).toEqual([])
    // A name that isn't under a team id matches no team.
    expect(await err(as(db, OWNER, `insert into storage.objects (bucket_id, name) values ('team-skills', 'loose.tar.gz')`))).toMatch(/row-level security/)
  })
})

describe('usage and budgets', () => {
  const report = (who: string, run: string, cost: number, t = team) =>
    as(db, who, 'insert into public.usage_events (team_id, user_id, run_id, cost_usd, input_tokens, output_tokens) values ($1, $2, $3, $4, 10, 5)', [t, who, run, cost])

  it('lets members report only their own runs, once each', async () => {
    await report(MEMBER, 'run-00001', 0.5)
    expect(await err(report(MEMBER, 'run-00001', 0.5))).toMatch(/duplicate key/)
    expect(await err(as(db, MEMBER, 'insert into public.usage_events (team_id, user_id, run_id, cost_usd) values ($1, $2, $3, 1)', [team, OWNER, 'run-00002']))).toMatch(/row-level security/)
    expect(await err(report(MEMBER, 'run-00003', 1, otherTeam))).toMatch(/row-level security/)
    expect(await err(as(db, MEMBER, 'update public.usage_events set cost_usd = 0'))).toMatch(/permission denied/)
    expect(await err(as(db, MEMBER, 'delete from public.usage_events'))).toMatch(/permission denied/)
  })

  it('refuses TRUNCATE on every table, which row-level security wouldn\'t stop', async () => {
    for (const table of ['profiles', 'teams', 'team_members', 'team_invites', 'projects', 'shared_chats', 'shared_turns', 'team_settings', 'team_skills', 'usage_events', 'member_budgets']) {
      expect(await err(as(db, OWNER, `truncate public.${table} cascade`)), table).toMatch(/permission denied/)
    }
  })

  it('shows members their own usage, and owners and admins the whole team\'s', async () => {
    await report(MEMBER, 'run-m0001', 0.25)
    await report(ADMIN, 'run-a0001', 1.5)
    expect(await as(db, MEMBER, 'select cost_usd from public.usage_events')).toEqual([{ cost_usd: '0.250000' }])
    expect((await as(db, ADMIN, 'select * from public.usage_events')).length).toBe(2)
    expect((await as(db, OWNER, 'select * from public.usage_events')).length).toBe(2)
    expect(await as(db, STRANGER, 'select * from public.usage_events')).toEqual([])
  })

  it('lets owners and admins set budgets for team members; members only see their own', async () => {
    await as(db, ADMIN, 'insert into public.member_budgets (team_id, user_id, monthly_usd, updated_by) values ($1, $2, 20, $3)', [team, MEMBER, ADMIN])
    await as(db, OWNER, 'insert into public.member_budgets (team_id, user_id, monthly_usd, updated_by) values ($1, $2, 50, $3)', [team, ADMIN, OWNER])
    expect(await as(db, MEMBER, 'select monthly_usd from public.member_budgets')).toEqual([{ monthly_usd: '20.00' }])
    expect((await as(db, ADMIN, 'select * from public.member_budgets')).length).toBe(2)
    await as(db, MEMBER, `update public.member_budgets set monthly_usd = 10000, updated_by = $1`, [MEMBER])
    expect(await as(db, MEMBER, 'select monthly_usd from public.member_budgets')).toEqual([{ monthly_usd: '20.00' }])
    expect(await err(as(db, MEMBER, 'insert into public.member_budgets (team_id, user_id, monthly_usd, updated_by) values ($1, $2, 1, $2)', [team, MEMBER]))).toMatch(/row-level security|duplicate/)
    expect(await err(as(db, OWNER, 'insert into public.member_budgets (team_id, user_id, monthly_usd, updated_by) values ($1, $2, 5, $3)', [team, STRANGER, OWNER]))).toMatch(/row-level security/)
  })
})
