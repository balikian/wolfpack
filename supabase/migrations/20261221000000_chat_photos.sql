-- Photos in chat, and in trip report comments.
--
-- Rules:
--   * A chat message or a trip report comment can carry up to 10 photos, and
--     needs either some text or at least one photo.
--   * Photos in an event's chat also go into the event's album (event_id
--     set, as well as message_id). Photos in the Pack chat or a circle's
--     chat belong to the message alone (message_id only); a comment's
--     photos to the comment alone (comment_id).
--   * They're seen by whoever can see the message (its room) or comment
--     (its report). Deleting the message (or comment) deletes its photos,
--     from the event's album too.
--   * Posting is one step: the browser uploads the files into its own folder
--     first, then post_chat_message() / post_report_comment() adds the
--     message and its photos together, as the person (row-level security
--     applies). photo_count on the message says how many it has, so live
--     listeners know to fetch them; it's checked against the photos when
--     the transaction commits.

-- ---------------------------------------------------------------------------
-- Where a photo lives
-- ---------------------------------------------------------------------------

alter table public.photos
  add column message_id uuid references public.chat_messages (id) on delete cascade,
  add column comment_id uuid references public.trip_report_comments (id) on delete cascade;

create index photos_message_id_idx on public.photos (message_id, created_at) where message_id is not null;
create index photos_comment_id_idx on public.photos (comment_id, created_at) where comment_id is not null;

-- One home: an album, an event (maybe through its chat), a message in
-- another chat, or a comment.
alter table public.photos drop constraint photos_one_place;
alter table public.photos add constraint photos_one_place check (
  num_nonnulls(album_id, event_id, comment_id)
    + case when message_id is not null and event_id is null then 1 else 0 end = 1
  and not (message_id is not null and (album_id is not null or comment_id is not null))
);

-- Can the caller see this message? (Not deleted, in a room they can see.)
create function public.can_see_message(message uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.chat_messages m
    where m.id = message and m.deleted_at is null
      and public.can_see_chat(m.room, m.circle_id, m.event_id)
  );
$$;

create function public.can_see_comment(comment uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.trip_report_comments c
    where c.id = comment and public.can_see_report(c.report_id)
  );
$$;

-- Can the caller see a photo with this home?
create function public.can_see_photo(album uuid, event uuid, message uuid, comment uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when album is not null then public.can_see_album(album)
    when event is not null then public.can_see_event(event)
    when message is not null then public.can_see_message(message)
    when comment is not null then public.can_see_comment(comment)
    else false
  end;
$$;

revoke execute on function
  public.can_see_message(uuid), public.can_see_comment(uuid), public.can_see_photo(uuid, uuid, uuid, uuid)
from public, anon;
grant execute on function
  public.can_see_message(uuid), public.can_see_comment(uuid), public.can_see_photo(uuid, uuid, uuid, uuid)
to authenticated;

-- Files: readable by whoever can see a photo that uses them.
create or replace function public.can_see_photo_file(file text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.photos p
    where (p.path = file or p.thumb_path = file)
      and public.can_see_photo(p.album_id, p.event_id, p.message_id, p.comment_id)
  );
$$;

drop policy "photos_select_audience" on public.photos;
drop policy "photos_insert_own" on public.photos;
drop policy "photos_delete_uploader_or_admin" on public.photos;

create policy "photos_select_audience"
  on public.photos for select to authenticated
  using (public.can_see_photo(album_id, event_id, message_id, comment_id));

-- As before, plus: a message's or comment's photos only by its author.
create policy "photos_insert_own"
  on public.photos for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and public.can_see_photo(album_id, event_id, message_id, comment_id)
    and split_part(path, '/', 1) = (select auth.uid())::text
    and split_part(thumb_path, '/', 1) = (select auth.uid())::text
    and (message_id is null or exists (
      select 1 from public.chat_messages m
      where m.id = message_id and m.author_id = (select auth.uid())
        and m.event_id is not distinct from photos.event_id))
    and (comment_id is null or exists (
      select 1 from public.trip_report_comments c
      where c.id = comment_id and c.author_id = (select auth.uid())))
  );

create policy "photos_delete_uploader_or_admin"
  on public.photos for delete to authenticated
  using (
    public.can_see_photo(album_id, event_id, message_id, comment_id)
    and (uploaded_by = (select auth.uid()) or public.is_admin())
  );

grant insert (message_id, comment_id) on public.photos to authenticated;

-- The Photos page lists albums and events: not other chats or comments.
create or replace function public.photo_places()
returns table (album_id uuid, event_id uuid, photo_count int, latest_at timestamptz, cover_thumb text)
language sql stable security invoker set search_path = ''
as $$
  select p.album_id, p.event_id, count(*)::int, max(p.created_at),
         (array_agg(p.thumb_path order by p.created_at desc))[1]
  from public.photos p
  where p.album_id is not null or p.event_id is not null
  group by p.album_id, p.event_id;
$$;

-- ---------------------------------------------------------------------------
-- Messages and comments with photos
-- ---------------------------------------------------------------------------

alter table public.chat_messages
  add column photo_count smallint not null default 0 check (photo_count between 0 and 10);
alter table public.chat_messages drop constraint chat_messages_body;
alter table public.chat_messages add constraint chat_messages_body check (
  (deleted_at is null and length(trim(body)) <= 4000 and (length(trim(body)) >= 1 or photo_count > 0))
  or (deleted_at is not null and body = '')
);

