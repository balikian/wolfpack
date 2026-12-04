-- Unread dots: when each person last looked at each place, and what's new
-- since then.
--
-- Places are the chat rooms' places: the Everyone room, a circle (its chat),
-- and an event (its details, answers and chat). Plus one 'baseline' row per
-- person: everything before it counts as seen.
--
-- Rules:
--   * Each person reads only their own rows, and writes them only through
--     mark_seen(), which stamps the database's time and refuses places the
--     person can't see.
--   * my_unread() runs as the caller, so every table it reads applies its
--     own row-level security: it can never report activity in a place the
--     caller can't see (a secret circle, or a circle they've left).
--   * What counts as new, after the person last looked (or, for a place
--     never opened, after their baseline):
--       event     created or edited by someone else, a chat message from
--                 someone else, or (on events you created) someone else
--                 answering or changing their answer
--       circle    a chat message from someone else, in a circle you're in
--       everyone  a chat message from someone else in the Everyone room
--     Deleted messages don't count. Events that started more than 14 days
--     ago never show as new, matching what the Events page lists.
--   * Someone with no baseline row has a baseline of when they joined.
--     Everyone here when this ships gets a baseline of now, so the dots start
--     empty instead of lighting up every old event.
--   * Rows for deleted events or circles stay behind; they're tiny and
--     match nothing.

create table public.last_seen (
  member_id uuid not null references public.members (id) on delete cascade,
  place text not null check (place in ('baseline', 'everyone', 'circle', 'event')),
  place_id uuid,
  seen_at timestamptz not null default now(),
  constraint last_seen_place_id check ((place in ('circle', 'event')) = (place_id is not null)),
  constraint last_seen_one_row unique nulls not distinct (member_id, place, place_id)
);

alter table public.last_seen enable row level security;

create policy "last_seen_select_own"
  on public.last_seen for select to authenticated
  using (member_id = (select auth.uid()) and public.is_active_member());

revoke all on public.last_seen from anon, authenticated;
grant select on public.last_seen to authenticated;

insert into public.last_seen (member_id, place, place_id, seen_at)
  select m.id, 'baseline', null, now() from public.members m;

-- Record that the caller has just looked at a place. 'baseline' marks
-- everything as seen.
create function public.mark_seen(what text, what_id uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if what = 'baseline' then
    if what_id is not null or not public.is_active_member() then
      raise exception 'Not allowed.' using errcode = 'insufficient_privilege';
    end if;
  elsif what not in ('everyone', 'circle', 'event')
     or (what = 'everyone') <> (what_id is null)
     or not public.can_see_chat(
          what,
          case when what = 'circle' then what_id end,
          case when what = 'event' then what_id end) then
    raise exception 'Not allowed.' using errcode = 'insufficient_privilege';
  end if;

  -- clock_timestamp(), not now(): the moment of the call, even inside a
  -- longer transaction (the tests run in one).
  insert into public.last_seen (member_id, place, place_id, seen_at)
    values ((select auth.uid()), what, what_id, clock_timestamp())
    on conflict on constraint last_seen_one_row do update set seen_at = excluded.seen_at;
end;
$$;

revoke execute on function public.mark_seen(text, uuid) from public, anon;
grant execute on function public.mark_seen(text, uuid) to authenticated;

-- Places with something new for the caller: ('event', id), ('circle', id)
-- or ('everyone', null).
create function public.my_unread()
returns table (place text, place_id uuid)
language sql stable security invoker set search_path = ''
as $$
  with me as (
    select m.id,
           greatest(
             m.created_at,
             (select s.seen_at from public.last_seen s
               where s.member_id = m.id and s.place = 'baseline')
           ) as since
    from public.members m
    where m.id = (select auth.uid()) and m.status = 'active'
  ),
  seen as (
    select s.place, s.place_id, greatest(s.seen_at, me.since) as since
    from public.last_seen s
    join me on s.member_id = me.id
    where s.place in ('everyone', 'circle', 'event')
  ),
  new_messages as (
    select c.room, c.circle_id, c.event_id, max(c.created_at) as latest
    from public.chat_messages c
    cross join me
    where c.deleted_at is null
      and c.author_id is distinct from me.id
      and c.created_at > me.since
    group by c.room, c.circle_id, c.event_id
  )
  select 'event'::text, e.id
  from public.events e
  cross join me
  left join seen on seen.place = 'event' and seen.place_id = e.id
  where e.starts_at > now() - interval '14 days'
    and (
      (e.created_by is distinct from me.id
        and e.updated_at > coalesce(seen.since, me.since))
      or exists (
        select 1 from new_messages n
        where n.room = 'event' and n.event_id = e.id
          and n.latest > coalesce(seen.since, me.since))
      or (e.created_by = me.id and exists (
        select 1 from public.event_rsvps r
        where r.event_id = e.id and r.member_id <> me.id
          and r.updated_at > coalesce(seen.since, me.since)))
    )

  union all

  select 'circle', cm.circle_id
  from public.circle_members cm
  join me on cm.member_id = me.id
  left join seen on seen.place = 'circle' and seen.place_id = cm.circle_id
  where exists (
    select 1 from new_messages n
    where n.room = 'circle' and n.circle_id = cm.circle_id
      and n.latest > coalesce(seen.since, me.since))

  union all

  select 'everyone', null::uuid
  from me
  left join seen on seen.place = 'everyone'
  where exists (
    select 1 from new_messages n
    where n.room = 'everyone' and n.latest > coalesce(seen.since, me.since));
$$;

revoke execute on function public.my_unread() from public, anon;
grant execute on function public.my_unread() to authenticated;
