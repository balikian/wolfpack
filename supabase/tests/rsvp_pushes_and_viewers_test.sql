-- Answer pushes and "who's seen it" tests. Run after the
-- rsvp_pushes_and_viewers migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people and an event inside one transaction, checks who can see who
-- has opened the event, then rolls everything back.
--
--   * Every check passed: the editor shows one row, "All answer push and viewer tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin
--   B  member; made e1
--   C  member
--   D  member
--   E  deactivated member (opened e1 before they were deactivated)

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

insert into public.events (id, created_by, circle_id, kind, title, starts_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', null, 'hike', 'Test hike',
   now() + interval '1 day');

insert into public.last_seen (member_id, place, place_id, seen_at) values
  ('00000000-0000-4000-8000-00000000000e', 'event', '00000000-0000-4000-8000-0000000000e1', now() - interval '1 hour');

insert into public.notification_settings (member_id) values ('00000000-0000-4000-8000-00000000000c');
do $$
begin
  assert (select push_rsvps from public.notification_settings where member_id = '00000000-0000-4000-8000-00000000000c'),
    'FAIL: answer pushes should start on';
end $$;

set local role authenticated;

-- ---------------------------------------------------------------------------
-- C, then D, open the event; B (its maker) opens it too
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
select public.mark_seen('event', '00000000-0000-4000-8000-0000000000e1');

-- C turns answer pushes off.
update public.notification_settings set push_rsvps = false where member_id = '00000000-0000-4000-8000-00000000000c';
do $$
begin
  assert not (select push_rsvps from public.notification_settings where member_id = '00000000-0000-4000-8000-00000000000c'),
    'FAIL: C could not turn answer pushes off';
  -- C hasn't made anything: sees nobody.
  assert not exists (select 1 from public.event_viewers('00000000-0000-4000-8000-0000000000e1')),
    'FAIL: C sees who opened an event C did not make';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);
select public.mark_seen('event', '00000000-0000-4000-8000-0000000000e1');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
select public.mark_seen('event', '00000000-0000-4000-8000-0000000000e1');

do $$
declare ids uuid[];
begin
  select array_agg(member_id) into ids from public.event_viewers('00000000-0000-4000-8000-0000000000e1');
  -- D opened it last, so D comes first; not B (the maker), not E (deactivated).
  assert ids = array['00000000-0000-4000-8000-00000000000d', '00000000-0000-4000-8000-00000000000c']::uuid[],
    format('FAIL: B should see D then C, sees %s', ids);
  -- last_seen itself stays private.
  assert (select count(*) from public.last_seen where place = 'event'
          and place_id = '00000000-0000-4000-8000-0000000000e1') = 1,
    'FAIL: B can read other people''s last_seen rows';
end $$;

-- ---------------------------------------------------------------------------
-- A, an admin, didn't make it: sees nobody
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
do $$
begin
  assert not exists (select 1 from public.event_viewers('00000000-0000-4000-8000-0000000000e1')),
    'FAIL: an admin sees who opened someone else''s event';
end $$;

-- ---------------------------------------------------------------------------
-- Not signed in: can't call it
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
do $$
begin
  perform public.event_viewers('00000000-0000-4000-8000-0000000000e1');
  raise exception 'FAIL: anon called event_viewers';
exception when insufficient_privilege then null;
end $$;

reset role;
select 'All answer push and viewer tests passed' as result;

rollback;
