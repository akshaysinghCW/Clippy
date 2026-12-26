-- Clippy, Stage 44: company sign-in (SAML single sign-on) and directory sync (SCIM).
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
-- Off until set up: see SSO.md.
--
-- - Company domains: a team's owner links the team to an email domain that
--   the project's owner has already added to Supabase's single sign-on (with
--   the Supabase CLI). People who sign in through that company's sign-in join
--   the team, and the app sends anyone with that domain to it.
-- - Directory sync: a team's owner connects a directory (Okta, Entra ID or
--   Google Workspace) and gets a token for it, shown once and stored here
--   only as a hash. The SCIM Edge Function (supabase/functions/scim) uses the
--   token to add people to the team, and to remove those the company
--   deactivates or unassigns. Only the server role can run those functions.
-- - Sign-ins through single sign-on and directory changes go in the audit log.

create table public.company_domains (
  domain text primary key check (char_length(domain) <= 253 and domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  team_id uuid not null references public.teams (id) on delete cascade,
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index company_domains_by_team on public.company_domains (team_id);

create table public.directories (
  team_id uuid primary key references public.teams (id) on delete cascade,
  -- sha256 of the token, as hex. The token itself is only shown once.
  token_hash text not null unique,
  -- Its last four characters, to tell tokens apart.
  token_hint text not null,
  enabled boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  last_sync_at timestamptz
);

-- People the company's directory has assigned to the team. Matched to
-- accounts by email (an account made by company sign-in, and any older
-- account with the same email).
create table public.directory_users (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.directories (team_id) on delete cascade,
  user_name text not null check (char_length(user_name) between 3 and 320 and user_name = lower(user_name)),
  external_id text check (external_id is null or char_length(external_id) <= 255),
  display_name text not null default '' check (char_length(display_name) <= 200),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, user_name)
);

-- Groups are kept so the directory can push them; they don't change roles.
create table public.directory_groups (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.directories (team_id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 200),
  external_id text check (external_id is null or char_length(external_id) <= 255),
  members uuid[] not null default '{}' check (cardinality(members) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, display_name)
);

alter table public.company_domains enable row level security;
alter table public.directories enable row level security;
alter table public.directory_users enable row level security;
alter table public.directory_groups enable row level security;

create policy "members see their team's company domains" on public.company_domains
  for select to authenticated using (public.team_role(team_id) is not null);
create policy "the owner removes a company domain" on public.company_domains
  for delete to authenticated using (public.team_role(team_id) = 'owner');
create policy "owners and admins see the directory" on public.directories
  for select to authenticated using (public.team_role(team_id) in ('owner', 'admin'));
create policy "the owner turns the directory on or off" on public.directories
  for update to authenticated using (public.team_role(team_id) = 'owner') with check (public.team_role(team_id) = 'owner');
create policy "the owner disconnects the directory" on public.directories
  for delete to authenticated using (public.team_role(team_id) = 'owner');
create policy "owners and admins see who the directory assigned" on public.directory_users
  for select to authenticated using (public.team_role(team_id) in ('owner', 'admin'));

revoke all on public.company_domains, public.directories, public.directory_users, public.directory_groups from anon, authenticated;
grant select, delete on public.company_domains to authenticated;
grant select (team_id, token_hint, enabled, created_at, last_sync_at), delete on public.directories to authenticated;
grant update (enabled) on public.directories to authenticated;
grant select on public.directory_users to authenticated;

-- Link the team to a company domain: the team's owner, for a domain the
-- project's owner has added to Supabase's single sign-on, not linked yet.
create function public.add_company_domain(p_team uuid, p_domain text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d text := lower(btrim(p_domain));
begin
  if coalesce(public.team_role(p_team), '') <> 'owner' then
    raise exception 'Only the team''s owner can link a company domain.';
  end if;
  if not exists (select 1 from auth.sso_domains where lower(domain) = d) then
    raise exception 'Company sign-in isn''t set up for %. The project''s owner adds it to Supabase first (see SSO.md).', d;
  end if;
  if exists (select 1 from public.company_domains where domain = d) then
    raise exception '% is already linked to a team.', d;
  end if;
  insert into public.company_domains (domain, team_id, added_by) values (d, p_team, auth.uid());
  perform public.audit_write(p_team, 'sso.domain_added', d, '{}'::jsonb);
end;
$$;

-- Before signing in (so also signed out): should this email use its company's sign-in?
create function public.company_sign_in_for(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.company_domains where domain = lower(split_part(btrim(p_email), '@', 2)))
$$;

-- Add an account to a team as a member (if it isn't in it), as the directory or company sign-in does.
create function public.company_join(p_team uuid, p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.team_members where team_id = p_team and user_id = p_user) then
    return false;
  end if;
  insert into public.team_members (team_id, user_id, role) values (p_team, p_user, 'member');
  return true;
end;
$$;

-- After signing in through company sign-in: join the company's team, and record it.
-- With a directory connected, only people it assigned join. Returns the team, or null.
create function public.company_sign_in() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  u record;
  team uuid;
  dir_on boolean;
begin
  select id, lower(email) as email, coalesce(is_sso_user, false) as sso into u from auth.users where id = auth.uid();
  if u.id is null or not u.sso then
    return null;
  end if;
  select c.team_id into team from public.company_domains c where c.domain = split_part(u.email, '@', 2);
  if team is null then
    return null;
  end if;
  select enabled into dir_on from public.directories where team_id = team;
  if coalesce(dir_on, false) and not exists (select 1 from public.directory_users where team_id = team and user_name = u.email and active) then
    perform public.audit_write(team, 'sso.not_assigned', public.audit_person(u.id), '{}'::jsonb);
    return null;
  end if;
  perform public.company_join(team, u.id);
  perform public.audit_write(team, 'sso.signed_in', public.audit_person(u.id), '{}'::jsonb);
  return team;
end;
$$;

-- Connect a directory (or replace its token): the team's owner. Returns the new token, shown once.
create function public.connect_directory(p_team uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  token text := 'scim_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  had boolean;
begin
  if coalesce(public.team_role(p_team), '') <> 'owner' then
    raise exception 'Only the team''s owner can connect a directory.';
  end if;
  had := exists (select 1 from public.directories where team_id = p_team);
  insert into public.directories (team_id, token_hash, token_hint, created_by)
  values (p_team, encode(sha256(convert_to(token, 'UTF8')), 'hex'), right(token, 4), auth.uid())
  on conflict (team_id) do update set token_hash = excluded.token_hash, token_hint = excluded.token_hint, created_by = excluded.created_by, created_at = now();
  perform public.audit_write(p_team, case when had then 'directory.token_replaced' else 'directory.connected' end, '', '{}'::jsonb);
  return token;
end;
$$;

-- Changes to the directory itself go in the audit log.
create function public.directory_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform public.audit_write(old.team_id, 'directory.disconnected', '', '{}'::jsonb);
  elsif new.enabled is distinct from old.enabled then
    perform public.audit_write(new.team_id, case when new.enabled then 'directory.turned_on' else 'directory.turned_off' end, '', '{}'::jsonb);
  end if;
  return coalesce(new, old);
end;
$$;

create trigger directories_audit after update or delete on public.directories
for each row execute function public.directory_audit();

create function public.company_domain_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.audit_write(old.team_id, 'sso.domain_removed', old.domain, '{}'::jsonb);
  return old;
end;
$$;

create trigger company_domains_audit after delete on public.company_domains
for each row execute function public.company_domain_audit();

-- For the SCIM Edge Function (server role only) --------------------------------

-- The team a directory token belongs to (null if wrong, or turned off); records the sync.
create function public.scim_team(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  team uuid;
begin
  update public.directories set last_sync_at = now()
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') and enabled
  returning team_id into team;
  return team;
end;
$$;

-- Put the team's membership in line with a directory person: active adds
-- every account with that email; inactive (or removed) takes them out. The
-- team's owner is never removed this way.
create function public.scim_apply(p_team uuid, p_user_name text, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  acct record;
begin
  for acct in select p.id from public.profiles p where lower(p.email) = p_user_name loop
    if p_active then
      if public.company_join(p_team, acct.id) then
        perform public.audit_write(p_team, 'directory.added', public.audit_person(acct.id), '{}'::jsonb);
      end if;
    elsif exists (select 1 from public.team_members where team_id = p_team and user_id = acct.id) then
      if exists (select 1 from public.team_members where team_id = p_team and user_id = acct.id and role = 'owner') then
        perform public.audit_write(p_team, 'directory.kept_owner', public.audit_person(acct.id), '{}'::jsonb);
      else
        perform public.audit_write(p_team, 'directory.removed', public.audit_person(acct.id), '{}'::jsonb);
        delete from public.team_members where team_id = p_team and user_id = acct.id;
      end if;
    end if;
  end loop;
end;
$$;

-- Create or change a directory person (by id, or by user name for a new one). Returns the row.
create function public.scim_save_user(p_team uuid, p_id uuid, p_user_name text, p_external_id text, p_display_name text, p_active boolean)
returns public.directory_users
language plpgsql security definer set search_path = '' as $$
declare
  r public.directory_users;
  old_name text;
  name text := lower(btrim(p_user_name));
begin
  if name !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'userName must be an email address.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.directory_users (team_id, user_name, external_id, display_name, active)
    values (p_team, name, p_external_id, left(coalesce(p_display_name, ''), 200), coalesce(p_active, true))
    returning * into r;
  else
    select user_name into old_name from public.directory_users where id = p_id and team_id = p_team;
    if old_name is null then
      return null;
    end if;
    update public.directory_users set user_name = name, external_id = p_external_id, display_name = left(coalesce(p_display_name, ''), 200),
      active = coalesce(p_active, active), updated_at = now()
    where id = p_id and team_id = p_team returning * into r;
    -- A changed email: the old one's accounts leave.
    if old_name <> name then
      perform public.scim_apply(p_team, old_name, false);
    end if;
  end if;
  perform public.scim_apply(p_team, r.user_name, r.active);
  return r;
end;
$$;

-- Remove a directory person: their accounts leave the team. False if there was none.
create function public.scim_delete_user(p_team uuid, p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  name text;
begin
  delete from public.directory_users where id = p_id and team_id = p_team returning user_name into name;
  if name is null then
    return false;
  end if;
  perform public.scim_apply(p_team, name, false);
  return true;
end;
$$;

-- Someone the directory assigned signs up later: they join then.
create function public.directory_join_on_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d record;
begin
  for d in
    select u.team_id from public.directory_users u join public.directories x on x.team_id = u.team_id
    where u.user_name = lower(new.email) and u.active and x.enabled
  loop
    if public.company_join(d.team_id, new.id) then
      perform public.audit_write(d.team_id, 'directory.added', public.audit_person(new.id), '{}'::jsonb);
    end if;
  end loop;
  return new;
end;
$$;

create trigger profiles_directory_join after insert on public.profiles
for each row execute function public.directory_join_on_signup();

revoke execute on function public.add_company_domain(uuid, text), public.company_sign_in(), public.connect_directory(uuid) from public, anon;
grant execute on function public.add_company_domain(uuid, text), public.company_sign_in(), public.connect_directory(uuid) to authenticated;
revoke execute on function public.company_sign_in_for(text) from public;
grant execute on function public.company_sign_in_for(text) to anon, authenticated;
revoke execute on function public.company_join(uuid, uuid), public.directory_audit(), public.company_domain_audit(), public.directory_join_on_signup(),
  public.scim_team(text), public.scim_apply(uuid, text, boolean), public.scim_save_user(uuid, uuid, text, text, text, boolean), public.scim_delete_user(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.scim_team(text), public.scim_save_user(uuid, uuid, text, text, text, boolean), public.scim_delete_user(uuid, uuid) to service_role;
grant select on public.directory_users, public.directory_groups to service_role;
grant insert, update, delete on public.directory_groups to service_role;
