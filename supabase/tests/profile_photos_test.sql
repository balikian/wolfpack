-- Profile photo tests. Run after the profile photos migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people and file records inside one transaction, checks who can set,
-- see and remove profile photos, then rolls everything back. (No real files
-- are uploaded: the test writes the file records directly.)
--
--   * Every check passed: the editor shows one row, "All profile photo tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin
--   B  member
--   C  member
--   D  deactivated member
--
-- Test files (file name endings):
--   …a71-avatar  B's first profile photo
--   …a72-avatar  B's second
--   …a73-avatar  B's, never uploaded
--   …a74-avatar  C's
--   …a75         B's, uploaded to try as an event photo
--   …a76-avatar  B's, uploaded two days ago and never used
--
-- Real members and files exist too, so checks look only at the test's own.

begin;

-- ---------------------------------------------------------------------------
-- Setup (runs as the database owner, so row-level security doesn't apply)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000a', 'test-a@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000d', 'test-d@example.invalid', 'authenticated', 'authenticated');

insert into public.members (id, display_name, role, status) values
  ('00000000-0000-4000-8000-00000000000a', 'Test A', 'admin', 'active'),
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000d', 'Test D', 'member', 'deactivated');

insert into public.events (id, created_by, title, starts_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', 'Test party', now() + interval '1 day');

-- C's photo, already uploaded; B's never-used one from two days ago.
insert into storage.objects (bucket_id, name, metadata, created_at) values
  ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-000000000a74-avatar.jpg', '{"size": 1000}', now()),
  ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a76-avatar.jpg', '{"size": 1000}', now() - interval '2 days');
update public.members set avatar_path = '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-000000000a74-avatar.jpg'
  where id = '00000000-0000-4000-8000-00000000000c';

set local role authenticated;

-- ---------------------------------------------------------------------------
-- B: uploads and sets a profile photo
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  insert into storage.objects (bucket_id, name, metadata) values
    ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a71-avatar.jpg', '{"size": 1000}'),
    ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a72-avatar.jpg', '{"size": 1000}'),
    ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a75.jpg', '{"size": 1000}'),
    ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a75-thumb.jpg', '{"size": 1000}');

  begin
    insert into storage.objects (bucket_id, name, metadata) values
      ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-000000000a79-avatar.jpg', '{"size": 1}');
    raise exception 'FAIL: B uploaded a profile photo into C''s folder';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name, metadata) values
      ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a79-face.jpg', '{"size": 1}');
    raise exception 'FAIL: B uploaded a file with a name the app doesn''t use';
  exception when insufficient_privilege then null;
  end;

  with u as (update public.members set avatar_path = '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a71-avatar.jpg'
    where id = '00000000-0000-4000-8000-00000000000b' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: B cannot set their own profile photo';

  begin
    update public.members set avatar_path = '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-000000000a74-avatar.jpg'
      where id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: B used C''s photo as their own';
  exception when check_violation then null;
  end;
  begin
    update public.members set avatar_path = '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a75.jpg'
      where id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: B used a file not named as a profile photo';
  exception when check_violation then null;
  end;
  begin
    update public.members set avatar_path = '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a73-avatar.jpg'
      where id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: B set a profile photo that was never uploaded';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  -- C's photo is someone's profile photo, so B (a member) sees it; B's own
  -- photo too; B's spare upload isn't anyone's, so it stays hidden.
  assert exists (select 1 from storage.objects where name = '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-000000000a74-avatar.jpg'),
    'FAIL: B cannot see C''s profile photo';

  -- C changing C's photo, or B's: no rows.
  with u as (update public.members set avatar_path = null
    where id = '00000000-0000-4000-8000-00000000000c' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: B removed C''s profile photo';

  -- A profile photo's file can't be used as an event photo too.
  begin
    insert into public.photos (event_id, uploaded_by, path, thumb_path, width, height) values
      ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b',
       '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a72-avatar.jpg',
       '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a75-thumb.jpg', 1, 1);
    raise exception 'FAIL: B added a profile photo''s file as an event photo';
  exception when check_violation then null;
  end;

  -- B removing a photo of their own isn't an admin power.
  begin
    perform public.remove_avatar('00000000-0000-4000-8000-00000000000c');
    raise exception 'FAIL: B (not an admin) removed C''s profile photo';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- C: another member
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  assert exists (select 1 from storage.objects where name = '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a71-avatar.jpg'),
    'FAIL: C cannot see B''s profile photo';
  assert not exists (select 1 from storage.objects where name = '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a72-avatar.jpg'),
    'FAIL: C can see a file B uploaded but hasn''t made their profile photo';
  with u as (update public.members set avatar_path = null
    where id = '00000000-0000-4000-8000-00000000000b' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: C removed B''s profile photo';
end $$;

-- ---------------------------------------------------------------------------
-- D: deactivated
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
begin
  assert not exists (select 1 from storage.objects where name like '%-avatar.jpg' and name like '00000000-0000-4000-8000-00000000000_/%'),
    'FAIL: D (deactivated) can see profile photos';
end $$;

-- ---------------------------------------------------------------------------
-- B: changes their photo, then tries to go back to the old one
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  with u as (update public.members set avatar_path = '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a72-avatar.jpg'
    where id = '00000000-0000-4000-8000-00000000000b' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: B cannot change their profile photo';
  -- The first one is in the trash now, so it can't come back.
  begin
    update public.members set avatar_path = '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a71-avatar.jpg'
      where id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: B went back to a photo already queued for deletion';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- A: admin takes C's photo down
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
begin
  assert public.remove_avatar('00000000-0000-4000-8000-00000000000c'), 'FAIL: admin A cannot remove C''s profile photo';
  assert not public.remove_avatar('00000000-0000-4000-8000-00000000000c'), 'FAIL: removing a photo that''s already gone should say so';
  assert (select avatar_path from public.members where id = '00000000-0000-4000-8000-00000000000c') is null,
    'FAIL: C still has a profile photo after the admin removed it';
  -- Admins only take photos down; putting one up is the member's own.
  begin
    update public.members set avatar_path = '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-000000000a76-avatar.jpg'
      where id = '00000000-0000-4000-8000-00000000000b';
    if found then raise exception 'FAIL: admin A changed B''s profile photo'; end if;
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- The trash and cleanup (as the owner)
-- ---------------------------------------------------------------------------
reset role;

do $$
begin
  assert exists (select 1 from public.storage_trash where name like '%000000000a71-avatar.jpg'),
    'FAIL: B''s replaced photo wasn''t queued for deletion';
  assert exists (select 1 from public.storage_trash where name like '%000000000a74-avatar.jpg'),
    'FAIL: C''s removed photo wasn''t queued for deletion';
  assert not exists (select 1 from public.storage_trash where name like '%000000000a72-avatar.jpg'),
    'FAIL: B''s current photo was queued for deletion';

  -- An old upload nobody uses goes; an old one that's B's current photo stays.
  update storage.objects set created_at = now() - interval '2 days' where name like '%000000000a72-avatar.jpg';
  assert exists (select 1 from public.photo_files_to_delete() f where f like '%000000000a76-avatar.jpg'),
    'FAIL: the cleanup list misses an old profile photo upload nobody uses';
  assert not exists (select 1 from public.photo_files_to_delete() f where f like '%000000000a72-avatar.jpg'),
    'FAIL: the cleanup list includes someone''s current profile photo';

  -- A member deleted outright takes their photo along.
  delete from auth.users where id = '00000000-0000-4000-8000-00000000000b';
  assert exists (select 1 from public.storage_trash where name like '%000000000a72-avatar.jpg'),
    'FAIL: a deleted member''s profile photo wasn''t queued for deletion';
end $$;

select 'All profile photo tests passed' as result;

rollback;
