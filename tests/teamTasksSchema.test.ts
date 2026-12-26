import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const MEMBER = '00000000-0000-4000-8000-000000000003'
const OTHER = '00000000-0000-4000-8000-000000000005'
const STRANGER = '00000000-0000-4000-8000-000000000004'

let db: PGlite
let team: string
let otherTeam: string
let project: string
let strangerProject: string
const err = (p: Promise<unknown>): Promise<string> => p.then(() => 'allowed', (e: Error) => e.message)
const def = JSON.stringify({ prompt: 'Summarise the week', cadence: { kind: 'weekly', day: 5, at: '16:00' }, widget: 'list' })

const publish = async (who: string, opts: { owner?: string; project?: string; team?: string; all?: boolean } = {}): Promise<string> =>
  (
    await as<{ id: string }>(
      db,
      who,
      'insert into public.team_tasks (team_id, owner_id, project_id, name, definition, audience_all, updated_by) values ($1, $2, $3, $4, $5::jsonb, $6, $7) returning id',
      [opts.team ?? team, opts.owner ?? who, opts.project ?? project, 'Weekly summary', def, opts.all ?? true, who]
    )
  )[0]!.id

const shareResult = (who: string, taskId: string | null) =>
  as<{ id: string }>(
    db,
    who,
    "insert into public.shared_chats (team_id, project_id, owner_id, title, team_task_id) values ($1, $2, $3, 'Weekly summary · Fri', $4) returning id",
    [team, project, who, taskId]
  )

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'o@x.com'], [ADMIN, 'a@x.com'], [MEMBER, 'm@x.com'], [OTHER, 'p@x.com'], [STRANGER, 's@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Partners') as id"))[0]!.id
  otherTeam = (await as<{ id: string }>(db, STRANGER, "select public.create_team('Elsewhere') as id"))[0]!.id
  for (const [who, role] of [[ADMIN, 'admin'], [MEMBER, 'member'], [OTHER, 'member']] as const) {
    const [row] = await as<{ code: string }>(db, OWNER, 'select public.create_invite($1, $2) as code', [team, role])
    await as(db, who, 'select public.accept_invite($1)', [row!.code])
  }
  project = (await as<{ id: string }>(db, OWNER, "insert into public.projects (team_id, name, created_by) values ($1, 'Reports', $2) returning id", [team, OWNER]))[0]!.id
  strangerProject = (await as<{ id: string }>(db, STRANGER, "insert into public.projects (team_id, name, created_by) values ($1, 'Theirs', $2) returning id", [otherTeam, STRANGER]))[0]!.id
}, 30_000)

