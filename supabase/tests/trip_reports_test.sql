-- Trip report tests. Run after the trip_reports migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, a secret circle, events, reports, photos and comments inside
-- one transaction, checks who can write, see, edit and comment, how reports
-- follow their events, the points and the unread dots, then rolls
-- everything back.
--
--   * Every check passed: the editor shows one row, "All trip report tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin; not in the secret circle
--   B  member; in Test Hikers (secret)
--   C  member
--   D  member; not in the circle
--
-- Test events:
--   e1  hike for Everyone, started yesterday, at "Test Trailhead"
--   e2  camping trip in Test Hikers, last week
--   e3  party for Everyone, next week
--
-- Dates are Pacific (the site's time), not the database's own UTC
-- current_date, which is a day ahead every evening.
--
-- Reports made here:
--   r1  B's report on e1
--   r2  B's report on e2 (secret)
--   r3  C's standalone fishing report for Everyone

begin;

-- ---------------------------------------------------------------------------
-- Setup (runs as the database owner, so row-level security doesn't apply)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000a', 'test-a@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000d', 'test-d@example.invalid', 'authenticated', 'authenticated');

-- Joined a while ago, so reports made now count as new for them.
insert into public.members (id, display_name, role, status, created_at) values
  ('00000000-0000-4000-8000-00000000000a', 'Test A', 'admin', 'active', now() - interval '30 days'),
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active', now() - interval '30 days'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active', now() - interval '30 days'),
  ('00000000-0000-4000-8000-00000000000d', 'Test D', 'member', 'active', now() - interval '30 days');

insert into public.circles (id, name, kind) values
  ('00000000-0000-4000-8000-0000000000c1', 'Test Hikers', 'secret');
insert into public.circle_members (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b');

insert into public.events (id, created_by, circle_id, kind, title, starts_at, location_name) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', null, 'hike', 'Test hike',
   now() - interval '1 day', 'Test Trailhead'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000c1', 'camping', 'Test campout',
   now() - interval '7 days', null),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-00000000000c', null, 'party', 'Test party',
   now() + interval '7 days', null);

-- An Everyone album and a circle album, for standalone reports.
insert into public.albums (id, circle_id, created_by, title) values
  ('00000000-0000-4000-8000-0000000000b1', null, '00000000-0000-4000-8000-00000000000c', 'Test album'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b', 'Test secret album');

-- Photos: p1 on e1, p2 in the Everyone album, p3 on e2.
insert into storage.objects (bucket_id, name, metadata) values
  ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000d1.jpg', '{"size": 1000}'),
  ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000d1-thumb.jpg', '{"size": 100}'),
  ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000d2.jpg', '{"size": 1000}'),
  ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000d2-thumb.jpg', '{"size": 100}'),
  ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000d3.jpg', '{"size": 1000}'),
  ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000d3-thumb.jpg', '{"size": 100}');
insert into public.photos (id, album_id, event_id, uploaded_by, path, thumb_path, width, height) values
  ('00000000-0000-4000-8000-0000000000d1', null, '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c',
   '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000d1.jpg',
   '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000d1-thumb.jpg', 100, 100),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000b1', null, '00000000-0000-4000-8000-00000000000c',
   '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000d2.jpg',
   '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000d2-thumb.jpg', 100, 100),
  ('00000000-0000-4000-8000-0000000000d3', null, '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b',
   '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000d3.jpg',
   '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000d3-thumb.jpg', 100, 100);

set local role authenticated;

