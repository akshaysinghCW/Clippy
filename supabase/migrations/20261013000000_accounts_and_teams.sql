-- Clippy, Stage 12: accounts and teams.
--
-- Run this once in your Supabase project (SQL Editor → New query → paste → Run),
-- or with the Supabase CLI (`supabase db push`). See SUPABASE.md.
--
-- Design:
-- - Row-level security is on for every table. Signed-in users see only the
--   teams they belong to, and the people in them. Signed-out (anon) users see nothing.
-- - The app never writes these tables directly. Every change goes through a
--   function below that checks the caller's role first, so the rules live in
--   one place and can't be bypassed from a client.
-- - API keys, chats and files are not stored here.

-- Profiles: one per signed-in user, created automatically.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  display_name text not null default '' check (char_length(display_name) <= 80),
  created_at timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1)), 80)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Teams, members and invites.

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams (id) on delete cascade,
  -- References profiles (not auth.users directly) so the app can list members
  -- with their names in one query. Deleting a user still cascades:
  -- auth.users → profiles → team_members.
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create index team_members_by_user on public.team_members (user_id);

create table public.team_invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  code text not null unique,
  role text not null check (role in ('admin', 'member')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  max_uses int not null default 1 check (max_uses between 1 and 50),
  uses int not null default 0,
  revoked boolean not null default false
);

