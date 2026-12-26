import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const OWNER = '00000000-0000-4000-8000-000000000001'
const MEMBER = '00000000-0000-4000-8000-000000000002'
const OTHER = '00000000-0000-4000-8000-000000000003'
const STRANGER = '00000000-0000-4000-8000-000000000004'

let db: PGlite
let team: string
let chat: string
const err = (p: Promise<unknown>): Promise<string> => p.then(() => 'allowed', (e: Error) => e.message)
const start = (who: string, body: string, mentions: string[] = []) =>
  as<{ id: string }>(db, who, "select public.start_side_thread($1, 'turn-1', $2, $3) as id", [chat, body, mentions]).then((r) => r[0]!.id)
const reply = (who: string, thread: string, body: string, mentions: string[] = []) =>
  as<{ id: string }>(db, who, 'select public.add_thread_comment($1, $2, $3) as id', [thread, body, mentions]).then((r) => r[0]!.id)
const inbox = (who: string) => as<{ kind: string }>(db, who, 'select kind from public.notifications order by created_at, kind')

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'o@x.com'], [MEMBER, 'm@x.com'], [OTHER, 'p@x.com'], [STRANGER, 's@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Partners') as id"))[0]!.id
  for (const who of [MEMBER, OTHER]) {
    const [row] = await as<{ code: string }>(db, OWNER, "select public.create_invite($1, 'member') as code", [team])
    await as(db, who, 'select public.accept_invite($1)', [row!.code])
  }
  await as(db, STRANGER, "select public.create_team('Elsewhere')")
  chat = (await as<{ id: string }>(db, OWNER, "insert into public.shared_chats (team_id, owner_id, title) values ($1, $2, 'Plan') returning id", [team, OWNER]))[0]!.id
}, 30_000)

describe('side threads', () => {
  it('are for people who can read the shared chat', async () => {
    const t = await start(MEMBER, 'Is this number right?')
    expect(await as(db, OTHER, 'select turn_id, resolved from public.side_threads')).toEqual([{ turn_id: 'turn-1', resolved: false }])
    expect(await as(db, OTHER, 'select body from public.thread_comments')).toEqual([{ body: 'Is this number right?' }])
    expect(await as(db, STRANGER, 'select id from public.side_threads')).toEqual([])
    expect(await as(db, STRANGER, 'select id from public.thread_comments')).toEqual([])
    expect(await err(start(STRANGER, 'hi'))).toMatch(/can’t see it|can't see it/)
    expect(await err(reply(STRANGER, t, 'hi'))).toMatch(/can't see it/)
    // Only through the functions.
    expect(await err(as(db, MEMBER, 'insert into public.thread_comments (thread_id, author_id, body) values ($1, $2, $3)', [t, MEMBER, 'x']))).toMatch(/permission denied/)
    expect(await err(as(db, MEMBER, "insert into public.side_threads (shared_chat_id, team_id, turn_id) values ($1, $2, 'x')", [chat, team]))).toMatch(/permission denied/)
    expect(await err(as(db, null, "select public.start_side_thread($1, 't', 'x')", [chat]))).toMatch(/permission denied/)
  })

  it('notify the people mentioned and the others in the thread, never outsiders', async () => {
    const t = await start(MEMBER, '@Owner can you check?', [OWNER, STRANGER, MEMBER])
    expect(await inbox(OWNER)).toEqual([{ kind: 'mention' }])
    expect(await inbox(STRANGER)).toEqual([])
    expect(await inbox(MEMBER)).toEqual([])
    await reply(OWNER, t, 'Looks right to me')
    expect(await inbox(MEMBER)).toEqual([{ kind: 'reply' }])
    // A mention isn't also a reply.
    await reply(OTHER, t, '@Member agreed', [MEMBER])
    expect(await inbox(MEMBER)).toEqual([{ kind: 'reply' }, { kind: 'mention' }])
    expect(await inbox(OWNER)).toEqual([{ kind: 'mention' }, { kind: 'reply' }])
    // Nobody writes notifications directly, or reads someone else's.
    expect(await err(as(db, MEMBER, "insert into public.notifications (user_id, team_id, kind, thread_id, comment_id, shared_chat_id) select $1, $2, 'mention', thread_id, id, $3 from public.thread_comments limit 1", [OWNER, team, chat]))).toMatch(/permission denied/)
    expect((await as(db, OWNER, 'select user_id from public.notifications')).every((r) => r.user_id === OWNER)).toBe(true)
    await as(db, MEMBER, 'update public.notifications set read_at = now()')
    expect(await as(db, MEMBER, 'select count(*)::int as n from public.notifications where read_at is null')).toEqual([{ n: 0 }])
    expect(await as(db, OWNER, 'select count(*)::int as n from public.notifications where read_at is null')).toEqual([{ n: 2 }])
  })

  it('can be resolved by readers, and comments edited only by their authors', async () => {
    const t = await start(MEMBER, 'first')
    await as(db, OTHER, 'update public.side_threads set resolved = true where id = $1', [t])
    expect(await as(db, MEMBER, 'select resolved from public.side_threads')).toEqual([{ resolved: true }])
    expect(await err(as(db, OTHER, "update public.side_threads set turn_id = 'other' where id = $1", [t]))).toMatch(/permission denied/)
    await as(db, OTHER, "update public.thread_comments set body = 'hijacked'")
    expect(await as(db, MEMBER, 'select body from public.thread_comments')).toEqual([{ body: 'first' }])
    await as(db, MEMBER, "update public.thread_comments set body = 'first, edited', edited_at = now()")
    expect(await as(db, OTHER, 'select body from public.thread_comments')).toEqual([{ body: 'first, edited' }])
    expect(await err(as(db, MEMBER, 'update public.thread_comments set author_id = $1', [OTHER]))).toMatch(/permission denied/)
    // Another member can't remove it; the chat's owner can.
    await as(db, OTHER, 'delete from public.side_threads where id = $1', [t])
    expect(await as(db, MEMBER, 'select count(*)::int as n from public.side_threads')).toEqual([{ n: 1 }])
    await as(db, OWNER, 'delete from public.side_threads where id = $1', [t])
    expect(await as(db, MEMBER, 'select count(*)::int as n from public.side_threads')).toEqual([{ n: 0 }])
  })
})

describe('private notes', () => {
  it('are readable only by their author, on chats they can read', async () => {
    await as(db, MEMBER, "insert into public.private_notes (shared_chat_id, turn_id, author_id, body) values ($1, 'turn-1', $2, 'ask about Q3')", [chat, MEMBER])
    expect(await as(db, MEMBER, 'select body from public.private_notes')).toEqual([{ body: 'ask about Q3' }])
    expect(await as(db, OWNER, 'select body from public.private_notes')).toEqual([])
    expect(await err(as(db, OWNER, "insert into public.private_notes (shared_chat_id, turn_id, author_id, body) values ($1, 'turn-1', $2, 'x')", [chat, MEMBER]))).toMatch(/row-level security/)
    expect(await err(as(db, STRANGER, "insert into public.private_notes (shared_chat_id, turn_id, author_id, body) values ($1, 'turn-1', $2, 'x')", [chat, STRANGER]))).toMatch(/row-level security/)
    await as(db, OWNER, "update public.private_notes set body = 'changed'")
    expect(await as(db, MEMBER, 'select body from public.private_notes')).toEqual([{ body: 'ask about Q3' }])
    expect(await err(as(db, MEMBER, "update public.private_notes set turn_id = 'turn-2'"))).toMatch(/permission denied/)
  })
})
