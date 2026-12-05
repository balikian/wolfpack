-- Carpools and bring lists, on events.
--
-- Rules:
--   * Everything here is seen by whoever can see the event
--     (public.can_see_event), and goes when the event is deleted.
--   * Carpools: anyone who can see an event can offer their car (one per
--     person per event): how many seats, and optionally where and when
--     they're leaving. Anyone else takes a seat until it's full. A person
--     is in at most one car per event, as driver or rider.
--   * Only the driver changes their car. The driver or an admin can remove
--     a rider or call the car off (remove_rider, cancel_car); anyone who
--     loses their seat that way goes on the need-a-ride list. A rider can
--     give up their own seat.
--   * Need a ride: anyone without a seat can put themselves on the event's
--     list, and comes off it on taking a seat or offering a car.
--   * Bring lists: anyone who can see the event adds items, and can claim
--     an unclaimed one ("I'll bring it") or let go of their own claim.
--     The person who added an item, the event's maker or an admin can
--     delete it.
--   * Which kinds of event show these is up to the app (src/lib/events.ts);
--     the rules here are the same for every event.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.event_cars (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  driver_id uuid not null references public.members (id) on delete cascade,
  -- Seats for riders, not counting the driver.
  seats int not null check (seats between 1 and 12),
  leaving_from text check (leaving_from is null or length(trim(leaving_from)) between 1 and 120),
  leaving_at timestamptz,
  note text check (note is null or length(trim(note)) between 1 and 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, driver_id),
  -- For the riders' composite key below.
  unique (id, event_id)
);

create trigger event_cars_set_updated_at
  before update on public.event_cars
  for each row execute function public.set_updated_at();

create table public.event_car_riders (
  car_id uuid not null,
  -- Filled in from the car; kept here so a person can hold one seat per event.
  event_id uuid not null,
  rider_id uuid not null references public.members (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (car_id, rider_id),
  unique (event_id, rider_id),
  foreign key (car_id, event_id) references public.event_cars (id, event_id) on delete cascade
);

create table public.event_ride_requests (
  event_id uuid not null references public.events (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, member_id)
);

create table public.event_bring_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  added_by uuid references public.members (id) on delete set null,
  name text not null check (length(trim(name)) between 1 and 80),
  claimed_by uuid references public.members (id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);

create index event_bring_items_event_id_idx on public.event_bring_items (event_id, created_at);

-- ---------------------------------------------------------------------------
-- Helpers (run as the owner so they don't depend on other tables' policies)
-- ---------------------------------------------------------------------------

-- Is this person driving, or riding in, a car to this event?
create function public.has_ride(event uuid, member uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.event_cars c where c.event_id = event and c.driver_id = member)
      or exists (select 1 from public.event_car_riders r where r.event_id = event and r.rider_id = member);
$$;

-- Did the caller make this event?
create function public.is_event_maker(event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.events e where e.id = event and e.created_by = (select auth.uid()));
$$;

revoke execute on function public.has_ride(uuid, uuid), public.is_event_maker(uuid) from public, anon;
grant execute on function public.has_ride(uuid, uuid), public.is_event_maker(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Keeping cars consistent
-- ---------------------------------------------------------------------------

-- Offering a car: not while holding a seat in someone else's.
create function public.event_cars_check()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare taken int;
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from public.event_car_riders r where r.event_id = new.event_id and r.rider_id = new.driver_id) then
      raise exception 'You have a seat in someone else''s car. Give it up first.' using errcode = 'P0001';
    end if;
  else
    select count(*) into taken from public.event_car_riders r where r.car_id = new.id;
    if new.seats < taken then
      raise exception 'There are already % people in your car.', taken using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger event_cars_check
  before insert or update of seats on public.event_cars
  for each row execute function public.event_cars_check();

-- Taking a seat: the car's event is filled in, the car mustn't be full, and
-- you mustn't be driving to the event yourself. (The row lock makes two people taking the last seat at once
-- wait their turn.)
create function public.event_car_riders_check()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare car public.event_cars;
begin
  select * into car from public.event_cars c where c.id = new.car_id for update;
  if not found then
    raise exception 'That car isn''t going any more.' using errcode = 'P0001';
  end if;
  new.event_id := car.event_id;
  -- Covers your own car too.
  if exists (select 1 from public.event_cars c where c.event_id = car.event_id and c.driver_id = new.rider_id) then
    raise exception 'You''re driving your own car to this.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.event_car_riders r where r.car_id = new.car_id) >= car.seats then
    raise exception 'That car is full.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger event_car_riders_check
  before insert on public.event_car_riders
  for each row execute function public.event_car_riders_check();

