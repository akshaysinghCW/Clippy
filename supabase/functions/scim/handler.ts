// Clippy, Stage 44: the SCIM 2.0 endpoint for directory sync (Okta,
// Microsoft Entra ID, Google Workspace), without the Deno parts, so it can be
// tested in Node against PGlite. index.ts serves it as a Supabase Edge Function.
//
// The directory sends a team's token (made in the app's Team window, stored
// only as a hash). Users are matched to accounts by email (userName); active
// users join the team as members, deactivated or deleted ones leave it.
// Groups are stored, but don't change anyone's role.

export interface UserRow {
  id: string
  user_name: string
  external_id: string | null
  display_name: string
  active: boolean
  created_at: string
  updated_at: string
}

export interface GroupRow {
  id: string
  display_name: string
  external_id: string | null
  members: string[]
  created_at: string
  updated_at: string
}

export interface UserFields {
  userName: string
  externalId: string | null
  displayName: string
  active: boolean
}

export interface GroupFields {
  displayName: string
  externalId: string | null
  members: string[]
}

/** Thrown by a store when a userName or group name is already taken. */
export class Conflict extends Error {}

/** The database, as the server role sees it. */
export interface ScimStore {
  /** The team a token belongs to (null if wrong, or the directory is off). */
  team(token: string): Promise<string | null>
  listUsers(team: string, filter: { userName?: string; externalId?: string }, offset: number, limit: number): Promise<{ total: number; rows: UserRow[] }>
  getUser(team: string, id: string): Promise<UserRow | null>
  /** Create (id null) or change a user; null if there's no such user. */
  saveUser(team: string, id: string | null, fields: UserFields): Promise<UserRow | null>
  deleteUser(team: string, id: string): Promise<boolean>
  listGroups(team: string, filter: { displayName?: string }, offset: number, limit: number): Promise<{ total: number; rows: GroupRow[] }>
  getGroup(team: string, id: string): Promise<GroupRow | null>
  saveGroup(team: string, id: string | null, fields: GroupFields): Promise<GroupRow | null>
  deleteGroup(team: string, id: string): Promise<boolean>
}

const USER = 'urn:ietf:params:scim:schemas:core:2.0:User'
const GROUP = 'urn:ietf:params:scim:schemas:core:2.0:Group'
const LIST = 'urn:ietf:params:scim:api:messages:2.0:ListResponse'
const ERROR = 'urn:ietf:params:scim:api:messages:2.0:Error'
const PATCH = 'urn:ietf:params:scim:api:messages:2.0:PatchOp'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_PAGE = 200
const MAX_BODY = 1_000_000

const json = (status: number, body: unknown): Response =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/scim+json' } })

export const scimError = (status: number, detail: string, scimType?: string): Response =>
  json(status, { schemas: [ERROR], status: String(status), detail, ...(scimType ? { scimType } : {}) })

class BadRequest extends Error {}

export function userResource(r: UserRow, base: string): Record<string, unknown> {
  return {
    schemas: [USER],
    id: r.id,
    ...(r.external_id ? { externalId: r.external_id } : {}),
    userName: r.user_name,
    displayName: r.display_name || undefined,
    emails: [{ value: r.user_name, primary: true, type: 'work' }],
    active: r.active,
    meta: { resourceType: 'User', created: r.created_at, lastModified: r.updated_at, location: `${base}/Users/${r.id}` }
  }
}

export function groupResource(r: GroupRow, base: string): Record<string, unknown> {
  return {
    schemas: [GROUP],
    id: r.id,
    ...(r.external_id ? { externalId: r.external_id } : {}),
    displayName: r.display_name,
    members: r.members.map((value) => ({ value })),
    meta: { resourceType: 'Group', created: r.created_at, lastModified: r.updated_at, location: `${base}/Groups/${r.id}` }
  }
}

