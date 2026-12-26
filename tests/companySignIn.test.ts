import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { addUser, as, freshDatabase } from './support/supabaseStub'
import { Conflict, handleScim, patchGroup, patchUser, userFields, type GroupRow, type ScimStore, type UserRow } from '../supabase/functions/scim/handler'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const SSO_ANN = '00000000-0000-4000-8000-000000000003'
const OLD_ANN = '00000000-0000-4000-8000-000000000004'
const STRANGER = '00000000-0000-4000-8000-000000000005'

let db: PGlite
let team: string
const err = (p: Promise<unknown>): Promise<string> => p.then(() => 'allowed', (e: Error) => e.message)

/** As the server role (the Edge Function). */
async function server<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec('reset role; set role service_role;')
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec('reset role;')
  }
}

const members = async (): Promise<string[]> => (await as<{ user_id: string }>(db, OWNER, 'select user_id from public.team_members where team_id = $1 order by user_id', [team])).map((r) => r.user_id)
const actions = async (): Promise<string[]> => (await as<{ action: string }>(db, OWNER, 'select action from public.audit_log where team_id = $1 order by id', [team])).map((r) => r.action)

beforeEach(async () => {
  db = await freshDatabase()
  for (const [id, email] of [[OWNER, 'boss@acme.com'], [ADMIN, 'admin@x.com'], [OLD_ANN, 'ann@acme.com'], [STRANGER, 's@x.com']] as const) await addUser(db, id, email)
  team = (await as<{ id: string }>(db, OWNER, "select public.create_team('Acme') as id"))[0]!.id
  const [inv] = await as<{ code: string }>(db, OWNER, "select public.create_invite($1, 'admin') as code", [team])
  await as(db, ADMIN, 'select public.accept_invite($1)', [inv!.code])
  // The project's owner added acme.com to Supabase's single sign-on.
  await db.query("insert into auth.sso_domains (sso_provider_id, domain) values (gen_random_uuid(), 'acme.com')")
}, 30_000)

/** Ann signs in through Acme's sign-in for the first time: a new account. */
async function annSignsInWithSso(): Promise<string | null> {
  await db.query("insert into auth.users (id, email, is_sso_user) values ($1, 'Ann@acme.com', true)", [SSO_ANN])
  return (await as<{ t: string | null }>(db, SSO_ANN, 'select public.company_sign_in() as t'))[0]!.t
}

