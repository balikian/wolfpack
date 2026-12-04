-- Profile tests. Run after the member_pack_names migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people inside one transaction, checks the rules, then rolls
-- everything back.
--
--   * Every check passed: the editor shows one row, "All profile tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people: B and C are members; D is deactivated. Test pack names start
-- with "Test Pack" so they can't clash with real ones.

begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000d', 'test-d@example.invalid', 'authenticated', 'authenticated');

insert into public.members (id, display_name, role, status) values
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000d', 'Test D', 'member', 'deactivated');

set local role authenticated;

-- B: edits their own name and phone; phones must be real phone numbers.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare
  n int;
  bad text;
begin
  with u as (update public.members set display_name = 'Bee', phone = '(206) 555-0123'
    where id = '00000000-0000-4000-8000-00000000000b' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: B could not edit their own name and phone';

  with u as (update public.members set phone = '+44 20 7946 0958'
    where id = '00000000-0000-4000-8000-00000000000b' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: a number from another country was refused';

  with u as (update public.members set phone = null
    where id = '00000000-0000-4000-8000-00000000000b' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: B could not clear their phone';

  -- US numbers must be stored as (206) 555-0123 and be real US numbers;
  -- others start with + and have 7 to 15 digits.
  foreach bad in array array[
    '20631020555',          -- one digit too many
    '2065550123',           -- not in the stored style
    '206.555.0123',
    '(206) 555-01234',
    'call (206) 555-0123',  -- text around the number
    '(106) 555-0123',       -- area codes don't start with 0 or 1
    '(206) 155-0123',       -- nor do exchanges
    'javascript:alert(1)',
    '+44 20',               -- too few digits
    '+1234567890123456',    -- too many digits
    '+44 20 7946 0958' || repeat(' ', 10),  -- over 25 characters
    '+44+20+7946+0958',
    '+44 20 7946 0958 x12'
  ] loop
    begin
      update public.members set phone = bad
        where id = '00000000-0000-4000-8000-00000000000b';
      raise exception 'FAIL: the phone "%" was saved', bad;
    exception when check_violation then null;
    end;
  end loop;

  begin
    update public.members set display_name = '   '
      where id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: a blank name was saved';
  exception when check_violation then null;
  end;

  -- Role and status aren't B's to change.
  begin
    update public.members set role = 'admin'
      where id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: B made themselves an admin';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.members set status = 'deactivated'
      where id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'FAIL: B was allowed to try changing C''s status';
  exception when insufficient_privilege then null;
  end;

  -- Someone else's profile: nothing changes.
  with u as (update public.members set display_name = 'Hacked', phone = '(206) 555-0199'
    where id = '00000000-0000-4000-8000-00000000000c' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: B edited C''s profile';

  update public.members set phone = '(206) 555-0123'
    where id = '00000000-0000-4000-8000-00000000000b';

  -- Pack names: B picks one, can clear it and pick again; it must be tidy.
  update public.members set pack_name = 'Test Pack Air Wolf' where id = '00000000-0000-4000-8000-00000000000b';
  update public.members set pack_name = null where id = '00000000-0000-4000-8000-00000000000b';
  update public.members set pack_name = 'Test Pack Air Wolf' where id = '00000000-0000-4000-8000-00000000000b';
  begin
    update public.members set pack_name = '   ' where id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: a blank pack name was saved';
  exception when check_violation then null;
  end;
  begin
    update public.members set pack_name = '' where id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: an empty pack name was saved';
  exception when check_violation then null;
  end;
  begin
    update public.members set pack_name = ' Test Pack Padded ' where id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: a pack name with spaces at the ends was saved';
  exception when check_violation then null;
  end;
  begin
    update public.members set pack_name = 'Test Pack ' || repeat('a', 31) where id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: a 41-character pack name was saved';
  exception when check_violation then null;
  end;
  with u as (update public.members set pack_name = 'Test Pack Hacked'
    where id = '00000000-0000-4000-8000-00000000000c' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: B changed C''s pack name';
end $$;

-- C: sees B's phone, since it's shared with the pack.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
begin
  assert (select phone from public.members where id = '00000000-0000-4000-8000-00000000000b')
    = '(206) 555-0123', 'FAIL: C could not see B''s phone';
  assert (select pack_name from public.members where id = '00000000-0000-4000-8000-00000000000b')
    = 'Test Pack Air Wolf', 'FAIL: C could not see B''s pack name';

  -- B's pack name is taken, whatever the capitals.
  begin
    update public.members set pack_name = 'test pack AIR WOLF' where id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'FAIL: C took B''s pack name';
  exception when unique_violation then null;
  end;
  update public.members set pack_name = 'Test Pack Fire Wolf' where id = '00000000-0000-4000-8000-00000000000c';
end $$;

-- D: deactivated people can't edit their profile or read anyone's.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
declare n int;
begin
  with u as (update public.members set display_name = 'Back again', phone = '(206) 555-0144'
    where id = '00000000-0000-4000-8000-00000000000d' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: a deactivated person edited their profile';

  with u as (update public.members set pack_name = 'Test Pack Ghost'
    where id = '00000000-0000-4000-8000-00000000000d' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: a deactivated person set a pack name';

  select count(*) into n from public.members where phone is not null;
  assert n = 0, 'FAIL: a deactivated person could read phone numbers';
end $$;

reset role;

do $$
begin
  assert (select display_name from public.members where id = '00000000-0000-4000-8000-00000000000c')
    = 'Test C', 'FAIL: C''s name was changed';
  assert (select display_name from public.members where id = '00000000-0000-4000-8000-00000000000d')
    = 'Test D', 'FAIL: D''s name was changed';
  assert (select role from public.members where id = '00000000-0000-4000-8000-00000000000b')
    = 'member', 'FAIL: B''s role was changed';
  assert (select pack_name from public.members where id = '00000000-0000-4000-8000-00000000000c')
    = 'Test Pack Fire Wolf', 'FAIL: C could not pick a pack name';
  assert (select pack_name from public.members where id = '00000000-0000-4000-8000-00000000000d') is null,
    'FAIL: D''s pack name was set';
end $$;

select 'All profile tests passed' as result;

rollback;