/** "true", "False", true: Entra sends booleans as strings. */
function bool(v: unknown, fallback: boolean): boolean {
  if (typeof v === 'boolean') return v
  if (typeof v === 'string' && /^(true|false)$/i.test(v)) return v.toLowerCase() === 'true'
  return fallback
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

/** A user's fields from a SCIM body (POST or PUT). */
export function userFields(body: Record<string, unknown>, current?: UserFields): UserFields {
  const emails = Array.isArray(body.emails) ? (body.emails as { value?: unknown; primary?: unknown }[]) : []
  const email = str(emails.find((e) => e?.primary === true)?.value) ?? str(emails[0]?.value)
  const userName = str(body.userName) ?? email ?? current?.userName
  if (!userName) throw new BadRequest('userName is required.')
  const name = body.name as { formatted?: unknown; givenName?: unknown; familyName?: unknown } | undefined
  const displayName =
    str(body.displayName) ?? str(name?.formatted) ?? ([str(name?.givenName), str(name?.familyName)].filter(Boolean).join(' ') || (current?.displayName ?? ''))
  return {
    userName: userName.toLowerCase(),
    externalId: str(body.externalId) ?? current?.externalId ?? null,
    displayName: displayName.slice(0, 200),
    active: bool(body.active, current?.active ?? true)
  }
}

/** Apply a PATCH's operations to a user. */
export function patchUser(current: UserFields, ops: unknown): UserFields {
  if (!Array.isArray(ops) || ops.length > 100) throw new BadRequest('Operations must be a list.')
  let out = { ...current }
  for (const raw of ops as { op?: unknown; path?: unknown; value?: unknown }[]) {
    const op = String(raw?.op ?? '').toLowerCase()
    if (op !== 'replace' && op !== 'add' && op !== 'remove') throw new BadRequest(`Unsupported operation: ${String(raw?.op)}`)
    const path = typeof raw.path === 'string' ? raw.path : ''
    if (!path) {
      // No path: the value holds the attributes.
      if (op === 'remove' || !raw.value || typeof raw.value !== 'object') throw new BadRequest('A value is required.')
      const v = raw.value as Record<string, unknown>
      out = userFields({ ...v, userName: v.userName ?? out.userName }, out)
      continue
    }
    const value = op === 'remove' ? null : raw.value
    switch (path.replace(/^urn:ietf:params:scim:schemas:core:2\.0:User:/, '')) {
      case 'active':
        out.active = op === 'remove' ? false : bool(value, out.active)
        break
      case 'userName':
        if (!str(value)) throw new BadRequest('userName can’t be removed.')
        out.userName = String(value).trim().toLowerCase()
        break
      case 'displayName':
      case 'name.formatted':
        out.displayName = (str(value) ?? '').slice(0, 200)
        break
      case 'externalId':
        out.externalId = str(value)
        break
      default:
        // Other attributes (name parts, title, phone numbers…) aren't kept.
        break
    }
  }
  return out
}

/** Apply a PATCH's operations to a group's members and name. */
export function patchGroup(current: GroupFields, ops: unknown): GroupFields {
  if (!Array.isArray(ops) || ops.length > 100) throw new BadRequest('Operations must be a list.')
  const out = { ...current, members: [...current.members] }
  const ids = (v: unknown): string[] =>
    (Array.isArray(v) ? v : [v]).map((m) => (m && typeof m === 'object' ? (m as { value?: unknown }).value : m)).filter((x): x is string => typeof x === 'string' && UUID.test(x))
  for (const raw of ops as { op?: unknown; path?: unknown; value?: unknown }[]) {
    const op = String(raw?.op ?? '').toLowerCase()
    const path = typeof raw?.path === 'string' ? raw.path : ''
    const filtered = /^members\[value eq "([^"]+)"\]$/.exec(path)
    if (op === 'remove' && filtered) {
      out.members = out.members.filter((m) => m !== filtered[1])
    } else if (path === 'members') {
      if (op === 'add') out.members = [...new Set([...out.members, ...ids(raw.value)])]
      else if (op === 'remove') out.members = raw.value === undefined ? [] : out.members.filter((m) => !ids(raw.value).includes(m))
      else if (op === 'replace') out.members = [...new Set(ids(raw.value))]
      else throw new BadRequest(`Unsupported operation: ${String(raw?.op)}`)
    } else if (path === 'displayName' || (!path && raw.value && typeof raw.value === 'object')) {
      const v = path ? raw.value : (raw.value as { displayName?: unknown }).displayName
      if (str(v)) out.displayName = String(v).trim().slice(0, 200)
      if (!path && Array.isArray((raw.value as { members?: unknown }).members)) out.members = [...new Set(ids((raw.value as { members: unknown }).members))]
    } else if (path === 'externalId') {
      out.externalId = str(raw.value)
    } else if (op !== 'add' && op !== 'replace' && op !== 'remove') {
      throw new BadRequest(`Unsupported operation: ${String(raw?.op)}`)
    }
  }
  if (out.members.length > 5000) throw new BadRequest('Too many members.')
  return out
}

