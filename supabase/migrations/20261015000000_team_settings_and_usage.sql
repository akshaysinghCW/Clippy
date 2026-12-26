-- Clippy, Stage 14: team settings, team skills and usage.
--
-- Run after the Stage 12 and 13 migrations (SQL Editor, or `supabase db push`).
--
-- - Team settings: instructions for every member's agent, and guardrails.
--   Owners and admins change them; every member reads them. Each member's
--   app enforces them locally.
-- - Team skills: skills an owner or admin publishes to the team. The files
--   are in the private `team-skills` bucket, under the team's id.
-- - Usage: each member reports the cost of their own runs. Members see their
--   own; owners and admins see everyone's in the team. Budgets per member
--   are set by owners and admins; this is spend tracking, not billing.

create table public.team_settings (
  team_id uuid primary key references public.teams (id) on delete cascade,
  instructions text not null default '' check (char_length(instructions) <= 8000),
  guardrails jsonb not null default '{}'::jsonb
    check (jsonb_typeof(guardrails) = 'object' and pg_column_size(guardrails) <= 65536),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.team_skills (
  team_id uuid not null references public.teams (id) on delete cascade,
  skill_id text not null check (skill_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  -- SHA-256 of the uploaded archive, so members can check what they download.
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes int not null check (size_bytes between 1 and 52428800),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (team_id, skill_id)
);

create table public.usage_events (
  id bigint generated always as identity primary key,
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- A random id per run, so a report sent twice is counted once.
  run_id text not null check (char_length(run_id) between 8 and 64),
  cost_usd numeric(12, 6) not null check (cost_usd >= 0 and cost_usd < 10000),
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  happened_at timestamptz not null default now(),
  unique (team_id, user_id, run_id)
);

create index usage_by_team_month on public.usage_events (team_id, happened_at);

create table public.member_budgets (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  monthly_usd numeric(10, 2) not null check (monthly_usd > 0 and monthly_usd <= 100000),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

alter table public.team_settings enable row level security;
alter table public.team_skills enable row level security;
alter table public.usage_events enable row level security;
alter table public.member_budgets enable row level security;

-- Settings and skills: the team reads; owners and admins write.
create policy "team members read team settings" on public.team_settings
  for select to authenticated using (public.team_role(team_id) is not null);
create policy "owners and admins create team settings" on public.team_settings
  for insert to authenticated with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins change team settings" on public.team_settings
  for update to authenticated
  using (public.team_role(team_id) in ('owner', 'admin'))
  with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());

create policy "team members read team skills" on public.team_skills
  for select to authenticated using (public.team_role(team_id) is not null);
create policy "owners and admins add team skills" on public.team_skills
  for insert to authenticated with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins change team skills" on public.team_skills
  for update to authenticated
  using (public.team_role(team_id) in ('owner', 'admin'))
  with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins remove team skills" on public.team_skills
  for delete to authenticated using (public.team_role(team_id) in ('owner', 'admin'));

-- Usage: you report your own runs, in teams you're in; you read your own,
-- and owners and admins read the whole team's. Nobody edits or deletes reports.
create policy "report your own usage" on public.usage_events
  for insert to authenticated with check (user_id = auth.uid() and public.team_role(team_id) is not null);
create policy "read your own usage, or your team's as owner or admin" on public.usage_events
  for select to authenticated
  using (user_id = auth.uid() or public.team_role(team_id) in ('owner', 'admin'));

-- Budgets: owners and admins set them; you see your own, and they see everyone's.
create policy "read your own budget, or your team's as owner or admin" on public.member_budgets
  for select to authenticated
  using (user_id = auth.uid() or public.team_role(team_id) in ('owner', 'admin'));
create policy "owners and admins set budgets" on public.member_budgets
  for insert to authenticated
  with check (
    public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid()
    and exists (select 1 from public.team_members m where m.team_id = member_budgets.team_id and m.user_id = member_budgets.user_id)
  );
create policy "owners and admins change budgets" on public.member_budgets
  for update to authenticated
  using (public.team_role(team_id) in ('owner', 'admin'))
  with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins remove budgets" on public.member_budgets
  for delete to authenticated using (public.team_role(team_id) in ('owner', 'admin'));

revoke all on public.team_settings, public.team_skills, public.usage_events, public.member_budgets from anon;
grant select, insert, update on public.team_settings to authenticated;
grant select, insert, update, delete on public.team_skills, public.member_budgets to authenticated;
grant select, insert on public.usage_events to authenticated;
-- Usage reports can't be edited or deleted by anyone through the API.
revoke update, delete on public.usage_events from authenticated;

-- Supabase's default grants include TRUNCATE, which row-level security
-- doesn't cover. The API can't send it, but take it away anyway, for every
-- table so far (including the Stage 12 and 13 ones).
revoke truncate, references, trigger on
  public.profiles, public.teams, public.team_members, public.team_invites,
  public.projects, public.shared_chats, public.shared_turns,
  public.team_settings, public.team_skills, public.usage_events, public.member_budgets
from anon, authenticated;
-- Which team and person a row is for can't be changed afterwards.
revoke update on public.team_settings, public.team_skills, public.member_budgets from authenticated;
grant update (instructions, guardrails, updated_by, updated_at) on public.team_settings to authenticated;
grant update (name, description, sha256, size_bytes, updated_by, updated_at) on public.team_skills to authenticated;
grant update (monthly_usd, updated_by, updated_at) on public.member_budgets to authenticated;

-- Team skill files: private bucket, one folder per team ("<team id>/<skill>.tar.gz").
-- The team reads; owners and admins upload, replace and remove.

insert into storage.buckets (id, name, public) values ('team-skills', 'team-skills', false)
on conflict (id) do nothing;

create function public.team_of_object(p_name text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when others then
  return null;
end;
$$;

grant execute on function public.team_of_object(text) to authenticated;

create policy "team members read team skill files" on storage.objects
  for select to authenticated
  using (bucket_id = 'team-skills' and public.team_role(public.team_of_object(name)) is not null);
create policy "owners and admins upload team skill files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'team-skills' and public.team_role(public.team_of_object(name)) in ('owner', 'admin'));
create policy "owners and admins replace team skill files" on storage.objects
  for update to authenticated
  using (bucket_id = 'team-skills' and public.team_role(public.team_of_object(name)) in ('owner', 'admin'))
  with check (bucket_id = 'team-skills' and public.team_role(public.team_of_object(name)) in ('owner', 'admin'));
create policy "owners and admins remove team skill files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'team-skills' and public.team_role(public.team_of_object(name)) in ('owner', 'admin'));
