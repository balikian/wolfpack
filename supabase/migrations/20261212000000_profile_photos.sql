-- Profile photos.
--
-- Rules:
--   * Each member may have one profile photo: a square JPEG in the photos
--     bucket at <member id>/<uuid>-avatar.jpg, named by members.avatar_path
--     (a column that has been there, empty, since the start).
--   * Every active member can see everyone's profile photo, like the
--     members list itself.
--   * Only you set or change yours, and only to a file you've uploaded into
--     your own folder. An admin can remove anyone's (remove_avatar), but
--     can't put a different one up.
--   * A new photo always gets a new file name, so the old file is never
--     overwritten: it's queued in storage_trash and deleted like a photo's.
--   * Profile photos count toward the same 900 MB as everything else. At
--     about 50 KB each they barely register.

-- ---------------------------------------------------------------------------
-- The column
-- ---------------------------------------------------------------------------

-- Your own folder, and the name the app uses.
alter table public.members
  add constraint members_avatar_path_own_file
  check (avatar_path is null or avatar_path ~ ('^' || id::text || '/[0-9a-f-]{36}-avatar\.jpg$'));

-- A profile photo's file can't also be a photo in an album or event (deleting
-- that photo would delete the file out from under the profile).
alter table public.photos
  add constraint photos_not_avatar_files
  check (path !~ '-avatar\.jpg$' and thumb_path !~ '-avatar\.jpg$');

-- The file must be in the bucket, and not already on its way out. The one
-- it replaces goes in the trash.
create function public.members_check_avatar()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.avatar_path is not distinct from old.avatar_path then
    return new;
  end if;
  if new.avatar_path is not null then
    if not exists (
      select 1 from storage.objects o where o.bucket_id = 'photos' and o.name = new.avatar_path
    ) or exists (
      select 1 from public.storage_trash t where t.name = new.avatar_path
    ) then
      raise exception 'The profile photo hasn''t been uploaded.' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.avatar_path is not null then
    insert into public.storage_trash (name) values (old.avatar_path) on conflict (name) do nothing;
  end if;
  return new;
end;
$$;

create trigger members_check_avatar
  before insert or update of avatar_path on public.members
  for each row execute function public.members_check_avatar();

-- A member deleted outright (their account removed) takes their photo along.
create function public.members_trash_avatar()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.avatar_path is not null then
    insert into public.storage_trash (name) values (old.avatar_path) on conflict (name) do nothing;
  end if;
  return old;
end;
$$;

create trigger members_trash_avatar
  after delete on public.members
  for each row execute function public.members_trash_avatar();

revoke execute on function public.members_check_avatar(), public.members_trash_avatar()
  from public, anon, authenticated;

-- An admin taking down someone's photo. Returns whether there was one.
create function public.remove_avatar(member uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare n int;
begin
  if not public.is_admin() then
    raise exception 'Only an admin can remove someone else''s photo.' using errcode = '42501';
  end if;
  update public.members set avatar_path = null where id = member and avatar_path is not null;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

revoke execute on function public.remove_avatar(uuid) from public, anon;
grant execute on function public.remove_avatar(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Files in the bucket
-- ---------------------------------------------------------------------------

-- Is this file someone's current profile photo, and is the caller in the pack?
create function public.can_see_avatar_file(file text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_active_member()
    and exists (select 1 from public.members m where m.avatar_path = file);
$$;

revoke execute on function public.can_see_avatar_file(text) from public, anon;
grant execute on function public.can_see_avatar_file(text) to authenticated;

create policy "photos_files_select_avatars"
  on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.can_see_avatar_file(name));

-- Uploading: the same as photos, with profile photos' names allowed too.
drop policy "photos_files_insert_own" on storage.objects;
create policy "photos_files_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'photos'
    and public.is_active_member()
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-thumb|-avatar)?\.jpg$'
    and public.photo_space_used() < public.photo_space_limit()
  );

-- The cleanup list: as before, but a file that's someone's profile photo
-- isn't an orphan.
create or replace function public.photo_files_to_delete()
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
    )
    and not exists (
      select 1 from public.members m where m.avatar_path = o.name
    );
$$;

revoke execute on function public.photo_files_to_delete() from public, anon, authenticated;
grant execute on function public.photo_files_to_delete() to service_role;
