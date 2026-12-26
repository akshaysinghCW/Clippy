-- Clippy, Stage 43: side threads, mentions and private notes on shared chats.
--
-- Run after the earlier migrations (SQL Editor, or `supabase db push`).
--
-- - A side thread is a conversation between people about one message of a
--   shared chat. The agent never sees it. Anyone who can read the shared
--   chat can read and join its threads, and resolve or reopen them.
-- - @mentions notify the people mentioned (team members who can read the
--   chat); replies notify the others already in the thread.
-- - A private note on a message is readable only by its author.
-- Threads and comments are added through the two functions below, which
-- check the mentions; notifications are written by them only.

create table public.side_threads (
  id uuid primary key default gen_random_uuid(),
  shared_chat_id uuid not null references public.shared_chats (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  -- The message (turn) it's about.
  turn_id text not null check (char_length(turn_id) <= 64),
  created_by uuid references public.profiles (id) on delete set null,
  resolved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index side_threads_by_chat on public.side_threads (shared_chat_id);

create table public.thread_comments (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.side_threads (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 8000),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);

create index thread_comments_by_thread on public.thread_comments (thread_id, created_at);

create table public.private_notes (
  id uuid primary key default gen_random_uuid(),
  shared_chat_id uuid not null references public.shared_chats (id) on delete cascade,
  turn_id text not null check (char_length(turn_id) <= 64),
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 8000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shared_chat_id, turn_id, author_id)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  kind text not null check (kind in ('mention', 'reply')),
  thread_id uuid not null references public.side_threads (id) on delete cascade,
  comment_id uuid not null references public.thread_comments (id) on delete cascade,
  shared_chat_id uuid not null references public.shared_chats (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_by_user on public.notifications (user_id, created_at desc);

-- True if p_user (not the caller) can read the shared chat: in its team, and in a team task's audience if it's one's result.
create function public.user_can_read_shared_chat(p_chat uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.shared_chats c
    join public.team_members m on m.team_id = c.team_id and m.user_id = p_user
    where c.id = p_chat
      and (c.team_task_id is null or exists (
        select 1 from public.team_tasks t
        where t.id = c.team_task_id
          and (t.owner_id = p_user or m.role in ('owner', 'admin') or t.audience_all
               or exists (select 1 from public.team_task_audience a where a.task_id = t.id and a.user_id = p_user))))
  )
$$;

-- True if the caller can read the thread's shared chat.
create function public.can_read_thread(p_thread uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.side_threads s where s.id = p_thread and public.can_read_shared_chat(s.shared_chat_id))
$$;

-- Add a comment, notify the people mentioned and the others in the thread. Returns the comment's id.
create function public.add_thread_comment(p_thread uuid, p_body text, p_mentions uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t public.side_threads%rowtype;
  c uuid;
  who uuid;
begin
  select * into t from public.side_threads where id = p_thread;
  if t.id is null or not public.can_read_shared_chat(t.shared_chat_id) then
    raise exception 'That thread isn''t there, or you can''t see it.';
  end if;
  if coalesce(array_length(p_mentions, 1), 0) > 20 then
    raise exception 'Mention at most 20 people at once.';
  end if;
  insert into public.thread_comments (thread_id, author_id, body) values (p_thread, auth.uid(), p_body) returning id into c;
  update public.side_threads set updated_at = now() where id = p_thread;
  -- Mentions: only people who can read the chat (others are left out, not told).
  for who in select distinct unnest(coalesce(p_mentions, '{}')) loop
    if who <> auth.uid() and public.user_can_read_shared_chat(t.shared_chat_id, who) then
      insert into public.notifications (user_id, team_id, kind, thread_id, comment_id, shared_chat_id, actor_id)
      values (who, t.team_id, 'mention', p_thread, c, t.shared_chat_id, auth.uid());
    end if;
  end loop;
  -- Replies: everyone else already in the thread (and who started it), unless just mentioned.
  for who in
    select distinct u from (
      select author_id as u from public.thread_comments where thread_id = p_thread and id <> c
      union select t.created_by
    ) x
    where u is not null and u <> auth.uid() and not (u = any (coalesce(p_mentions, '{}')))
  loop
    if public.user_can_read_shared_chat(t.shared_chat_id, who) then
      insert into public.notifications (user_id, team_id, kind, thread_id, comment_id, shared_chat_id, actor_id)
      values (who, t.team_id, 'reply', p_thread, c, t.shared_chat_id, auth.uid());
    end if;
  end loop;
  return c;
end;
$$;

-- Start a thread on a message of a shared chat, with its first comment. Returns the thread's id.
create function public.start_side_thread(p_chat uuid, p_turn text, p_body text, p_mentions uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  team uuid;
  t uuid;
begin
  if not public.can_read_shared_chat(p_chat) then
    raise exception 'That shared chat isn''t there, or you can''t see it.';
  end if;
  select team_id into team from public.shared_chats where id = p_chat;
  insert into public.side_threads (shared_chat_id, team_id, turn_id, created_by) values (p_chat, team, left(p_turn, 64), auth.uid()) returning id into t;
  perform public.add_thread_comment(t, p_body, p_mentions);
  return t;
end;
$$;

alter table public.side_threads enable row level security;
alter table public.thread_comments enable row level security;
alter table public.private_notes enable row level security;
alter table public.notifications enable row level security;

create policy "readers of the chat see its threads" on public.side_threads
  for select to authenticated using (public.can_read_shared_chat(shared_chat_id));
create policy "readers of the chat resolve or reopen threads" on public.side_threads
  for update to authenticated using (public.can_read_shared_chat(shared_chat_id)) with check (public.can_read_shared_chat(shared_chat_id));
create policy "who started it, the chat's owner, or admins remove a thread" on public.side_threads
  for delete to authenticated
  using (created_by = auth.uid() or public.owns_shared_chat(shared_chat_id) or public.team_role(team_id) in ('owner', 'admin'));

create policy "readers of the chat see comments" on public.thread_comments
  for select to authenticated using (public.can_read_thread(thread_id));
create policy "authors edit their comments" on public.thread_comments
  for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid() and public.can_read_thread(thread_id));
create policy "authors remove their comments" on public.thread_comments
  for delete to authenticated using (author_id = auth.uid());

create policy "notes are only their author's" on public.private_notes
  for all to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid() and public.can_read_shared_chat(shared_chat_id));

create policy "your notifications" on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy "mark your notifications read" on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "clear your notifications" on public.notifications
  for delete to authenticated using (user_id = auth.uid());

-- Rows are only added through the functions above (notes excepted); people change only these columns.
revoke all on public.side_threads, public.thread_comments, public.private_notes, public.notifications from anon, authenticated;
grant select, delete on public.side_threads, public.thread_comments, public.private_notes, public.notifications to authenticated;
grant insert on public.private_notes to authenticated;
grant update (resolved, updated_at) on public.side_threads to authenticated;
grant update (body, edited_at) on public.thread_comments to authenticated;
grant update (body, updated_at) on public.private_notes to authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke truncate, references, trigger on public.side_threads, public.thread_comments, public.private_notes, public.notifications from anon, authenticated;

revoke execute on function public.user_can_read_shared_chat(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.can_read_thread(uuid), public.add_thread_comment(uuid, text, uuid[]), public.start_side_thread(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.can_read_thread(uuid), public.add_thread_comment(uuid, text, uuid[]), public.start_side_thread(uuid, text, text, uuid[]) to authenticated;

alter publication supabase_realtime add table public.side_threads, public.thread_comments, public.notifications;
