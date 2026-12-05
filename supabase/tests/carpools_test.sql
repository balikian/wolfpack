-- Carpool and bring list tests. Run after the carpools and bring lists migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, a secret circle and events inside one transaction, checks
-- who can offer, take and give up seats and claim what to bring, then rolls
-- everything back.
--
--   * Every check passed: the editor shows one row, "All carpool tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin; not in the secret circle
--   B  member; made both events; in Test Campers (secret)
--   C  member; in Test Campers; drives to e1
--   D  member; not in the circle
--   E  deactivated member
--   F  member; not in the circle
--
-- Test events:
--   e1  Everyone, by B
--   e2  Test Campers, by B
--
-- Cars aren't given ids by the people offering them, so checks find a car
-- by its event and driver.

begin;

-- ---------------------------------------------------------------------------
-- Setup (runs as the database owner, so row-level security doesn't apply)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000a', 'test-a@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000d', 'test-d@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000e', 'test-e@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000f', 'test-f@example.invalid', 'authenticated', 'authenticated');

insert into public.members (id, display_name, role, status) values
  ('00000000-0000-4000-8000-00000000000a', 'Test A', 'admin', 'active'),
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000d', 'Test D', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000e', 'Test E', 'member', 'deactivated'),
  ('00000000-0000-4000-8000-00000000000f', 'Test F', 'member', 'active');

insert into public.circles (id, name, kind) values
  ('00000000-0000-4000-8000-0000000000c1', 'Test Campers', 'secret');
insert into public.circle_members (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b'),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000c');

insert into public.events (id, created_by, circle_id, title, starts_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', null, 'Test hike', now() + interval '1 day'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000c1', 'Test campout', now() + interval '2 days');

-- Something in the secret event to (not) see.
insert into public.event_cars (event_id, driver_id, seats) values
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b', 3);
insert into public.event_bring_items (event_id, added_by, name) values
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b', 'Test tent');

insert into public.notification_settings (member_id) values ('00000000-0000-4000-8000-00000000000c');
do $$
begin
  assert (select push_carpools from public.notification_settings where member_id = '00000000-0000-4000-8000-00000000000c'),
    'FAIL: carpool notifications should start on';
end $$;

set local role authenticated;

