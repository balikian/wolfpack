-- Spot tests. Run after the spots migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It works
-- inside one transaction and rolls everything back.
--
--   * Every check passed: the editor shows one row, "All spot tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin, in no circles
--   B  in Test Mushroom Crew (secret); added both spots
--   C  in Test Mushroom Crew
--   D  in Test Fishing (open) only
--   E  deactivated, still listed in Test Mushroom Crew
-- Spots: S1 (Test Mushroom Crew) and S2 (Everyone), both added by B.
-- Offline key F1: used by B, then by D.
--
-- Real spots may exist too (someone in the pack sharing with Everyone, say),
-- so counts look only at the test's spots: the ones B and D added.

begin;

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
  ('00000000-0000-4000-8000-0000000000c1', 'Test Mushroom Crew', 'secret'),
  ('00000000-0000-4000-8000-0000000000c2', 'Test Fishing', 'open');

insert into public.circle_members (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b'),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000c'),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000e'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000d');

insert into public.spots (id, circle_id, created_by, kind, name, lat, lng) values
  ('00000000-0000-4000-8000-0000000005a1', '00000000-0000-4000-8000-0000000000c1',
   '00000000-0000-4000-8000-00000000000b', 'mushrooms', 'Test chanterelle patch', 47.51, -121.72),
  ('00000000-0000-4000-8000-0000000005a2', null,
   '00000000-0000-4000-8000-00000000000b', 'swimming', 'Test swimming hole', 47.49, -121.79);

set local role authenticated;