-- With a ride sorted, you're off the need-a-ride list.
create function public.event_rides_clear_request()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- (Separate statements: each table has only its own column.)
  if tg_table_name = 'event_cars' then
    delete from public.event_ride_requests q where q.event_id = new.event_id and q.member_id = new.driver_id;
  else
    delete from public.event_ride_requests q where q.event_id = new.event_id and q.member_id = new.rider_id;
  end if;
  return new;
end;
$$;

create trigger event_cars_clear_request
  after insert on public.event_cars
  for each row execute function public.event_rides_clear_request();

create trigger event_car_riders_clear_request
  after insert on public.event_car_riders
  for each row execute function public.event_rides_clear_request();

-- A claim records when it was made.
create function public.event_bring_items_claimed_at()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' or new.claimed_by is distinct from old.claimed_by then
    new.claimed_at := case when new.claimed_by is null then null else now() end;
  end if;
  return new;
end;
$$;

create trigger event_bring_items_claimed_at
  before insert or update of claimed_by on public.event_bring_items
  for each row execute function public.event_bring_items_claimed_at();

revoke execute on function
  public.event_cars_check(), public.event_car_riders_check(),
  public.event_rides_clear_request(), public.event_bring_items_claimed_at()
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.event_cars enable row level security;
alter table public.event_car_riders enable row level security;
alter table public.event_ride_requests enable row level security;
alter table public.event_bring_items enable row level security;

create policy "event_cars_select_audience"
  on public.event_cars for select to authenticated
  using (public.can_see_event(event_id));

create policy "event_cars_insert_own"
  on public.event_cars for insert to authenticated
  with check (driver_id = (select auth.uid()) and public.can_see_event(event_id));

create policy "event_cars_update_driver"
  on public.event_cars for update to authenticated
  using (driver_id = (select auth.uid()) and public.can_see_event(event_id))
  with check (driver_id = (select auth.uid()));

-- No delete policy: calling a car off goes through cancel_car, which puts
-- its riders back on the need-a-ride list.

create policy "event_car_riders_select_audience"
  on public.event_car_riders for select to authenticated
  using (public.can_see_event(event_id));

create policy "event_car_riders_insert_own"
  on public.event_car_riders for insert to authenticated
  with check (rider_id = (select auth.uid()) and public.can_see_event(event_id));

-- Giving up your own seat. (The driver removing someone: remove_rider.)
create policy "event_car_riders_delete_own"
  on public.event_car_riders for delete to authenticated
  using (rider_id = (select auth.uid()));

create policy "event_ride_requests_select_audience"
  on public.event_ride_requests for select to authenticated
  using (public.can_see_event(event_id));

create policy "event_ride_requests_insert_own"
  on public.event_ride_requests for insert to authenticated
  with check (
    member_id = (select auth.uid())
    and public.can_see_event(event_id)
    and not public.has_ride(event_id, member_id)
  );

create policy "event_ride_requests_delete_own"
  on public.event_ride_requests for delete to authenticated
  using (member_id = (select auth.uid()));

create policy "event_bring_items_select_audience"
  on public.event_bring_items for select to authenticated
  using (public.can_see_event(event_id));

