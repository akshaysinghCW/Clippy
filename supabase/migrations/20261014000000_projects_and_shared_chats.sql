-- Clippy, Stage 13: projects and shared chats.
--
-- Run after 20261013000000_accounts_and_teams.sql (SQL Editor, or `supabase db push`).
--
-- - A project belongs to a team, and every member of the team can see it.
--   Each person links it to a folder on their own Mac (that link is stored on
--   their Mac, not here).
-- - A shared chat is a copy of a local chat's timeline that its owner chose to
--   share with their team (optionally under one of its projects). Only the
--   owner writes it; team members read it. Unshared chats never come here.

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  instructions text not null default '' check (char_length(instructions) <= 8000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index projects_by_team on public.projects (team_id);

create table public.shared_chats (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  -- The last part of the working folder's path, for context. Never the full path.
  folder_name text not null default '' check (char_length(folder_name) <= 200),
  turn_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index shared_chats_by_team on public.shared_chats (team_id, updated_at desc);

create table public.shared_turns (
  shared_chat_id uuid not null references public.shared_chats (id) on delete cascade,
  turn_id text not null check (char_length(turn_id) <= 64),
  seq int not null check (seq between 0 and 999),
  data jsonb not null check (pg_column_size(data) <= 1048576),
  updated_at timestamptz not null default now(),
  primary key (shared_chat_id, turn_id)
);

-- The project, if any, must be in the same team as the shared chat.
create function public.project_in_team(p_project uuid, p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_project is null or exists (select 1 from public.projects where id = p_project and team_id = p_team)
$$;

-- True if the caller owns the shared chat.
create function public.owns_shared_chat(p_chat uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shared_chats where id = p_chat and owner_id = auth.uid())
$$;

-- True if the caller is in the shared chat's team.
create function public.can_read_shared_chat(p_chat uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.shared_chats c
    join public.team_members m on m.team_id = c.team_id
    where c.id = p_chat and m.user_id = auth.uid()
  )
$$;

alter table public.projects enable row level security;
alter table public.shared_chats enable row level security;
alter table public.shared_turns enable row level security;

-- Projects: everyone in the team sees them and can create them; the creator,
-- the owner and admins can change or delete them.
create policy "team members see projects" on public.projects
  for select to authenticated using (public.team_role(team_id) is not null);
create policy "team members create projects" on public.projects
  for insert to authenticated with check (public.team_role(team_id) is not null and created_by = auth.uid());
create policy "creator, owner and admins change projects" on public.projects
  for update to authenticated
  using (created_by = auth.uid() or public.team_role(team_id) in ('owner', 'admin'))
  with check (public.team_role(team_id) is not null);
create policy "creator, owner and admins delete projects" on public.projects
  for delete to authenticated using (created_by = auth.uid() or public.team_role(team_id) in ('owner', 'admin'));

-- Shared chats: the team reads them; only the person who shared one writes it;
-- the owner and admins can also take one down.
create policy "team members see shared chats" on public.shared_chats
  for select to authenticated using (public.team_role(team_id) is not null);
create policy "share your own chat with your team" on public.shared_chats
  for insert to authenticated
  with check (owner_id = auth.uid() and public.team_role(team_id) is not null and public.project_in_team(project_id, team_id));
create policy "update your own shared chat" on public.shared_chats
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and public.team_role(team_id) is not null and public.project_in_team(project_id, team_id));
create policy "unshare your own chat, or take one down as owner or admin" on public.shared_chats
  for delete to authenticated using (owner_id = auth.uid() or public.team_role(team_id) in ('owner', 'admin'));

create policy "team members read shared turns" on public.shared_turns
  for select to authenticated using (public.can_read_shared_chat(shared_chat_id));
create policy "write turns of your own shared chat" on public.shared_turns
  for insert to authenticated with check (public.owns_shared_chat(shared_chat_id));
create policy "update turns of your own shared chat" on public.shared_turns
  for update to authenticated using (public.owns_shared_chat(shared_chat_id)) with check (public.owns_shared_chat(shared_chat_id));
create policy "delete turns of your own shared chat" on public.shared_turns
  for delete to authenticated using (public.owns_shared_chat(shared_chat_id));

revoke all on public.projects, public.shared_chats, public.shared_turns from anon;
grant select, insert, update, delete on public.projects, public.shared_chats, public.shared_turns to authenticated;
-- Who shared a chat, and which team it's in, can't be changed afterwards.
revoke update on public.shared_chats from authenticated;
grant update (project_id, title, folder_name, turn_count, updated_at) on public.shared_chats to authenticated;
revoke update on public.projects from authenticated;
grant update (name, instructions, updated_at) on public.projects to authenticated;

revoke execute on function public.project_in_team(uuid, uuid), public.owns_shared_chat(uuid), public.can_read_shared_chat(uuid) from public, anon;
grant execute on function public.project_in_team(uuid, uuid), public.owns_shared_chat(uuid), public.can_read_shared_chat(uuid) to authenticated;

-- Someone who leaves (or is removed from) a team takes their shared chats with them.
create function public.remove_shares_on_leave() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.shared_chats where team_id = old.team_id and owner_id = old.user_id;
  return old;
end;
$$;

revoke execute on function public.remove_shares_on_leave() from public, anon;

create trigger on_team_member_removed
after delete on public.team_members
for each row execute function public.remove_shares_on_leave();

-- Live updates: Supabase Realtime sends changes to these tables to subscribers,
-- filtered by the same row-level security.
alter publication supabase_realtime add table public.shared_chats, public.shared_turns;
