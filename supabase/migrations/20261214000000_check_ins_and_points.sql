-- Check-ins, chefs and hosts, and points.
--
-- Rules:
--   * RSVPs (going / maybe / can't) can be changed until the event starts.
--     After that they're kept as they were: "said they'd go".
--   * Check-in ("I was there" / "Couldn't make it") opens when the event
--     starts and closes 48 hours after it ends. An event with no end time
--     ends 4 hours after it starts (the same rule as src/lib/events.ts).
--     It's the honor system: each person checks themselves in. The event's
--     maker or an admin can also check someone in, and an admin can fix a
--     check-in after it closes.
--   * Chefs and sous chefs (camping trips, one chef and any number of sous
--     chefs per night) and hosts (parties and get-togethers): anyone who can
--     see the event says who they are, and anyone can take one off. A night
--     is a calendar night in Pacific time: Fri to Sun is 2 nights.
--   * Points are worked out from all that, never stored: see points_ledger.
--     The values are in point_values, which admins can change.
--   * Everything is seen by whoever can see the event, so points from a
--     circle's events are seen only by people in that circle.

-- ---------------------------------------------------------------------------
-- When an event ends, and how many nights it spans
-- ---------------------------------------------------------------------------

create function public.event_ends_at(starts_at timestamptz, ends_at timestamptz)
returns timestamptz
language sql immutable set search_path = ''
as $$
  select coalesce(ends_at, starts_at + interval '4 hours');
$$;

create function public.event_nights(starts_at timestamptz, ends_at timestamptz)
returns int
language sql stable set search_path = ''
as $$
  select greatest(1,
    (coalesce(ends_at, starts_at) at time zone 'America/Los_Angeles')::date
    - (starts_at at time zone 'America/Los_Angeles')::date);
$$;

-- Has the event started (so RSVPs are settled)?
create function public.event_started(event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.events e where e.id = event and e.starts_at <= now());
$$;

-- Is check-in open: from the start until 48 hours after the end?
create function public.check_in_open(event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where e.id = event
      and now() >= e.starts_at
      and now() < public.event_ends_at(e.starts_at, e.ends_at) + interval '48 hours'
  );
$$;

-- Could this (active) member see this event? For checking someone else in,
-- or naming them chef.
create function public.member_can_see_event(member uuid, event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.events e
    join public.members m on m.id = member and m.status = 'active'
    where e.id = event
      and (e.circle_id is null
           or exists (select 1 from public.circle_members cm
                      where cm.circle_id = e.circle_id and cm.member_id = member))
  );
$$;

-- Which kinds of event have which roles.
create function public.role_fits(kind text, role text)
returns boolean
language sql immutable set search_path = ''
as $$
  select case role
    when 'host' then kind in ('party', 'hangout')
    when 'chef' then kind = 'camping'
    when 'sous_chef' then kind = 'camping'
    else false
  end;
$$;

revoke execute on function
  public.event_ends_at(timestamptz, timestamptz), public.event_nights(timestamptz, timestamptz),
  public.event_started(uuid), public.check_in_open(uuid),
  public.member_can_see_event(uuid, uuid), public.role_fits(text, text)
from public, anon;
grant execute on function
  public.event_ends_at(timestamptz, timestamptz), public.event_nights(timestamptz, timestamptz),
  public.event_started(uuid), public.check_in_open(uuid),
  public.member_can_see_event(uuid, uuid), public.role_fits(text, text)
to authenticated;

-- ---------------------------------------------------------------------------
-- RSVPs settle when the event starts
-- ---------------------------------------------------------------------------

drop policy "event_rsvps_insert_own" on public.event_rsvps;
drop policy "event_rsvps_update_own" on public.event_rsvps;
drop policy "event_rsvps_delete_own" on public.event_rsvps;

create policy "event_rsvps_insert_own"
  on public.event_rsvps for insert to authenticated
  with check (
    member_id = (select auth.uid())
    and public.can_see_event(event_id)
    and not public.event_started(event_id)
  );

create policy "event_rsvps_update_own"
  on public.event_rsvps for update to authenticated
  using (member_id = (select auth.uid()) and public.can_see_event(event_id) and not public.event_started(event_id))
  with check (member_id = (select auth.uid()) and public.can_see_event(event_id));

create policy "event_rsvps_delete_own"
  on public.event_rsvps for delete to authenticated
  using (member_id = (select auth.uid()) and not public.event_started(event_id));

-- ---------------------------------------------------------------------------
-- Check-ins
-- ---------------------------------------------------------------------------

create table public.event_check_ins (
  event_id uuid not null references public.events (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  attended boolean not null,
  -- Who said so: the person themselves, the event's maker or an admin.
  marked_by uuid references public.members (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (event_id, member_id)
);

create index event_check_ins_member_id_idx on public.event_check_ins (member_id);

-- Records who checked someone in, and when.
create function public.event_check_ins_stamp()
returns trigger
language plpgsql
as $$
begin
  new.marked_by := coalesce((select auth.uid()), new.marked_by);
  new.updated_at := now();
  return new;
end;
$$;

create trigger event_check_ins_stamp
  before insert or update on public.event_check_ins
  for each row execute function public.event_check_ins_stamp();

-- ---------------------------------------------------------------------------
-- Chefs, sous chefs and hosts
-- ---------------------------------------------------------------------------

create table public.event_roles (
  event_id uuid not null references public.events (id) on delete cascade,
  role text not null check (role in ('host', 'chef', 'sous_chef')),
  -- Which night of a camping trip (1 = the first). Always 1 for hosts.
  night smallint not null default 1 check (night between 1 and 30),
  member_id uuid not null references public.members (id) on delete cascade,
  added_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (event_id, role, night, member_id),
  constraint event_roles_host_night check (role <> 'host' or night = 1)
);

-- One chef a night.
create unique index event_roles_one_chef_a_night on public.event_roles (event_id, night) where role = 'chef';
create index event_roles_member_id_idx on public.event_roles (member_id);

-- The role must suit the kind of event, the night must be one of its
-- nights, and nobody is chef and sous chef on the same night.
create function public.event_roles_check()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare e public.events;
begin
  select * into e from public.events where id = new.event_id;
  if not found then
    raise exception 'That event doesn''t exist.' using errcode = 'P0001';
  end if;
  if not public.role_fits(e.kind, new.role) then
    raise exception '%', case new.role
      when 'host' then 'Only parties and get-togethers have hosts.'
      else 'Only camping trips have chefs.'
    end using errcode = 'P0001';
  end if;
  if new.night > public.event_nights(e.starts_at, e.ends_at) then
    raise exception 'This trip doesn''t have a night %.', new.night using errcode = 'P0001';
  end if;
  if new.role in ('chef', 'sous_chef') and exists (
    select 1 from public.event_roles r
    where r.event_id = new.event_id and r.night = new.night and r.member_id = new.member_id
      and r.role in ('chef', 'sous_chef') and r.role <> new.role
  ) then
    raise exception 'They''re already in the kitchen that night.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger event_roles_check
  before insert on public.event_roles
  for each row execute function public.event_roles_check();

revoke execute on function public.event_check_ins_stamp(), public.event_roles_check()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Point values
-- ---------------------------------------------------------------------------

create table public.point_values (
  key text primary key,
  points int not null check (points between -1000 and 1000),
  label text not null,
  sort smallint not null
);

insert into public.point_values (key, points, label, sort) values
  ('attend_hike', 10, 'Went on a hike', 1),
  ('attend_fishing', 10, 'Went on a fishing trip', 2),
  ('attend_mushrooms', 10, 'Went on a mushroom hunt', 3),
  ('attend_camping', 20, 'Went camping', 4),
  ('attend_party', 5, 'Went to a party', 5),
  ('attend_hangout', 5, 'Went to a get-together', 6),
  ('attend_other', 5, 'Went to something else', 7),
  ('made_event', 5, 'Made the event', 8),
  ('host', 20, 'Hosted', 9),
  ('chef', 10, 'Chef, per night', 10),
  ('sous_chef', 5, 'Sous chef, per night', 11),
  ('driver_rider', 2, 'Drove, per rider', 12),
  ('brought_item', 1, 'Brought something on the bring list, per item', 13),
  ('no_show', -5, 'Said they''d go, didn''t check in', 14);

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.event_check_ins enable row level security;
alter table public.event_roles enable row level security;
alter table public.point_values enable row level security;

create policy "event_check_ins_select_audience"
  on public.event_check_ins for select to authenticated
  using (public.can_see_event(event_id));

-- Yourself, or anyone if you made the event or are an admin; while
-- check-in is open (admins: any time after the event starts).
create policy "event_check_ins_insert"
  on public.event_check_ins for insert to authenticated
  with check (
    public.can_see_event(event_id)
    and public.member_can_see_event(member_id, event_id)
    and (member_id = (select auth.uid()) or public.is_event_maker(event_id) or public.is_admin())
    and (public.check_in_open(event_id) or (public.is_admin() and public.event_started(event_id)))
  );

create policy "event_check_ins_update"
  on public.event_check_ins for update to authenticated
  using (
    public.can_see_event(event_id)
    and (member_id = (select auth.uid()) or public.is_event_maker(event_id) or public.is_admin())
    and (public.check_in_open(event_id) or public.is_admin())
  )
  with check (public.can_see_event(event_id));

create policy "event_check_ins_delete"
  on public.event_check_ins for delete to authenticated
  using (
    public.can_see_event(event_id)
    and (member_id = (select auth.uid()) or public.is_event_maker(event_id) or public.is_admin())
    and (public.check_in_open(event_id) or public.is_admin())
  );

create policy "event_roles_select_audience"
  on public.event_roles for select to authenticated
  using (public.can_see_event(event_id));

-- The honor system: anyone who can see the event names anyone else who can.
create policy "event_roles_insert"
  on public.event_roles for insert to authenticated
  with check (
    added_by = (select auth.uid())
    and public.can_see_event(event_id)
    and public.member_can_see_event(member_id, event_id)
  );

create policy "event_roles_delete"
  on public.event_roles for delete to authenticated
  using (public.can_see_event(event_id));

create policy "point_values_select_members"
  on public.point_values for select to authenticated
  using (public.is_active_member());

create policy "point_values_update_admin"
  on public.point_values for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on public.event_check_ins, public.event_roles, public.point_values from anon;
revoke insert, update, delete on public.event_check_ins, public.event_roles, public.point_values from authenticated;

grant insert (event_id, member_id, attended) on public.event_check_ins to authenticated;
grant update (attended) on public.event_check_ins to authenticated;
grant delete on public.event_check_ins to authenticated;
grant insert (event_id, role, night, member_id, added_by) on public.event_roles to authenticated;
grant delete on public.event_roles to authenticated;
grant update (points) on public.point_values to authenticated;

-- ---------------------------------------------------------------------------
-- Points
-- ---------------------------------------------------------------------------

-- One row per person, event and reason, with how many times (nights,
-- riders, items) and the points. Only events that have started count.
-- It reads the tables as the person asking (security_invoker), so it holds
-- only what they can see.
--
--   attend_<kind>  checked in as there
--   made_event     made the event
--   host / chef / sous_chef  per night for chefs; a role that no longer
--                  fits (the event's kind or dates changed) doesn't count
--   driver_rider   drove, and checked in: per rider in the car
--   brought_item   checked in: per bring-list item claimed
--   no_show        going when it started, and no "I was there" by the time
--                  check-in closed
create view public.points_ledger with (security_invoker = true) as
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
)
select c.member_id, c.event_id, ev.starts_at as earned_at, c.reason, c.times, c.times * v.points as points
from counted c
join ev on ev.id = c.event_id
join public.point_values v on v.key = c.reason;

revoke all on public.points_ledger from anon;
revoke insert, update, delete on public.points_ledger from authenticated;
grant select on public.points_ledger to authenticated;
