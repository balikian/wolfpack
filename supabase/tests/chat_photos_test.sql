-- Photos in chat and in trip report comments. Run after the chat_photos
-- migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, a secret circle, an event, reports, file records, messages
-- and comments with photos inside one transaction, checks who can post and
-- see what, and what deleting does, then rolls everything back. (No real
-- files are uploaded: the test writes the file records directly.)
--
--   * Every check passed: the editor shows one row, "All chat photo tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin; not in the secret circle
--   B  member; in Test Hikers (secret)
--   C  member; not in the circle
--
-- Test places:
--   e1  event for Everyone
--   r1  B's report for Everyone
--   r2  B's report for Test Hikers (secret)
--
-- B's files: photo N (1-9) is B/...fN.jpg and B/...fN-thumb.jpg. C's: fc.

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

insert into public.circles (id, name, kind) values
  ('00000000-0000-4000-8000-0000000000c1', 'Test Hikers', 'secret');
insert into public.circle_members (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b');

insert into public.events (id, created_by, circle_id, title, starts_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', null,
   'Test hike', now() + interval '1 day');

insert into public.trip_reports (id, circle_id, author_id, kind, trip_date, title, body) values
  ('00000000-0000-4000-8000-0000000000d1', null, '00000000-0000-4000-8000-00000000000b', 'hike',
   (now() at time zone 'America/Los_Angeles')::date, 'Test report', 'Nice.'),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b', 'hike',
   (now() at time zone 'America/Los_Angeles')::date, 'Test secret report', 'Shh.');

insert into storage.objects (bucket_id, name, metadata)
  select 'photos', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f' || n || suffix,
         jsonb_build_object('size', 1000)
  from generate_series(1, 9) n, unnest(array['.jpg', '-thumb.jpg']) suffix;
insert into storage.objects (bucket_id, name, metadata) values
  ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc.jpg', '{"size": 1000}'),
  ('photos', '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc-thumb.jpg', '{"size": 100}');

-- One photo for post_chat_message() / post_report_comment(): B's photo N,
-- or with who = 'c', C's file.
create function pg_temp.ph(n int, who text default 'b')
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'id', case who when 'b' then '00000000-0000-4000-8000-0000000000f' || n else '00000000-0000-4000-8000-0000000000fc' end,
    'path', case who when 'b' then '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f' || n
                     else '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc' end || '.jpg',
    'thumb_path', case who when 'b' then '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f' || n
                           else '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc' end || '-thumb.jpg',
    'width', 2048, 'height', 1536, 'taken_at', '');
$$;

set local role authenticated;

-- ---------------------------------------------------------------------------
-- B posts
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare m public.chat_messages; c public.trip_report_comments;
begin
  -- The Pack chat: two photos and some words.
  m := public.post_chat_message('everyone', null, null, '  Test pack photos  ',
         jsonb_build_array(pg_temp.ph(1), pg_temp.ph(2)));
  assert m.body = 'Test pack photos' and m.photo_count = 2, 'FAIL: a Pack message with two photos came out wrong';
  assert (select count(*) from public.photos where message_id = m.id and event_id is null and album_id is null) = 2,
    'FAIL: a Pack message''s photos should belong to the message alone';

  -- The secret circle's chat: a photo and no words.
  m := public.post_chat_message('circle', '00000000-0000-4000-8000-0000000000c1', null, '', jsonb_build_array(pg_temp.ph(3)));
  assert m.body = '' and m.photo_count = 1, 'FAIL: a photo-only circle message came out wrong';

  -- An event's chat: the photo goes into the event's photos too.
  m := public.post_chat_message('event', null, '00000000-0000-4000-8000-0000000000e1', 'Test event photo',
         jsonb_build_array(pg_temp.ph(4)));
  assert exists (select 1 from public.photos where message_id = m.id
                   and event_id = '00000000-0000-4000-8000-0000000000e1'),
    'FAIL: an event chat photo should be in the event''s photos';

  -- Comments.
  c := public.post_report_comment('00000000-0000-4000-8000-0000000000d1', 'Test comment photo', jsonb_build_array(pg_temp.ph(5)));
  assert c.photo_count = 1 and exists (select 1 from public.photos where comment_id = c.id),
    'FAIL: a comment with a photo came out wrong';
  c := public.post_report_comment('00000000-0000-4000-8000-0000000000d2', '', jsonb_build_array(pg_temp.ph(6)));
  assert c.body = '' and c.photo_count = 1, 'FAIL: a photo-only comment came out wrong';

  -- Plain text still works without the photos argument.
  m := public.post_chat_message('everyone', null, null, 'Test words only');
  assert m.photo_count = 0, 'FAIL: a message without photos should have none';

  -- Nothing at all, or too many photos: refused.
  begin
    perform public.post_chat_message('everyone', null, null, '   ', '[]');
    raise exception 'FAIL: an empty message with no photos was posted';
  exception when check_violation then null;
  end;
  begin
    perform public.post_report_comment('00000000-0000-4000-8000-0000000000d1', '', '[]');
    raise exception 'FAIL: an empty comment with no photos was posted';
  exception when check_violation then null;
  end;
  begin
    perform public.post_chat_message('everyone', null, null, 'Test too many',
      (select jsonb_agg(pg_temp.ph(1)) from generate_series(1, 11)));
    raise exception 'FAIL: 11 photos were allowed';
  exception when raise_exception then null;
  end;

  -- Someone else's files: refused.
  begin
    perform public.post_chat_message('everyone', null, null, 'Test borrowed', jsonb_build_array(pg_temp.ph(0, 'c')));
    raise exception 'FAIL: B posted a photo using C''s files';
  exception when insufficient_privilege then null;
  end;

  -- An event chat photo has to be in the event, and a photo can't be in
  -- a message and a comment at once.
  begin
    insert into public.photos (id, message_id, event_id, uploaded_by, path, thumb_path, width, height)
      values ('00000000-0000-4000-8000-0000000000f8',
              (select id from public.chat_messages where body = 'Test event photo'), null,
              '00000000-0000-4000-8000-00000000000b',
              '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f8.jpg',
              '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f8-thumb.jpg', 10, 10);
    raise exception 'FAIL: an event chat photo was added without its event';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.photos (id, message_id, comment_id, uploaded_by, path, thumb_path, width, height)
      values ('00000000-0000-4000-8000-0000000000f8',
              (select id from public.chat_messages where body = 'Test pack photos'),
              (select id from public.trip_report_comments where body = 'Test comment photo'),
              '00000000-0000-4000-8000-00000000000b',
              '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f8.jpg',
              '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000f8-thumb.jpg', 10, 10);
    raise exception 'FAIL: a photo was put in a message and a comment at once';
  exception when check_violation then null;
  end;

  -- Every count matches its photos (checks the deferred count checks now).
  set constraints all immediate;
  set constraints all deferred;
