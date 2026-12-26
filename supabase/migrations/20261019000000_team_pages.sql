-- Clippy, Stage 23: Today page templates the team publishes.
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
--
-- Owners and admins publish a Today page layout: its widgets (each a name,
-- what the agent should do, how it shows its answer, and a schedule) and
-- built-in widgets. Members apply it to a folder on their Mac, which makes
-- the widget tasks there. Nothing secret is in a page.

create table public.team_pages (
  team_id uuid not null references public.teams (id) on delete cascade,
  page_id uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and pg_column_size(definition) <= 131072),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (team_id, page_id)
);

alter table public.team_pages enable row level security;

create policy "team members read team pages" on public.team_pages
  for select to authenticated using (public.team_role(team_id) is not null);
create policy "owners and admins publish team pages" on public.team_pages
  for insert to authenticated with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins change team pages" on public.team_pages
  for update to authenticated
  using (public.team_role(team_id) in ('owner', 'admin'))
  with check (public.team_role(team_id) in ('owner', 'admin') and updated_by = auth.uid());
create policy "owners and admins remove team pages" on public.team_pages
  for delete to authenticated using (public.team_role(team_id) in ('owner', 'admin'));

revoke all on public.team_pages from anon;
grant select, insert, update, delete on public.team_pages to authenticated;
revoke update on public.team_pages from authenticated;
grant update (name, definition, updated_by, updated_at) on public.team_pages to authenticated;
revoke truncate, references, trigger on public.team_pages from anon, authenticated;
