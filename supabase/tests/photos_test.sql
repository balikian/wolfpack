-- Photos tests. Run after the photos migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, circles, events, albums, photos and file records inside one
-- transaction, checks who can see, add and delete what, then rolls
-- everything back. (No real files are uploaded: the test writes the file
-- records directly.)
--
--   * Every check passed: the editor shows one row, "All photos tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin; in no circles
--   B  member; in Test Mushroom Crew (secret)
--   C  member; in no circles
--   D  deactivated member; still listed in Test Mushroom Crew
--   E  has a sign-in account but no members row
--
-- Test places, all made by B:
--   e1  event for Everyone            p1  B's photo in it
--   e2  event for Test Mushroom Crew  p2  B's photo in it
--   a1  album for Everyone            p3  B's photo in it
--   a2  album for Test Mushroom Crew  p4  B's photo in it
--
-- Real albums, photos and files may exist too, so checks look only at the
-- test's own.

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

insert into public.circles (id, name, kind) values
  ('00000000-0000-4000-8000-0000000000c1', 'Test Mushroom Crew', 'secret');

insert into public.circle_members (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b'),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000d');

insert into public.events (id, circle_id, created_by, title, starts_at) values
  ('00000000-0000-4000-8000-0000000000e1', null, '00000000-0000-4000-8000-00000000000b',
   'Test Everyone hike', now() + interval '1 day'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b',
   'Test secret foray', now() + interval '2 days');

insert into public.albums (id, circle_id, created_by, title) values
  ('00000000-0000-4000-8000-0000000000a1', null, '00000000-0000-4000-8000-00000000000b', 'Test summer'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000c1',
   '00000000-0000-4000-8000-00000000000b', 'Test secret finds');

-- B's files: photo pN is .../0000000000fN.jpg and .../0000000000fN-thumb.jpg.
insert into storage.objects (bucket_id, name, metadata)
  select 'photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f' || n || suffix,
         jsonb_build_object('size', 1000)
  from generate_series(1, 4) n, unnest(array['.jpg', '-thumb.jpg']) suffix;

insert into public.photos (id, album_id, event_id, uploaded_by, path, thumb_path, width, height)
  select ('00000000-0000-4000-8000-0000000000f' || n)::uuid,
         case n when 3 then '00000000-0000-4000-8000-0000000000a1'::uuid
                when 4 then '00000000-0000-4000-8000-0000000000a2'::uuid end,
         case n when 1 then '00000000-0000-4000-8000-0000000000e1'::uuid
                when 2 then '00000000-0000-4000-8000-0000000000e2'::uuid end,
         '00000000-0000-4000-8000-00000000000b',
         '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f' || n || '.jpg',
         '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f' || n || '-thumb.jpg',
         2048, 1536
  from generate_series(1, 4) n;

-- And two files B uploaded that aren't a photo yet (f6).
insert into storage.objects (bucket_id, name, metadata) values
  ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f6.jpg', '{"size": 1000}'),
  ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f6-thumb.jpg', '{"size": 100}');

do $$
begin
  assert (select bytes from public.photos where id = '00000000-0000-4000-8000-0000000000f1') = 2000,
    'FAIL: a photo''s size wasn''t filled in from its two files';
end $$;

-- From here on, act as a signed-in user. Only the "sub" claim changes.
set local role authenticated;