-- Adding an item, and (optionally) claiming it at once: "I'm bringing chairs".
create policy "event_bring_items_insert_own"
  on public.event_bring_items for insert to authenticated
  with check (
    added_by = (select auth.uid())
    and public.can_see_event(event_id)
    and (claimed_by is null or claimed_by = (select auth.uid()))
  );

-- Claiming an unclaimed item, or letting go of your own claim.
create policy "event_bring_items_update_claim"
  on public.event_bring_items for update to authenticated
  using (public.can_see_event(event_id) and (claimed_by is null or claimed_by = (select auth.uid())))
  with check (claimed_by is null or claimed_by = (select auth.uid()));

create policy "event_bring_items_delete_adder_maker_or_admin"
  on public.event_bring_items for delete to authenticated
  using (
    public.can_see_event(event_id)
    and (added_by = (select auth.uid()) or public.is_event_maker(event_id) or public.is_admin())
  );

revoke all on public.event_cars, public.event_car_riders, public.event_ride_requests, public.event_bring_items
  from anon;
revoke insert, update, delete on public.event_cars, public.event_car_riders, public.event_ride_requests, public.event_bring_items
  from authenticated;

grant insert (event_id, driver_id, seats, leaving_from, leaving_at, note) on public.event_cars to authenticated;
grant update (seats, leaving_from, leaving_at, note) on public.event_cars to authenticated;
grant insert (car_id, rider_id) on public.event_car_riders to authenticated;
grant delete on public.event_car_riders to authenticated;
grant insert (event_id, member_id) on public.event_ride_requests to authenticated;
grant delete on public.event_ride_requests to authenticated;
grant insert (event_id, added_by, name, claimed_by) on public.event_bring_items to authenticated;
grant update (claimed_by) on public.event_bring_items to authenticated;
grant delete on public.event_bring_items to authenticated;

-- ---------------------------------------------------------------------------
-- Driver (or admin) actions
-- ---------------------------------------------------------------------------

-- Calls a car off. Its riders go on the need-a-ride list; returns who they
-- were, so they can be told.
create function public.cancel_car(car uuid)
returns uuid[]
language plpgsql security definer set search_path = ''
as $$
declare
  c public.event_cars;
  riders uuid[];
begin
  select * into c from public.event_cars where id = car;
  if not found or not public.can_see_event(c.event_id)
     or not (c.driver_id = (select auth.uid()) or public.is_admin()) then
    raise exception 'Only the driver or an admin can call a car off.' using errcode = '42501';
  end if;
  select coalesce(array_agg(r.rider_id), '{}') into riders from public.event_car_riders r where r.car_id = car;
  delete from public.event_cars where id = car;
  insert into public.event_ride_requests (event_id, member_id)
    select c.event_id, unnest(riders)
    on conflict do nothing;
  return riders;
end;
$$;

-- Takes someone out of a car; they go on the need-a-ride list. Returns
-- whether they were in it.
create function public.remove_rider(car uuid, rider uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare c public.event_cars;
begin
  select * into c from public.event_cars where id = car;
  if not found or not public.can_see_event(c.event_id)
     or not (c.driver_id = (select auth.uid()) or public.is_admin()) then
    raise exception 'Only the driver or an admin can take someone out of a car.' using errcode = '42501';
  end if;
  delete from public.event_car_riders r where r.car_id = car and r.rider_id = rider;
  if not found then
    return false;
  end if;
  insert into public.event_ride_requests (event_id, member_id)
    values (c.event_id, rider)
    on conflict do nothing;
  return true;
end;
$$;

revoke execute on function public.cancel_car(uuid), public.remove_rider(uuid, uuid) from public, anon;
grant execute on function public.cancel_car(uuid), public.remove_rider(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Notification choice
-- ---------------------------------------------------------------------------

-- Phone notifications when someone takes or gives up a seat in your car,
-- or you lose yours. On unless turned off.
alter table public.notification_settings
  add column push_carpools boolean not null default true;

grant insert (push_carpools) on public.notification_settings to authenticated;
grant update (push_carpools) on public.notification_settings to authenticated;
