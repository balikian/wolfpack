-- Check-in, chef and host, and points tests. Run after the check_ins_and_points migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, a secret circle and events inside one transaction, checks
-- RSVPs settling at the start, who can check in and name chefs, and what
-- the points come to, then rolls everything back.
--
--   * Every check passed: the editor shows one row, "All check-in and points tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin; not in the secret circle
--   B  member; made p1, p2 and p4; in Test Campers (secret)
--   C  member; made p3
--   D  member; not in the circle
--   E  deactivated member
--
-- Test events (all for Everyone except p4):
--   p1  camping trip: started 2 days ago, ends tomorrow (3 nights); check-in open
--   p2  hike 10 days ago, no end time; check-in closed
--   p3  party tomorrow; not started
--   p4  party in Test Campers, started an hour ago; check-in open

begin;

-- ---------------------------------------------------------------------------
-- Setup (runs as the database owner, so row-level security doesn't apply)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000a', 'test-a@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000d', 'test-d@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000e', 'test-e@example.invalid', 'authenticated', 'authenticated');

insert into public.members (id, display_name, role, status) values
  ('00000000-0000-4000-8000-00000000000a', 'Test A', 'admin', 'active'),
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000d', 'Test D', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000e', 'Test E', 'member', 'deactivated');

insert into public.circles (id, name, kind) values
  ('00000000-0000-4000-8000-0000000000c1', 'Test Campers', 'secret');
insert into public.circle_members (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b');

insert into public.events (id, created_by, circle_id, kind, title, starts_at, ends_at) values
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000b', null, 'camping', 'Test campout',
   now() - interval '2 days', now() + interval '1 day'),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000b', null, 'hike', 'Test old hike',
   now() - interval '10 days', null),
  ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-00000000000c', null, 'party', 'Test party',
   now() + interval '1 day', null),
  ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000c1', 'party', 'Test secret party',
   now() - interval '1 hour', null);

-- p2, from back when it was open: C and D said they'd go, B maybe; only C
-- checked in, and A said they couldn't make it. C drove D, and brought one
-- thing; D claimed one but wasn't there.
insert into public.event_rsvps (event_id, member_id, status) values
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000c', 'going'),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000d', 'going'),
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000a', 'going'),
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000c', 'maybe'),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000b', 'maybe');
insert into public.event_check_ins (event_id, member_id, attended) values
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000c', true),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000a', false),
  ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-00000000000b', true);
-- A drives C to p1 but never checks in: no driving points.
insert into public.event_cars (id, event_id, driver_id, seats) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000c', 3),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000a', 3);
insert into public.event_car_riders (car_id, rider_id) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000000d'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-00000000000c');
insert into public.event_bring_items (event_id, added_by, name, claimed_by) values
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000c', 'Test water filter', '00000000-0000-4000-8000-00000000000c'),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000c', 'Test map', '00000000-0000-4000-8000-00000000000d');

do $$
begin
  assert public.event_nights(now() - interval '2 days', now() + interval '1 day') = 3, 'FAIL: p1 should be 3 nights';
  assert public.event_nights(now(), null) = 1, 'FAIL: an event with no end should be 1 night';
  assert public.event_ends_at('2026-12-05 08:00-08', null) = '2026-12-05 12:00-08', 'FAIL: no end time should mean 4 hours';
end $$;

set local role authenticated;