-- ---------------------------------------------------------------------------
-- E: signed in, but not a member
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.albums) = 0, 'FAIL: E (no members row) can read albums';
  assert (select count(*) from public.photos) = 0, 'FAIL: E (no members row) can read photos';
  assert (select count(*) from storage.objects where bucket_id = 'photos') = 0, 'FAIL: E (no members row) can read photo files';
  begin
    insert into public.albums (created_by, title) values ('00000000-0000-4000-8000-00000000000e', 'Test E album');
    raise exception 'FAIL: E (no members row) made an album';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name, metadata) values
      ('photos', '00000000-0000-4000-8000-00000000000e/00000000-0000-4000-8000-0000000000f9.jpg', '{"size": 1}');
    raise exception 'FAIL: E (no members row) uploaded a file';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- D: deactivated, still listed in the secret circle
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.albums) = 0, 'FAIL: D (deactivated) can read albums';
  assert (select count(*) from public.photos) = 0, 'FAIL: D (deactivated) can read photos';
  assert (select count(*) from storage.objects where bucket_id = 'photos') = 0, 'FAIL: D (deactivated) can read photo files';
  begin
    insert into storage.objects (bucket_id, name, metadata) values
      ('photos', '00000000-0000-4000-8000-00000000000d/00000000-0000-4000-8000-0000000000f9.jpg', '{"size": 1}');
    raise exception 'FAIL: D (deactivated) uploaded a file';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- C: member in no circles
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  -- Seeing: the Everyone album and event, not the secret circle's.
  assert exists (select 1 from public.albums where id = '00000000-0000-4000-8000-0000000000a1'), 'FAIL: C cannot see the Everyone album';
  assert not exists (select 1 from public.albums where id = '00000000-0000-4000-8000-0000000000a2'), 'FAIL: C can see a secret circle''s album';
  assert (select count(*) from public.photos where uploaded_by = '00000000-0000-4000-8000-00000000000b') = 2,
    'FAIL: C should see exactly B''s two Everyone photos (p1 and p3)';
  assert not exists (select 1 from public.photos where id in ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f4')),
    'FAIL: C can see a secret circle''s photos';
  assert (select count(*) from storage.objects where name like '00000000-0000-4000-8000-00000000000b/%') = 4,
    'FAIL: C should be able to read exactly the four files of p1 and p3';
  assert not exists (select 1 from storage.objects where name like '%0000000000f2%' or name like '%0000000000f4%'),
    'FAIL: C can read a secret circle''s photo files';
  assert (select count(*) from public.photo_places()
          where album_id = '00000000-0000-4000-8000-0000000000a1' or event_id = '00000000-0000-4000-8000-0000000000e1') = 2
     and (select count(*) from public.photo_places()
          where album_id = '00000000-0000-4000-8000-0000000000a2' or event_id = '00000000-0000-4000-8000-0000000000e2') = 0,
    'FAIL: photo_places() should list e1 and a1 for C, and nothing secret';
  assert public.photo_space_used() >= 8000, 'FAIL: photo_space_used() doesn''t count every file';

  -- Albums: Everyone or a circle you're in; renaming only; not other people's.
  insert into public.albums (id, created_by, title)
    values ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-00000000000c', 'Test C album');
  begin
    insert into public.albums (circle_id, created_by, title)
      values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000c', 'Test sneak');
    raise exception 'FAIL: C made an album in a secret circle they are not in';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.albums (created_by, title) values ('00000000-0000-4000-8000-00000000000b', 'Test forged');
    raise exception 'FAIL: C made an album as B';
  exception when insufficient_privilege then null;
  end;
  with u as (update public.albums set title = 'Test renamed by C'
    where id = '00000000-0000-4000-8000-0000000000a3' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: C cannot rename their own album';
  with u as (update public.albums set title = 'Test hijack'
    where id = '00000000-0000-4000-8000-0000000000a1' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: C renamed B''s album';
  begin
    update public.albums set circle_id = '00000000-0000-4000-8000-0000000000c1'
      where id = '00000000-0000-4000-8000-0000000000a3';
    raise exception 'FAIL: C changed who can see an album';
  exception when insufficient_privilege then null;
  end;
  with d as (delete from public.albums
    where id = '00000000-0000-4000-8000-0000000000a1' returning id) select count(*) into n from d;
  assert n = 0, 'FAIL: C deleted B''s album';

  -- Uploading: only into their own folder, only names the app uses.
  insert into storage.objects (bucket_id, name, metadata) values
    ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000f5.jpg', '{"size": 3000}'),
    ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000f5-thumb.jpg', '{"size": 300}'),
    -- A second pair, for the refused attempts below.
    ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc.jpg', '{"size": 10}'),
    ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc-thumb.jpg', '{"size": 1}');
  begin
    insert into storage.objects (bucket_id, name, metadata) values
      ('photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f9.jpg', '{"size": 1}');
    raise exception 'FAIL: C uploaded into B''s folder';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name, metadata) values
      ('photos', '00000000-0000-4000-8000-00000000000c/notes.txt', '{"size": 1}');
    raise exception 'FAIL: C uploaded a file with a name the app doesn''t use';
  exception when insufficient_privilege then null;
  end;

  -- Adding photos: their own files, as themselves, to places they can see.
  insert into public.photos (id, album_id, uploaded_by, path, thumb_path, width, height)
    values ('00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000a1',
            '00000000-0000-4000-8000-00000000000c',
            '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000f5.jpg',
            '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000f5-thumb.jpg', 2048, 1365);
  assert (select bytes from public.photos where id = '00000000-0000-4000-8000-0000000000f5') = 3300,
    'FAIL: C''s photo size wasn''t taken from its files';
  begin
    insert into public.photos (album_id, uploaded_by, path, thumb_path, width, height, bytes)
      values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000000c',
              '00000000-0000-4000-8000-00000000000c/x.jpg', '00000000-0000-4000-8000-00000000000c/y.jpg', 1, 1, 1);
    raise exception 'FAIL: C set a photo''s size';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.photos (album_id, uploaded_by, path, thumb_path, width, height)
      values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000000c',
              '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000f8.jpg',
              '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000f8-thumb.jpg', 1, 1);
    raise exception 'FAIL: C added a photo whose files were never uploaded';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    insert into public.photos (album_id, uploaded_by, path, thumb_path, width, height)
      values ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-00000000000c',
              '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f1.jpg',
              '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f1-thumb.jpg', 1, 1);
    raise exception 'FAIL: C added a photo using B''s files';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.photos (album_id, uploaded_by, path, thumb_path, width, height)
      values ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-00000000000c',
              '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f6.jpg',
              '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc-thumb.jpg', 1, 1);
    raise exception 'FAIL: C added a photo using B''s large file';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.photos (album_id, uploaded_by, path, thumb_path, width, height)
      values ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-00000000000c',
              '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc.jpg',
              '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f6-thumb.jpg', 1, 1);
    raise exception 'FAIL: C added a photo using B''s thumbnail';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.photos (event_id, uploaded_by, path, thumb_path, width, height)
      values ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000c',
              '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc.jpg',
              '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc-thumb.jpg', 1, 1);
    raise exception 'FAIL: C added a photo to a secret circle''s event';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.photos (album_id, uploaded_by, path, thumb_path, width, height)
      values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000000b',
              '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc.jpg',
              '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc-thumb.jpg', 1, 1);
    raise exception 'FAIL: C added a photo as B';
  exception when insufficient_privilege then null;
  end;

  -- Deleting: their own photo, not B's; nobody edits a photo.
  with d as (delete from public.photos
    where id = '00000000-0000-4000-8000-0000000000f1' returning id) select count(*) into n from d;
  assert n = 0, 'FAIL: C deleted B''s photo';
  begin
    update public.photos set width = 1 where id = '00000000-0000-4000-8000-0000000000f5';
    raise exception 'FAIL: C edited a photo';
  exception when insufficient_privilege then null;
  end;
  with d as (delete from public.photos
    where id = '00000000-0000-4000-8000-0000000000f5' returning id) select count(*) into n from d;
  assert n = 1, 'FAIL: C cannot delete their own photo';

  -- The cleanup list and the trash are for the server only.
  begin
    perform public.photo_files_to_delete();
    raise exception 'FAIL: C can read the list of files to delete';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.storage_trash;
    raise exception 'FAIL: C can read storage_trash';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- A: admin, in no circles
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
declare n int;
begin
  assert not exists (select 1 from public.albums where id = '00000000-0000-4000-8000-0000000000a2'),
    'FAIL: admin A can see a secret circle''s album without being in it';
  assert not exists (select 1 from public.photos where id in ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f4')),
    'FAIL: admin A can see a secret circle''s photos without being in it';
  assert not exists (select 1 from storage.objects where name like '%0000000000f2%' or name like '%0000000000f4%'),
    'FAIL: admin A can read a secret circle''s photo files';

  with d as (delete from public.photos
    where id = '00000000-0000-4000-8000-0000000000f4' returning id) select count(*) into n from d;
  assert n = 0, 'FAIL: admin A deleted a secret circle''s photo';
  with u as (update public.albums set title = 'Test tidied by admin'
    where id = '00000000-0000-4000-8000-0000000000a1' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: admin A cannot rename an Everyone album';
  with d as (delete from public.photos
    where id = '00000000-0000-4000-8000-0000000000f3' returning id) select count(*) into n from d;
  assert n = 1, 'FAIL: admin A cannot delete a photo in an Everyone album';
end $$;

-- ---------------------------------------------------------------------------
-- B: in the secret circle
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.photos where uploaded_by = '00000000-0000-4000-8000-00000000000b') = 3,
    'FAIL: B should see their three remaining photos';
  assert (select count(*) from storage.objects where name like '00000000-0000-4000-8000-00000000000b/%') = 6,
    'FAIL: B should be able to read the files of their three remaining photos';

  -- An album's audience is fixed: no moving a secret album to Everyone.
  begin
    update public.albums set circle_id = null where id = '00000000-0000-4000-8000-0000000000a2';
    raise exception 'FAIL: B moved a secret circle''s album to Everyone';
  exception when insufficient_privilege then null;
  end;

  -- Leaving the secret circle cuts off its photos and files at once.
  delete from public.circle_members
    where circle_id = '00000000-0000-4000-8000-0000000000c1'
      and member_id = '00000000-0000-4000-8000-00000000000b';
  assert not exists (select 1 from public.photos where id in ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f4')),
    'FAIL: B still sees the secret circle''s photos after leaving it';
  assert not exists (select 1 from storage.objects where name like '%0000000000f2%' or name like '%0000000000f4%'),
    'FAIL: B can still read the secret circle''s photo files after leaving it';
end $$;

-- ---------------------------------------------------------------------------
-- The bucket filling up, and cleanup (as the owner)
-- ---------------------------------------------------------------------------
reset role;

-- An old file nobody's photo uses (an upload that never became a photo), and
-- p1's files made old too (still used, so they stay).
insert into storage.objects (bucket_id, name, metadata, created_at) values
  ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000f7.jpg', '{"size": 5}', now() - interval '2 days');
update storage.objects set created_at = now() - interval '2 days' where name like '%0000000000f1%';

do $$
begin
  -- Deleting a circle deletes its albums, events and their photos; every
  -- deleted photo's files are queued.
  delete from public.circles where id = '00000000-0000-4000-8000-0000000000c1';
  assert not exists (select 1 from public.photos where id in ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f4')),
    'FAIL: deleting a circle left its photos behind';
  assert (select count(*) from public.storage_trash where name like '%0000000000f_%') = 8,
    'FAIL: the files of the four deleted photos (p2, p3, p4, C''s) should be queued';
  assert (select count(*) from public.photo_files_to_delete() f where f like '%0000000000f_%') = 9,
    'FAIL: the cleanup list should be the eight queued files plus the old unused one';
  assert not exists (select 1 from public.photo_files_to_delete() f where f like '%0000000000f1%'),
    'FAIL: the cleanup list includes files a photo still uses';
end $$;

-- A full bucket refuses uploads.
insert into storage.objects (bucket_id, name, metadata) values
  ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fa.jpg', '{"size": 1000000000000}');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
begin
  begin
    insert into storage.objects (bucket_id, name, metadata) values
      ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fb.jpg', '{"size": 1}');
    raise exception 'FAIL: C uploaded a file with the bucket full';
  exception when insufficient_privilege then null;
  end;
end $$;

select 'All photos tests passed' as result;

rollback;
