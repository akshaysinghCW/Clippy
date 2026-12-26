-- Clippy, Stage 40: the team's audit log.
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
--
-- A record of changes to a team: who changed what, and when. It's written
-- only by the triggers below (nobody can add, change or delete entries, not
-- even the owner), and only the team's owner and admins can read it. Entries
-- older than a year are removed as new ones are written.

create table public.audit_log (
  id bigint generated always as identity primary key,
  team_id uuid not null references public.teams (id) on delete cascade,
  -- Who made the change (null when it isn't known, or their account is gone).
  actor_id uuid references public.profiles (id) on delete set null,
  -- What happened, like "member.joined" or "settings.changed".
  action text not null check (char_length(action) between 1 and 60),
  -- What it happened to, in words: a person, a skill's name, a chat's title.
  target text not null default '' check (char_length(target) <= 300),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  at timestamptz not null default now()
);

create index audit_log_by_team on public.audit_log (team_id, at desc);

alter table public.audit_log enable row level security;

create policy "owners and admins read the audit log" on public.audit_log
  for select to authenticated using (public.team_role(team_id) in ('owner', 'admin'));

revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

-- A person as the log shows them: their name, or their email.
create function public.audit_person(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(display_name, ''), email, 'someone') from public.profiles where id = p_user
$$;

create function public.audit_write(p_team uuid, p_action text, p_target text, p_details jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- A team being deleted takes its log with it: nothing to record.
  if not exists (select 1 from public.teams where id = p_team) then
    return;
  end if;
  insert into public.audit_log (team_id, actor_id, action, target, details)
  values (p_team, auth.uid(), p_action, left(coalesce(p_target, ''), 300), coalesce(p_details, '{}'::jsonb));
  delete from public.audit_log where team_id = p_team and at < now() - interval '1 year';
end;
$$;

create function public.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  kind text := tg_argv[0];
begin
  if tg_table_name = 'team_members' then
    if tg_op = 'INSERT' then
      perform public.audit_write(new.team_id, 'member.joined', public.audit_person(new.user_id), jsonb_build_object('role', new.role));
    elsif tg_op = 'DELETE' then
      perform public.audit_write(old.team_id, case when old.user_id = auth.uid() then 'member.left' else 'member.removed' end,
        public.audit_person(old.user_id), jsonb_build_object('role', old.role));
    elsif new.role is distinct from old.role then
      perform public.audit_write(new.team_id, 'member.role', public.audit_person(new.user_id), jsonb_build_object('from', old.role, 'to', new.role));
    end if;
  elsif tg_table_name = 'team_invites' then
    if tg_op = 'INSERT' then
      perform public.audit_write(new.team_id, 'invite.created', new.role, jsonb_build_object('role', new.role, 'max_uses', new.max_uses));
    elsif tg_op = 'UPDATE' and new.revoked and not old.revoked then
      perform public.audit_write(new.team_id, 'invite.revoked', new.role, '{}'::jsonb);
    elsif tg_op = 'UPDATE' and new.uses > old.uses then
      perform public.audit_write(new.team_id, 'invite.used', new.role, jsonb_build_object('uses', new.uses));
    end if;
  elsif tg_table_name = 'teams' then
    if tg_op = 'UPDATE' and new.name is distinct from old.name then
      perform public.audit_write(new.id, 'team.renamed', new.name, jsonb_build_object('from', old.name, 'to', new.name));
    end if;
  elsif tg_table_name = 'team_settings' then
    perform public.audit_write(new.team_id, 'settings.changed', '',
      jsonb_strip_nulls(jsonb_build_object(
        'instructions', case when tg_op = 'INSERT' or new.instructions is distinct from old.instructions
          then jsonb_build_object('from', case when tg_op = 'UPDATE' then old.instructions end, 'to', new.instructions) end,
        'guardrails', case when tg_op = 'INSERT' or new.guardrails is distinct from old.guardrails
          then jsonb_build_object('from', case when tg_op = 'UPDATE' then old.guardrails end, 'to', new.guardrails) end)));
  elsif tg_table_name = 'shared_chats' then
    -- Taken down by someone else (not unshared by its owner, nor removed because they left).
    if old.owner_id is distinct from auth.uid()
       and exists (select 1 from public.team_members where team_id = old.team_id and user_id = old.owner_id) then
      perform public.audit_write(old.team_id, 'shared_chat.taken_down', old.title, jsonb_build_object('owner', public.audit_person(old.owner_id)));
    end if;
  elsif tg_table_name = 'member_budgets' then
    if tg_op = 'DELETE' then
      perform public.audit_write(old.team_id, 'budget.removed', public.audit_person(old.user_id), jsonb_build_object('from', old.monthly_usd));
    else
      perform public.audit_write(new.team_id, 'budget.set', public.audit_person(new.user_id),
        jsonb_build_object('from', case when tg_op = 'UPDATE' then old.monthly_usd end, 'to', new.monthly_usd));
    end if;
  elsif tg_table_name = 'team_tasks' then
    if tg_op = 'INSERT' then
      perform public.audit_write(new.team_id, 'team_task.published', new.name, '{}'::jsonb);
    elsif tg_op = 'DELETE' then
      perform public.audit_write(old.team_id, 'team_task.removed', old.name, '{}'::jsonb);
    elsif new.version <> old.version then
      perform public.audit_write(new.team_id, 'team_task.changed', new.name, jsonb_build_object('version', new.version));
    end if;
  else
    -- Published things: skills, connectors, profiles, workflows, pages.
    if tg_op = 'INSERT' then
      perform public.audit_write(new.team_id, kind || '.published', new.name, '{}'::jsonb);
    elsif tg_op = 'DELETE' then
      perform public.audit_write(old.team_id, kind || '.unpublished', old.name, '{}'::jsonb);
    else
      perform public.audit_write(new.team_id, kind || '.updated', new.name, '{}'::jsonb);
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger audit_team_members after insert or update or delete on public.team_members for each row execute function public.audit_change('member');
create trigger audit_team_invites after insert or update on public.team_invites for each row execute function public.audit_change('invite');
create trigger audit_teams after update on public.teams for each row execute function public.audit_change('team');
create trigger audit_team_settings after insert or update on public.team_settings for each row execute function public.audit_change('settings');
create trigger audit_shared_chats after delete on public.shared_chats for each row execute function public.audit_change('shared_chat');
create trigger audit_member_budgets after insert or update or delete on public.member_budgets for each row execute function public.audit_change('budget');
create trigger audit_team_tasks after insert or update or delete on public.team_tasks for each row execute function public.audit_change('team_task');
create trigger audit_team_skills after insert or update or delete on public.team_skills for each row execute function public.audit_change('skill');
create trigger audit_team_connectors after insert or update or delete on public.team_connectors for each row execute function public.audit_change('connector');
create trigger audit_team_profiles after insert or update or delete on public.team_profiles for each row execute function public.audit_change('profile');
create trigger audit_team_workflows after insert or update or delete on public.team_workflows for each row execute function public.audit_change('workflow');
create trigger audit_team_pages after insert or update or delete on public.team_pages for each row execute function public.audit_change('page');

revoke execute on function public.audit_person(uuid), public.audit_write(uuid, text, text, jsonb), public.audit_change() from public, anon, authenticated;
revoke truncate, references, trigger on public.audit_log from anon, authenticated;