-- ---------------------------------------------------------------------------
-- C offers a car to e1
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
begin
  insert into public.event_cars (event_id, driver_id, seats, leaving_from)
    values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', 2, 'Test park and ride');
  begin
    insert into public.event_cars (event_id, driver_id, seats)
      values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', 4);
    raise exception 'FAIL: C offered a second car to the same event';
  exception when unique_violation then null;
  end;
  begin
    insert into public.event_cars (event_id, driver_id, seats)
      values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000d', 4);
    raise exception 'FAIL: C offered a car in D''s name';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_cars (event_id, driver_id, seats)
      values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', 40);
    raise exception 'FAIL: C offered 40 seats';
  exception when check_violation then null;
  end;
  -- C sees the secret event's car: C is in the circle.
  assert exists (select 1 from public.event_cars where event_id = '00000000-0000-4000-8000-0000000000e2'),
    'FAIL: C (in the circle) cannot see a car to the circle''s event';
  -- Driving, so C can't ride in their own car.
  begin
    insert into public.event_car_riders (car_id, rider_id)
      select id, '00000000-0000-4000-8000-00000000000c' from public.event_cars
      where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'FAIL: C took a seat in their own car';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- D: not in the circle; takes a seat
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
declare n int;
begin
  assert not exists (select 1 from public.event_cars where event_id = '00000000-0000-4000-8000-0000000000e2'),
    'FAIL: D can see a car to a secret circle''s event';
  assert not exists (select 1 from public.event_bring_items where event_id = '00000000-0000-4000-8000-0000000000e2'),
    'FAIL: D can see the bring list of a secret circle''s event';
  begin
    insert into public.event_cars (event_id, driver_id, seats)
      values ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000d', 2);
    raise exception 'FAIL: D offered a car to an event they can''t see';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_ride_requests (event_id, member_id)
      values ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000d');
    raise exception 'FAIL: D asked for a ride to an event they can''t see';
  exception when insufficient_privilege then null;
  end;

  -- Asking for a ride, then taking a seat, which takes D off the list.
  insert into public.event_ride_requests (event_id, member_id)
    values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000d');
  insert into public.event_car_riders (car_id, rider_id)
    select id, '00000000-0000-4000-8000-00000000000d' from public.event_cars
    where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c';
  assert (select event_id from public.event_car_riders where rider_id = '00000000-0000-4000-8000-00000000000d')
         = '00000000-0000-4000-8000-0000000000e1', 'FAIL: a seat didn''t pick up its car''s event';
  assert not exists (select 1 from public.event_ride_requests where member_id = '00000000-0000-4000-8000-00000000000d'),
    'FAIL: taking a seat left D on the need-a-ride list';
  begin
    insert into public.event_ride_requests (event_id, member_id)
      values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000d');
    raise exception 'FAIL: D asked for a ride while holding a seat';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_cars (event_id, driver_id, seats)
      values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000d', 2);
    raise exception 'FAIL: D offered a car while holding a seat in C''s';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    insert into public.event_car_riders (car_id, rider_id)
      select id, '00000000-0000-4000-8000-00000000000f' from public.event_cars
      where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'FAIL: D put F in a car';
  exception when insufficient_privilege then null;
  end;

  -- C's car is C's to change or call off.
  with u as (update public.event_cars set seats = 5
    where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c' returning id)
    select count(*) into n from u;
  assert n = 0, 'FAIL: D changed C''s car';
  begin
    delete from public.event_cars where driver_id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'FAIL: D deleted C''s car outright';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.cancel_car((select id from public.event_cars
      where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c'));
    raise exception 'FAIL: D called off C''s car';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- A (admin) takes the last seat; F finds it full
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
begin
  insert into public.event_car_riders (car_id, rider_id)
    select id, '00000000-0000-4000-8000-00000000000a' from public.event_cars
    where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c';
  -- The admin isn't in the secret circle, so can't see or manage its cars.
  assert not exists (select 1 from public.event_cars where event_id = '00000000-0000-4000-8000-0000000000e2'),
    'FAIL: admin A (not in the circle) can see a car to its event';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000f","role":"authenticated"}', true);

do $$
declare n int;
begin
  begin
    insert into public.event_car_riders (car_id, rider_id)
      select id, '00000000-0000-4000-8000-00000000000f' from public.event_cars
      where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'FAIL: F took a seat in a full car';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  insert into public.event_ride_requests (event_id, member_id)
    values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000f');
  -- F can't take D's seat away.
  with d as (delete from public.event_car_riders where rider_id = '00000000-0000-4000-8000-00000000000d' returning 1)
    select count(*) into n from d;
  assert n = 0, 'FAIL: F took D out of C''s car';
end $$;

-- ---------------------------------------------------------------------------
-- C, the driver: seats, and taking someone out
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  begin
    update public.event_cars set seats = 1
      where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'FAIL: C cut their seats below the people already in the car';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  with u as (update public.event_cars set seats = 3, leaving_at = now() + interval '20 hours'
    where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c' returning id)
    select count(*) into n from u;
  assert n = 1, 'FAIL: C cannot change their own car';
  begin
    update public.event_cars set driver_id = '00000000-0000-4000-8000-00000000000d'
      where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'FAIL: C handed their car to D';
  exception when insufficient_privilege then null;
  end;

  assert public.remove_rider(
    (select id from public.event_cars where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c'),
    '00000000-0000-4000-8000-00000000000d'), 'FAIL: C cannot take D out of their car';
  assert exists (select 1 from public.event_ride_requests where member_id = '00000000-0000-4000-8000-00000000000d'),
    'FAIL: D, taken out of a car, isn''t on the need-a-ride list';
  assert not public.remove_rider(
    (select id from public.event_cars where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c'),
    '00000000-0000-4000-8000-00000000000d'), 'FAIL: removing someone not in the car should say so';
end $$;

-- ---------------------------------------------------------------------------
-- D: offers a car instead (coming off the need-a-ride list); F rides with D
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
begin
  insert into public.event_cars (event_id, driver_id, seats)
    values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000d', 1);
  assert not exists (select 1 from public.event_ride_requests where member_id = '00000000-0000-4000-8000-00000000000d'),
    'FAIL: offering a car left D on the need-a-ride list';
  -- Driving now, so no seat in C's car.
  begin
    insert into public.event_car_riders (car_id, rider_id)
      select id, '00000000-0000-4000-8000-00000000000d' from public.event_cars
      where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'FAIL: D, driving their own car, took a seat in C''s';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000f","role":"authenticated"}', true);

do $$
declare n int;
begin
  insert into public.event_car_riders (car_id, rider_id)
    select id, '00000000-0000-4000-8000-00000000000f' from public.event_cars
    where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000d';
  -- One seat per event: not a second one in C's car.
  begin
    insert into public.event_car_riders (car_id, rider_id)
      select id, '00000000-0000-4000-8000-00000000000f' from public.event_cars
      where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'FAIL: F took seats in two cars to the same event';
  exception when unique_violation then null;
  end;
  -- Giving up a seat.
  with d as (delete from public.event_car_riders where rider_id = '00000000-0000-4000-8000-00000000000f' returning 1)
    select count(*) into n from d;
  assert n = 1, 'FAIL: F cannot give up their own seat';
  insert into public.event_car_riders (car_id, rider_id)
    select id, '00000000-0000-4000-8000-00000000000f' from public.event_cars
    where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000d';
end $$;

-- ---------------------------------------------------------------------------
-- E: deactivated
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.event_cars where event_id in ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e2')) = 0,
    'FAIL: E (deactivated) can see cars';
  begin
    insert into public.event_bring_items (event_id, added_by, name)
      values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000e', 'Test snacks');
    raise exception 'FAIL: E (deactivated) added to a bring list';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- A (admin) calls D's car off: F goes on the need-a-ride list
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
declare riders uuid[];
begin
  riders := public.cancel_car((select id from public.event_cars
    where event_id = '00000000-0000-4000-8000-0000000000e1' and driver_id = '00000000-0000-4000-8000-00000000000d'));
  assert riders = array['00000000-0000-4000-8000-00000000000f'::uuid], 'FAIL: calling a car off should name its riders';
  assert not exists (select 1 from public.event_cars where driver_id = '00000000-0000-4000-8000-00000000000d'),
    'FAIL: the called-off car is still there';
  assert exists (select 1 from public.event_ride_requests where member_id = '00000000-0000-4000-8000-00000000000f'),
    'FAIL: F, whose car was called off, isn''t on the need-a-ride list';
end $$;

-- ---------------------------------------------------------------------------
-- Bring list on e1
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
begin
  insert into public.event_bring_items (event_id, added_by, name)
    values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', 'Test ice');
  begin
    insert into public.event_bring_items (event_id, added_by, name, claimed_by)
      values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', 'Test cooler', '00000000-0000-4000-8000-00000000000d');
    raise exception 'FAIL: C signed D up to bring something';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_bring_items (event_id, added_by, name)
      values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', '   ');
    raise exception 'FAIL: C added an item with no name';
  exception when check_violation then null;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
declare n int;
begin
  -- Adding and claiming at once.
  insert into public.event_bring_items (event_id, added_by, name, claimed_by)
    values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000d', 'Test chairs', '00000000-0000-4000-8000-00000000000d');
  assert (select claimed_at is not null from public.event_bring_items where name = 'Test chairs'),
    'FAIL: a claim didn''t record when it was made';
  -- Claiming C's ice.
  with u as (update public.event_bring_items set claimed_by = '00000000-0000-4000-8000-00000000000d'
    where name = 'Test ice' returning 1) select count(*) into n from u;
  assert n = 1, 'FAIL: D cannot claim an unclaimed item';
  begin
    update public.event_bring_items set name = 'Test beer' where name = 'Test ice';
    raise exception 'FAIL: D renamed an item';
  exception when insufficient_privilege then null;
  end;
  with d as (delete from public.event_bring_items where name = 'Test ice' returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: D deleted an item C added';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000f","role":"authenticated"}', true);

do $$
declare n int;
begin
  with u as (update public.event_bring_items set claimed_by = '00000000-0000-4000-8000-00000000000f'
    where name = 'Test ice' returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: F took over D''s claim';
  with u as (update public.event_bring_items set claimed_by = null
    where name = 'Test ice' returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: F dropped D''s claim';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
declare n int;
begin
  with u as (update public.event_bring_items set claimed_by = null
    where name = 'Test ice' returning 1) select count(*) into n from u;
  assert n = 1, 'FAIL: D cannot let go of their own claim';
  assert (select claimed_at is null from public.event_bring_items where name = 'Test ice'),
    'FAIL: letting go of a claim kept its time';
end $$;

-- B made the event, so can delete anything on its list.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  with d as (delete from public.event_bring_items where name = 'Test chairs' returning 1) select count(*) into n from d;
  assert n = 1, 'FAIL: B (made the event) cannot delete an item from its list';
end $$;

-- ---------------------------------------------------------------------------
-- Deleting the event takes it all along (as the owner)
-- ---------------------------------------------------------------------------
reset role;

do $$
begin
  delete from public.events where id = '00000000-0000-4000-8000-0000000000e1';
  assert not exists (select 1 from public.event_cars where event_id = '00000000-0000-4000-8000-0000000000e1'),
    'FAIL: deleting an event left its cars';
  assert not exists (select 1 from public.event_car_riders where event_id = '00000000-0000-4000-8000-0000000000e1'),
    'FAIL: deleting an event left its riders';
  assert not exists (select 1 from public.event_ride_requests where event_id = '00000000-0000-4000-8000-0000000000e1'),
    'FAIL: deleting an event left its need-a-ride list';
  assert not exists (select 1 from public.event_bring_items where event_id = '00000000-0000-4000-8000-0000000000e1'),
    'FAIL: deleting an event left its bring list';
end $$;

select 'All carpool tests passed' as result;

rollback;
