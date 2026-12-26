// A stand-in for the parts of Supabase the migration relies on, so the real
// migration file can run in PGlite (Postgres in WebAssembly) during tests.
// Supabase provides these itself; this file is only for tests.

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

export const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  is_sso_user boolean not null default false
);
-- Supabase's single sign-on domains (added with its CLI).
create table auth.sso_domains (id uuid primary key default gen_random_uuid(), sso_provider_id uuid not null, domain text not null);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean not null default false);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null);
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;

-- Supabase Realtime's publication, which migrations add tables to.
create publication supabase_realtime;

-- What Supabase grants by default on the public schema; the migration narrows it.
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
`

export async function freshDatabase(): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(SUPABASE_STUB)
  const dir = join(__dirname, '..', '..', 'supabase', 'migrations')
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(dir, file), 'utf8'))
  }
  return db
}

/** Run as a signed-in user (or signed out, with null), the way Supabase's API does. */
export async function as<T = Record<string, unknown>>(db: PGlite, uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${uid ? 'authenticated' : 'anon'};`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec('reset role;')
  }
}

/** Sign up a user (as Supabase Auth would), which also creates their profile. */
export async function addUser(db: PGlite, id: string, email: string, fullName?: string): Promise<void> {
  await db.exec('reset role;')
  await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [
    id,
    email,
    JSON.stringify(fullName ? { full_name: fullName } : {})
  ])
}
