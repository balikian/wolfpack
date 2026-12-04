-- Ask-to-join tests. Run after the circle_join_requests migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It works
-- inside one transaction and rolls everything back.
--
--   * Every check passed: the editor shows one row, "All ask-to-join tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin, in no circles
--   B  manager of Test Open (open) and Test Secret (secret)
--   C  member of Test Open
--   D  asks to join
--   E  another member, in no circles
--   F  deactivated
-- Test Open Two is open and has no managers.
--
-- Real requests may exist too, so counts that could see them (an admin's,
-- or the checks run as the database owner) look only at the test circles.

begin;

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
  ('00000000-0000-4000-8000-00000000000e', 'Test E', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000f', 'Test F', 'member', 'deactivated');

insert into public.circles (id, name, kind) values
  ('00000000-0000-4000-8000-0000000000c1', 'Test Open', 'open'),
  ('00000000-0000-4000-8000-0000000000c2', 'Test Open Two', 'open'),
  ('00000000-0000-4000-8000-0000000000c3', 'Test Secret', 'secret');

insert into public.circle_members (circle_id, member_id, is_manager) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b', true),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000c', false),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-00000000000b', true);

-- F asked before being deactivated.
insert into public.circle_join_requests (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000f');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- D: asks to join open circles, only for themselves
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
declare n int;
begin
  -- A request D could otherwise make, so only the time is refused.
  begin
    insert into public.circle_join_requests (circle_id, member_id, created_at) values
      ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000d', now() - interval '1 year');
    raise exception 'FAIL: D chose a request''s time';
  exception when insufficient_privilege then null;
  end;

  insert into public.circle_join_requests (circle_id, member_id) values
    ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000d'),
    ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000d');

  select count(*) into n from public.circle_join_requests;
  assert n = 2, 'FAIL: D should see exactly their own two requests, saw ' || n;

  begin
    insert into public.circle_join_requests (circle_id, member_id) values
      ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000d');
    raise exception 'FAIL: D asked to join the same circle twice';
  exception when unique_violation then null;
  end;

  begin
    insert into public.circle_join_requests (circle_id, member_id) values
      ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-00000000000d');
    raise exception 'FAIL: D asked to join a secret circle';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.circle_join_requests (circle_id, member_id) values
      ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000e');
    raise exception 'FAIL: D asked on E''s behalf';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.circle_join_requests set circle_id = '00000000-0000-4000-8000-0000000000c3'
      where member_id = '00000000-0000-4000-8000-00000000000d';
    raise exception 'FAIL: D moved a request to another circle';
  exception when insufficient_privilege then null;
  end;

  -- D can't let themselves in.
  begin
    insert into public.circle_members (circle_id, member_id) values
      ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000d');
    raise exception 'FAIL: D added themselves to the circle';
  exception when insufficient_privilege then null;
  end;

  -- Cancel and ask again.
  with d as (delete from public.circle_join_requests
    where circle_id = '00000000-0000-4000-8000-0000000000c2'
      and member_id = '00000000-0000-4000-8000-00000000000d' returning 1) select count(*) into n from d;
  assert n = 1, 'FAIL: D could not cancel their request';
  insert into public.circle_join_requests (circle_id, member_id) values
    ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000d');
end $$;

-- ---------------------------------------------------------------------------
-- C (in the circle, not a manager) and E (not in it): can't see or decline
-- other people's requests; C can't ask to join a circle they're in
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.circle_join_requests;
  assert n = 0, 'FAIL: C saw other people''s requests';

  with d as (delete from public.circle_join_requests returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: C declined other people''s requests';

  begin
    insert into public.circle_join_requests (circle_id, member_id) values
      ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000c');
    raise exception 'FAIL: C asked to join a circle they''re already in';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.circle_join_requests;
  assert n = 0, 'FAIL: E saw other people''s requests';

  with d as (delete from public.circle_join_requests returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: E declined other people''s requests';
end $$;

-- ---------------------------------------------------------------------------
-- F (deactivated): can't ask, see or cancel
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000f","role":"authenticated"}', true);

do $$
declare n int;
begin
  begin
    insert into public.circle_join_requests (circle_id, member_id) values
      ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000f');
    raise exception 'FAIL: a deactivated person asked to join';
  exception when insufficient_privilege then null;
  end;

  select count(*) into n from public.circle_join_requests;
  assert n = 0, 'FAIL: a deactivated person saw their request';

  with d as (delete from public.circle_join_requests returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: a deactivated person cancelled their request';
end $$;

-- ---------------------------------------------------------------------------
-- B (manager of Test Open): sees and approves requests for their circle only
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.circle_join_requests
    where circle_id = '00000000-0000-4000-8000-0000000000c1';
  assert n = 2, 'FAIL: B should see both requests for Test Open (D and F), saw ' || n;

  select count(*) into n from public.circle_join_requests
    where circle_id = '00000000-0000-4000-8000-0000000000c2';
  assert n = 0, 'FAIL: B saw a request for a circle they don''t manage';

  with d as (delete from public.circle_join_requests
    where circle_id = '00000000-0000-4000-8000-0000000000c2' returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: B declined a request for a circle they don''t manage';

  -- Approve D: adding them clears the request.
  insert into public.circle_members (circle_id, member_id, added_by) values
    ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000d',
     '00000000-0000-4000-8000-00000000000b');

  select count(*) into n from public.circle_join_requests
    where circle_id = '00000000-0000-4000-8000-0000000000c1'
      and member_id = '00000000-0000-4000-8000-00000000000d';
  assert n = 0, 'FAIL: approving D left their request behind';

  -- Decline F.
  with d as (delete from public.circle_join_requests
    where circle_id = '00000000-0000-4000-8000-0000000000c1'
      and member_id = '00000000-0000-4000-8000-00000000000f' returning 1) select count(*) into n from d;
  assert n = 1, 'FAIL: B could not decline a request for their circle';
end $$;

-- D is in now and can't ask again.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
begin
  assert public.is_circle_member('00000000-0000-4000-8000-0000000000c1'), 'FAIL: D is not in Test Open after approval';
  begin
    insert into public.circle_join_requests (circle_id, member_id) values
      ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000d');
    raise exception 'FAIL: D asked to join a circle they''re now in';
  exception when insufficient_privilege then null;
  end;
end $$;

-- E asks to join Test Open, for the secret check below.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);
insert into public.circle_join_requests (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000e');

-- ---------------------------------------------------------------------------
-- A (admin): sees and declines any request; making a circle secret clears
-- its requests
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
declare n int;
begin
  -- Admins see every request, real ones too, so count only the test's circles.
  select count(*) into n from public.circle_join_requests where circle_id in ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c3');
  assert n = 2, 'FAIL: A should see D''s request for Test Open Two and E''s for Test Open, saw ' || n;

  with d as (delete from public.circle_join_requests
    where circle_id = '00000000-0000-4000-8000-0000000000c2' returning 1) select count(*) into n from d;
  assert n = 1, 'FAIL: A could not decline a request for a circle with no managers';

  -- Admins can see secret circles, but still can't ask to join one.
  begin
    insert into public.circle_join_requests (circle_id, member_id) values
      ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-00000000000a');
    raise exception 'FAIL: A asked to join a secret circle';
  exception when insufficient_privilege then null;
  end;

  update public.circles set kind = 'secret' where id = '00000000-0000-4000-8000-0000000000c1';
  -- Admins see every request, real ones too, so count only the test's circles.
  select count(*) into n from public.circle_join_requests where circle_id in ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c3');
  assert n = 0, 'FAIL: making a circle secret left its requests behind';

  update public.circles set name = 'Test Open Renamed' where id = '00000000-0000-4000-8000-0000000000c2';
end $$;

reset role;

-- Renaming a circle, or saving it as open again, keeps its requests;
-- deleting a circle removes them.
insert into public.circle_join_requests (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000e');
update public.circles set name = 'Test Open Renamed Again' where id = '00000000-0000-4000-8000-0000000000c2';
update public.circles set kind = 'open' where id = '00000000-0000-4000-8000-0000000000c2';

do $$
begin
  assert (select count(*) from public.circle_join_requests where circle_id in ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c3')) = 1, 'FAIL: renaming or saving an open circle cleared its requests';
end $$;

delete from public.circles where id = '00000000-0000-4000-8000-0000000000c2';

do $$
begin
  assert (select count(*) from public.circle_join_requests where circle_id in ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c3')) = 0, 'FAIL: deleting a circle left its requests behind';
end $$;

select 'All ask-to-join tests passed' as result;

rollback;