-- ---------------------------------------------------------------------------
-- B: adds spots for Everyone or their own circle, with a pin, as themselves
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.spots where created_by in ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000d');
  assert n = 2, 'FAIL: B should see both spots, saw ' || n;

  insert into public.spots (circle_id, created_by, kind, name, notes, lat, lng, good_months) values
    ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b',
     'berries', 'Test huckleberries', 'Late August', 46.9, -121.5, '{8,9}'),
    (null, '00000000-0000-4000-8000-00000000000b', 'viewpoint', 'Test viewpoint', null, 47.0, -121.0, '{}');

  begin
    insert into public.spots (circle_id, created_by, name, lat, lng) values
      ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000b', 'Test x', 47, -121);
    raise exception 'FAIL: B added a spot to a circle they aren''t in';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, name, lat, lng) values
      (null, '00000000-0000-4000-8000-00000000000c', 'Test x', 47, -121);
    raise exception 'FAIL: B added a spot as C';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, name, lat, lng, created_at) values
      (null, '00000000-0000-4000-8000-00000000000b', 'Test x', 47, -121, now() - interval '1 year');
    raise exception 'FAIL: B chose a spot''s time';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.spots (id, circle_id, created_by, name, lat, lng) values
      (gen_random_uuid(), null, '00000000-0000-4000-8000-00000000000b', 'Test x', 47, -121);
    raise exception 'FAIL: B chose a spot''s id';
  exception when insufficient_privilege then null;
  end;

  -- Shape: a pin is required and must be on the globe; names, notes and kinds are checked.
  begin
    insert into public.spots (circle_id, created_by, name) values
      (null, '00000000-0000-4000-8000-00000000000b', 'Test no pin');
    raise exception 'FAIL: a spot without a pin was saved';
  exception when not_null_violation then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, name, lng) values
      (null, '00000000-0000-4000-8000-00000000000b', 'Test half pin', -121);
    raise exception 'FAIL: a spot without a latitude was saved';
  exception when not_null_violation then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, name, lat) values
      (null, '00000000-0000-4000-8000-00000000000b', 'Test half pin', 47);
    raise exception 'FAIL: a spot without a longitude was saved';
  exception when not_null_violation then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, name, lat, lng) values
      (null, '00000000-0000-4000-8000-00000000000b', 'Test x', 91, -121);
    raise exception 'FAIL: a latitude of 91 was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, name, lat, lng) values
      (null, '00000000-0000-4000-8000-00000000000b', 'Test x', 47, 181);
    raise exception 'FAIL: a longitude of 181 was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, name, lat, lng) values
      (null, '00000000-0000-4000-8000-00000000000b', '   ', 47, -121);
    raise exception 'FAIL: a blank name was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, name, lat, lng) values
      (null, '00000000-0000-4000-8000-00000000000b', repeat('a', 81), 47, -121);
    raise exception 'FAIL: an 81-character name was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, name, notes, lat, lng) values
      (null, '00000000-0000-4000-8000-00000000000b', 'Test x', repeat('a', 2001), 47, -121);
    raise exception 'FAIL: notes over 2000 characters were saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, kind, name, lat, lng) values
      (null, '00000000-0000-4000-8000-00000000000b', 'treasure', 'Test x', 47, -121);
    raise exception 'FAIL: an unknown kind was saved';
  exception when check_violation then null;
  end;

  begin
    insert into public.spots (circle_id, created_by, name, lat, lng, good_months) values
      (null, '00000000-0000-4000-8000-00000000000b', 'Test x', 47, -121, '{8,13}');
    raise exception 'FAIL: a 13th month was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.spots (circle_id, created_by, name, lat, lng, good_months) values
      (null, '00000000-0000-4000-8000-00000000000b', 'Test x', 47, -121, '{0}');
    raise exception 'FAIL: a month 0 was saved';
  exception when check_violation then null;
  end;

  -- Editing their own spot, including its months.
  with u as (update public.spots set name = 'Test chanterelles', lat = 47.52, good_months = '{8,9,10,11}'
    where id = '00000000-0000-4000-8000-0000000005a1' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: B could not edit their own spot';
  assert (select good_months from public.spots where id = '00000000-0000-4000-8000-0000000005a1') = '{8,9,10,11}',
    'FAIL: the spot''s months weren''t saved';

  begin
    update public.spots set circle_id = '00000000-0000-4000-8000-0000000000c2'
      where id = '00000000-0000-4000-8000-0000000005a1';
    raise exception 'FAIL: B moved a spot into a circle they aren''t in';
  exception when insufficient_privilege then null;
  end;
  -- The same with an update that names no rows, which skips the read check.
  begin
    update public.spots set circle_id = '00000000-0000-4000-8000-0000000000c2';
    raise exception 'FAIL: B moved spots into a circle they aren''t in';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.spots set created_by = '00000000-0000-4000-8000-00000000000c'
      where id = '00000000-0000-4000-8000-0000000005a1';
    raise exception 'FAIL: B changed who added a spot';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.spots set created_at = now() - interval '1 year'
      where id = '00000000-0000-4000-8000-0000000005a1';
    raise exception 'FAIL: B changed when a spot was added';
  exception when insufficient_privilege then null;
  end;

  -- Deleting their own spot.
  with d as (delete from public.spots where name = 'Test viewpoint' returning 1) select count(*) into n from d;
  assert n = 1, 'FAIL: B could not delete their own spot';

  -- Spots saved offline carry a key; the same key can't be saved twice.
  insert into public.spots (circle_id, created_by, name, lat, lng, client_key) values
    ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b', 'Test offline', 47, -121,
     '00000000-0000-4000-8000-0000000000f1');
  begin
    insert into public.spots (circle_id, created_by, name, lat, lng, client_key) values
      ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b', 'Test offline again', 47, -121, '00000000-0000-4000-8000-0000000000f1');
    raise exception 'FAIL: the same offline spot was saved twice';
  exception when unique_violation then null;
  end;
  begin
    update public.spots set client_key = gen_random_uuid() where name = 'Test offline';
    raise exception 'FAIL: B changed a spot''s offline key';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- C (same circle): sees the circle's spots but can't edit B's
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.spots where created_by in ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000d');
  assert n = 4, 'FAIL: C should see the three circle spots and the Everyone spot, saw ' || n;

  with u as (update public.spots set name = 'Hacked' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: C edited B''s spots';

  with d as (delete from public.spots returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: C deleted B''s spots';
end $$;

-- ---------------------------------------------------------------------------
-- D (not in the circle): sees only the Everyone spot, never the circle's
-- coordinates
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.spots where created_by in ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000d');
  assert n = 1, 'FAIL: D should see only the Everyone spot, saw ' || n;

  select count(*) into n from public.spots where id = '00000000-0000-4000-8000-0000000005a1';
  assert n = 0, 'FAIL: D could read the circle''s spot';

  with u as (update public.spots set name = 'Hacked' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: D edited a spot';

  -- D can add a spot to their own circle. Reusing B's offline key is fine:
  -- keys only clash with your own spots.
  insert into public.spots (circle_id, created_by, kind, name, lat, lng, client_key) values
    ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000d', 'fishing', 'Test fishing hole', 47.6, -121.9,
     '00000000-0000-4000-8000-0000000000f1');
end $$;

-- ---------------------------------------------------------------------------
-- A (admin, in no circles): edits and deletes what they can see, nothing in
-- a secret circle they aren't in
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.spots where circle_id = '00000000-0000-4000-8000-0000000000c1';
  assert n = 0, 'FAIL: an admin outside a secret circle saw its spots';

  select count(*) into n from public.spots where circle_id = '00000000-0000-4000-8000-0000000000c2';
  assert n = 0, 'FAIL: an admin outside an open circle saw its spots';

  with u as (update public.spots set name = 'Hacked'
    where id = '00000000-0000-4000-8000-0000000005a1' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: an admin edited a spot in a secret circle they aren''t in';

  with d as (delete from public.spots
    where id = '00000000-0000-4000-8000-0000000005a1' returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: an admin deleted a spot in a secret circle they aren''t in';

  with u as (update public.spots set notes = 'Admin note'
    where id = '00000000-0000-4000-8000-0000000005a2' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: an admin could not edit an Everyone spot';

  -- An update that names no rows skips the visibility check on reading, so
  -- only the edit rule itself stops it. Checked below.
  update public.spots set notes = 'Admin sweep';

  begin
    insert into public.spots (circle_id, created_by, name, lat, lng) values
      ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000a', 'Test x', 47, -121);
    raise exception 'FAIL: an admin added a spot to a secret circle they aren''t in';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- E (deactivated): sees nothing
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.spots where created_by in ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000d');
  assert n = 0, 'FAIL: a deactivated person saw spots';

  begin
    insert into public.spots (circle_id, created_by, name, lat, lng) values
      (null, '00000000-0000-4000-8000-00000000000e', 'Test x', 47, -121);
    raise exception 'FAIL: a deactivated person added a spot';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;

do $$
begin
  assert (select count(*) from public.spots where notes = 'Admin sweep' and created_by in ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000d')) = 1,
    'FAIL: an admin''s sweeping update changed spots they can''t see (or missed the Everyone spot)';
  assert (select notes from public.spots where id = '00000000-0000-4000-8000-0000000005a2') = 'Admin sweep',
    'FAIL: the admin''s sweeping update missed the Everyone spot';
end $$;

-- Leaving a circle loses its spots right away.
delete from public.circle_members
  where circle_id = '00000000-0000-4000-8000-0000000000c1'
    and member_id = '00000000-0000-4000-8000-00000000000c';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.spots where created_by in ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000d');
  assert n = 1, 'FAIL: C still saw the circle''s spots after leaving, saw ' || n;
end $$;

reset role;

-- Deleting a circle deletes its spots and leaves the rest.
delete from public.circles where id = '00000000-0000-4000-8000-0000000000c1';

do $$
begin
  assert (select count(*) from public.spots where created_by in ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000d')) = 2,
    'FAIL: deleting a circle should leave the Everyone spot and the other circle''s spot';
  assert not exists (select 1 from public.spots where circle_id = '00000000-0000-4000-8000-0000000000c1'),
    'FAIL: deleting a circle left its spots behind';
  assert (select name from public.spots where id = '00000000-0000-4000-8000-0000000005a1') is null,
    'FAIL: the circle''s spot survived the circle';
end $$;

-- An admin's sweeping delete removes only what they can see: the Everyone
-- spot goes, Test Fishing's (a circle they aren't in) stays.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
delete from public.spots;
reset role;

do $$
begin
  assert exists (select 1 from public.spots where name = 'Test fishing hole'),
    'FAIL: an admin''s sweeping delete removed a spot in a circle they aren''t in';
  assert not exists (select 1 from public.spots where id = '00000000-0000-4000-8000-0000000005a2'),
    'FAIL: an admin''s sweeping delete missed the Everyone spot';
end $$;

select 'All spot tests passed' as result;

rollback;
