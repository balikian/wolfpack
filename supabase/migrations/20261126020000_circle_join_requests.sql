-- Ask to join an open circle.
--
--   * Any active member can ask to join an open circle they aren't in.
--     One request per person per circle; secret circles can't be asked.
--   * The person who asked, the circle's managers and admins can see a
--     request. Nobody else knows it exists.
--   * Approving is adding the person to the circle, which admins and the
--     circle's managers can already do. Adding someone (by approving or by
--     "Add someone") clears their request.
--   * Declining deletes the request (admins and the circle's managers). The
--     person who asked can cancel it the same way. They can ask again later.
--   * Making a circle secret clears its requests, since the people who asked
--     can no longer see it.

create table public.circle_join_requests (
  circle_id uuid not null references public.circles (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (circle_id, member_id)
);

create index circle_join_requests_member_id_idx on public.circle_join_requests (member_id);

comment on table public.circle_join_requests is
  'Pending requests to join an open circle. Approving adds a circle_members row, which deletes the request.';

alter table public.circle_join_requests enable row level security;

create policy "circle_join_requests_select_own_manager_or_admin"
  on public.circle_join_requests for select to authenticated
  using (
    (member_id = (select auth.uid()) and public.is_active_member())
    or public.is_admin()
    or public.is_circle_manager(circle_id)
  );

create policy "circle_join_requests_insert_own_open_circle"
  on public.circle_join_requests for insert to authenticated
  with check (
    member_id = (select auth.uid())
    and public.is_active_member()
    and not public.is_circle_member(circle_id)
    and exists (select 1 from public.circles c where c.id = circle_id and c.kind = 'open')
  );

create policy "circle_join_requests_delete_own_manager_or_admin"
  on public.circle_join_requests for delete to authenticated
  using (
    (member_id = (select auth.uid()) and public.is_active_member())
    or public.is_admin()
    or public.is_circle_manager(circle_id)
  );

-- Nobody picks the time, and requests are never edited.
revoke all on public.circle_join_requests from anon, authenticated;
grant select, delete on public.circle_join_requests to authenticated;
grant insert (circle_id, member_id) on public.circle_join_requests to authenticated;

-- Joining clears the request.
create function public.clear_join_request()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.circle_join_requests
  where circle_id = new.circle_id and member_id = new.member_id;
  return new;
end;
$$;

revoke execute on function public.clear_join_request() from public, anon, authenticated;

create trigger circle_members_clear_join_request
  after insert on public.circle_members
  for each row execute function public.clear_join_request();

-- A circle turned secret can't be asked to join.
create function public.clear_join_requests_when_secret()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.kind = 'secret' and old.kind <> 'secret' then
    delete from public.circle_join_requests where circle_id = new.id;
  end if;
  return new;
end;
$$;

revoke execute on function public.clear_join_requests_when_secret() from public, anon, authenticated;

create trigger circles_clear_join_requests_when_secret
  after update of kind on public.circles
  for each row execute function public.clear_join_requests_when_secret();
