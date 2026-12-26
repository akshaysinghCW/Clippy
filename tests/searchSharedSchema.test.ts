import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const OWNER = '00000000-0000-4000-8000-000000000001'
const MEMBER = '00000000-0000-4000-8000-000000000003'
const STRANGER = '00000000-0000-4000-8000-000000000004'

let db: PGlite
let team: string
let otherTeam: string

async function share(who: string, t: string, title: string, turns: unknown[]): Promise<string> {
  const [row] = await as<{ id: string }>(db, who, 'insert into public.shared_chats (team_id, owner_id, title) values ($1, $2, $3) returning id', [t, who, title])
  for (const [seq, data] of turns.entries()) {
    await as(db, who, 'insert into public.shared_turns (shared_chat_id, turn_id, seq, data) values ($1, $2, $3, $4)', [row!.id, `t${seq}`, seq, JSON.stringify(data)])
  }
  return row!.id
}

const search = (who: string, t: string, q: string) =>
  as<{ shared_chat_id: string; title: string; snippet: string }>(db, who, 'select * from public.search_shared_chats($1, $2)', [t, q])

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'o@x.com'], [MEMBER, 'm@x.com'], [STRANGER, 's@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Partners') as id"))[0]!.id
  otherTeam = (await as<{ id: string }>(db, STRANGER, "select public.create_team('Elsewhere') as id"))[0]!.id
  const [invite] = await as<{ code: string }>(db, OWNER, "select public.create_invite($1, 'member') as code", [team])
  await as(db, MEMBER, 'select public.accept_invite($1)', [invite!.code])
}, 30_000)

describe('searching shared chats', () => {
  it('finds chats by their messages and the agent’s text, with word prefixes and a marked snippet', async () => {
    const quarterly = await share(MEMBER, team, 'Numbers', [
      { prompt: 'Summarise the quarterly invoices', items: [{ type: 'text', key: 'k', text: 'The invoices total 4,200 euros.' }, { type: 'step', id: 's', label: 'secretword' }] }
    ])
    await share(OWNER, team, 'Holiday plans', [{ prompt: 'Plan a trip', items: [] }])
    const hits = await search(OWNER, team, 'quarter INVOICE')
    expect(hits.map((h) => h.shared_chat_id)).toEqual([quarterly])
    expect(hits[0]!.snippet).toContain('\u0002')
    expect((await search(OWNER, team, 'euros')).map((h) => h.title)).toEqual(['Numbers'])
    // Step inputs aren't searched, only text.
    expect(await search(OWNER, team, 'secretword')).toEqual([])
    // Titles are searched too.
    expect((await search(MEMBER, team, 'holiday')).map((h) => h.title)).toEqual(['Holiday plans'])
  })

  it('only finds chats the caller can read', async () => {
    await share(STRANGER, otherTeam, 'Their invoices', [{ prompt: 'invoices', items: [] }])
    expect(await search(OWNER, otherTeam, 'invoices')).toEqual([])
    expect((await search(STRANGER, otherTeam, 'invoices')).length).toBe(1)
    await expect(as(db, null, 'select * from public.search_shared_chats($1, $2)', [otherTeam, 'invoices'])).rejects.toThrow(/permission denied/)
  })

  it('treats the query as words only', async () => {
    await share(OWNER, team, 'Notes', [{ prompt: 'alpha beta', items: [] }])
    expect(await search(OWNER, team, "'):* | !")).toEqual([])
    expect(await search(OWNER, team, '')).toEqual([])
    expect((await search(OWNER, team, "alpha & !beta')")).length).toBe(1)
  })
})
