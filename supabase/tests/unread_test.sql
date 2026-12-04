-- Unread dots tests. Run after the unread migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, circles, events and messages inside one transaction, checks
-- what each person is told is new, then rolls everything back.
--
--   * Every check passed: the editor shows one row, "All unread tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people (all joined at the start of the test):
--   A  admin; in no circles
--   B  member; in Test Mushroom Crew (secret) and Test Party Planners (open)
--   C  member; in no circles
--   D  deactivated member; still listed in Test Mushroom Crew
--   E  has a sign-in account but no members row
--
-- Test events:
--   e1  Everyone, by B
--   e2  Test Mushroom Crew (secret), by B
--   e3  Everyone, by C
--   e5  Everyone, by B, started 20 days ago (too old to show as new)
--   e6  Test Party Planners (open), by B
--
-- Test messages: Everyone room by B; a deleted one in the Everyone room by A;
-- Test Mushroom Crew's room by D; Test Party Planners' room by B; e2's room
-- by B.
--
-- Everything the test makes is stamped after its people joined, and real
-- rows are older than that, so real data never shows as new to them. Checks
-- still look only at the test's own events and circles (and the Everyone
-- room).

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
  ('00000000-0000-4000-8000-00000000000d', 'Test D', 'member', 'deactivated');

-- B has a baseline row; the others fall back to when they joined.
insert into public.last_seen (member_id, place, seen_at) values
  ('00000000-0000-4000-8000-00000000000b', 'baseline', now());

insert into public.circles (id, name, kind) values
  ('00000000-0000-4000-8000-0000000000c1', 'Test Mushroom Crew', 'secret'),
  ('00000000-0000-4000-8000-0000000000c2', 'Test Party Planners', 'open');

insert into public.circle_members (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b'),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000d'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000b');

insert into public.events (id, circle_id, created_by, title, starts_at, created_at, updated_at) values
  ('00000000-0000-4000-8000-0000000000e1', null, '00000000-0000-4000-8000-00000000000b',
   'Test Everyone hike', now() + interval '1 day', clock_timestamp(), clock_timestamp()),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b',
   'Test secret foray', now() + interval '2 days', clock_timestamp(), clock_timestamp()),
  ('00000000-0000-4000-8000-0000000000e3', null, '00000000-0000-4000-8000-00000000000c',
   'Test C picnic', now() + interval '3 days', clock_timestamp(), clock_timestamp()),
  ('00000000-0000-4000-8000-0000000000e5', null, '00000000-0000-4000-8000-00000000000b',
   'Test long ago', now() - interval '20 days', clock_timestamp(), clock_timestamp()),
  ('00000000-0000-4000-8000-0000000000e6', '00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000b',
   'Test planners meeting', now() + interval '1 day', clock_timestamp(), clock_timestamp());

insert into public.chat_messages (room, circle_id, event_id, author_id, body, created_at, deleted_at) values
  ('everyone', null, null, '00000000-0000-4000-8000-00000000000b', 'Test hello', clock_timestamp(), null),
  ('everyone', null, null, '00000000-0000-4000-8000-00000000000a', '', clock_timestamp(), clock_timestamp()),
  ('circle', '00000000-0000-4000-8000-0000000000c1', null, '00000000-0000-4000-8000-00000000000d',
   'Test secret note', clock_timestamp(), null),
  ('circle', '00000000-0000-4000-8000-0000000000c2', null, '00000000-0000-4000-8000-00000000000b',
   'Test planners note', clock_timestamp(), null),
  ('event', null, '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b',
   'Test foray plan', clock_timestamp(), null);

-- Is this place new for the signed-in person? (Temporary; gone at rollback.)
create function pg_temp.is_new(what text, what_id uuid default null) returns boolean
language sql as $$
  select exists (
    select 1 from public.my_unread() u
    where u.place = what and u.place_id is not distinct from what_id
  );
$$;

-- How many of the test's places are new for the signed-in person.
create function pg_temp.new_count() returns int
language sql as $$
  select count(*)::int from public.my_unread() u
  where u.place = 'everyone'
     or u.place_id::text like '00000000-0000-4000-8000-0000000000__';
$$;

-- From here on, act as a signed-in user. Only the "sub" claim changes.
set local role authenticated;

