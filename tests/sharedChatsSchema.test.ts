import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const MEMBER = '00000000-0000-4000-8000-000000000003'
const STRANGER = '00000000-0000-4000-8000-000000000004'

let db: PGlite
let team: string
let otherTeam: string

const err = (p: Promise<unknown>): Promise<string> => p.then(() => 'allowed', (e: Error) => e.message)

async function joinTeam(t: string, who: string, by = OWNER, role = 'member'): Promise<void> {
  const [row] = await as<{ code: string }>(db, by, 'select public.create_invite($1, $2) as code', [t, role])
  await as(db, who, 'select public.accept_invite($1)', [row!.code])
}

async function share(who: string, opts: { team?: string; project?: string | null; title?: string } = {}): Promise<string> {
  const [row] = await as<{ id: string }>(
    db,
    who,
    'insert into public.shared_chats (team_id, project_id, owner_id, title, folder_name) values ($1, $2, $3, $4, $5) returning id',
    [opts.team ?? team, opts.project ?? null, who, opts.title ?? 'Tidy the notes', 'notes']
  )
  return row!.id
}

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'o@x.com'], [ADMIN, 'a@x.com'], [MEMBER, 'm@x.com'], [STRANGER, 's@x.com']] as const) {
    await addUser(db, id, email)
  }
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Partners') as id"))[0]!.id
  otherTeam = (await as<{ id: string }>(db, STRANGER, "select public.create_team('Elsewhere') as id"))[0]!.id
  await joinTeam(team, ADMIN, OWNER, 'admin')
  await joinTeam(team, MEMBER)
}, 30_000)

describe('projects', () => {
  it('are visible to the whole team, and nobody else', async () => {
    await as(db, MEMBER, "insert into public.projects (team_id, name, instructions, created_by) values ($1, 'Website', 'Use British English', $2)", [team, MEMBER])
    expect(await as(db, OWNER, 'select name, instructions from public.projects')).toEqual([{ name: 'Website', instructions: 'Use British English' }])
    expect(await as(db, STRANGER, 'select * from public.projects')).toEqual([])
    expect(await err(as(db, STRANGER, "insert into public.projects (team_id, name, created_by) values ($1, 'x', $2)", [team, STRANGER]))).toMatch(/row-level security/)
  })

  it('can be changed by their creator, the owner and admins, not other members', async () => {
    await as(db, OWNER, "insert into public.projects (team_id, name, created_by) values ($1, 'Website', $2)", [team, OWNER])
    await as(db, MEMBER, "update public.projects set name = 'Hacked'")
    expect(await as(db, OWNER, 'select name from public.projects')).toEqual([{ name: 'Website' }])
    await as(db, ADMIN, "update public.projects set name = 'Site'")
    expect(await as(db, MEMBER, 'select name from public.projects')).toEqual([{ name: 'Site' }])
    expect(await err(as(db, OWNER, `update public.projects set team_id = '${otherTeam}'`))).toMatch(/permission denied/)
    await as(db, MEMBER, 'delete from public.projects')
    expect((await as(db, OWNER, 'select * from public.projects')).length).toBe(1)
    await as(db, ADMIN, 'delete from public.projects')
    expect(await as(db, OWNER, 'select * from public.projects')).toEqual([])
  })
})

