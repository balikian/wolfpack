-- Answers on your events, and who has seen them.
--
-- Rules:
--   * A push to the person who made an event when someone answers it
--     (I'm in, Maybe, Can't make it) or changes their answer. On by default;
--     each person can turn it off on Profile (push_rsvps).
--   * The person who made an event can see who has opened it, and when they
--     last did. It comes from last_seen (the unread dots), so it only knows
--     the latest visit, and only since the dots started (Dec 4, 2026).
--     Nobody else can see it, admins included: last_seen stays readable
--     only by its owner, and event_viewers() hands out just this.

alter table public.notification_settings
  add column push_rsvps boolean not null default true;

grant insert (push_rsvps) on public.notification_settings to authenticated;
grant update (push_rsvps) on public.notification_settings to authenticated;

-- Who has opened this event (not counting its maker), newest first. Empty
-- unless the caller made the event.
create function public.event_viewers(event uuid)
returns table (member_id uuid, seen_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.member_id, s.seen_at
  from public.last_seen s
  join public.events e on e.id = s.place_id
  join public.members m on m.id = s.member_id and m.status = 'active'
  where s.place = 'event'
    and s.place_id = event
    and e.created_by = (select auth.uid())
    and s.member_id <> e.created_by
    and public.is_active_member()
  order by s.seen_at desc;
$$;

revoke execute on function public.event_viewers(uuid) from public, anon;
grant execute on function public.event_viewers(uuid) to authenticated;
