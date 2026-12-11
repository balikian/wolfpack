-- Taking points off your own total.
--
-- Points are worked out, never stored (points_ledger), so removing them
-- means saying "don't count this event (or trip report) for me". Each
-- person can do that only for themselves, and put it back. A no-show
-- penalty always counts, so removing can only ever lower a score. An event's removal covers everything from it,
-- its trip report included; a trip report that isn't about an event is
-- removed on its own.
--
-- The rows are each person's own to read and change. The ledger checks them
-- through point_removed(), which runs as the owner, so everyone's totals
-- leave out everyone's removals without the rows themselves being shown.

create table public.points_removed (
  member_id uuid not null references public.members (id) on delete cascade,
  event_id uuid references public.events (id) on delete cascade,
  report_id uuid references public.trip_reports (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint points_removed_one_place check ((event_id is null) <> (report_id is null)),
  constraint points_removed_once unique nulls not distinct (member_id, event_id, report_id)
);

create index points_removed_event_idx on public.points_removed (event_id);
create index points_removed_report_idx on public.points_removed (report_id);

alter table public.points_removed enable row level security;

create policy "points_removed_select_own"
  on public.points_removed for select to authenticated
  using (member_id = (select auth.uid()));

create policy "points_removed_insert_own"
  on public.points_removed for insert to authenticated
  with check (member_id = (select auth.uid()) and public.is_active_member());

create policy "points_removed_delete_own"
  on public.points_removed for delete to authenticated
  using (member_id = (select auth.uid()));

revoke all on public.points_removed from anon;
revoke insert, update, delete on public.points_removed from authenticated;
grant insert (member_id, event_id, report_id) on public.points_removed to authenticated;
grant delete on public.points_removed to authenticated;

-- Has this person taken this row's points off their total?
create function public.point_removed(member uuid, event uuid, report uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.points_removed r
    where r.member_id = member
      and ((event is not null and r.event_id = event)
        or (event is null and r.report_id = report))
  );
$$;

revoke execute on function public.point_removed(uuid, uuid, uuid) from public, anon;
grant execute on function public.point_removed(uuid, uuid, uuid) to authenticated;

-- As in the trip_reports migration, leaving out removed points (but never a no-show).
create or replace view public.points_ledger with (security_invoker = true) as
select l.* from (
  with ev as (
    select e.id, e.kind, e.created_by, e.starts_at,
           public.event_ends_at(e.starts_at, e.ends_at) as ends_at,
           public.event_nights(e.starts_at, e.ends_at) as nights
    from public.events e
    where e.starts_at <= now()
  ),
  was_there as (
    select c.event_id, c.member_id from public.event_check_ins c where c.attended
  ),
  counted as (
    select w.member_id, ev.id as event_id, 'attend_' || ev.kind as reason, 1 as times
    from ev join was_there w on w.event_id = ev.id
    union all
    select ev.created_by, ev.id, 'made_event', 1
    from ev where ev.created_by is not null
    union all
    select r.member_id, ev.id, r.role, count(*)::int
    from ev join public.event_roles r on r.event_id = ev.id
    where public.role_fits(ev.kind, r.role) and r.night <= ev.nights
    group by r.member_id, ev.id, r.role
    union all
    select c.driver_id, ev.id, 'driver_rider', count(*)::int
    from ev
    join public.event_cars c on c.event_id = ev.id
    join was_there w on w.event_id = ev.id and w.member_id = c.driver_id
    join public.event_car_riders cr on cr.car_id = c.id
    group by c.driver_id, ev.id
    union all
    select i.claimed_by, ev.id, 'brought_item', count(*)::int
    from ev
    join public.event_bring_items i on i.event_id = ev.id
    join was_there w on w.event_id = ev.id and w.member_id = i.claimed_by
    group by i.claimed_by, ev.id
    union all
    select r.member_id, ev.id, 'no_show', 1
    from ev join public.event_rsvps r on r.event_id = ev.id and r.status = 'going'
    where now() >= ev.ends_at + interval '48 hours'
      and not exists (select 1 from was_there w where w.event_id = ev.id and w.member_id = r.member_id)
  ),
  reports as (
    select r.id, r.author_id, r.event_id,
           coalesce(e.starts_at, r.trip_date::timestamp at time zone 'America/Los_Angeles') as earned_at
    from public.trip_reports r
    left join public.events e on e.id = r.event_id
    where r.author_id is not null
  )
  select c.member_id, c.event_id, ev.starts_at as earned_at, c.reason, c.times, c.times * v.points as points,
         null::uuid as report_id
  from counted c
  join ev on ev.id = c.event_id
  join public.point_values v on v.key = c.reason
  union all
  select r.author_id, r.event_id, r.earned_at, 'trip_report', 1, v.points, r.id
  from reports r
  join public.point_values v on v.key = 'trip_report'
  where r.earned_at <= now()
) l
where l.reason = 'no_show' or not public.point_removed(l.member_id, l.event_id, l.report_id);
