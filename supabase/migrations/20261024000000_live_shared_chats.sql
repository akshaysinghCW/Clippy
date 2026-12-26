-- Clippy, Stage 42: live shared chats.
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
--
-- The person who shared a chat (the host) can make it live and invite team
-- members into it. Their messages are queued here; the host's app picks them
-- up and runs them on the host's Mac, with the host's key, budget and
-- settings, and the shared chat shows the results as before. The host
-- chooses who may answer approval cards; the host's app only offers them the
-- approvals it allows (never shell commands, computer use, file changes,
-- connector changes or sending). Off for every team until an owner or admin
-- turns on "Live shared chats".

-- The team's switch, off by default.
alter table public.team_settings add column live_chats boolean not null default false;
grant update (live_chats) on public.team_settings to authenticated;

create table public.live_sessions (
  shared_chat_id uuid primary key references public.shared_chats (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  host_id uuid not null references public.profiles (id) on delete cascade,
  -- Guests' messages wait while paused.
  paused boolean not null default false,
  -- The host's app says it's there every minute or so; older than that, guests see "the host is away".
  host_seen_at timestamptz not null default now(),
  started_at timestamptz not null default now()
);

create table public.live_participants (
  shared_chat_id uuid not null references public.live_sessions (shared_chat_id) on delete cascade,
  team_id uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  can_approve boolean not null default false,
  added_at timestamptz not null default now(),
  primary key (shared_chat_id, user_id),
  -- Someone who leaves the team leaves the chat.
  foreign key (team_id, user_id) references public.team_members (team_id, user_id) on delete cascade
);

create table public.live_messages (
  id uuid primary key default gen_random_uuid(),
  shared_chat_id uuid not null references public.live_sessions (shared_chat_id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  text text not null check (char_length(btrim(text)) between 1 and 20000),
  status text not null default 'waiting' check (status in ('waiting', 'running', 'done', 'cancelled', 'refused')),
  -- The host's turn that ran it, and why it was refused.
  turn_id text check (turn_id is null or char_length(turn_id) <= 64),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);

create index live_messages_by_chat on public.live_messages (shared_chat_id, created_at);

create table public.live_approvals (
  approval_id uuid primary key,
  shared_chat_id uuid not null references public.live_sessions (shared_chat_id) on delete cascade,
  turn_id text not null check (char_length(turn_id) <= 64),
  label text not null check (char_length(label) <= 500),
  decision text check (decision in ('approve', 'reject')),
  reason text not null default '' check (char_length(reason) <= 2000),
  answered_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- True if the team has live shared chats switched on.
create function public.live_chats_on(p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select live_chats from public.team_settings where team_id = p_team), false)
$$;

-- True if the caller hosts the live chat.
create function public.hosts_live_chat(p_chat uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.live_sessions where shared_chat_id = p_chat and host_id = auth.uid())
$$;

-- True if the caller takes part in the live chat (as a guest), and may approve if p_approve.
create function public.in_live_chat(p_chat uuid, p_approve boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.live_participants
    where shared_chat_id = p_chat and user_id = auth.uid() and (not p_approve or can_approve)
  )
$$;

-- True if guests can send to the live chat now: it's live, not paused, and the team allows live chats.
create function public.live_chat_open(p_chat uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.live_sessions s
    where s.shared_chat_id = p_chat and not s.paused and public.live_chats_on(s.team_id)
  )
$$;

alter table public.live_sessions enable row level security;
alter table public.live_participants enable row level security;
alter table public.live_messages enable row level security;
alter table public.live_approvals enable row level security;

-- Sessions: the host makes their own shared chat live, when the team allows it; the host and guests see it.
create policy "host and guests see a live chat" on public.live_sessions
  for select to authenticated using (host_id = auth.uid() or public.in_live_chat(shared_chat_id));
create policy "the host makes their shared chat live" on public.live_sessions
  for insert to authenticated
  with check (host_id = auth.uid() and public.owns_shared_chat(shared_chat_id) and public.team_role(team_id) is not null
              and public.live_chats_on(team_id)
              and exists (select 1 from public.shared_chats c where c.id = shared_chat_id and c.team_id = live_sessions.team_id and c.team_task_id is null));
create policy "the host pauses or says they're there" on public.live_sessions
  for update to authenticated using (host_id = auth.uid()) with check (host_id = auth.uid());
create policy "the host ends a live chat" on public.live_sessions
  for delete to authenticated using (host_id = auth.uid() or public.team_role(team_id) in ('owner', 'admin'));

-- Guests: the host adds and removes them (team members only); a guest can leave.
create policy "host and guests see who's in" on public.live_participants
  for select to authenticated using (public.hosts_live_chat(shared_chat_id) or public.in_live_chat(shared_chat_id));
create policy "the host invites team members" on public.live_participants
  for insert to authenticated
  with check (public.hosts_live_chat(shared_chat_id)
              and exists (select 1 from public.live_sessions s where s.shared_chat_id = live_participants.shared_chat_id and s.team_id = live_participants.team_id)
              and user_id <> auth.uid());
create policy "the host changes who may approve" on public.live_participants
  for update to authenticated using (public.hosts_live_chat(shared_chat_id)) with check (public.hosts_live_chat(shared_chat_id));
create policy "the host removes someone, or they leave" on public.live_participants
  for delete to authenticated using (public.hosts_live_chat(shared_chat_id) or user_id = auth.uid());

-- Messages: guests send their own while the chat is open; the host and guests see them.
create policy "host and guests see messages" on public.live_messages
  for select to authenticated using (public.hosts_live_chat(shared_chat_id) or public.in_live_chat(shared_chat_id));
create policy "guests send messages" on public.live_messages
  for insert to authenticated
  with check (sender_id = auth.uid() and status = 'waiting' and turn_id is null and note = ''
              and public.in_live_chat(shared_chat_id) and public.live_chat_open(shared_chat_id));
create policy "the host runs messages, the sender cancels theirs" on public.live_messages
  for update to authenticated
  using (public.hosts_live_chat(shared_chat_id) or sender_id = auth.uid())
  with check (public.hosts_live_chat(shared_chat_id) or sender_id = auth.uid());

-- Approvals: the host offers the ones guests may answer; guests who may approve answer once.
create policy "host and guests see approvals" on public.live_approvals
  for select to authenticated using (public.hosts_live_chat(shared_chat_id) or public.in_live_chat(shared_chat_id));
create policy "the host offers approvals" on public.live_approvals
  for insert to authenticated with check (public.hosts_live_chat(shared_chat_id) and decision is null and answered_by is null);
create policy "approvers answer, the host withdraws" on public.live_approvals
  for update to authenticated
  using (public.in_live_chat(shared_chat_id, true) or public.hosts_live_chat(shared_chat_id))
  with check (public.in_live_chat(shared_chat_id, true) or public.hosts_live_chat(shared_chat_id));
create policy "the host clears approvals" on public.live_approvals
  for delete to authenticated using (public.hosts_live_chat(shared_chat_id));

-- What each side may change, beyond what row-level security can say.
create function public.live_message_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.shared_chat_id <> old.shared_chat_id or new.sender_id <> old.sender_id or new.text <> old.text or new.created_at <> old.created_at then
    raise exception 'A live message can''t be rewritten.';
  end if;
  if not public.hosts_live_chat(old.shared_chat_id) then
    -- The sender may only cancel a message that's still waiting.
    if not (old.status = 'waiting' and new.status = 'cancelled' and new.turn_id is not distinct from old.turn_id and new.note = old.note) then
      raise exception 'You can only cancel a message that hasn''t started.';
    end if;
  end if;
  return new;
end;
$$;

create trigger live_message_guard before update on public.live_messages
for each row execute function public.live_message_guard();

create function public.live_approval_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.shared_chat_id <> old.shared_chat_id or new.turn_id <> old.turn_id or new.label <> old.label or new.approval_id <> old.approval_id then
    raise exception 'An approval can''t be rewritten.';
  end if;
  if old.decision is not null then
    raise exception 'That approval has already been answered.';
  end if;
  if new.decision is not null and new.answered_by is distinct from auth.uid() then
    raise exception 'Answer as yourself.';
  end if;
  return new;
end;
$$;

create trigger live_approval_guard before update on public.live_approvals
for each row execute function public.live_approval_guard();

revoke all on public.live_sessions, public.live_participants, public.live_messages, public.live_approvals from anon;
grant select, insert, update, delete on public.live_sessions, public.live_participants, public.live_messages, public.live_approvals to authenticated;
revoke update on public.live_sessions, public.live_participants, public.live_messages, public.live_approvals from authenticated;
grant update (paused, host_seen_at) on public.live_sessions to authenticated;
grant update (can_approve) on public.live_participants to authenticated;
grant update (status, turn_id, note) on public.live_messages to authenticated;
grant update (decision, reason, answered_by) on public.live_approvals to authenticated;
revoke truncate, references, trigger on public.live_sessions, public.live_participants, public.live_messages, public.live_approvals from anon, authenticated;

revoke execute on function public.live_chats_on(uuid), public.hosts_live_chat(uuid), public.in_live_chat(uuid, boolean), public.live_chat_open(uuid) from public, anon;
grant execute on function public.live_chats_on(uuid), public.hosts_live_chat(uuid), public.in_live_chat(uuid, boolean), public.live_chat_open(uuid) to authenticated;
revoke execute on function public.live_message_guard(), public.live_approval_guard() from public, anon, authenticated;

-- Invites and removals go in the team's audit log (Stage 40).
create function public.live_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  title text;
begin
  select c.title into title from public.shared_chats c where c.id = coalesce(new.shared_chat_id, old.shared_chat_id);
  if tg_op = 'INSERT' then
    perform public.audit_write(new.team_id, 'live.invited', public.audit_person(new.user_id), jsonb_build_object('chat', title, 'can_approve', new.can_approve));
  elsif tg_op = 'DELETE' then
    perform public.audit_write(old.team_id, case when old.user_id = auth.uid() then 'live.left' else 'live.removed' end, public.audit_person(old.user_id), jsonb_build_object('chat', title));
  end if;
  return coalesce(new, old);
end;
$$;

create trigger live_participants_audit after insert or delete on public.live_participants
for each row execute function public.live_audit();
revoke execute on function public.live_audit() from public, anon, authenticated;

-- Live updates for the host's app and guests, filtered by row-level security.
alter publication supabase_realtime add table public.live_sessions, public.live_participants, public.live_messages, public.live_approvals;