-- ---------------------------------------------------------------------------
-- E: signed in, but not a member
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.my_unread()) = 0, 'FAIL: E (no members row) is told something is new';
  begin
    perform public.mark_seen('everyone');
    raise exception 'FAIL: E (no members row) marked the Everyone room seen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mark_seen('baseline');
    raise exception 'FAIL: E (no members row) set a baseline';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- D: deactivated, still listed in the secret circle
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.my_unread()) = 0, 'FAIL: D (deactivated) is told something is new';
  assert (select count(*) from public.last_seen) = 0, 'FAIL: D (deactivated) can read last_seen rows';
  begin
    perform public.mark_seen('circle', '00000000-0000-4000-8000-0000000000c1');
    raise exception 'FAIL: D (deactivated) marked the secret circle seen';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- C: member in no circles
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
begin
  assert pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e1'), 'FAIL: C is not told about B''s new event';
  assert pg_temp.is_new('everyone'), 'FAIL: C is not told about B''s Everyone message';
  assert not pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e2'),
    'FAIL: C is told about an event in a secret circle they are not in';
  assert not pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e3'), 'FAIL: C''s own event shows as new to C';
  assert not pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e5'), 'FAIL: an event from 20 days ago shows as new';
  assert not pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e6'),
    'FAIL: C is told about an open circle''s event without being in the circle';
  assert not pg_temp.is_new('circle', '00000000-0000-4000-8000-0000000000c1'), 'FAIL: C is told about a secret circle''s chat';
  assert not pg_temp.is_new('circle', '00000000-0000-4000-8000-0000000000c2'),
    'FAIL: C is told about an open circle''s chat without being in the circle';
  assert pg_temp.new_count() = 2, 'FAIL: C should have exactly two new things (e1 and the Everyone room)';

  -- Only their own rows, and only through mark_seen.
  assert not exists (select 1 from public.last_seen where member_id <> '00000000-0000-4000-8000-00000000000c'),
    'FAIL: C can read someone else''s last_seen rows';
  begin
    insert into public.last_seen (member_id, place) values ('00000000-0000-4000-8000-00000000000c', 'baseline');
    raise exception 'FAIL: C wrote a last_seen row directly';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.last_seen set seen_at = now() + interval '1 year';
    raise exception 'FAIL: C changed last_seen rows directly';
  exception when insufficient_privilege then null;
  end;

  -- mark_seen refuses places C can't see, and malformed places.
  begin
    perform public.mark_seen('event', '00000000-0000-4000-8000-0000000000e2');
    raise exception 'FAIL: C marked a secret circle''s event seen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mark_seen('circle', '00000000-0000-4000-8000-0000000000c1');
    raise exception 'FAIL: C marked a secret circle seen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mark_seen('circle', '00000000-0000-4000-8000-0000000000c2');
    raise exception 'FAIL: C marked an open circle seen without being in it';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mark_seen('everyone', '00000000-0000-4000-8000-0000000000e1');
    raise exception 'FAIL: mark_seen took an id for the Everyone room';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mark_seen('event');
    raise exception 'FAIL: mark_seen took an event with no id';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mark_seen('baseline', '00000000-0000-4000-8000-0000000000e1');
    raise exception 'FAIL: mark_seen took an id for the baseline';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mark_seen('rave', '00000000-0000-4000-8000-0000000000e1');
    raise exception 'FAIL: mark_seen took an unknown kind of place';
  exception when insufficient_privilege then null;
  end;

  -- Looking clears the dot, and looking again just moves the time.
  perform public.mark_seen('event', '00000000-0000-4000-8000-0000000000e1');
  assert not pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e1'), 'FAIL: e1 is still new after C looked';
  perform public.mark_seen('everyone');
  perform public.mark_seen('everyone');
  assert not pg_temp.is_new('everyone'), 'FAIL: the Everyone room is still new after C looked';
  assert pg_temp.new_count() = 0, 'FAIL: C still has new things after looking at everything';
  assert (select count(*) from public.last_seen) = 2, 'FAIL: C should have exactly two last_seen rows';
end $$;

