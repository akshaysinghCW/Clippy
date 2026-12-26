-- Clippy, Stage 35: workflows the team publishes.
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
--
-- Owners and admins publish a workflow (its name, inputs, and steps: each a
-- message, the profile it uses, and an optional check) for everyone in the
-- team to run. Members read them. Nothing secret is in a workflow.

create table public.team_workflows (
  team_id uuid not null references public.teams (id) on delete cascade,
  workflow_id uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and pg_column_size(definition) <= 131072),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (team_id, workflow_id)
);

alter table public.team_workflows enable row level security;

create policy "team members read team workflows" on public.team_workflows
  for select to authenticated using (public.team_role(team_id) is not null);
create policy "owners and admins publish team workflows" on public.team_workflows
  for insert to authenticated with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins change team workflows" on public.team_workflows
  for update to authenticated
  using (public.team_role(team_id) in ('owner', 'admin'))
  with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins remove team workflows" on public.team_workflows
  for delete to authenticated using (public.team_role(team_id) in ('owner', 'admin'));

revoke all on public.team_workflows from anon;
grant select, insert, update, delete on public.team_workflows to authenticated;
revoke update on public.team_workflows from authenticated;
grant update (name, definition, updated_by, updated_at) on public.team_workflows to authenticated;
revoke truncate, references, trigger on public.team_workflows from anon, authenticated;
