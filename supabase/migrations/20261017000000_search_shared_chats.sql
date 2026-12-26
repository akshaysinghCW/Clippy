-- Stage 20: search the team's shared chats by what they say, for the command palette.

-- What search sees of a shared turn: the message and the agent's text replies.
create function public.shared_turn_text(p_data jsonb) returns text
language sql immutable set search_path = '' as $$
  select coalesce(p_data->>'prompt', '') || ' ' || coalesce((
    select string_agg(item->>'text', ' ')
    from jsonb_array_elements(case when jsonb_typeof(p_data->'items') = 'array' then p_data->'items' else '[]'::jsonb end) as item
    where item->>'type' = 'text'
  ), '')
$$;

-- Shared chats in a team whose title or text has every word of p_query (each
-- word also matches longer words it starts), best first. It runs as the
-- caller (security invoker), so row-level security limits it to the shared
-- chats they can read. Matches in the snippet are between chr(2) and chr(3).
create function public.search_shared_chats(p_team uuid, p_query text)
returns table (shared_chat_id uuid, title text, snippet text)
language sql stable security invoker set search_path = '' as $$
  with words as (
    -- Only letters and digits, so nothing in the query is tsquery syntax.
    select w from regexp_split_to_table(lower(left(coalesce(p_query, ''), 200)), '[^[:alnum:]]+') as w where w <> '' limit 8
  ),
  q as (
    select to_tsquery('simple', string_agg(w || ':*', ' & ')) as query, count(*) as n from words
  ),
  hits as (
    select distinct on (c.id)
      c.id, c.title, c.updated_at,
      ts_rank(to_tsvector('simple', c.title || ' ' || public.shared_turn_text(t.data)), q.query) as rank,
      ts_headline('simple', public.shared_turn_text(t.data), q.query,
        'MaxWords=24, MinWords=8, MaxFragments=1, StartSel=' || chr(2) || ', StopSel=' || chr(3)) as snippet
    from q
    join public.shared_chats c on c.team_id = p_team
    join public.shared_turns t on t.shared_chat_id = c.id
    where q.n > 0 and to_tsvector('simple', c.title || ' ' || public.shared_turn_text(t.data)) @@ q.query
    order by c.id, rank desc
  )
  select id, title, snippet from hits order by rank desc, updated_at desc limit 20
$$;

revoke execute on function public.shared_turn_text(jsonb), public.search_shared_chats(uuid, text) from public, anon;
grant execute on function public.shared_turn_text(jsonb), public.search_shared_chats(uuid, text) to authenticated;