describe('team tasks', () => {
  it('are published by owners and admins as their own, into a project of the team', async () => {
    await publish(ADMIN)
    expect(await err(publish(MEMBER))).toMatch(/row-level security/)
    // Nobody can be made to run someone else's task.
    expect(await err(publish(ADMIN, { owner: OWNER }))).toMatch(/row-level security/)
    expect(await err(publish(OWNER, { project: strangerProject }))).toMatch(/row-level security/)
    expect(await err(publish(OWNER, { team: otherTeam }))).toMatch(/row-level security/)
    expect(await as(db, STRANGER, 'select * from public.team_tasks')).toEqual([])
    expect(await as(db, null, 'select * from public.team_tasks').catch(() => 'denied')).toBe('denied')
  })

  it('are seen by their audience only, and so are their results', async () => {
    const task = await publish(ADMIN, { all: false })
    await as(db, ADMIN, 'insert into public.team_task_audience (task_id, team_id, user_id) values ($1, $2, $3)', [task, team, MEMBER])
    const [chat] = await shareResult(ADMIN, task)
    await as(db, ADMIN, "insert into public.shared_turns (shared_chat_id, turn_id, seq, data) values ($1, 't1', 0, '{\"id\":\"t1\",\"prompt\":\"Summarise\",\"items\":[]}')", [chat!.id])
    for (const who of [ADMIN, OWNER, MEMBER]) {
      expect((await as(db, who, 'select id from public.team_tasks')).length, who).toBe(1)
      expect((await as(db, who, 'select id from public.shared_chats where team_task_id is not null')).length, who).toBe(1)
      expect((await as(db, who, 'select turn_id from public.shared_turns')).length, who).toBe(1)
    }
    // OTHER is in the team but not the audience.
    expect(await as(db, OTHER, 'select id from public.team_tasks')).toEqual([])
    expect(await as(db, OTHER, 'select id from public.shared_chats')).toEqual([])
    expect(await as(db, OTHER, 'select turn_id from public.shared_turns')).toEqual([])
    expect(await as(db, OTHER, "select * from public.search_shared_chats($1, 'summarise')", [team])).toEqual([])
    expect((await as(db, MEMBER, "select * from public.search_shared_chats($1, 'summarise')", [team])).length).toBe(1)
    // Ordinary shared chats are still for everyone in the team.
    await shareResult(MEMBER, null)
    expect((await as(db, OTHER, 'select id from public.shared_chats')).length).toBe(1)
    // Everyone, when the audience is the whole team.
    await as(db, ADMIN, 'update public.team_tasks set audience_all = true, updated_by = $1', [ADMIN])
    expect((await as(db, OTHER, 'select id from public.shared_chats')).length).toBe(2)
  })

  it('have their results shared only by their owner', async () => {
    const task = await publish(ADMIN)
    expect(await err(shareResult(MEMBER, task))).toMatch(/row-level security/)
    expect(await err(shareResult(OWNER, task))).toMatch(/row-level security/)
    const [chat] = await shareResult(ADMIN, task)
    const [mine] = await shareResult(MEMBER, null)
    // The owner reports a run; a chat that isn't this task's result can't be named.
    await as(db, ADMIN, "update public.team_tasks set last_status = 'done', last_run_at = now(), last_result = '{\"kind\":\"list\",\"items\":[]}', last_shared_chat_id = $1, updated_by = $2", [chat!.id, ADMIN])
    expect(await err(as(db, ADMIN, 'update public.team_tasks set last_shared_chat_id = $1, updated_by = $2', [mine!.id, ADMIN]))).toMatch(/row-level security/)
    // Nobody else can change it, or its owner, team or version.
    await as(db, OWNER, "update public.team_tasks set name = 'Hijacked', updated_by = $1", [OWNER])
    expect(await as(db, MEMBER, 'select name, last_status from public.team_tasks')).toEqual([{ name: 'Weekly summary', last_status: 'done' }])
    for (const col of [`owner_id = '${MEMBER}'`, `team_id = '${otherTeam}'`, 'version = 9']) {
      expect(await err(as(db, ADMIN, `update public.team_tasks set ${col}`))).toMatch(/permission denied/)
    }
  })

  it('keep a history of who changed what', async () => {
    const task = await publish(ADMIN)
    await as(db, ADMIN, "update public.team_tasks set last_status = 'done', updated_by = $1", [ADMIN])
    await as(db, ADMIN, "update public.team_tasks set name = 'Friday summary', updated_by = $1", [ADMIN])
    expect(await as(db, MEMBER, 'select version, name, changed_by from public.team_task_versions where task_id = $1 order by version', [task])).toEqual([
      { version: 1, name: 'Weekly summary', changed_by: ADMIN },
      { version: 2, name: 'Friday summary', changed_by: ADMIN }
    ])
    expect(await as(db, MEMBER, 'select version from public.team_tasks')).toEqual([{ version: 2 }])
    expect(await err(as(db, ADMIN, "insert into public.team_task_versions (task_id, version, name, definition, audience_all) values ($1, 7, 'x', '{}', true)", [task]))).toMatch(/permission denied/)
  })

  it('can be subscribed to by the audience only', async () => {
    const task = await publish(ADMIN, { all: false })
    await as(db, ADMIN, 'insert into public.team_task_audience (task_id, team_id, user_id) values ($1, $2, $3)', [task, team, MEMBER])
    await as(db, MEMBER, 'insert into public.team_task_subscriptions (task_id, team_id, user_id) values ($1, $2, $3)', [task, team, MEMBER])
    expect(await err(as(db, OTHER, 'insert into public.team_task_subscriptions (task_id, team_id, user_id) values ($1, $2, $3)', [task, team, OTHER]))).toMatch(/row-level security/)
    expect(await err(as(db, MEMBER, 'insert into public.team_task_subscriptions (task_id, team_id, user_id) values ($1, $2, $3)', [task, team, OTHER]))).toMatch(/row-level security/)
    expect(await as(db, MEMBER, 'select user_id from public.team_task_subscriptions')).toEqual([{ user_id: MEMBER }])
    expect(await as(db, OTHER, 'select user_id from public.team_task_subscriptions')).toEqual([])
    // Only the owner chooses the audience, from the team.
    expect(await err(as(db, MEMBER, 'insert into public.team_task_audience (task_id, team_id, user_id) values ($1, $2, $3)', [task, team, OTHER]))).toMatch(/row-level security/)
    expect(await err(as(db, ADMIN, 'insert into public.team_task_audience (task_id, team_id, user_id) values ($1, $2, $3)', [task, team, STRANGER]))).toMatch(/foreign key/)
    await as(db, MEMBER, 'delete from public.team_task_subscriptions')
    expect(await as(db, MEMBER, 'select * from public.team_task_subscriptions')).toEqual([])
  })

  it('go when their owner leaves, and are removed by the owner or admins only', async () => {
    const t1 = await publish(ADMIN)
    await shareResult(ADMIN, t1)
    await as(db, MEMBER, 'delete from public.team_tasks')
    expect((await as(db, OWNER, 'select id from public.team_tasks')).length).toBe(1)
    await as(db, OWNER, 'select public.remove_member($1, $2)', [team, ADMIN])
    expect(await as(db, OWNER, 'select id from public.team_tasks')).toEqual([])
    expect(await as(db, OWNER, 'select id from public.shared_chats')).toEqual([])
    const t2 = await publish(OWNER)
    await as(db, OWNER, 'delete from public.team_tasks where id = $1', [t2])
    expect(await as(db, OWNER, 'select id from public.team_tasks')).toEqual([])
    expect(await err(as(db, OWNER, 'truncate public.team_tasks'))).toMatch(/permission denied/)
  })
})