-- ---------------------------------------------------------------------------
-- B: writing reports on events
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare r public.trip_reports;
begin
  -- The kind, date, circle and place come from the event, whatever was sent.
  insert into public.trip_reports (id, event_id, circle_id, author_id, kind, trip_date, title, body, miles, rating)
    values ('00000000-0000-4000-8000-0000000001a1', '00000000-0000-4000-8000-0000000000e1',
            '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b',
            'party', '2001-01-01', 'Test report one', 'It was muddy.', 8.4, 4);
  select * into r from public.trip_reports where id = '00000000-0000-4000-8000-0000000001a1';
  assert r.kind = 'hike', 'FAIL: r1 should take the event''s kind';
  assert r.circle_id is null, 'FAIL: r1 should take the event''s audience (Everyone)';
  assert r.trip_date = ((now() - interval '1 day') at time zone 'America/Los_Angeles')::date,
    'FAIL: r1 should take the event''s date';
  assert r.place_name = 'Test Trailhead', 'FAIL: r1 should take the event''s place';

  insert into public.trip_reports (id, event_id, author_id, kind, trip_date, title, body)
    values ('00000000-0000-4000-8000-0000000001a2', '00000000-0000-4000-8000-0000000000e2',
            '00000000-0000-4000-8000-00000000000b', 'camping', (now() at time zone 'America/Los_Angeles')::date, 'Test secret report', 'Shh.');
  assert (select circle_id from public.trip_reports where id = '00000000-0000-4000-8000-0000000001a2')
    = '00000000-0000-4000-8000-0000000000c1', 'FAIL: r2 should be in Test Hikers';

  -- Picking photos: one of the event's, yes; one from elsewhere, no.
  insert into public.trip_report_photos (report_id, photo_id)
    values ('00000000-0000-4000-8000-0000000001a1', '00000000-0000-4000-8000-0000000000d1');
  begin
    insert into public.trip_report_photos (report_id, photo_id)
      values ('00000000-0000-4000-8000-0000000001a1', '00000000-0000-4000-8000-0000000000d2');
    raise exception 'FAIL: B put an album photo in an event''s report';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- C: one report per event, none before it starts, none for circles they're not in
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  begin
    insert into public.trip_reports (event_id, author_id, kind, trip_date, title, body)
      values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', 'hike', (now() at time zone 'America/Los_Angeles')::date, 'Test again', 'x');
    raise exception 'FAIL: C wrote a second report on e1';
  exception when unique_violation then null;
  end;

  begin
    insert into public.trip_reports (event_id, author_id, kind, trip_date, title, body)
      values ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-00000000000c', 'party', (now() at time zone 'America/Los_Angeles')::date, 'Test early', 'x');
    raise exception 'FAIL: C wrote a report on a party that hasn''t happened';
  exception when raise_exception then null;
  end;

  begin
    insert into public.trip_reports (event_id, author_id, kind, trip_date, title, body)
      values ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000c', 'camping', (now() at time zone 'America/Los_Angeles')::date, 'Test sneak', 'x');
    raise exception 'FAIL: C wrote a report on a secret circle''s event';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.trip_reports (circle_id, author_id, kind, trip_date, title, body)
      values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000c', 'hike', (now() at time zone 'America/Los_Angeles')::date, 'Test sneak', 'x');
    raise exception 'FAIL: C wrote a standalone report for a circle they''re not in';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.trip_reports (author_id, kind, trip_date, title, body)
      values ('00000000-0000-4000-8000-00000000000c', 'hike', (now() at time zone 'America/Los_Angeles')::date + 3, 'Test future', 'x');
    raise exception 'FAIL: C wrote a report dated in the future';
  exception when raise_exception then null;
  end;

  -- As someone else: no.
  begin
    insert into public.trip_reports (author_id, kind, trip_date, title, body)
      values ('00000000-0000-4000-8000-00000000000d', 'hike', (now() at time zone 'America/Los_Angeles')::date, 'Test forged', 'x');
    raise exception 'FAIL: C wrote a report as D';
  exception when insufficient_privilege then null;
  end;

  -- A standalone fishing report for Everyone, with its album.
  insert into public.trip_reports (id, author_id, kind, trip_date, title, body, haul)
    values ('00000000-0000-4000-8000-0000000001a3', '00000000-0000-4000-8000-00000000000c', 'fishing',
            (now() at time zone 'America/Los_Angeles')::date - 2, 'Test fishing', 'Cold.', '2 trout');
  begin
    update public.trip_reports set album_id = '00000000-0000-4000-8000-0000000000b2'
      where id = '00000000-0000-4000-8000-0000000001a3';
    raise exception 'FAIL: C gave r3 a circle''s album';
  exception when raise_exception then null;
  end;
  update public.trip_reports set album_id = '00000000-0000-4000-8000-0000000000b1'
    where id = '00000000-0000-4000-8000-0000000001a3';
  insert into public.trip_report_photos (report_id, photo_id)
    values ('00000000-0000-4000-8000-0000000001a3', '00000000-0000-4000-8000-0000000000d2');

  -- Seeing: r1 and r3, not the secret r2.
  select count(*) into n from public.trip_reports where title like 'Test %';
  assert n = 2, format('FAIL: C should see 2 test reports, saw %s', n);

  -- Not C's report: no edits, no photo picks, no deleting.
  with u as (update public.trip_reports set title = 'Test hijack'
    where id = '00000000-0000-4000-8000-0000000001a1' returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: C edited B''s report';
  with d as (delete from public.trip_reports
    where id = '00000000-0000-4000-8000-0000000001a1' returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: C deleted B''s report';
  with d as (delete from public.trip_report_photos
    where report_id = '00000000-0000-4000-8000-0000000001a1' returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: C took a photo off B''s report';

  -- Comments.
  insert into public.trip_report_comments (id, report_id, author_id, body)
    values ('00000000-0000-4000-8000-0000000002a1', '00000000-0000-4000-8000-0000000001a1', '00000000-0000-4000-8000-00000000000c', 'Test nice one');
  begin
    insert into public.trip_report_comments (report_id, author_id, body)
      values ('00000000-0000-4000-8000-0000000001a2', '00000000-0000-4000-8000-00000000000c', 'Test sneak');
    raise exception 'FAIL: C commented on a secret report';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- B: their own report's edits; what can't change
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  -- Edits go through, but an event's report keeps the event's kind and date.
  update public.trip_reports set title = 'Test report one, edited', kind = 'party', trip_date = '2001-01-01'
    where id = '00000000-0000-4000-8000-0000000001a1';
  assert (select kind from public.trip_reports where id = '00000000-0000-4000-8000-0000000001a1') = 'hike',
    'FAIL: r1''s kind changed away from the event''s';
  assert (select title from public.trip_reports where id = '00000000-0000-4000-8000-0000000001a1') = 'Test report one, edited',
    'FAIL: B could not edit r1';

  begin
    update public.trip_reports set circle_id = '00000000-0000-4000-8000-0000000000c1'
      where id = '00000000-0000-4000-8000-0000000001a1';
    raise exception 'FAIL: B moved r1 to a circle';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.trip_reports set event_id = '00000000-0000-4000-8000-0000000000e3'
      where id = '00000000-0000-4000-8000-0000000001a1';
    raise exception 'FAIL: B moved r1 to another event';
  exception when insufficient_privilege then null;
  end;

  -- Someone else's comment: no deleting.
  with d as (delete from public.trip_report_comments
    where id = '00000000-0000-4000-8000-0000000002a1' returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: B deleted C''s comment';

  -- Points: one trip report's worth each for r1 and r2 (point_values; admins may change it).
  select coalesce(sum(points), 0) into n from public.points_ledger
    where member_id = '00000000-0000-4000-8000-00000000000b' and reason = 'trip_report';
  assert n = 2 * (select points from public.point_values where key = 'trip_report'),
    format('FAIL: B should have two trip reports'' worth of points, has %s', n);
  assert (select event_id from public.points_ledger where report_id = '00000000-0000-4000-8000-0000000001a1')
    = '00000000-0000-4000-8000-0000000000e1', 'FAIL: r1''s points should be on e1';
end $$;

-- ---------------------------------------------------------------------------
-- D: seeing, unread dots, points of others
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.trip_report_photos where report_id = '00000000-0000-4000-8000-0000000001a2';
  assert n = 0, 'FAIL: D saw a secret report''s photos';
  select count(*) into n from public.points_ledger where report_id = '00000000-0000-4000-8000-0000000001a2';
  assert n = 0, 'FAIL: D saw points for a secret report';
  select count(*) into n from public.points_ledger where report_id = '00000000-0000-4000-8000-0000000001a3';
  assert n = 1, 'FAIL: D should see C''s points for r3';

  -- New to D: r1 and r3; not the secret one.
  assert exists (select 1 from public.my_unread() where place = 'report' and place_id = '00000000-0000-4000-8000-0000000001a1'),
    'FAIL: r1 should be new to D';
  assert not exists (select 1 from public.my_unread() where place = 'report' and place_id = '00000000-0000-4000-8000-0000000001a2'),
    'FAIL: D was told about a secret report';
  perform public.mark_seen('report', '00000000-0000-4000-8000-0000000001a1');
  assert not exists (select 1 from public.my_unread() where place = 'report' and place_id = '00000000-0000-4000-8000-0000000001a1'),
    'FAIL: r1 should be seen by D now';
  begin
    perform public.mark_seen('report', '00000000-0000-4000-8000-0000000001a2');
    raise exception 'FAIL: D marked a secret report seen';
  exception when insufficient_privilege then null;
  end;
end $$;

-- A comment from C after D looked (stamped later than D's look).
reset role;
insert into public.trip_report_comments (report_id, author_id, body, created_at)
  values ('00000000-0000-4000-8000-0000000001a1', '00000000-0000-4000-8000-00000000000c', 'Test later', clock_timestamp() + interval '1 minute');
set local role authenticated;

do $$
begin
  assert exists (select 1 from public.my_unread() where place = 'report' and place_id = '00000000-0000-4000-8000-0000000001a1'),
    'FAIL: a new comment should make r1 new to D again';
end $$;

-- ---------------------------------------------------------------------------
-- A (admin): edits and deletes others' comments
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
declare n int;
begin
  with d as (delete from public.trip_report_comments
    where id = '00000000-0000-4000-8000-0000000002a1' returning 1) select count(*) into n from d;
  assert n = 1, 'FAIL: the admin could not delete C''s comment';
  with u as (update public.trip_reports set rating = 5
    where id = '00000000-0000-4000-8000-0000000001a1' returning 1) select count(*) into n from u;
  assert n = 1, 'FAIL: the admin could not edit r1';
  -- Not in the secret circle: can't see r2, so can't touch it.
  with u as (update public.trip_reports set rating = 1
    where id = '00000000-0000-4000-8000-0000000001a2' returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: the admin edited a secret report';
end $$;

-- ---------------------------------------------------------------------------
-- Reports follow their events
-- ---------------------------------------------------------------------------
reset role;

do $$
begin
  -- e1 moves into the secret circle: r1 goes with it.
  update public.events set circle_id = '00000000-0000-4000-8000-0000000000c1'
    where id = '00000000-0000-4000-8000-0000000000e1';
  assert (select circle_id from public.trip_reports where id = '00000000-0000-4000-8000-0000000001a1')
    = '00000000-0000-4000-8000-0000000000c1', 'FAIL: r1 should follow e1 into the circle';

  -- e2 is deleted: r2 stays, in the same circle, without the event.
  delete from public.events where id = '00000000-0000-4000-8000-0000000000e2';
  assert (select event_id is null and circle_id = '00000000-0000-4000-8000-0000000000c1'
          from public.trip_reports where id = '00000000-0000-4000-8000-0000000001a2'),
    'FAIL: r2 should stay in its circle when its event is deleted';
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
begin
  assert not exists (select 1 from public.trip_reports where id = '00000000-0000-4000-8000-0000000001a1'),
    'FAIL: D still sees r1 after e1 moved into a secret circle';
end $$;

reset role;
select 'All trip report tests passed' as result;

rollback;