alter table public.trip_report_comments
  add column photo_count smallint not null default 0 check (photo_count between 0 and 10);
alter table public.trip_report_comments drop constraint trip_report_comments_body_check;
alter table public.trip_report_comments add constraint trip_report_comments_body_check check (
  length(trim(body)) <= 4000 and (length(trim(body)) >= 1 or photo_count > 0)
);

grant insert (photo_count) on public.chat_messages, public.trip_report_comments to authenticated;

-- When the transaction commits, a new message or comment has exactly the
-- photos it says it has.
create function public.check_photo_count()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare n int;
begin
  if tg_table_name = 'chat_messages' then
    select count(*) into n from public.photos where message_id = new.id;
  else
    select count(*) into n from public.photos where comment_id = new.id;
  end if;
  if n <> new.photo_count then
    raise exception 'The photos didn''t all arrive. Try again.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

create constraint trigger chat_messages_photo_count
  after insert on public.chat_messages
  deferrable initially deferred
  for each row when (new.photo_count > 0) execute function public.check_photo_count();

create constraint trigger trip_report_comments_photo_count
  after insert on public.trip_report_comments
  deferrable initially deferred
  for each row when (new.photo_count > 0) execute function public.check_photo_count();

-- Deleting a message deletes its photos (their files go to the trash).
create function public.chat_message_delete_photos()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.photos where message_id = new.id;
  return null;
end;
$$;

create trigger chat_messages_delete_photos
  after update of deleted_at on public.chat_messages
  for each row when (new.deleted_at is not null and old.deleted_at is null)
  execute function public.chat_message_delete_photos();

-- The delete trigger blanks the text; it now clears the count too.
create or replace function public.chat_message_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The author's account was deleted (members.id ... on delete set null).
  if new.author_id is null and old.author_id is not null
     and new.body = old.body
     and new.photo_count = old.photo_count
     and new.deleted_at is not distinct from old.deleted_at
     and new.room = old.room
     and new.circle_id is not distinct from old.circle_id
     and new.event_id is not distinct from old.event_id
     and new.created_at = old.created_at then
    return new;
  end if;

  if old.deleted_at is not null then
    raise exception 'That message was already deleted.' using errcode = 'P0001';
  end if;
  if new.deleted_at is null then
    return old;
  end if;
  new.body := '';
  new.photo_count := 0;
  new.deleted_at := now();
  return new;
end;
$$;

revoke execute on function public.check_photo_count(), public.chat_message_delete_photos()
  from public, anon, authenticated;

-- The photos to add with a message or comment: files already uploaded into
-- the person's own folder. [{id, path, thumb_path, width, height, taken_at}]
create function public.insert_post_photos(
  photos jsonb, message uuid, comment uuid, event uuid
)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.photos (id, message_id, comment_id, event_id, uploaded_by, path, thumb_path, width, height, taken_at)
  select (p ->> 'id')::uuid, message, comment, event, (select auth.uid()),
         p ->> 'path', p ->> 'thumb_path', (p ->> 'width')::int, (p ->> 'height')::int,
         nullif(p ->> 'taken_at', '')::timestamptz
  from jsonb_array_elements(photos) p;
end;
$$;

-- A chat message with its photos, as the caller. Returns the message.
create function public.post_chat_message(
  room text, circle uuid, event uuid, body text, photos jsonb default '[]'
)
returns public.chat_messages
language plpgsql security invoker set search_path = ''
as $$
declare m public.chat_messages;
begin
  if jsonb_typeof(photos) <> 'array' or jsonb_array_length(photos) > 10 then
    raise exception 'Up to 10 photos at a time.' using errcode = 'P0001';
  end if;
  insert into public.chat_messages (room, circle_id, event_id, author_id, body, photo_count)
    values (room, circle, event, (select auth.uid()), trim(coalesce(body, '')), jsonb_array_length(photos))
    returning * into m;
  perform public.insert_post_photos(photos, m.id, null, m.event_id);
  return m;
end;
$$;

-- A comment on a trip report with its photos, as the caller.
create function public.post_report_comment(report uuid, body text, photos jsonb default '[]')
returns public.trip_report_comments
language plpgsql security invoker set search_path = ''
as $$
declare c public.trip_report_comments;
begin
  if jsonb_typeof(photos) <> 'array' or jsonb_array_length(photos) > 10 then
    raise exception 'Up to 10 photos at a time.' using errcode = 'P0001';
  end if;
  insert into public.trip_report_comments (report_id, author_id, body, photo_count)
    values (report, (select auth.uid()), trim(coalesce(body, '')), jsonb_array_length(photos))
    returning * into c;
  perform public.insert_post_photos(photos, null, c.id, null);
  return c;
end;
$$;

revoke execute on function
  public.insert_post_photos(jsonb, uuid, uuid, uuid),
  public.post_chat_message(text, uuid, uuid, text, jsonb),
  public.post_report_comment(uuid, text, jsonb)
from public, anon;
grant execute on function
  public.insert_post_photos(jsonb, uuid, uuid, uuid),
  public.post_chat_message(text, uuid, uuid, text, jsonb),
  public.post_report_comment(uuid, text, jsonb)
to authenticated;