-- The caller's role in a team, or null. Security definer, so policies can use
-- it without recursing into team_members' own policy.
create function public.team_role(p_team uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.team_members where team_id = p_team and user_id = auth.uid()
$$;

-- True if the caller and `p_user` share a team.
create function public.shares_team(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.team_members me
    join public.team_members them on them.team_id = me.team_id
    where me.user_id = auth.uid() and them.user_id = p_user
  )
$$;

-- Row-level security.

alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_invites enable row level security;

create policy "see yourself and your teammates" on public.profiles
  for select to authenticated using (id = auth.uid() or public.shares_team(id));

create policy "change your own display name" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "members see their teams" on public.teams
  for select to authenticated using (public.team_role(id) is not null);

create policy "members see who is in their teams" on public.team_members
  for select to authenticated using (public.team_role(team_id) is not null);

create policy "owners and admins see their team's invites" on public.team_invites
  for select to authenticated using (public.team_role(team_id) in ('owner', 'admin'));

-- No insert, update or delete policies on teams, members or invites: those
-- changes happen only through the functions below.

revoke all on public.profiles, public.teams, public.team_members, public.team_invites from anon;
revoke insert, update, delete on public.teams, public.team_members, public.team_invites from authenticated;
grant select on public.profiles, public.teams, public.team_members, public.team_invites to authenticated;
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;

-- Functions the app calls. Each checks who's calling.

create function public.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  return uid;
end;
$$;

create function public.create_team(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.require_user();
  new_id uuid;
begin
  if (select count(*) from public.team_members where user_id = uid and role = 'owner') >= 20 then
    raise exception 'You already own 20 teams.';
  end if;
  insert into public.teams (name, created_by) values (btrim(p_name), uid) returning id into new_id;
  insert into public.team_members (team_id, user_id, role) values (new_id, uid, 'owner');
  return new_id;
end;
$$;

create function public.rename_team(p_team uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_user();
  if coalesce(public.team_role(p_team), '') not in ('owner', 'admin') then
    raise exception 'Only the team''s owner or an admin can rename it.';
  end if;
  update public.teams set name = btrim(p_name) where id = p_team;
end;
$$;

create function public.create_invite(p_team uuid, p_role text default 'member', p_max_uses int default 1) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.require_user();
  my_role text := public.team_role(p_team);
  new_code text;
begin
  if coalesce(my_role, '') not in ('owner', 'admin') then
    raise exception 'Only the team''s owner or an admin can invite people.';
  end if;
  if p_role not in ('admin', 'member') then
    raise exception 'An invite is for a member or an admin.';
  end if;
  if p_role = 'admin' and my_role <> 'owner' then
    raise exception 'Only the team''s owner can invite admins.';
  end if;
  -- 40 hex characters from two random UUIDs: about 150 random bits.
  new_code := replace(gen_random_uuid()::text, '-', '') || left(replace(gen_random_uuid()::text, '-', ''), 8);
  insert into public.team_invites (team_id, code, role, created_by, max_uses)
  values (p_team, new_code, p_role, uid, p_max_uses);
  return new_code;
end;
$$;

-- What an invite is for, so the app can ask "Join <team>?" before joining.
-- Only reveals anything for a code that's still valid.
create function public.invite_preview(p_code text)
returns table (team_name text, role text)
language sql stable security definer set search_path = '' as $$
  select t.name, i.role
  from public.team_invites i
  join public.teams t on t.id = i.team_id
  where i.code = p_code and not i.revoked and i.expires_at > now() and i.uses < i.max_uses
    and auth.uid() is not null
$$;

create function public.accept_invite(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.require_user();
  inv public.team_invites;
begin
  select * into inv from public.team_invites where code = p_code for update;
  if inv.id is null or inv.revoked or inv.expires_at <= now() or inv.uses >= inv.max_uses then
    raise exception 'This invite isn''t valid any more. Ask for a new one.';
  end if;
  if exists (select 1 from public.team_members where team_id = inv.team_id and user_id = uid) then
    return inv.team_id;
  end if;
  insert into public.team_members (team_id, user_id, role) values (inv.team_id, uid, inv.role);
  update public.team_invites set uses = uses + 1 where id = inv.id;
  return inv.team_id;
end;
$$;

create function public.revoke_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t uuid;
begin
  perform public.require_user();
  select team_id into t from public.team_invites where id = p_invite;
  if t is null or coalesce(public.team_role(t), '') not in ('owner', 'admin') then
    raise exception 'Only the team''s owner or an admin can cancel invites.';
  end if;
  update public.team_invites set revoked = true where id = p_invite;
end;
$$;

create function public.set_member_role(p_team uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  target text;
begin
  perform public.require_user();
  if coalesce(public.team_role(p_team), '') <> 'owner' then
    raise exception 'Only the team''s owner can change roles.';
  end if;
  if p_role not in ('admin', 'member') then
    raise exception 'A role is admin or member.';
  end if;
  select role into target from public.team_members where team_id = p_team and user_id = p_user;
  if target is null then
    raise exception 'That person isn''t in this team.';
  end if;
  if target = 'owner' then
    raise exception 'The owner''s role can''t be changed.';
  end if;
  update public.team_members set role = p_role where team_id = p_team and user_id = p_user;
end;
$$;

create function public.remove_member(p_team uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.require_user();
  my_role text := public.team_role(p_team);
  target text;
begin
  select role into target from public.team_members where team_id = p_team and user_id = p_user;
  if target is null then
    raise exception 'That person isn''t in this team.';
  end if;
  if p_user = uid then
    if target = 'owner' then
      raise exception 'The owner can''t leave the team. Delete the team instead.';
    end if;
  elsif my_role = 'owner' then
    null;
  elsif my_role = 'admin' and target = 'member' then
    null;
  else
    raise exception 'You can''t remove this person.';
  end if;
  delete from public.team_members where team_id = p_team and user_id = p_user;
end;
$$;

create function public.delete_team(p_team uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_user();
  if coalesce(public.team_role(p_team), '') <> 'owner' then
    raise exception 'Only the team''s owner can delete it.';
  end if;
  delete from public.teams where id = p_team;
end;
$$;

revoke execute on function
  public.handle_new_user(), public.team_role(uuid), public.shares_team(uuid), public.require_user(),
  public.create_team(text), public.rename_team(uuid, text), public.create_invite(uuid, text, int),
  public.invite_preview(text), public.accept_invite(text), public.revoke_invite(uuid),
  public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid), public.delete_team(uuid)
from public, anon;

grant execute on function
  public.team_role(uuid), public.shares_team(uuid),
  public.create_team(text), public.rename_team(uuid, text), public.create_invite(uuid, text, int),
  public.invite_preview(text), public.accept_invite(text), public.revoke_invite(uuid),
  public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid), public.delete_team(uuid)
to authenticated;

-- Releases: a private bucket for the app's .dmg files and latest.json (see
-- SUPABASE.md). Team members can read it; only you upload, from the dashboard.

insert into storage.buckets (id, name, public) values ('releases', 'releases', false)
on conflict (id) do nothing;

create policy "team members can download releases" on storage.objects
  for select to authenticated
  using (bucket_id = 'releases' and exists (select 1 from public.team_members where user_id = auth.uid()));