describe('company domains', () => {
  it('are linked only by the team’s owner, for domains set up in Supabase, once', async () => {
    expect(await err(as(db, ADMIN, "select public.add_company_domain($1, 'acme.com')", [team]))).toMatch(/Only the team's owner/)
    expect(await err(as(db, OWNER, "select public.add_company_domain($1, 'other.com')", [team]))).toMatch(/isn't set up for other.com/)
    await as(db, OWNER, "select public.add_company_domain($1, ' ACME.com ')", [team])
    expect(await as(db, ADMIN, 'select domain from public.company_domains')).toEqual([{ domain: 'acme.com' }])
    expect(await as(db, STRANGER, 'select domain from public.company_domains')).toEqual([])
    const other = (await as<{ id: string }>(db, STRANGER, "select public.create_team('Squatters') as id"))[0]!.id
    expect(await err(as(db, STRANGER, "select public.add_company_domain($1, 'acme.com')", [other]))).toMatch(/already linked/)
    expect(await err(as(db, OWNER, "insert into public.company_domains (domain, team_id) values ('acme.org', $1)", [team]))).toMatch(/permission denied/)
  })

  it('send people with that email to company sign-in, even signed out', async () => {
    await as(db, OWNER, "select public.add_company_domain($1, 'acme.com')", [team])
    expect(await as(db, null, "select public.company_sign_in_for('ann@ACME.com') as yes")).toEqual([{ yes: true }])
    expect(await as(db, null, "select public.company_sign_in_for('ann@gmail.com') as yes")).toEqual([{ yes: false }])
  })

  it('let people who sign in through it join the team, and record it', async () => {
    await as(db, OWNER, "select public.add_company_domain($1, 'acme.com')", [team])
    // An email-link sign-in doesn't count.
    expect((await as<{ t: string | null }>(db, OLD_ANN, 'select public.company_sign_in() as t'))[0]!.t).toBeNull()
    expect(await annSignsInWithSso()).toBe(team)
    expect(await members()).toContain(SSO_ANN)
    expect((await as(db, OWNER, "select role from public.team_members where user_id = $1", [SSO_ANN]))[0]).toEqual({ role: 'member' })
    expect(await actions()).toEqual(expect.arrayContaining(['sso.domain_added', 'member.joined', 'sso.signed_in']))
    // Removing the domain: nobody new joins that way.
    await as(db, OWNER, "delete from public.company_domains where domain = 'acme.com'")
    expect(await actions()).toContain('sso.domain_removed')
  })
})

describe('directory sync', () => {
  async function connect(): Promise<string> {
    return (await as<{ token: string }>(db, OWNER, 'select public.connect_directory($1) as token', [team]))[0]!.token
  }

  it('is connected by the owner, with a token only shown once', async () => {
    expect(await err(as(db, ADMIN, 'select public.connect_directory($1)', [team]))).toMatch(/Only the team's owner/)
    const token = await connect()
    expect(token).toMatch(/^scim_[0-9a-f]{64}$/)
    expect(await as(db, ADMIN, 'select token_hint, enabled from public.directories')).toEqual([{ token_hint: token.slice(-4), enabled: true }])
    expect(await err(as(db, OWNER, 'select token_hash from public.directories'))).toMatch(/permission denied/)
    expect(await err(as(db, OWNER, 'select public.scim_team($1)', [token]))).toMatch(/permission denied/)
    expect((await server<{ t: string }>('select public.scim_team($1) as t', [token]))[0]!.t).toBe(team)
    expect((await server<{ t: string | null }>('select public.scim_team($1) as t', ['scim_wrong']))[0]!.t).toBeNull()
    // A new token replaces the old one; turning it off stops it.
    const next = await connect()
    expect((await server<{ t: string | null }>('select public.scim_team($1) as t', [token]))[0]!.t).toBeNull()
    await as(db, OWNER, 'update public.directories set enabled = false')
    expect((await server<{ t: string | null }>('select public.scim_team($1) as t', [next]))[0]!.t).toBeNull()
    expect(await actions()).toEqual(expect.arrayContaining(['directory.connected', 'directory.token_replaced', 'directory.turned_off']))
  })

  describe('through the SCIM endpoint', () => {
    let token: string
    const BASE = 'https://ref.supabase.co/functions/v1/scim/v2'

    // The Edge Function's store, with PGlite in place of Supabase.
    const store: ScimStore = {
      team: async (t) => (await server<{ t: string | null }>('select public.scim_team($1) as t', [t]))[0]!.t,
      listUsers: async (team, f, offset, limit) => {
        const where = 'team_id = $1 and ($2::text is null or user_name = $2) and ($3::text is null or external_id = $3)'
        const args = [team, f.userName ?? null, f.externalId ?? null]
        const total = (await server<{ n: number }>(`select count(*)::int as n from public.directory_users where ${where}`, args))[0]!.n
        const rows = await server<UserRow>(`select * from public.directory_users where ${where} order by created_at offset $4 limit $5`, [...args, offset, limit])
        return { total, rows }
      },
      getUser: async (team, id) => (await server<UserRow>('select * from public.directory_users where team_id = $1 and id = $2', [team, id]))[0] ?? null,
      saveUser: async (team, id, f) => {
        try {
          const [r] = await server<UserRow>('select * from public.scim_save_user($1, $2, $3, $4, $5, $6)', [team, id, f.userName, f.externalId, f.displayName, f.active])
          return r && r.id ? r : null
        } catch (e) {
          if (/duplicate key/.test((e as Error).message)) throw new Conflict('That already exists.')
          throw e
        }
      },
      deleteUser: async (team, id) => (await server<{ ok: boolean }>('select public.scim_delete_user($1, $2) as ok', [team, id]))[0]!.ok,
      listGroups: async (team, f, offset, limit) => {
        const rows = await server<GroupRow>('select * from public.directory_groups where team_id = $1 and ($2::text is null or display_name = $2) order by created_at offset $3 limit $4', [team, f.displayName ?? null, offset, limit])
        return { total: rows.length, rows }
      },
      getGroup: async (team, id) => (await server<GroupRow>('select * from public.directory_groups where team_id = $1 and id = $2', [team, id]))[0] ?? null,
      saveGroup: async (team, id, f) =>
        id
          ? ((await server<GroupRow>('update public.directory_groups set display_name = $3, external_id = $4, members = $5, updated_at = now() where team_id = $1 and id = $2 returning *', [team, id, f.displayName, f.externalId, f.members]))[0] ?? null)
          : (await server<GroupRow>('insert into public.directory_groups (team_id, display_name, external_id, members) values ($1, $2, $3, $4) returning *', [team, f.displayName, f.externalId, f.members]))[0]!,
      deleteGroup: async (team, id) => (await server('delete from public.directory_groups where team_id = $1 and id = $2 returning id', [team, id])).length > 0
    }

    const call = async (method: string, path: string, body?: unknown, auth = `Bearer ${token}`): Promise<{ status: number; body: any }> => {
      const res = await handleScim(
        new Request(`http://localhost/scim/v2${path}`, { method, headers: { authorization: auth, 'content-type': 'application/scim+json' }, body: body === undefined ? undefined : JSON.stringify(body) }),
        store,
        BASE
      )
      const text = await res.text()
      return { status: res.status, body: text ? JSON.parse(text) : null }
    }

    beforeEach(async () => {
      token = await connect()
    })

    it('refuses a wrong token, and describes itself', async () => {
      expect((await call('GET', '/Users', undefined, 'Bearer nope')).status).toBe(401)
      expect((await call('GET', '/Users', undefined, '')).status).toBe(401)
      const conf = await call('GET', '/ServiceProviderConfig')
      expect(conf.status).toBe(200)
      expect(conf.body.patch.supported).toBe(true)
    })

    it('adds an assigned person who already has an account, and removes them when deactivated', async () => {
      // Okta first checks whether the user exists.
      const none = await call('GET', '/Users?filter=userName%20eq%20%22ann%40acme.com%22&startIndex=1&count=100')
      expect(none.body).toMatchObject({ totalResults: 0, Resources: [] })
      const made = await call('POST', '/Users', { schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'], userName: 'Ann@Acme.com', name: { givenName: 'Ann', familyName: 'Lee' }, emails: [{ value: 'ann@acme.com', primary: true }], active: true, externalId: '00u1' })
      expect(made.status).toBe(201)
      expect(made.body).toMatchObject({ userName: 'ann@acme.com', displayName: 'Ann Lee', active: true, externalId: '00u1' })
      expect(made.body.meta.location).toBe(`${BASE}/Users/${made.body.id}`)
      expect(await members()).toContain(OLD_ANN)
      // Again: a conflict.
      expect((await call('POST', '/Users', { userName: 'ann@acme.com' })).status).toBe(409)
      expect((await call('GET', '/Users?filter=userName%20eq%20%22ANN%40acme.com%22')).body.totalResults).toBe(1)
      // Okta deactivates.
      const off = await call('PATCH', `/Users/${made.body.id}`, { schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations: [{ op: 'replace', value: { active: false } }] })
      expect(off.body.active).toBe(false)
      expect(await members()).not.toContain(OLD_ANN)
      // Entra reactivates, with a string.
      await call('PATCH', `/Users/${made.body.id}`, { Operations: [{ op: 'Replace', path: 'active', value: 'True' }] })
      expect(await members()).toContain(OLD_ANN)
      expect((await call('DELETE', `/Users/${made.body.id}`)).status).toBe(204)
      expect(await members()).not.toContain(OLD_ANN)
      expect((await call('GET', `/Users/${made.body.id}`)).status).toBe(404)
      expect(await actions()).toEqual(expect.arrayContaining(['directory.added', 'directory.removed', 'member.removed']))
    })

    it('adds someone who signs up later, and their company sign-in account', async () => {
      await call('POST', '/Users', { userName: 'new@acme.com', active: true })
      const NEW = '00000000-0000-4000-8000-000000000009'
      await addUser(db, NEW, 'new@acme.com')
      expect(await members()).toContain(NEW)
      // With a directory, company sign-in only lets in people it assigned.
      await as(db, OWNER, "select public.add_company_domain($1, 'acme.com')", [team])
      expect(await annSignsInWithSso()).toBeNull()
      expect(await members()).not.toContain(SSO_ANN)
      expect(await actions()).toContain('sso.not_assigned')
      await call('POST', '/Users', { userName: 'ann@acme.com', active: true })
      expect(await members()).toEqual(expect.arrayContaining([SSO_ANN, OLD_ANN]))
    })

    it('never removes the team’s owner', async () => {
      const made = await call('POST', '/Users', { userName: 'boss@acme.com', active: true })
      await call('PATCH', `/Users/${made.body.id}`, { Operations: [{ op: 'replace', path: 'active', value: false }] })
      expect(await members()).toContain(OWNER)
      expect(await actions()).toContain('directory.kept_owner')
    })

    it('keeps directories apart', async () => {
      const made = await call('POST', '/Users', { userName: 'ann@acme.com' })
      const other = (await as<{ id: string }>(db, STRANGER, "select public.create_team('Other') as id"))[0]!.id
      const otherToken = (await as<{ token: string }>(db, STRANGER, 'select public.connect_directory($1) as token', [other]))[0]!.token
      const res = await handleScim(new Request(`http://localhost/scim/v2/Users/${made.body.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${otherToken}` } }), store, BASE)
      expect(res.status).toBe(404)
      expect(await members()).toContain(OLD_ANN)
    })

    it('stores groups and their members', async () => {
      const u = await call('POST', '/Users', { userName: 'ann@acme.com' })
      const g = await call('POST', '/Groups', { displayName: 'Sales', members: [{ value: u.body.id }] })
      expect(g.status).toBe(201)
      expect(g.body.members).toEqual([{ value: u.body.id }])
      expect((await call('PATCH', `/Groups/${g.body.id}`, { Operations: [{ op: 'remove', path: `members[value eq "${u.body.id}"]` }] })).status).toBe(204)
      expect((await call('GET', `/Groups/${g.body.id}`)).body.members).toEqual([])
      expect((await call('GET', '/Groups?filter=displayName%20eq%20%22Sales%22')).body.totalResults).toBe(1)
      expect((await call('DELETE', `/Groups/${g.body.id}`)).status).toBe(204)
    })

    it('refuses what it doesn’t understand', async () => {
      expect((await call('GET', '/Users?filter=title%20co%20%22x%22')).status).toBe(400)
      expect((await call('POST', '/Users', { userName: 'not-an-email' })).status).toBe(400)
      expect((await call('GET', '/Users/not-a-uuid')).status).toBe(404)
      expect((await call('GET', '/Elsewhere')).status).toBe(404)
    })
  })
})

describe('SCIM bodies', () => {
  it('read the fields directories send', () => {
    expect(userFields({ emails: [{ value: 'B@x.com' }, { value: 'a@x.com', primary: true }] })).toEqual({ userName: 'a@x.com', externalId: null, displayName: '', active: true })
    expect(() => userFields({})).toThrow(/userName/)
    const cur = { userName: 'a@x.com', externalId: null, displayName: 'A', active: true }
    expect(patchUser(cur, [{ op: 'replace', path: 'displayName', value: 'Ann' }, { op: 'add', path: 'name.givenName', value: 'x' }])).toEqual({ ...cur, displayName: 'Ann' })
    expect(() => patchUser(cur, [{ op: 'move' }])).toThrow(/Unsupported/)
    const id = '11111111-1111-4111-8111-111111111111'
    expect(patchGroup({ displayName: 'S', externalId: null, members: [] }, [{ op: 'add', path: 'members', value: [{ value: id }, { value: 'junk' }] }]).members).toEqual([id])
  })
})
