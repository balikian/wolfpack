-- Photos and albums.
--
-- Rules:
--   * A photo is in exactly one place: an event (every event has an album of
--     its own, with no row needed) or a standalone album. Its audience is that
--     place's: an event's photos are seen by everyone who can see the event,
--     an album's by Everyone or by one circle (public.can_see, the same rule
--     as all shared content). Moving an event to another circle moves its
--     photos with it.
--   * Any active member can make an album for Everyone or a circle they're
--     in, and add photos to any event or album they can see. Admins can't
--     post into a secret circle they aren't in.
--   * The person who added a photo, or an admin who can see it, can delete
--     it. The album's maker or an admin can rename or delete an album.
--   * Files live in the private "photos" bucket at <member id>/<uuid>.jpg
--     (and <uuid>-thumb.jpg). Each person uploads only into their own folder,
--     and a file can be read only by people who can see a photo that uses it.
--     The browser shows them through short-lived signed links.
--   * The browser resizes each photo and re-encodes it before upload, which
--     drops its metadata (GPS included); the server only ever sees the copy.
--   * Uploads stop when the bucket reaches 900 MB, under the free plan's
--     1 GB of storage.
--   * Deleting a photo, album, event or circle queues its files in
--     storage_trash; the server deletes them through the storage API right
--     away, and the daily job catches anything left over, plus files that
--     were uploaded but never became a photo.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.albums (
  id uuid primary key default gen_random_uuid(),
  -- Never set null: a null circle_id means Everyone.
  circle_id uuid references public.circles (id) on delete cascade,
  created_by uuid references public.members (id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.albums.circle_id is
  'null = shared with Everyone; otherwise only members of this circle can see it.';

create index albums_circle_id_idx on public.albums (circle_id);

create trigger albums_set_updated_at
  before update on public.albums
  for each row execute function public.set_updated_at();

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  album_id uuid references public.albums (id) on delete cascade,
  event_id uuid references public.events (id) on delete cascade,
  uploaded_by uuid references public.members (id) on delete set null,
  path text not null unique,
  thumb_path text not null unique,
  width int not null check (width between 1 and 10000),
  height int not null check (height between 1 and 10000),
  -- Both files together; filled in from the bucket, not by the uploader.
  bytes bigint not null default 0,
  -- When it was taken, from the camera's own record, if it had one.
  taken_at timestamptz,
  created_at timestamptz not null default now(),
  constraint photos_one_place check ((album_id is null) <> (event_id is null)),
  constraint photos_two_files check (path <> thumb_path)
);

create index photos_album_id_idx on public.photos (album_id, created_at);
create index photos_event_id_idx on public.photos (event_id, created_at);

-- Files waiting to be deleted from the bucket. Only the server reads this.
create table public.storage_trash (
  name text primary key,
  created_at timestamptz not null default now()
);

alter table public.storage_trash enable row level security;
revoke all on public.storage_trash from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The bucket
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('photos', 'photos', false, 10 * 1024 * 1024, array['image/jpeg']);

-- ---------------------------------------------------------------------------
-- Helpers (run as the owner so they don't depend on other tables' policies)
-- ---------------------------------------------------------------------------

-- Can the caller see this album?
create function public.can_see_album(album uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.albums a
    where a.id = album and public.can_see(a.circle_id)
  );
$$;

-- Can the caller see photos in this place (an album or an event)?
create function public.can_see_photo_place(album uuid, event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when album is not null then public.can_see_album(album)
    when event is not null then public.can_see_event(event)
    else false
  end;
$$;

-- Can the caller read this file? Only if a photo they can see uses it.
create function public.can_see_photo_file(file text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.photos p
    where (p.path = file or p.thumb_path = file)
      and public.can_see_photo_place(p.album_id, p.event_id)
  );
$$;

create function public.photo_space_limit()
returns bigint
language sql immutable
as $$ select 900::bigint * 1024 * 1024 $$;

-- Bytes used in the photos bucket, by everyone's photos. The total says
-- nothing about whose or where, so anyone in the pack may know it.
create function public.photo_space_used()
returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'photos';
$$;

revoke execute on function
  public.can_see_album(uuid), public.can_see_photo_place(uuid, uuid),
  public.can_see_photo_file(text), public.photo_space_used()
from public, anon;

grant execute on function
  public.can_see_album(uuid), public.can_see_photo_place(uuid, uuid),
  public.can_see_photo_file(text), public.photo_space_used()
to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security: albums
-- ---------------------------------------------------------------------------

alter table public.albums enable row level security;

create policy "albums_select_audience"
  on public.albums for select to authenticated
  using (public.can_see(circle_id));

create policy "albums_insert_member"
  on public.albums for insert to authenticated
  with check (created_by = (select auth.uid()) and public.can_see(circle_id));

create policy "albums_update_creator_or_admin"
  on public.albums for update to authenticated
  using (public.can_see(circle_id) and (created_by = (select auth.uid()) or public.is_admin()))
  with check (public.can_see(circle_id));

create policy "albums_delete_creator_or_admin"
  on public.albums for delete to authenticated
  using (public.can_see(circle_id) and (created_by = (select auth.uid()) or public.is_admin()));

-- Who can see an album is set when it's made; only the title changes.
revoke all on public.albums from anon;
revoke update on public.albums from authenticated;
grant update (title) on public.albums to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security: photos
-- ---------------------------------------------------------------------------

alter table public.photos enable row level security;

create policy "photos_select_audience"
  on public.photos for select to authenticated
  using (public.can_see_photo_place(album_id, event_id));

-- Adding a photo: as yourself, to a place you can see, using two files
-- you've already uploaded into your own folder.
create policy "photos_insert_own"
  on public.photos for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and public.can_see_photo_place(album_id, event_id)
    and split_part(path, '/', 1) = (select auth.uid())::text
    and split_part(thumb_path, '/', 1) = (select auth.uid())::text
  );

create policy "photos_delete_uploader_or_admin"
  on public.photos for delete to authenticated
  using (
    public.can_see_photo_place(album_id, event_id)
    and (uploaded_by = (select auth.uid()) or public.is_admin())
  );

-- Photos aren't edited; nobody sets the size or the time added.
revoke all on public.photos from anon;
revoke insert, update on public.photos from authenticated;
grant insert (id, album_id, event_id, uploaded_by, path, thumb_path, width, height, taken_at)
  on public.photos to authenticated;

-- Both files must be in the bucket already; the size comes from there.
create function public.photos_check_files()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  found int;
  total bigint;
begin
  select count(*), coalesce(sum((o.metadata ->> 'size')::bigint), 0)
    into found, total
    from storage.objects o
    where o.bucket_id = 'photos' and o.name in (new.path, new.thumb_path);
  if found <> 2 then
    raise exception 'The photo''s files haven''t been uploaded.' using errcode = 'P0001';
  end if;
  new.bytes := total;
  return new;
end;
$$;

create trigger photos_check_files
  before insert on public.photos
  for each row execute function public.photos_check_files();

-- Queue a deleted photo's files for deletion from the bucket.
create function public.photos_trash_files()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.storage_trash (name)
    values (old.path), (old.thumb_path)
    on conflict (name) do nothing;
  return old;
end;
$$;

revoke execute on function public.photos_check_files(), public.photos_trash_files()
  from public, anon, authenticated;

create trigger photos_trash_files
  after delete on public.photos
  for each row execute function public.photos_trash_files();

-- ---------------------------------------------------------------------------
-- Row-level security: files in the bucket
-- ---------------------------------------------------------------------------

create policy "photos_files_select_audience"
  on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.can_see_photo_file(name));