describe('shared chats', () => {
  it('are read by the team, written only by the person who shared them', async () => {
    const chat = await share(MEMBER)
    await as(db, MEMBER, "insert into public.shared_turns (shared_chat_id, turn_id, seq, data) values ($1, 't1', 0, '{\"prompt\":\"hi\"}')", [chat])
    expect(await as(db, OWNER, 'select title, folder_name from public.shared_chats')).toEqual([{ title: 'Tidy the notes', folder_name: 'notes' }])
    expect(await as(db, ADMIN, 'select data from public.shared_turns')).toEqual([{ data: { prompt: 'hi' } }])
    expect(await as(db, STRANGER, 'select * from public.shared_chats')).toEqual([])
    expect(await as(db, STRANGER, 'select * from public.shared_turns')).toEqual([])

    // Others in the team can't change it or add to it.
    await as(db, OWNER, "update public.shared_chats set title = 'Hacked'")
    await as(db, OWNER, "update public.shared_turns set data = '{\"prompt\":\"hacked\"}'")
    expect(await err(as(db, OWNER, "insert into public.shared_turns (shared_chat_id, turn_id, seq, data) values ($1, 't2', 1, '{}')", [chat]))).toMatch(/row-level security/)
    expect(await as(db, MEMBER, 'select title from public.shared_chats')).toEqual([{ title: 'Tidy the notes' }])
    expect(await as(db, MEMBER, 'select data from public.shared_turns')).toEqual([{ data: { prompt: 'hi' } }])
  })

  it('can\'t be shared as someone else, into another team, or under another team\'s project', async () => {
    expect(await err(as(db, MEMBER, "insert into public.shared_chats (team_id, owner_id, title) values ($1, $2, 'x')", [team, OWNER]))).toMatch(/row-level security/)
    expect(await err(share(MEMBER, { team: otherTeam }))).toMatch(/row-level security/)
    const [p] = await as<{ id: string }>(db, STRANGER, "insert into public.projects (team_id, name, created_by) values ($1, 'Theirs', $2) returning id", [otherTeam, STRANGER])
    expect(await err(share(MEMBER, { project: p!.id }))).toMatch(/row-level security/)
    const chat = await share(MEMBER)
    expect(await err(as(db, MEMBER, `update public.shared_chats set owner_id = '${OWNER}' where id = $1`, [chat]))).toMatch(/permission denied/)
    expect(await err(as(db, MEMBER, `update public.shared_chats set team_id = '${otherTeam}' where id = $1`, [chat]))).toMatch(/permission denied/)
  })

  it('can be unshared by their owner, or taken down by the team\'s owner or an admin', async () => {
    const a = await share(MEMBER, { title: 'A' })
    await share(MEMBER, { title: 'B' })
    await as(db, ADMIN, "insert into public.shared_chats (team_id, owner_id, title) values ($1, $2, 'Admin chat')", [team, ADMIN])
    await as(db, MEMBER, `delete from public.shared_chats where title = 'Admin chat'`)
    expect((await as(db, OWNER, 'select * from public.shared_chats')).length).toBe(3)
    await as(db, MEMBER, 'delete from public.shared_chats where id = $1', [a])
    await as(db, ADMIN, "delete from public.shared_chats where title = 'B'")
    expect(await as<{ title: string }>(db, OWNER, 'select title from public.shared_chats')).toEqual([{ title: 'Admin chat' }])
  })

  it('disappear when the person who shared them leaves the team, and survive their project being deleted', async () => {
    await as(db, OWNER, "insert into public.projects (team_id, name, created_by) values ($1, 'Site', $2)", [team, OWNER])
    const [p] = await as<{ id: string }>(db, OWNER, 'select id from public.projects')
    await share(MEMBER, { project: p!.id, title: 'Theirs' })
    await share(ADMIN, { title: 'Stays' })
    await as(db, OWNER, 'delete from public.projects')
    expect(await as(db, OWNER, 'select title, project_id from public.shared_chats order by title')).toEqual([
      { title: 'Stays', project_id: null },
      { title: 'Theirs', project_id: null }
    ])
    await as(db, MEMBER, 'select public.remove_member($1, $2)', [team, MEMBER])
    expect(await as(db, OWNER, 'select title from public.shared_chats')).toEqual([{ title: 'Stays' }])
  })

  it('refuses oversized turns', async () => {
    const chat = await share(MEMBER)
    const big = JSON.stringify({ text: 'x'.repeat(1_200_000) })
    expect(await err(as(db, MEMBER, "insert into public.shared_turns (shared_chat_id, turn_id, seq, data) values ($1, 't', 0, $2::jsonb)", [chat, big]))).toMatch(/check constraint/)
  })
})