/** `userName eq "a@b.com"`, `externalId eq "x"`, `displayName eq "Sales"`: the only filters directories need. */
export function parseFilter(filter: string | null): { attr: string; value: string } | null {
  if (!filter) return null
  const m = /^\s*(userName|externalId|displayName|emails(?:\.value)?)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(filter)
  if (!m) throw new BadRequest('Only "attribute eq \\"value\\"" filters are supported.')
  const attr = m[1]!.toLowerCase().startsWith('emails') ? 'username' : m[1]!.toLowerCase()
  return { attr, value: m[2]!.replace(/\\(.)/g, '$1') }
}

function page(url: URL): { offset: number; limit: number; start: number } {
  const start = Math.max(1, Number.parseInt(url.searchParams.get('startIndex') ?? '1', 10) || 1)
  const count = Number.parseInt(url.searchParams.get('count') ?? String(MAX_PAGE), 10)
  return { start, offset: start - 1, limit: Math.min(MAX_PAGE, Math.max(0, Number.isNaN(count) ? MAX_PAGE : count)) }
}

const list = (total: number, start: number, resources: unknown[]): Response =>
  json(200, { schemas: [LIST], totalResults: total, startIndex: start, itemsPerPage: resources.length, Resources: resources })

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text()
  if (text.length > MAX_BODY) throw new BadRequest('The request is too large.')
  try {
    const v = JSON.parse(text) as unknown
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error()
    return v as Record<string, unknown>
  } catch {
    throw new BadRequest('The body must be a JSON object.')
  }
}