end $$;

-- ---------------------------------------------------------------------------
-- C: not in the secret circle
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare pack uuid;
begin
  select id into pack from public.chat_messages where body = 'Test pack photos';

  -- Seeing: the Pack, event and Everyone report photos (and their files);
  -- not the secret circle's or the secret report's.
  assert (select count(*) from public.photos where uploaded_by = '00000000-0000-4000-8000-00000000000b') = 4,
    'FAIL: C should see exactly B''s Pack (2), event (1) and Everyone comment (1) photos';
  assert not exists (select 1 from public.photos where id in ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000f6')),
    'FAIL: C can see a secret circle''s chat or report photos';
  assert (select count(*) from storage.objects where name like '00000000-0000-4000-8000-00000000000b/%') = 8,
    'FAIL: C should be able to read exactly the files of those four photos';

  -- The Photos page lists the event, not the chats or comments.
  assert not exists (select 1 from public.photo_places() where album_id is null and event_id is null),
    'FAIL: photo_places() lists chat or comment photos';
  assert (select photo_count from public.photo_places() where event_id = '00000000-0000-4000-8000-0000000000e1') = 1,
    'FAIL: photo_places() should count the event chat photo with the event';

  -- Adding photos to B's message: refused, even with C's own files.
  begin
    insert into public.photos (id, message_id, uploaded_by, path, thumb_path, width, height)
      values ('00000000-0000-4000-8000-0000000000fc', pack, '00000000-0000-4000-8000-00000000000c',
              '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc.jpg',
              '00000000-0000-4000-8000-00000000000c/00000000-0000-4000-8000-0000000000fc-thumb.jpg', 10, 10);
    raise exception 'FAIL: C added a photo to B''s message';
  exception when insufficient_privilege then null;
  end;
  -- Posting in the secret circle's chat or on its report: refused.
  begin
    perform public.post_chat_message('circle', '00000000-0000-4000-8000-0000000000c1', null, '', jsonb_build_array(pg_temp.ph(0, 'c')));
    raise exception 'FAIL: C posted in a secret circle''s chat';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.post_report_comment('00000000-0000-4000-8000-0000000000d2', 'Test sneak');
    raise exception 'FAIL: C commented on a secret report';
  exception when insufficient_privilege then null;
  end;

  -- A count that doesn't match the photos: refused when it commits.
  begin
    insert into public.chat_messages (room, author_id, body, photo_count)
      values ('everyone', '00000000-0000-4000-8000-00000000000c', 'Test liar', 1);
    set constraints all immediate;
    raise exception 'FAIL: a message said it had a photo it didn''t have';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Deleting
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare m public.chat_messages;
begin
  update public.chat_messages set deleted_at = now() where body = 'Test pack photos' returning * into m;
  assert m.photo_count = 0 and m.body = '', 'FAIL: a deleted message should have no text and no photos';
  assert not exists (select 1 from public.photos where id in ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2')),
    'FAIL: deleting a message should delete its photos';

  update public.chat_messages set deleted_at = now() where body = 'Test event photo';
  assert not exists (select 1 from public.photos where id = '00000000-0000-4000-8000-0000000000f4'),
    'FAIL: deleting an event chat message should take its photo out of the event too';

  delete from public.trip_report_comments where body = 'Test comment photo';
  assert not exists (select 1 from public.photos where id = '00000000-0000-4000-8000-0000000000f5'),
    'FAIL: deleting a comment should delete its photos';
end $$;

reset role;

do $$
begin
  assert (select count(*) from public.storage_trash
          where name ~ '0000000000f[1245](-thumb)?\.jpg$') = 8,
    'FAIL: deleted chat and comment photos'' files should be queued for deletion';
end $$;

select 'All chat photo tests passed' as result;

rollback;
