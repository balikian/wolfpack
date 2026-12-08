-- "Seen by" in chat tests. Run after the chat_readers migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, a circle and events inside one transaction, checks who can
-- see who has opened each room, then rolls everything back.
--
--   * Every check passed: the editor shows one row, "All chat seen-by tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin, not in the circle
--   B  member, in the circle
--   C  member, in the circle
--   D  member, left the circle (opened its chat before leaving)
--   E  deactivated member (opened Pack chat before they were deactivated)
--
-- The live database has real members who have opened Pack chat too, so
-- Pack chat checks look only at the test people (ids starting 00000000-).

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
  ('00000000-0000-4000-8000-0000000000c1', 'Test circle', 'secret');
insert into public.circle_members (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b'),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000c');

insert into public.events (id, created_by, circle_id, kind, title, starts_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', null, 'hike', 'Test hike',
   now() + interval '1 day'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b',
   '00000000-0000-4000-8000-0000000000c1', 'party', 'Test circle party', now() + interval '2 days');

-- D opened the circle and its party while still in it; E opened Pack chat
-- before being deactivated.
insert into public.last_seen (member_id, place, place_id, seen_at) values
  ('00000000-0000-4000-8000-00000000000d', 'circle', '00000000-0000-4000-8000-0000000000c1', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-00000000000d', 'event', '00000000-0000-4000-8000-0000000000e2', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-00000000000e', 'everyone', null, now() - interval '1 hour');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- People open rooms: C then A open Pack chat; C opens the circle and both
-- events; A opens the hike.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
select public.mark_seen('everyone');
select public.mark_seen('circle', '00000000-0000-4000-8000-0000000000c1');
select public.mark_seen('event', '00000000-0000-4000-8000-0000000000e1');
select public.mark_seen('event', '00000000-0000-4000-8000-0000000000e2');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
select public.mark_seen('everyone');
select public.mark_seen('event', '00000000-0000-4000-8000-0000000000e1');

-- ---------------------------------------------------------------------------
-- B, in the circle, asks about each room
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
select public.mark_seen('everyone');
do $$
declare ids uuid[];
begin
  -- Pack chat: A opened it last, then C. Not B (the caller), not E (deactivated).
  select array_agg(member_id) into ids from public.chat_readers('everyone')
    where member_id::text like '00000000-%';
  assert ids = array['00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000c']::uuid[],
    format('FAIL: B should see A then C in Pack chat, sees %s', ids);

  -- The circle: C only. D left, so D drops off.
  select array_agg(member_id) into ids from public.chat_readers('circle', '00000000-0000-4000-8000-0000000000c1');
  assert ids = array['00000000-0000-4000-8000-00000000000c']::uuid[],
    format('FAIL: B should see only C in the circle, sees %s', ids);

  -- The circle's party: C only (D left the circle).
  select array_agg(member_id) into ids from public.chat_readers('event', '00000000-0000-4000-8000-0000000000e2');
  assert ids = array['00000000-0000-4000-8000-00000000000c']::uuid[],
    format('FAIL: B should see only C on the circle party, sees %s', ids);

  -- The whole-pack hike: A then C.
  select array_agg(member_id) into ids from public.chat_readers('event', '00000000-0000-4000-8000-0000000000e1');
  assert ids = array['00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000c']::uuid[],
    format('FAIL: B should see A then C on the hike, sees %s', ids);

  -- Mixed-up arguments get nothing.
  assert not exists (select 1 from public.chat_readers('everyone', '00000000-0000-4000-8000-0000000000c1')),
    'FAIL: Pack chat with an id returned rows';
  assert not exists (select 1 from public.chat_readers('circle', null)),
    'FAIL: a circle with no id returned rows';
  assert not exists (select 1 from public.chat_readers('baseline')),
    'FAIL: baseline rows are readable';

  -- last_seen itself stays private.
  assert (select count(*) from public.last_seen where place = 'everyone'
          and member_id::text like '00000000-%') = 1,
    'FAIL: B can read other people''s last_seen rows';
end $$;

-- ---------------------------------------------------------------------------
-- Outside the circle: A (an admin) and D (who left) see nothing for it
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
do $$
begin
  assert not exists (select 1 from public.chat_readers('circle', '00000000-0000-4000-8000-0000000000c1')),
    'FAIL: an admin outside a secret circle sees who opened its chat';
  assert not exists (select 1 from public.chat_readers('event', '00000000-0000-4000-8000-0000000000e2')),
    'FAIL: an admin outside a secret circle sees who opened its event';
  -- A can still see the Pack chat (C, B).
  assert (select count(*) from public.chat_readers('everyone') where member_id::text like '00000000-%') = 2,
    'FAIL: A should see two others in Pack chat';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);
do $$
begin
  assert not exists (select 1 from public.chat_readers('circle', '00000000-0000-4000-8000-0000000000c1')),
    'FAIL: someone who left the circle sees who opened its chat';
end $$;

-- E, deactivated, sees nothing anywhere.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);
do $$
begin
  assert not exists (select 1 from public.chat_readers('everyone')),
    'FAIL: a deactivated member sees who opened Pack chat';
end $$;

-- ---------------------------------------------------------------------------
-- Not signed in: can't call it
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
do $$
begin
  perform public.chat_readers('everyone');
  raise exception 'FAIL: anon called chat_readers';
exception when insufficient_privilege then null;
end $$;

reset role;
select 'All chat seen-by tests passed' as result;

rollback;