/** Handle one SCIM request. `base` is the endpoint's public address, for `meta.location`. */
export async function handleScim(req: Request, store: ScimStore, base: string): Promise<Response> {
  const auth = req.headers.get('authorization') ?? ''
  const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1]
  const team = token ? await store.team(token) : null
  if (!team) return scimError(401, 'The token is wrong, or this directory is turned off in Clippy.')

  const url = new URL(req.url)
  // ".../scim/v2/Users/<id>" or ".../scim/Users/<id>"
  const parts = url.pathname.replace(/^.*?\/scim(\/v2)?(?=\/|$)/, '').split('/').filter(Boolean)
  const [kind, id, extra] = parts
  if (extra !== undefined || (id !== undefined && !UUID.test(id))) return scimError(404, 'Not found.')

  try {
    if (kind === 'ServiceProviderConfig' && req.method === 'GET') {
      return json(200, {
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
        patch: { supported: true },
        bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
        filter: { supported: true, maxResults: MAX_PAGE },
        changePassword: { supported: false },
        sort: { supported: false },
        etag: { supported: false },
        authenticationSchemes: [{ type: 'oauthbearertoken', name: 'Bearer token', description: 'The token from Clippy’s Team window', primary: true }]
      })
    }
    if (kind === 'Users') {
      if (!id && req.method === 'GET') {
        const f = parseFilter(url.searchParams.get('filter'))
        if (f && f.attr !== 'username' && f.attr !== 'externalid') throw new BadRequest('Users can be filtered by userName or externalId.')
        const { start, offset, limit } = page(url)
        const filter = f ? (f.attr === 'username' ? { userName: f.value.toLowerCase() } : { externalId: f.value }) : {}
        const { total, rows } = await store.listUsers(team, filter, offset, limit)
        return list(total, start, rows.map((r) => userResource(r, base)))
      }
      if (!id && req.method === 'POST') {
        const row = await store.saveUser(team, null, userFields(await readBody(req)))
        return json(201, userResource(row!, base))
      }
      if (!id) return scimError(405, 'Not allowed.')
      const current = await store.getUser(team, id)
      if (!current) return scimError(404, 'No such user.')
      const fields: UserFields = { userName: current.user_name, externalId: current.external_id, displayName: current.display_name, active: current.active }
      if (req.method === 'GET') return json(200, userResource(current, base))
      if (req.method === 'PUT') {
        const row = await store.saveUser(team, id, userFields(await readBody(req), fields))
        return row ? json(200, userResource(row, base)) : scimError(404, 'No such user.')
      }
      if (req.method === 'PATCH') {
        const body = await readBody(req)
        if (Array.isArray(body.schemas) && !body.schemas.includes(PATCH)) throw new BadRequest('Not a PatchOp.')
        const row = await store.saveUser(team, id, patchUser(fields, body.Operations))
        return row ? json(200, userResource(row, base)) : scimError(404, 'No such user.')
      }
      if (req.method === 'DELETE') return (await store.deleteUser(team, id)) ? new Response(null, { status: 204 }) : scimError(404, 'No such user.')
      return scimError(405, 'Not allowed.')
    }
    if (kind === 'Groups') {
      if (!id && req.method === 'GET') {
        const f = parseFilter(url.searchParams.get('filter'))
        if (f && f.attr !== 'displayname') throw new BadRequest('Groups can be filtered by displayName.')
        const { start, offset, limit } = page(url)
        const { total, rows } = await store.listGroups(team, f ? { displayName: f.value } : {}, offset, limit)
        return list(total, start, rows.map((r) => groupResource(r, base)))
      }
      if (!id && req.method === 'POST') {
        const body = await readBody(req)
        const fields = patchGroup({ displayName: '', externalId: str(body.externalId), members: [] }, [{ op: 'replace', value: { displayName: body.displayName, members: body.members ?? [] } }])
        if (!fields.displayName) throw new BadRequest('displayName is required.')
        return json(201, groupResource((await store.saveGroup(team, null, fields))!, base))
      }
      if (!id) return scimError(405, 'Not allowed.')
      const current = await store.getGroup(team, id)
      if (!current) return scimError(404, 'No such group.')
      const fields: GroupFields = { displayName: current.display_name, externalId: current.external_id, members: current.members }
      if (req.method === 'GET') return json(200, groupResource(current, base))
      if (req.method === 'PUT' || req.method === 'PATCH') {
        const body = await readBody(req)
        const next =
          req.method === 'PUT'
            ? patchGroup({ ...fields, externalId: str(body.externalId) ?? fields.externalId }, [{ op: 'replace', value: { displayName: body.displayName, members: body.members ?? [] } }])
            : patchGroup(fields, body.Operations)
        const row = await store.saveGroup(team, id, next)
        // Okta and Entra accept 204 for a PATCH with no body.
        return row ? (req.method === 'PATCH' ? new Response(null, { status: 204 }) : json(200, groupResource(row, base))) : scimError(404, 'No such group.')
      }
      if (req.method === 'DELETE') return (await store.deleteGroup(team, id)) ? new Response(null, { status: 204 }) : scimError(404, 'No such group.')
      return scimError(405, 'Not allowed.')
    }
    return scimError(404, 'Not found.')
  } catch (err) {
    if (err instanceof BadRequest) return scimError(400, err.message, 'invalidValue')
    if (err instanceof Conflict) return scimError(409, err.message, 'uniqueness')
    const message = (err as Error).message ?? ''
    if (/must be an email/.test(message)) return scimError(400, message, 'invalidValue')
    console.error('[scim]', message)
    return scimError(500, 'Something went wrong. Try again later.')
  }
}
