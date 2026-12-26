-- Clippy, Stage 46: problem reports.
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
--
-- Help → Report a problem… sends a report to the team: what happened, what
-- was expected, a diagnostics summary, and optionally the app's recent log
-- and a screenshot of the window. The app removes keys and tokens before
-- anything is sent, and shows what's sent first. Only the team's owner and
-- admins can read reports; whoever sent one can see it too. Nobody can
-- change what a report says.

create table public.problem_reports (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  reporter_id uuid references public.profiles (id) on delete set null,
  app_version text not null check (char_length(app_version) <= 40),
  what_happened text not null check (char_length(btrim(what_happened)) between 1 and 8000),
  expected text not null default '' check (char_length(expected) <= 8000),
  diagnostics text not null default '' check (char_length(diagnostics) <= 20000),
  log text check (log is null or char_length(log) <= 200000),
  -- A PNG as a data URL.
  screenshot text check (screenshot is null or (char_length(screenshot) <= 3000000 and screenshot like 'data:image/png;base64,%')),
  status text not null default 'new' check (status in ('new', 'seen', 'done')),
  created_at timestamptz not null default now()
);

create index problem_reports_by_team on public.problem_reports (team_id, created_at desc);

alter table public.problem_reports enable row level security;

create policy "members send reports, as themselves" on public.problem_reports
  for insert to authenticated
  with check (reporter_id = auth.uid() and public.team_role(team_id) is not null and status = 'new');
create policy "owners and admins read the team's reports; senders read theirs" on public.problem_reports
  for select to authenticated using (public.team_role(team_id) in ('owner', 'admin') or reporter_id = auth.uid());
create policy "owners and admins mark reports" on public.problem_reports
  for update to authenticated using (public.team_role(team_id) in ('owner', 'admin')) with check (public.team_role(team_id) in ('owner', 'admin'));
create policy "owners and admins remove reports" on public.problem_reports
  for delete to authenticated using (public.team_role(team_id) in ('owner', 'admin'));

-- At most 20 reports a day from one person, so a loop can't fill the table.
create function public.problem_report_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.problem_reports where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You''ve sent 20 reports today. Try again tomorrow.';
  end if;
  return new;
end;
$$;

create trigger problem_report_limit before insert on public.problem_reports
for each row execute function public.problem_report_limit();

revoke all on public.problem_reports from anon, authenticated;
grant select, insert, delete on public.problem_reports to authenticated;
grant update (status) on public.problem_reports to authenticated;
revoke execute on function public.problem_report_limit() from public, anon, authenticated;
