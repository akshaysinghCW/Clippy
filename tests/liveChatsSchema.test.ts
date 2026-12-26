import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'

const HOST = '00000000-0000-4000-8000-000000000001'
const GUEST = '00000000-0000-4000-8000-000000000002'
const OTHER = '00000000-0000-4000-8000-000000000003'
const STRANGER = '00000000-0000-4000-8000-000000000004'

let db: PGlite
let team: string
let chat: string
const err = (p: Promise<unknown>): Promise<string> => p.then(() => 'allowed', (e: Error) => e.message)
const goLive = () => as(db, HOST, 'insert into public.live_sessions (shared_chat_id, team_id, host_id) values ($1, $2, $3)', [chat, team, HOST])
const invite = (who: string, approve = false) =>
  as(db, HOST, 'insert into public.live_participants (shared_chat_id, team_id, user_id, can_approve) values ($1, $2, $3, $4)', [chat, team, who, approve])
const send = (who: string, text = 'summarise README.md') =>
  as<{ id: string }>(db, who, 'insert into public.live_messages (shared_chat_id, sender_id, text) values ($1, $2, $3) returning id', [chat, who, text])

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[HOST, 'h@x.com'], [GUEST, 'g@x.com'], [OTHER, 'o@x.com'], [STRANGER, 's@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, HOST, "select public.create_team('Partners') as id"))[0]!.id
  for (const who of [GUEST, OTHER]) {
    const [row] = await as<{ code: string }>(db, HOST, "select public.create_invite($1, 'member') as code", [team])
    await as(db, who, 'select public.accept_invite($1)', [row!.code])
  }
  await as(db, STRANGER, "select public.create_team('Elsewhere')")
  chat = (await as<{ id: string }>(db, HOST, "insert into public.shared_chats (team_id, owner_id, title) values ($1, $2, 'Plan') returning id", [team, HOST]))[0]!.id
}, 30_000)

const switchOn = () => as(db, HOST, 'insert into public.team_settings (team_id, live_chats, updated_by) values ($1, true, $2)', [team, HOST])

describe('live shared chats', () => {
  it('are off until the team switches them on, and only for the chat’s owner', async () => {
    expect(await err(goLive())).toMatch(/row-level security/)
    await switchOn()
    expect(await err(as(db, GUEST, 'insert into public.live_sessions (shared_chat_id, team_id, host_id) values ($1, $2, $3)', [chat, team, GUEST]))).toMatch(/row-level security/)
    await goLive()
    expect(await as(db, HOST, 'select host_id from public.live_sessions')).toEqual([{ host_id: HOST }])
  })

  it('let invited team members send messages, which only the host runs', async () => {
    await switchOn()
    await goLive()
    expect(await err(send(GUEST))).toMatch(/row-level security/)
    await invite(GUEST)
    expect(await err(as(db, HOST, 'insert into public.live_participants (shared_chat_id, team_id, user_id) values ($1, $2, $3)', [chat, team, STRANGER]))).toMatch(/foreign key|row-level security/)
    const [m] = await send(GUEST)
    expect(await as(db, OTHER, 'select id from public.live_messages')).toEqual([])
    expect((await as(db, HOST, 'select status from public.live_messages'))[0]).toEqual({ status: 'waiting' })
    // A guest can't pretend to be someone else, or mark their message as done.
    expect(await err(as(db, GUEST, 'insert into public.live_messages (shared_chat_id, sender_id, text) values ($1, $2, $3)', [chat, HOST, 'x']))).toMatch(/row-level security/)
    expect(await err(as(db, GUEST, "update public.live_messages set status = 'done' where id = $1", [m!.id]))).toMatch(/only cancel/)
    expect(await err(as(db, GUEST, "update public.live_messages set text = 'changed' where id = $1", [m!.id]))).toMatch(/permission denied/)
    // The host runs it; then it can't be cancelled.
    await as(db, HOST, "update public.live_messages set status = 'running', turn_id = 't1' where id = $1", [m!.id])
    expect(await err(as(db, GUEST, "update public.live_messages set status = 'cancelled' where id = $1", [m!.id]))).toMatch(/only cancel/)
    const [m2] = await send(GUEST, 'another')
    await as(db, GUEST, "update public.live_messages set status = 'cancelled' where id = $1", [m2!.id])
    expect((await as(db, HOST, 'select status from public.live_messages order by created_at, status'))).toEqual(expect.arrayContaining([{ status: 'running' }, { status: 'cancelled' }]))
  })

  it('hold messages while paused or switched off', async () => {
    await switchOn()
    await goLive()
    await invite(GUEST)
    await as(db, HOST, 'update public.live_sessions set paused = true')
    expect(await err(send(GUEST))).toMatch(/row-level security/)
    await as(db, HOST, 'update public.live_sessions set paused = false')
    await as(db, HOST, 'update public.team_settings set live_chats = false, updated_by = $1', [HOST])
    expect(await err(send(GUEST))).toMatch(/row-level security/)
  })

  it('let only approvers answer the approvals the host offers, once', async () => {
    await switchOn()
    await goLive()
    await invite(GUEST, true)
    await invite(OTHER, false)
    const offer = (id: string) => as(db, HOST, "insert into public.live_approvals (approval_id, shared_chat_id, turn_id, label) values ($1, $2, 't1', 'Read README.md')", [id, chat])
    const A = '11111111-1111-4111-8111-111111111111'
    await offer(A)
    expect(await err(as(db, GUEST, "insert into public.live_approvals (approval_id, shared_chat_id, turn_id, label) values (gen_random_uuid(), $1, 't1', 'x')", [chat]))).toMatch(/row-level security/)
    await as(db, OTHER, "update public.live_approvals set decision = 'approve', answered_by = $1", [OTHER])
    expect((await as(db, HOST, 'select decision from public.live_approvals'))[0]).toEqual({ decision: null })
    expect(await err(as(db, GUEST, "update public.live_approvals set decision = 'approve', answered_by = $1", [HOST]))).toMatch(/as yourself/)
    await as(db, GUEST, "update public.live_approvals set decision = 'approve', answered_by = $1", [GUEST])
    expect(await err(as(db, GUEST, "update public.live_approvals set decision = 'reject', answered_by = $1", [GUEST]))).toMatch(/already been answered/)
    expect(await as(db, HOST, 'select decision, answered_by from public.live_approvals')).toEqual([{ decision: 'approve', answered_by: GUEST }])
  })

  it('end for someone removed, or for everyone, and are recorded in the audit log', async () => {
    await switchOn()
    await goLive()
    await invite(GUEST)
    await as(db, HOST, 'delete from public.live_participants where user_id = $1', [GUEST])
    expect(await err(send(GUEST))).toMatch(/row-level security/)
    expect(await as(db, GUEST, 'select * from public.live_sessions')).toEqual([])
    const log = await as<{ action: string; target: string }>(db, HOST, "select action, target from public.audit_log where action like 'live.%' order by id")
    expect(log).toEqual([{ action: 'live.invited', target: 'g' }, { action: 'live.removed', target: 'g' }])
    await invite(OTHER)
    await as(db, HOST, 'delete from public.live_sessions')
    expect(await as(db, OTHER, 'select * from public.live_participants')).toEqual([])
    expect(await err(as(db, OTHER, 'truncate public.live_messages'))).toMatch(/permission denied/)
  })
})
