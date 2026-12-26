// Clippy, Stage 44: the SCIM 2.0 endpoint, as a Supabase Edge Function (Deno).
//
// Deploy (see docs/SSO.md):  supabase functions deploy scim --no-verify-jwt
// "--no-verify-jwt" because directories send the team's own token, not a
// Supabase sign-in; handler.ts checks that token against its hash.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase on its
// servers; the server role's key never goes into the app.

import { createClient } from 'npm:@supabase/supabase-js@2.117.3'
import { Conflict, handleScim, type GroupFields, type GroupRow, type ScimStore, type UserFields, type UserRow } from './handler.ts'

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void }

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

function check(error: { message: string; code?: string } | null): void {
  if (!error) return
  if (error.code === '23505') throw new Conflict('That already exists.')
  throw new Error(error.message)
}

const USER_COLUMNS = 'id, user_name, external_id, display_name, active, created_at, updated_at'
const GROUP_COLUMNS = 'id, display_name, external_id, members, created_at, updated_at'

const store: ScimStore = {
  async team(token) {
    const { data, error } = await db.rpc('scim_team', { p_token: token })
    check(error)
    return (data as string | null) ?? null
  },
  async listUsers(team, filter, offset, limit) {
    let q = db.from('directory_users').select(USER_COLUMNS, { count: 'exact' }).eq('team_id', team).order('created_at')
    if (filter.userName) q = q.eq('user_name', filter.userName)
    if (filter.externalId) q = q.eq('external_id', filter.externalId)
    const { data, count, error } = limit > 0 ? await q.range(offset, offset + limit - 1) : await q.limit(0)
    check(error)
    return { total: count ?? 0, rows: (data ?? []) as UserRow[] }
  },
  async getUser(team, id) {
    const { data, error } = await db.from('directory_users').select(USER_COLUMNS).eq('team_id', team).eq('id', id).maybeSingle()
    check(error)
    return data as UserRow | null
  },
  async saveUser(team, id, f: UserFields) {
    const { data, error } = await db.rpc('scim_save_user', {
      p_team: team,
      p_id: id,
      p_user_name: f.userName,
      p_external_id: f.externalId,
      p_display_name: f.displayName,
      p_active: f.active
    })
    check(error)
    const row = data as UserRow | null
    return row && row.id ? row : null
  },
  async deleteUser(team, id) {
    const { data, error } = await db.rpc('scim_delete_user', { p_team: team, p_id: id })
    check(error)
    return data === true
  },
  async listGroups(team, filter, offset, limit) {
    let q = db.from('directory_groups').select(GROUP_COLUMNS, { count: 'exact' }).eq('team_id', team).order('created_at')
    if (filter.displayName) q = q.eq('display_name', filter.displayName)
    const { data, count, error } = limit > 0 ? await q.range(offset, offset + limit - 1) : await q.limit(0)
    check(error)
    return { total: count ?? 0, rows: (data ?? []) as GroupRow[] }
  },
  async getGroup(team, id) {
    const { data, error } = await db.from('directory_groups').select(GROUP_COLUMNS).eq('team_id', team).eq('id', id).maybeSingle()
    check(error)
    return data as GroupRow | null
  },
  async saveGroup(team, id, f: GroupFields) {
    const row = { display_name: f.displayName, external_id: f.externalId, members: f.members, updated_at: new Date().toISOString() }
    const { data, error } = id
      ? await db.from('directory_groups').update(row).eq('team_id', team).eq('id', id).select(GROUP_COLUMNS).maybeSingle()
      : await db.from('directory_groups').insert({ ...row, team_id: team }).select(GROUP_COLUMNS).single()
    check(error)
    return data as GroupRow | null
  },
  async deleteGroup(team, id) {
    const { data, error } = await db.from('directory_groups').delete().eq('team_id', team).eq('id', id).select('id')
    check(error)
    return (data ?? []).length > 0
  }
}

const base = `${Deno.env.get('SUPABASE_URL')}/functions/v1/scim/v2`

Deno.serve((req) => handleScim(req, store, base))
