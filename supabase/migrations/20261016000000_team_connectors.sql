-- Clippy, Stage 15: team connectors.
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
--
-- Owners and admins publish a connector's definition (what it is, where it
-- connects or what it runs) to the team. Secrets (API keys, tokens,
-- environment values) are never stored here: each member adds their own on
-- their Mac. A published local connector only runs on a member's Mac after
-- that member has seen and accepted its exact command.

create table public.team_connectors (
  team_id uuid not null references public.teams (id) on delete cascade,
  connector_id text not null check (connector_id ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name text not null check (char_length(name) between 1 and 60),
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and pg_column_size(definition) <= 16384),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (team_id, connector_id)
);

alter table public.team_connectors enable row level security;

create policy "team members read team connectors" on public.team_connectors
  for select to authenticated using (public.team_role(team_id) is not null);
create policy "owners and admins publish team connectors" on public.team_connectors
  for insert to authenticated with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins change team connectors" on public.team_connectors
  for update to authenticated
  using (public.team_role(team_id) in ('owner', 'admin'))
  with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins remove team connectors" on public.team_connectors
  for delete to authenticated using (public.team_role(team_id) in ('owner', 'admin'));

revoke all on public.team_connectors from anon;
grant select, insert, update, delete on public.team_connectors to authenticated;
revoke update on public.team_connectors from authenticated;
grant update (name, definition, updated_by, updated_at) on public.team_connectors to authenticated;
revoke truncate, references, trigger on public.team_connectors from anon, authenticated;
