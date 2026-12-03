-- Spots: saved places like fishing holes, mushroom patches and campsites.
--
-- Rules:
--   * A spot is shared with one circle (the default in the app) or with
--     Everyone (circle_id is null), checked by public.can_see(circle_id), the
--     same rule as all shared content. Row-level security keeps the whole
--     row, coordinates included, from anyone who can't see it, so the exact
--     location never leaves the database for them.
--   * Any active member can add a spot for Everyone or for a circle they're
--     in. Admins can't see or add spots in a secret circle they aren't in.
--   * The person who added it and admins can edit or delete it, as long as
--     they can see it. Moving it to another audience needs that audience to
--     be one they can see too.
--   * Every spot has a pin.
--   * Deleting a circle deletes its spots (on delete cascade). Never use set
--     null here: a null circle_id means Everyone.

create table public.spots (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid references public.circles (id) on delete cascade,
  created_by uuid references public.members (id) on delete set null,
  kind text not null default 'other'
    check (kind in ('fishing', 'mushrooms', 'berries', 'camping', 'swimming', 'viewpoint', 'other')),
  name text not null check (length(trim(name)) between 1 and 80),
  notes text check (length(notes) <= 2000),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.spots is
  'Saved places. Visible only to the audience (circle_id null = Everyone), coordinates included.';

create index spots_circle_id_idx on public.spots (circle_id);

create trigger spots_set_updated_at
  before update on public.spots
  for each row execute function public.set_updated_at();

alter table public.spots enable row level security;

create policy "spots_select_audience"
  on public.spots for select to authenticated
  using (public.can_see(circle_id));

create policy "spots_insert_member"
  on public.spots for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and public.can_see(circle_id)
  );

create policy "spots_update_creator_or_admin"
  on public.spots for update to authenticated
  using (
    public.can_see(circle_id)
    and (created_by = (select auth.uid()) or public.is_admin())
  )
  with check (public.can_see(circle_id));

create policy "spots_delete_creator_or_admin"
  on public.spots for delete to authenticated
  using (
    public.can_see(circle_id)
    and (created_by = (select auth.uid()) or public.is_admin())
  );

-- Nobody picks a spot's id or times, or changes who added it.
revoke all on public.spots from anon, authenticated;
grant select, delete on public.spots to authenticated;
grant insert (circle_id, created_by, kind, name, notes, lat, lng) on public.spots to authenticated;
grant update (circle_id, kind, name, notes, lat, lng) on public.spots to authenticated;
