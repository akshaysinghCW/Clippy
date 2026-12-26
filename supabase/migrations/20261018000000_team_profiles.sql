-- Clippy, Stage 21: agent profiles the team publishes.
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
--
-- Owners and admins publish a profile (its name, instructions, model, which
-- tools, skills and connectors are on, and its test prompts) for everyone in
-- the team to pick. Members read them. Nothing secret is in a profile.

create table public.team_profiles (
  team_id uuid not null references public.teams (id) on delete cascade,
  profile_id uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and pg_column_size(definition) <= 131072),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (team_id, profile_id)
);

alter table public.team_profiles enable row level security;

create policy "team members read team profiles" on public.team_profiles
  for select to authenticated using (public.team_role(team_id) is not null);
create policy "owners and admins publish team profiles" on public.team_profiles
  for insert to authenticated with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins change team profiles" on public.team_profiles
  for update to authenticated
  using (public.team_role(team_id) in ('owner', 'admin'))
  with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins remove team profiles" on public.team_profiles
  for delete to authenticated using (public.team_role(team_id) in ('owner', 'admin'));

revoke all on public.team_profiles from anon;
grant select, insert, update, delete on public.team_profiles to authenticated;
revoke update on public.team_profiles from authenticated;
grant update (name, definition, updated_by, updated_at) on public.team_profiles to authenticated;
revoke truncate, references, trigger on public.team_profiles from anon, authenticated;