-- ---------------------------------------------------------------------------
-- C: RSVPs settle at the start; checking in
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  -- Not started: RSVPs as before.
  insert into public.event_rsvps (event_id, member_id, status)
    values ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-00000000000c', 'going');
  update public.event_rsvps set status = 'maybe'
    where event_id = '00000000-0000-4000-8000-0000000000f3' and member_id = '00000000-0000-4000-8000-00000000000c';
  assert (select status from public.event_rsvps
          where event_id = '00000000-0000-4000-8000-0000000000f3' and member_id = '00000000-0000-4000-8000-00000000000c') = 'maybe',
    'FAIL: C could not change their RSVP before the party';

  -- Started: no new RSVP, no change, no deleting.
  begin
    insert into public.event_rsvps (event_id, member_id, status)
      values ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000c', 'no')
      on conflict (event_id, member_id) do update set status = excluded.status;
    raise exception 'FAIL: C changed their RSVP after p2 started';
  exception when insufficient_privilege then null;
  end;
  with u as (update public.event_rsvps set status = 'no'
    where event_id = '00000000-0000-4000-8000-0000000000f1' and member_id = '00000000-0000-4000-8000-00000000000c'
    returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: C changed their RSVP to p1 after it started';
  with d as (delete from public.event_rsvps
    where event_id = '00000000-0000-4000-8000-0000000000f2' and member_id = '00000000-0000-4000-8000-00000000000c'
    returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: C deleted their RSVP after p2 started';

  -- Check in to p1 (open), then change their mind.
  insert into public.event_check_ins (event_id, member_id, attended)
    values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000c', false);
  insert into public.event_check_ins (event_id, member_id, attended)
    values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000c', true)
    on conflict (event_id, member_id) do update set attended = excluded.attended;
  assert (select attended and marked_by = '00000000-0000-4000-8000-00000000000c' from public.event_check_ins
          where event_id = '00000000-0000-4000-8000-0000000000f1' and member_id = '00000000-0000-4000-8000-00000000000c'),
    'FAIL: C could not check in to p1';

  begin
    insert into public.event_check_ins (event_id, member_id, attended)
      values ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-00000000000c', true);
    raise exception 'FAIL: C checked in to a party that has not started';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_check_ins (event_id, member_id, attended)
      values ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000d', true);
    raise exception 'FAIL: C checked in to p2 after check-in closed';
  exception when insufficient_privilege then null;
  end;
  with u as (update public.event_check_ins set attended = false
    where event_id = '00000000-0000-4000-8000-0000000000f2' and member_id = '00000000-0000-4000-8000-00000000000c'
    returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: C changed their p2 check-in after it closed';
  begin
    insert into public.event_check_ins (event_id, member_id, attended)
      values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000d', true);
    raise exception 'FAIL: C checked D in to an event C did not make';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_check_ins (event_id, member_id, attended)
      values ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-00000000000c', true);
    raise exception 'FAIL: C checked in to a secret event';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.event_check_ins where event_id = '00000000-0000-4000-8000-0000000000f4') = 0,
    'FAIL: C sees check-ins to a secret event';
  with d as (delete from public.event_check_ins
    where event_id = '00000000-0000-4000-8000-0000000000f4' returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: C deleted a check-in to a secret event';
end $$;

-- ---------------------------------------------------------------------------
-- C: chefs and hosts (anyone names anyone)
-- ---------------------------------------------------------------------------

do $$
declare n int;
begin
  insert into public.event_roles (event_id, role, night, member_id, added_by) values
    ('00000000-0000-4000-8000-0000000000f1', 'chef', 1, '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c'),
    ('00000000-0000-4000-8000-0000000000f1', 'chef', 2, '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c'),
    ('00000000-0000-4000-8000-0000000000f1', 'sous_chef', 1, '00000000-0000-4000-8000-00000000000d', '00000000-0000-4000-8000-00000000000c'),
    ('00000000-0000-4000-8000-0000000000f1', 'sous_chef', 1, '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-00000000000c');

  begin
    insert into public.event_roles (event_id, role, night, member_id, added_by)
      values ('00000000-0000-4000-8000-0000000000f1', 'chef', 1, '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000c');
    raise exception 'FAIL: night 1 got two chefs';
  exception when unique_violation then null;
  end;
  begin
    insert into public.event_roles (event_id, role, night, member_id, added_by)
      values ('00000000-0000-4000-8000-0000000000f1', 'chef', 4, '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000c');
    raise exception 'FAIL: a 3-night trip got a chef for night 4';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    insert into public.event_roles (event_id, role, night, member_id, added_by)
      values ('00000000-0000-4000-8000-0000000000f1', 'chef', 3, '00000000-0000-4000-8000-00000000000d', '00000000-0000-4000-8000-00000000000c');
    insert into public.event_roles (event_id, role, night, member_id, added_by)
      values ('00000000-0000-4000-8000-0000000000f1', 'sous_chef', 3, '00000000-0000-4000-8000-00000000000d', '00000000-0000-4000-8000-00000000000c');
    raise exception 'FAIL: D was chef and sous chef on the same night';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    insert into public.event_roles (event_id, role, night, member_id, added_by)
      values ('00000000-0000-4000-8000-0000000000f1', 'host', 1, '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c');
    raise exception 'FAIL: a camping trip got a host';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    insert into public.event_roles (event_id, role, night, member_id, added_by)
      values ('00000000-0000-4000-8000-0000000000f2', 'chef', 1, '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c');
    raise exception 'FAIL: a hike got a chef';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    insert into public.event_roles (event_id, role, night, member_id, added_by)
      values ('00000000-0000-4000-8000-0000000000f3', 'host', 1, '00000000-0000-4000-8000-00000000000e', '00000000-0000-4000-8000-00000000000c');
    raise exception 'FAIL: a deactivated member was made host';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_roles (event_id, role, night, member_id, added_by)
      values ('00000000-0000-4000-8000-0000000000f3', 'host', 1, '00000000-0000-4000-8000-00000000000d', '00000000-0000-4000-8000-00000000000a');
    raise exception 'FAIL: C added a role as someone else';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_roles (event_id, role, night, member_id, added_by)
      values ('00000000-0000-4000-8000-0000000000f4', 'host', 1, '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c');
    raise exception 'FAIL: C added a role to a secret event';
  exception when insufficient_privilege then null;
  end;

  -- Hosting a party that hasn't happened yet: allowed, not counted yet.
  insert into public.event_roles (event_id, role, night, member_id, added_by)
    values ('00000000-0000-4000-8000-0000000000f3', 'host', 1, '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-00000000000c');

  -- Anyone can take a role off: C wasn't really a sous chef.
  with d as (delete from public.event_roles
    where event_id = '00000000-0000-4000-8000-0000000000f1' and member_id = '00000000-0000-4000-8000-00000000000c'
    returning 1) select count(*) into n from d;
  assert n = 1, 'FAIL: C could not take a role off';

  with u as (update public.point_values set points = 1000 where key = 'attend_party' returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: C changed a point value';
end $$;

-- ---------------------------------------------------------------------------
-- D: no RSVP after the start, and can't change someone else's check-in
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
declare n int;
begin
  begin
    insert into public.event_rsvps (event_id, member_id, status)
      values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000d', 'going');
    raise exception 'FAIL: D RSVPed to p1 after it started';
  exception when insufficient_privilege then null;
  end;
  -- D took C's check-in off? No: only C, p1's maker or an admin.
  with d as (delete from public.event_check_ins
    where event_id = '00000000-0000-4000-8000-0000000000f1' and member_id = '00000000-0000-4000-8000-00000000000c'
    returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: D deleted C''s check-in';
  with u as (update public.event_check_ins set attended = false
    where event_id = '00000000-0000-4000-8000-0000000000f1' and member_id = '00000000-0000-4000-8000-00000000000c'
    returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: D changed C''s check-in';
end $$;

-- ---------------------------------------------------------------------------
-- B: made p1, so can check others in to it, but not into p4 if they can't see it
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
begin
  insert into public.event_check_ins (event_id, member_id, attended)
    values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000d', true);
  insert into public.event_check_ins (event_id, member_id, attended)
    values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000b', true);
  assert (select marked_by from public.event_check_ins
          where event_id = '00000000-0000-4000-8000-0000000000f1' and member_id = '00000000-0000-4000-8000-00000000000d') = '00000000-0000-4000-8000-00000000000b',
    'FAIL: D''s check-in should say B marked it';
  begin
    insert into public.event_check_ins (event_id, member_id, attended)
      values ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-00000000000d', true);
    raise exception 'FAIL: B checked D in to a secret event D can''t see';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_check_ins (event_id, member_id, attended)
      values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000e', true);
    raise exception 'FAIL: B checked in a deactivated member';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_check_ins (event_id, member_id, attended)
      values ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000d', true);
    raise exception 'FAIL: B checked D in to p2 after it closed';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Points, as C sees them
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare total int;
  c uuid := '00000000-0000-4000-8000-00000000000c';
  b uuid := '00000000-0000-4000-8000-00000000000b';
  d uuid := '00000000-0000-4000-8000-00000000000d';
  a uuid := '00000000-0000-4000-8000-00000000000a';
begin
  -- C: hike 10 + drove D 2 + brought the filter 1 + camping 20 = 33.
  select sum(points) into total from public.points_ledger where member_id = c;
  assert total = 33, format('FAIL: C should have 33 points, has %s', total);
  assert not exists (select 1 from public.points_ledger where member_id = c and reason = 'host'),
    'FAIL: hosting a party that hasn''t started counted';
  assert not exists (select 1 from public.points_ledger where member_id = c and reason = 'made_event'),
    'FAIL: making a party that hasn''t started counted';
  assert not exists (select 1 from public.points_ledger where member_id = c and reason = 'no_show'),
    'FAIL: C checked in to p2 but got a no-show';

  -- B: made p1 and p2 (5 + 5), chef 2 nights (20), checked in to p1 (20) = 50. Not p4: secret.
  -- Said maybe to p2 and didn't check in: no penalty for a maybe.
  select sum(points) into total from public.points_ledger where member_id = b;
  assert total = 50, format('FAIL: B should have 50 points as C sees it, has %s', total);
  assert (select times from public.points_ledger where member_id = b and reason = 'chef') = 2,
    'FAIL: B should be chef for 2 nights';

  -- D: no-show on p2 (-5), sous chef (5), checked in to p1 by B (20) = 20.
  -- Claimed the map but wasn't at p2: no point for it.
  select sum(points) into total from public.points_ledger where member_id = d;
  assert total = 20, format('FAIL: D should have 20 points, has %s', total);
  assert (select points from public.points_ledger where member_id = d and reason = 'no_show') = -5,
    'FAIL: D should lose 5 for not showing up to p2';

  -- A: going to p1, not checked in, but check-in is still open: nothing yet.
  -- Couldn't make p2, and drove C to p1 without checking in: nothing for either.
  assert not exists (select 1 from public.points_ledger where member_id = a), 'FAIL: A should have no points yet';
end $$;

-- ---------------------------------------------------------------------------
-- B sees their secret party too
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare total int;
begin
  -- 50 + made p4 5 + went to it 5.
  select sum(points) into total from public.points_ledger where member_id = '00000000-0000-4000-8000-00000000000b';
  assert total = 60, format('FAIL: B should see 60 of their points, has %s', total);
end $$;

-- ---------------------------------------------------------------------------
-- A: admin. Fixes a check-in after it closed, and changes a point value.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
declare total int;
begin
  insert into public.event_check_ins (event_id, member_id, attended)
    values ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000d', true);
  begin
    insert into public.event_check_ins (event_id, member_id, attended)
      values ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-00000000000d', true);
    raise exception 'FAIL: A checked D in to a party that hasn''t started';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_check_ins (event_id, member_id, attended)
      values ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-00000000000b', false);
    raise exception 'FAIL: A checked B in to a secret party A can''t see';
  exception when insufficient_privilege then null;
  end;
  update public.point_values set points = 15 where key = 'attend_hike';

  -- D now: hiked p2 15, brought the map 1, sous chef 5, camping 20 = 41; no no-show.
  select sum(points) into total from public.points_ledger where member_id = '00000000-0000-4000-8000-00000000000d';
  assert total = 41, format('FAIL: D should have 41 points after the fix, has %s', total);
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- Roles that stop fitting stop counting
-- ---------------------------------------------------------------------------

-- p1 shortened to one night: B is chef for night 1 only.
update public.events set ends_at = starts_at + interval '2 hours' where id = '00000000-0000-4000-8000-0000000000f1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
do $$
begin
  assert (select times from public.points_ledger
          where member_id = '00000000-0000-4000-8000-00000000000b' and reason = 'chef') = 1,
    'FAIL: B should be chef for 1 night after the trip was shortened';
end $$;
reset role;
update public.events set kind = 'hike' where id = '00000000-0000-4000-8000-0000000000f1';
set local role authenticated;
do $$
begin
  assert not exists (select 1 from public.points_ledger where reason in ('chef', 'sous_chef')),
    'FAIL: chef points counted on a hike';
end $$;

reset role;
select 'All check-in and points tests passed' as result;

rollback;
