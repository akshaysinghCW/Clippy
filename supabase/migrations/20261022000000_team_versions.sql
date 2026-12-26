-- Clippy, Stage 36: which version of a profile or workflow the team has.
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
--
-- Owners and admins publish a chosen version of a profile or workflow; the
-- number is kept with it, so members can see when a newer one is published.
-- Members keep the version they use on their own Mac until they update (or
-- choose to follow the latest), so nothing else is stored here.

alter table public.team_profiles add column version int not null default 1 check (version between 1 and 100000);
alter table public.team_workflows add column version int not null default 1 check (version between 1 and 100000);

-- Owners and admins (the only ones who can change these rows) can set it.
grant update (version) on public.team_profiles, public.team_workflows to authenticated;