-- Upload only new files (no overwriting), only into your own folder, only
-- with the names the app uses, and only while there's room.
create policy "photos_files_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'photos'
    and public.is_active_member()
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-thumb)?\.jpg$'
    and public.photo_space_used() < public.photo_space_limit()
  );

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------

-- One row per place with photos the caller can see: how many, when the
-- latest was added, and the latest one's thumbnail for a cover.
create function public.photo_places()
returns table (album_id uuid, event_id uuid, photo_count int, latest_at timestamptz, cover_thumb text)
language sql stable security invoker set search_path = ''
as $$
  select p.album_id, p.event_id, count(*)::int, max(p.created_at),
         (array_agg(p.thumb_path order by p.created_at desc))[1]
  from public.photos p
  group by p.album_id, p.event_id;
$$;

revoke execute on function public.photo_places() from public, anon;
grant execute on function public.photo_places() to authenticated;

-- For the server's cleanup (secret key only): files queued for deletion,
-- and files over a day old that no photo uses (an upload that never
-- finished becoming a photo).
create function public.photo_files_to_delete()
returns setof text
language sql stable security definer set search_path = ''
as $$
  select t.name from public.storage_trash t
  union
  select o.name from storage.objects o
  where o.bucket_id = 'photos'
    and o.created_at < now() - interval '1 day'
    and not exists (
      select 1 from public.photos p where p.path = o.name or p.thumb_path = o.name
    );
$$;

revoke execute on function public.photo_files_to_delete() from public, anon, authenticated;
grant execute on function public.photo_files_to_delete() to service_role;