-- ---------------------------------------------------------------------------
-- A: admin, in no circles
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
begin
  assert pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e1'), 'FAIL: A is not told about e1';
  assert pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e3'), 'FAIL: A is not told about e3';
  assert pg_temp.is_new('everyone'), 'FAIL: A is not told about the Everyone room';
  assert not pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e2'),
    'FAIL: admin A is told about a secret circle''s event without being in it';
  assert not pg_temp.is_new('circle', '00000000-0000-4000-8000-0000000000c1'),
    'FAIL: admin A is told about a secret circle''s chat without being in it';
  assert pg_temp.new_count() = 3, 'FAIL: A should have exactly three new things';
  assert not exists (select 1 from public.last_seen where member_id <> '00000000-0000-4000-8000-00000000000a'),
    'FAIL: admin A can read someone else''s last_seen rows';
  begin
    perform public.mark_seen('circle', '00000000-0000-4000-8000-0000000000c1');
    raise exception 'FAIL: admin A marked a secret circle seen without being in it';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- B: in the secret circle and the open circle; made most of the test's things
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
begin
  assert pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e3'), 'FAIL: B is not told about C''s event';
  assert pg_temp.is_new('circle', '00000000-0000-4000-8000-0000000000c1'), 'FAIL: B is not told about D''s message in the secret circle';
  assert not pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e1'), 'FAIL: B''s own event shows as new to B';
  assert not pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e2'),
    'FAIL: B''s own message in their own event shows as new';
  assert not pg_temp.is_new('circle', '00000000-0000-4000-8000-0000000000c2'), 'FAIL: B''s own circle message shows as new';
  assert not pg_temp.is_new('everyone'), 'FAIL: B''s own message or a deleted message shows as new';
  assert pg_temp.new_count() = 2, 'FAIL: B should have exactly two new things';

  perform public.mark_seen('circle', '00000000-0000-4000-8000-0000000000c1');
  perform public.mark_seen('event', '00000000-0000-4000-8000-0000000000e3');
  assert pg_temp.new_count() = 0, 'FAIL: B still has new things after looking';
end $$;

-- Others act after B looked. (As the owner, to set the times.)
reset role;
insert into public.event_rsvps (event_id, member_id, status, updated_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', 'going', clock_timestamp()),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-00000000000a', 'going', clock_timestamp());
insert into public.chat_messages (room, circle_id, event_id, author_id, body, created_at) values
  ('circle', '00000000-0000-4000-8000-0000000000c1', null, '00000000-0000-4000-8000-00000000000d',
   'Test second note', clock_timestamp()),
  ('event', null, '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000d',
   'Test count me in', clock_timestamp()),
  ('event', null, '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b',
   'Test bring water', clock_timestamp());
set local role authenticated;

do $$
begin
  assert pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e1'), 'FAIL: B is not told about an answer on their event';
  assert not pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e3'),
    'FAIL: an answer on someone else''s event shows as new to B';
  assert pg_temp.is_new('circle', '00000000-0000-4000-8000-0000000000c1'), 'FAIL: a newer circle message isn''t new to B';
  assert pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e2'), 'FAIL: a message in B''s event chat isn''t new to B';

  -- Leaving the secret circle hides its chat and its events at once.
  delete from public.circle_members
    where circle_id = '00000000-0000-4000-8000-0000000000c1'
      and member_id = '00000000-0000-4000-8000-00000000000b';
  assert not pg_temp.is_new('circle', '00000000-0000-4000-8000-0000000000c1'),
    'FAIL: B is still told about the secret circle after leaving it';
  assert not pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e2'),
    'FAIL: B is still told about the secret circle''s event after leaving it';

  -- The baseline marks everything seen.
  assert pg_temp.new_count() = 1, 'FAIL: B should have exactly one new thing left (e1)';
  perform public.mark_seen('baseline');
  assert pg_temp.new_count() = 0, 'FAIL: B still has new things after marking everything seen';
end $$;

-- ---------------------------------------------------------------------------
-- C again: going to B's event e1, which C had already looked at
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
begin
  assert pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e1'),
    'FAIL: C, going to e1, is not told about a new message in its chat';
  assert pg_temp.is_new('event', '00000000-0000-4000-8000-0000000000e3'),
    'FAIL: C is not told about an answer on their own event';
  assert pg_temp.new_count() = 2, 'FAIL: C should have exactly two new things (e1 and e3)';
end $$;

select 'All unread tests passed' as result;

rollback;
