-- Clippy, Stage 34: tasks for the team.
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
--
-- An owner or admin publishes one of their tasks to the team. They are its
-- owner: it runs on their Mac, with their key and budget, and nobody else
-- can be made to run it. It has an audience (everyone in the team, or chosen
-- people) and a project its results go to. Each run's chat is shared to that
-- project, readable only by the audience (and the team's owner and admins).
-- Members of the audience can subscribe to a notification when a run
-- finishes, and can copy the task to run themselves. Every change makes a
-- new version, so the history shows who changed what. Nothing secret is in
-- a task: no folders, keys or results beyond what's shared.

create table public.team_tasks (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  -- Who runs it. Always the person who published it.
  owner_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  -- What the agent does, when (schedule or trigger), its rules and how it shows on Today.
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and pg_column_size(definition) <= 131072),
  -- Everyone in the team, or only the people in team_task_audience.
  audience_all boolean not null default true,
  version int not null default 1,
  -- The latest run, as the owner's Mac reports it.
  last_status text check (last_status in ('done', 'error', 'stopped', 'skipped')),
  last_run_at timestamptz,
  -- A widget's answer (Stage 23's shapes), shown on the audience's Today page.
  last_result jsonb check (last_result is null or pg_column_size(last_result) <= 262144),
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create index team_tasks_by_team on public.team_tasks (team_id);

create table public.team_task_audience (
  task_id uuid not null references public.team_tasks (id) on delete cascade,
  team_id uuid not null,
  user_id uuid not null,
  primary key (task_id, user_id),
  -- Someone who leaves the team leaves the audience.
  foreign key (team_id, user_id) references public.team_members (team_id, user_id) on delete cascade
);

create table public.team_task_subscriptions (
  task_id uuid not null references public.team_tasks (id) on delete cascade,
  team_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (task_id, user_id),
  foreign key (team_id, user_id) references public.team_members (team_id, user_id) on delete cascade
);

-- Every version of a task: written only by the trigger below.
create table public.team_task_versions (
  task_id uuid not null references public.team_tasks (id) on delete cascade,
  version int not null,
  name text not null,
  definition jsonb not null,
  project_id uuid references public.projects (id) on delete set null,
  audience_all boolean not null,
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now(),
  primary key (task_id, version)
);

-- A run's chat, shared to the task's project: visible only to the task's audience.
alter table public.shared_chats add column team_task_id uuid references public.team_tasks (id) on delete cascade;
alter table public.team_tasks add column last_shared_chat_id uuid references public.shared_chats (id) on delete set null;

-- True if the caller may see the task: its owner, the team's owner and admins, and its audience.
create function public.can_see_team_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.team_tasks t
    join public.team_members m on m.team_id = t.team_id and m.user_id = auth.uid()
    where t.id = p_task
      and (t.owner_id = auth.uid() or m.role in ('owner', 'admin') or t.audience_all
           or exists (select 1 from public.team_task_audience a where a.task_id = t.id and a.user_id = auth.uid()))
  )
$$;

-- True if the caller is in the chosen audience of the task.
create function public.in_task_audience(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_task_audience where task_id = p_task and user_id = auth.uid())
$$;

-- True if the caller owns the task, and it's in p_team.
create function public.owns_team_task(p_task uuid, p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_tasks where id = p_task and team_id = p_team and owner_id = auth.uid())
$$;

-- True if the task is in p_team.
create function public.team_task_in_team(p_task uuid, p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_tasks where id = p_task and team_id = p_team)
$$;

-- True if p_chat is the caller's shared chat of task p_task (or null).
create function public.is_task_result(p_chat uuid, p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_chat is null or exists (
    select 1 from public.shared_chats where id = p_chat and team_task_id = p_task and owner_id = auth.uid()
  )
$$;

-- Versions: the first on publishing, a new one whenever what the task does,
-- where its results go, or who sees them changes (not for run results).
create function public.team_task_versioning() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
  elsif new.name is distinct from old.name or new.definition is distinct from old.definition
     or new.project_id is distinct from old.project_id or new.audience_all is distinct from old.audience_all then
    new.version := old.version + 1;
  else
    new.version := old.version;
  end if;
  return new;
end;
$$;

create function public.team_task_record_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.version <> old.version then
    insert into public.team_task_versions (task_id, version, name, definition, project_id, audience_all, changed_by)
    values (new.id, new.version, new.name, new.definition, new.project_id, new.audience_all, new.updated_by);
  end if;
  return new;
end;
$$;

create trigger team_task_version before insert or update on public.team_tasks
for each row execute function public.team_task_versioning();
create trigger team_task_history after insert or update on public.team_tasks
for each row execute function public.team_task_record_version();

alter table public.team_tasks enable row level security;
alter table public.team_task_audience enable row level security;
alter table public.team_task_subscriptions enable row level security;
alter table public.team_task_versions enable row level security;

-- Tasks: owners and admins publish their own; only the owner changes one (and
-- reports its runs); the owner, the team's owner and admins can remove one.
create policy "the audience sees team tasks" on public.team_tasks
  for select to authenticated
  using (owner_id = auth.uid() or public.team_role(team_id) in ('owner', 'admin')
         or (public.team_role(team_id) is not null and (audience_all or public.in_task_audience(id))));
create policy "owners and admins publish their own tasks" on public.team_tasks
  for insert to authenticated
  with check (owner_id = auth.uid() and updated_by = auth.uid() and public.team_role(team_id) in ('owner', 'admin')
              and public.project_in_team(project_id, team_id) and last_shared_chat_id is null);
create policy "the owner changes their task" on public.team_tasks
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and updated_by = auth.uid() and public.team_role(team_id) is not null
              and public.project_in_team(project_id, team_id) and public.is_task_result(last_shared_chat_id, id));
