-- "Seen by" in chat: who has opened a chat room, and when they last did.
--
-- last_seen (unread migration) already records when each person last opened
-- each place: the Pack chat page ('everyone'), a circle's page ('circle'),
-- an event's page ('event'). Each person can read only their own rows;
-- chat_readers() lets someone in a room see the others' times for that room,
-- so the room can show "Seen by Jason, Craig +3" under the newest message.
--
-- Rules:
--   * Only someone who can see the room may ask (can_see_chat).
--   * It lists active members who can still see the room: for a circle (or
--     a circle's event), people in the circle now; someone who left drops
--     off. Never the caller.
--   * Newest first.

create function public.chat_readers(what text, what_id uuid default null)
returns table (member_id uuid, seen_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.member_id, s.seen_at
  from public.last_seen s
  join public.members m on m.id = s.member_id and m.status = 'active'
  where what in ('everyone', 'circle', 'event')
    and (what = 'everyone') = (what_id is null)
    and public.can_see_chat(
          what,
          case when what = 'circle' then what_id end,
          case when what = 'event' then what_id end)
    and s.place = what
    and s.place_id is not distinct from what_id
    and s.member_id <> (select auth.uid())
    and (
      what = 'everyone'
      or (what = 'circle' and exists (
        select 1 from public.circle_members cm
        where cm.circle_id = what_id and cm.member_id = s.member_id))
      or (what = 'event' and exists (
        select 1 from public.events e
        where e.id = what_id
          and (e.circle_id is null or exists (
            select 1 from public.circle_members cm
            where cm.circle_id = e.circle_id and cm.member_id = s.member_id))))
    )
  order by s.seen_at desc;
$$;

revoke execute on function public.chat_readers(text, uuid) from public, anon;
grant execute on function public.chat_readers(text, uuid) to authenticated;
