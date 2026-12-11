-- Removed-points tests. Run after the points_removed migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, events, check-ins and a trip report inside one transaction,
-- checks that people can take points off only their own total (and put
-- them back), that everyone's totals leave them out, and that a no-show
-- always counts, then rolls everything back.
--
--   * Every check passed: the editor shows one row, "All removed points tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people: B and C, both members.
-- Test events:
--   e1  hike B made, 3 days ago; B and C checked in   (B: made + went)
--   e2  hike C made, 5 days ago; B said going, never checked in   (B: no-show)
-- And r1, B's trip report on a trip with no event, 2 days ago   (B: trip report)
--
-- The expected totals use the point values in point_values, since admins
-- may have changed them.

begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated');
insert into public.members (id, display_name, role, status) values
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active');

insert into public.events (id, created_by, kind, title, starts_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', 'hike', 'Test hike', now() - interval '3 days'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000c', 'hike', 'Test other hike', now() - interval '5 days');
insert into public.event_check_ins (event_id, member_id, attended) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', true),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', true);
insert into public.event_rsvps (event_id, member_id, status) values
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b', 'going');
insert into public.trip_reports (id, author_id, kind, trip_date, title, body) values
  ('00000000-0000-4000-8000-0000000001a1', '00000000-0000-4000-8000-00000000000b', 'fishing',
   (now() at time zone 'America/Los_Angeles')::date - 2, 'Test report', 'Test.');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- B takes points off their own total, and puts some back
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare
  n int;
  made int := (select points from public.point_values where key = 'made_event');
  went int := (select points from public.point_values where key = 'attend_hike');
  no_show int := (select points from public.point_values where key = 'no_show');
  report int := (select points from public.point_values where key = 'trip_report');
begin
  select coalesce(sum(points), 0) into n from public.points_ledger where member_id = '00000000-0000-4000-8000-00000000000b';
  assert n = made + went + no_show + report, format('FAIL: B should start with %s points, has %s', made + went + no_show + report, n);

  insert into public.points_removed (member_id, event_id)
    values ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000e1');
  insert into public.points_removed (member_id, report_id)
    values ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000001a1');
  -- Removing the event with the no-show takes nothing off: it always counts.
  insert into public.points_removed (member_id, event_id)
    values ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000e2');
  select coalesce(sum(points), 0) into n from public.points_ledger where member_id = '00000000-0000-4000-8000-00000000000b';
  assert n = no_show, format('FAIL: B should have only the no-show (%s) after removing, has %s', no_show, n);

  begin
    insert into public.points_removed (member_id, event_id)
      values ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000e1');
    raise exception 'FAIL: B removed the same event twice';
  exception when unique_violation then null;
  end;

  -- Put the report back.
  with d as (delete from public.points_removed
    where report_id = '00000000-0000-4000-8000-0000000001a1' returning 1) select count(*) into n from d;
  assert n = 1, 'FAIL: B could not put the report back';
  select coalesce(sum(points), 0) into n from public.points_ledger where member_id = '00000000-0000-4000-8000-00000000000b';
  assert n = no_show + report, format('FAIL: B should have %s after putting the report back, has %s', no_show + report, n);
end $$;

-- ---------------------------------------------------------------------------
-- C: sees B's totals without B's removals; can't touch them
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare
  n int;
  made int := (select points from public.point_values where key = 'made_event');
  went int := (select points from public.point_values where key = 'attend_hike');
  no_show int := (select points from public.point_values where key = 'no_show');
  report int := (select points from public.point_values where key = 'trip_report');
begin
  select coalesce(sum(points), 0) into n from public.points_ledger where member_id = '00000000-0000-4000-8000-00000000000b';
  assert n = no_show + report, format('FAIL: C should see B at %s, sees %s', no_show + report, n);
  -- C's own points from e1 still count.
  select coalesce(sum(points), 0) into n from public.points_ledger where member_id = '00000000-0000-4000-8000-00000000000c';
  assert n = went + made, format('FAIL: C should have %s (went to e1, made e2), has %s', went + made, n);

  select count(*) into n from public.points_removed;
  assert n = 0, 'FAIL: C could read B''s removals';
  with d as (delete from public.points_removed
    where member_id = '00000000-0000-4000-8000-00000000000b' returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: C put B''s points back';
  begin
    insert into public.points_removed (member_id, event_id)
      values ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000e2');
    raise exception 'FAIL: C removed points for B';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
select 'All removed points tests passed' as result;

rollback;