create policy "the owner, or the team's owner and admins, remove a task" on public.team_tasks
  for delete to authenticated using (owner_id = auth.uid() or public.team_role(team_id) in ('owner', 'admin'));

-- The audience: the task's owner chooses it, from the team.
create policy "the owner and admins see a task's audience, and you see yourself" on public.team_task_audience
  for select to authenticated
  using (user_id = auth.uid() or public.owns_team_task(task_id, team_id) or public.team_role(team_id) in ('owner', 'admin'));
create policy "the owner adds people to the audience" on public.team_task_audience
  for insert to authenticated with check (public.owns_team_task(task_id, team_id));
create policy "the owner removes people from the audience" on public.team_task_audience
  for delete to authenticated using (public.owns_team_task(task_id, team_id));

-- Subscriptions: your own, to tasks you can see.
create policy "see your subscriptions" on public.team_task_subscriptions
  for select to authenticated using (user_id = auth.uid());
create policy "subscribe to a task you can see" on public.team_task_subscriptions
  for insert to authenticated
  with check (user_id = auth.uid() and public.team_task_in_team(task_id, team_id) and public.can_see_team_task(task_id));
create policy "unsubscribe" on public.team_task_subscriptions
  for delete to authenticated using (user_id = auth.uid());

create policy "the audience sees a task's history" on public.team_task_versions
  for select to authenticated using (public.can_see_team_task(task_id));

-- Shared chats that are a team task's results: only its audience reads them,
-- and only the task's owner shares them.
drop policy "team members see shared chats" on public.shared_chats;
create policy "team members see shared chats" on public.shared_chats
  for select to authenticated
  using (public.team_role(team_id) is not null and (team_task_id is null or public.can_see_team_task(team_task_id)));
create policy "only a task's owner shares its results" on public.shared_chats
  as restrictive for insert to authenticated
  with check (team_task_id is null or public.owns_team_task(team_task_id, team_id));

create or replace function public.can_read_shared_chat(p_chat uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.shared_chats c
    join public.team_members m on m.team_id = c.team_id
    where c.id = p_chat and m.user_id = auth.uid()
      and (c.team_task_id is null or public.can_see_team_task(c.team_task_id))
  )
$$;

-- Someone who leaves (or is removed from) a team takes the tasks they run with them.
create function public.remove_team_tasks_on_leave() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.team_tasks where team_id = old.team_id and owner_id = old.user_id;
  return old;
end;
$$;

create trigger on_team_member_removed_tasks
after delete on public.team_members
for each row execute function public.remove_team_tasks_on_leave();

revoke all on public.team_tasks, public.team_task_audience, public.team_task_subscriptions, public.team_task_versions from anon;
grant select, insert, update, delete on public.team_tasks to authenticated;
grant select, insert, delete on public.team_task_audience, public.team_task_subscriptions to authenticated;
grant select on public.team_task_versions to authenticated;
revoke insert, update, delete on public.team_task_versions from authenticated;
revoke update on public.team_task_audience, public.team_task_subscriptions from authenticated;
-- Who runs a task, which team it's in, and its version can't be set directly.
revoke update on public.team_tasks from authenticated;
grant update (project_id, name, definition, audience_all, last_status, last_run_at, last_result, last_shared_chat_id, updated_by, updated_at)
  on public.team_tasks to authenticated;
revoke truncate, references, trigger on public.team_tasks, public.team_task_audience, public.team_task_subscriptions, public.team_task_versions
  from anon, authenticated;

revoke execute on function public.in_task_audience(uuid), public.can_see_team_task(uuid), public.owns_team_task(uuid, uuid), public.team_task_in_team(uuid, uuid),
  public.is_task_result(uuid, uuid) from public, anon;
grant execute on function public.in_task_audience(uuid), public.can_see_team_task(uuid), public.owns_team_task(uuid, uuid), public.team_task_in_team(uuid, uuid),
  public.is_task_result(uuid, uuid) to authenticated;
revoke execute on function public.team_task_versioning(), public.team_task_record_version(), public.remove_team_tasks_on_leave()
  from public, anon, authenticated;

-- Live updates: runs finishing (for subscribers' notifications), filtered by row-level security.
alter publication supabase_realtime add table public.team_tasks;
