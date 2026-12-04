-- Event poster tests. Run after the event posters migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, events, an album, photos and file records inside one
-- transaction, checks who can set which poster, then rolls everything back.
--
--   * Every check passed: the editor shows one row, "All event poster tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin
--   B  member; made both test events
--   C  member
--
-- Test events and photos:
--   e1  Everyone, by B    p1  C's photo in it
--   e2  Everyone, by B    p2  B's photo in it
--   a1  album, by B       p3  B's photo in it

begin;

-- ---------------------------------------------------------------------------
-- Setup (runs as the database owner, so row-level security doesn't apply)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000a', 'test-a@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated');

insert into public.members (id, display_name, role, status) values
  ('00000000-0000-4000-8000-00000000000a', 'Test A', 'admin', 'active'),
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active');

insert into public.events (id, created_by, title, starts_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', 'Test party', now() + interval '1 day'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b', 'Test hike', now() + interval '2 days');

insert into public.albums (id, created_by, title) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000000b', 'Test album');

insert into storage.objects (bucket_id, name, metadata)
  select 'photos', folder || '/00000000-0000-4000-8000-0000000000f' || n || suffix, '{"size": 1000}'::jsonb
  from (values (1, '00000000-0000-4000-8000-00000000000c'),
               (2, '00000000-0000-4000-8000-00000000000b'),
               (3, '00000000-0000-4000-8000-00000000000b')) f(n, folder),
       unnest(array['.jpg', '-thumb.jpg']) suffix;

insert into public.photos (id, event_id, album_id, uploaded_by, path, thumb_path, width, height)
  select ('00000000-0000-4000-8000-0000000000f' || n)::uuid, event_id, album_id, folder::uuid,
         folder || '/00000000-0000-4000-8000-0000000000f' || n || '.jpg',
         folder || '/00000000-0000-4000-8000-0000000000f' || n || '-thumb.jpg', 1200, 1800
  from (values
    (1, '00000000-0000-4000-8000-0000000000e1'::uuid, null::uuid, '00000000-0000-4000-8000-00000000000c'),
    (2, '00000000-0000-4000-8000-0000000000e2'::uuid, null::uuid, '00000000-0000-4000-8000-00000000000b'),
    (3, null::uuid, '00000000-0000-4000-8000-0000000000a1'::uuid, '00000000-0000-4000-8000-00000000000b')
  ) p(n, event_id, album_id, folder);

set local role authenticated;

-- ---------------------------------------------------------------------------
-- B: made the events
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  -- Any photo of the event will do, whoever added it.
  with u as (update public.events set poster_photo_id = '00000000-0000-4000-8000-0000000000f1'
    where id = '00000000-0000-4000-8000-0000000000e1' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: B cannot make a photo of their event its poster';

  begin
    update public.events set poster_photo_id = '00000000-0000-4000-8000-0000000000f2'
      where id = '00000000-0000-4000-8000-0000000000e1';
    raise exception 'FAIL: B made another event''s photo this event''s poster';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.events set poster_photo_id = '00000000-0000-4000-8000-0000000000f3'
      where id = '00000000-0000-4000-8000-0000000000e1';
    raise exception 'FAIL: B made an album photo an event''s poster';
  exception when foreign_key_violation then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- C: added p1, but didn't make the event
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  assert (select poster_photo_id from public.events where id = '00000000-0000-4000-8000-0000000000e1')
         = '00000000-0000-4000-8000-0000000000f1', 'FAIL: C cannot see which photo is e1''s poster';
  with u as (update public.events set poster_photo_id = null
    where id = '00000000-0000-4000-8000-0000000000e1' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: C removed the poster from B''s event';
  with u as (update public.events set poster_photo_id = '00000000-0000-4000-8000-0000000000f2'
    where id = '00000000-0000-4000-8000-0000000000e2' returning id) select count(*) into n from u;
  assert n = 0, 'FAIL: C set the poster on B''s event';
end $$;

-- ---------------------------------------------------------------------------
-- A: admin
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
declare n int;
begin
  with u as (update public.events set poster_photo_id = '00000000-0000-4000-8000-0000000000f2'
    where id = '00000000-0000-4000-8000-0000000000e2' returning id) select count(*) into n from u;
  assert n = 1, 'FAIL: admin A cannot set an event''s poster';
end $$;

-- ---------------------------------------------------------------------------
-- C deletes their photo, which was e1's poster
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  with d as (delete from public.photos
    where id = '00000000-0000-4000-8000-0000000000f1' returning id) select count(*) into n from d;
  assert n = 1, 'FAIL: C cannot delete their own photo while it''s a poster';
  assert exists (select 1 from public.events where id = '00000000-0000-4000-8000-0000000000e1' and poster_photo_id is null),
    'FAIL: deleting the poster photo didn''t leave the event without a poster (or deleted the event)';
end $$;

-- ---------------------------------------------------------------------------
-- B deletes e2, poster and all
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  with d as (delete from public.events
    where id = '00000000-0000-4000-8000-0000000000e2' returning id) select count(*) into n from d;
  assert n = 1, 'FAIL: B cannot delete an event that has a poster';
  assert not exists (select 1 from public.photos where id = '00000000-0000-4000-8000-0000000000f2'),
    'FAIL: deleting an event left its poster photo behind';
end $$;

select 'All event poster tests passed' as result;

rollback;
