-- Trip reports.
--
-- Rules:
--   * A report is about one trip: a past event (written from its page), or
--     a trip that never had an event ("standalone"). One report per event;
--     any number of standalone ones.
--   * One person writes it (the author); the author or an admin edits or
--     deletes it. Anyone who can see it can comment. A comment's author, or
--     an admin, can delete it.
--   * Who can see it: an event's report goes with the event (its circle, or
--     Everyone), and follows the event if it moves to another circle. A
--     standalone report is for Everyone or one circle, fixed when it's made,
--     like an album. If the event is deleted the report stays, for the same
--     people, without the event's photos.
--   * An event's report takes its kind and date from the event, and can only
--     be written once the event has started. A standalone report's date can't
--     be in the future.
--   * Photos: the author picks which ones to show. An event's report picks
--     from the event's photos (new ones are added to the event); a
--     standalone report gets an album of its own, made when the first photo
--     is added, which also shows on the Photos page.
--   * Writing a report earns points (point_values 'trip_report'), counted on
--     the trip's date.
--   * Unread dots: a report someone else wrote, or a comment from someone
--     else, since the person last opened the report.
--   * Pushes (push_trip_reports, push_report_comments): see src/lib/notify.ts.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.trip_reports (
  id uuid primary key default gen_random_uuid(),
  -- One report per event. Set null if the event is deleted; the report keeps
  -- its circle_id, so it stays with the same people.
  event_id uuid unique references public.events (id) on delete set null,
  -- Never set null: a null circle_id means Everyone.
  circle_id uuid references public.circles (id) on delete cascade,
  -- A standalone report's own album, made with its first photo.
  album_id uuid references public.albums (id) on delete set null,
  author_id uuid references public.members (id) on delete set null,
  kind text not null check (kind in ('hike', 'fishing', 'mushrooms', 'camping', 'party', 'hangout', 'other')),
  trip_date date not null,
  title text not null check (length(trim(title)) between 1 and 100),
  place_name text check (place_name is null or length(trim(place_name)) between 1 and 120),
  body text not null check (length(trim(body)) between 1 and 20000),
  -- Conditions, for the next group: each optional.
  cond_road text check (cond_road is null or length(trim(cond_road)) between 1 and 500),
  cond_trail text check (cond_trail is null or length(trim(cond_trail)) between 1 and 500),
  cond_snow text check (cond_snow is null or length(trim(cond_snow)) between 1 and 500),
  cond_water text check (cond_water is null or length(trim(cond_water)) between 1 and 500),
  cond_bugs text check (cond_bugs is null or length(trim(cond_bugs)) between 1 and 500),
  cond_crowds text check (cond_crowds is null or length(trim(cond_crowds)) between 1 and 500),
  -- Stats: each optional.
  miles numeric(5, 1) check (miles is null or (miles > 0 and miles <= 1000)),
  gain_ft int check (gain_ft is null or gain_ft between 0 and 50000),
  duration_minutes int check (duration_minutes is null or duration_minutes between 1 and 43200),
  -- 1 easy, 2 moderate, 3 hard, 4 brutal.
  difficulty smallint check (difficulty is null or difficulty between 1 and 4),
  -- Stars, 1 to 5.
  rating smallint check (rating is null or rating between 1 and 5),
  -- What was caught or found.
  haul text check (haul is null or length(trim(haul)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.trip_reports.circle_id is
  'null = shared with Everyone; otherwise only members of this circle can see it. Kept in step with the event''s.';

create index trip_reports_circle_id_idx on public.trip_reports (circle_id);
create index trip_reports_author_id_idx on public.trip_reports (author_id);
create index trip_reports_trip_date_idx on public.trip_reports (trip_date desc);

create trigger trip_reports_set_updated_at
  before update on public.trip_reports
  for each row execute function public.set_updated_at();

-- The photos a report shows: its pick from the event's photos or its album.
create table public.trip_report_photos (
  report_id uuid not null references public.trip_reports (id) on delete cascade,
  photo_id uuid not null references public.photos (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (report_id, photo_id)
);

create index trip_report_photos_photo_id_idx on public.trip_report_photos (photo_id);

create table public.trip_report_comments (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.trip_reports (id) on delete cascade,
  author_id uuid references public.members (id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index trip_report_comments_report_idx on public.trip_report_comments (report_id, created_at);
create index trip_report_comments_author_idx on public.trip_report_comments (author_id);

-- ---------------------------------------------------------------------------
-- Keeping an event's report in step with the event
-- ---------------------------------------------------------------------------

-- An event's report takes the event's circle, kind and date (and, when it's
-- written, its place). Checks a standalone report's date and album.
create function public.trip_reports_fill()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare e public.events;
begin
  if tg_op = 'UPDATE' and new.event_id is not null and new.event_id is distinct from old.event_id then
    raise exception 'A report can''t move to another event.' using errcode = 'P0001';
  end if;

  if new.event_id is not null then
    select * into e from public.events where id = new.event_id;
    if not found then
      raise exception 'That event doesn''t exist.' using errcode = 'P0001';
    end if;
    if tg_op = 'INSERT' and e.starts_at > now() then
      raise exception 'A trip report can be written once the event has started.' using errcode = 'P0001';
    end if;
    new.circle_id := e.circle_id;
    new.kind := e.kind;
    new.trip_date := (e.starts_at at time zone 'America/Los_Angeles')::date;
    if tg_op = 'INSERT' then
      new.place_name := coalesce(new.place_name, nullif(trim(e.location_name), ''));
    end if;
  elsif (tg_op = 'INSERT' or new.trip_date is distinct from old.trip_date)
        and new.trip_date > (now() at time zone 'America/Los_Angeles')::date then
    raise exception 'A trip report is for a trip that has happened.' using errcode = 'P0001';
  end if;

  if new.album_id is not null and (tg_op = 'INSERT' or new.album_id is distinct from old.album_id) then
    if new.event_id is not null or not exists (
      select 1 from public.albums a
      where a.id = new.album_id and a.circle_id is not distinct from new.circle_id
    ) then
      raise exception 'That album doesn''t go with this report.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger trip_reports_fill
  before insert or update on public.trip_reports
  for each row execute function public.trip_reports_fill();

-- When an event moves to another circle, changes kind or changes date, its
-- report follows (trip_reports_fill does the copying).
create function public.events_sync_trip_report()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.circle_id is distinct from old.circle_id
     or new.kind is distinct from old.kind
     or new.starts_at is distinct from old.starts_at then
    update public.trip_reports set circle_id = new.circle_id where event_id = new.id;
  end if;
  return null;
end;
$$;

create trigger events_sync_trip_report
  after update on public.events
  for each row execute function public.events_sync_trip_report();

revoke execute on function public.trip_reports_fill(), public.events_sync_trip_report()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers (run as the owner so they don't depend on other tables' policies)
-- ---------------------------------------------------------------------------

create function public.can_see_report(report uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.trip_reports r
    where r.id = report and public.can_see(r.circle_id)
  );
$$;

-- The author, or an admin who can see it.
create function public.can_edit_report(report uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.trip_reports r
    where r.id = report and public.can_see(r.circle_id)
      and (r.author_id = (select auth.uid()) or public.is_admin())
  );
$$;

-- Is this photo one the report can show: one of its event's, or in its album?
create function public.report_photo_fits(report uuid, photo uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.trip_reports r
    join public.photos p on p.id = photo
    where r.id = report
      and ((r.event_id is not null and p.event_id = r.event_id)
        or (r.album_id is not null and p.album_id = r.album_id))
  );
$$;

revoke execute on function
  public.can_see_report(uuid), public.can_edit_report(uuid), public.report_photo_fits(uuid, uuid)
from public, anon;
grant execute on function
  public.can_see_report(uuid), public.can_edit_report(uuid), public.report_photo_fits(uuid, uuid)
to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.trip_reports enable row level security;
alter table public.trip_report_photos enable row level security;
alter table public.trip_report_comments enable row level security;

create policy "trip_reports_select_audience"
  on public.trip_reports for select to authenticated
  using (public.can_see(circle_id));

-- As yourself; about an event you can see, or for Everyone or a circle
-- you're in.
create policy "trip_reports_insert_own"
  on public.trip_reports for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and case when event_id is not null then public.can_see_event(event_id)
             else public.can_see(circle_id) end
  );

create policy "trip_reports_update_author_or_admin"
  on public.trip_reports for update to authenticated
  using (public.can_see(circle_id) and (author_id = (select auth.uid()) or public.is_admin()))
  with check (public.can_see(circle_id));

create policy "trip_reports_delete_author_or_admin"
  on public.trip_reports for delete to authenticated
  using (public.can_see(circle_id) and (author_id = (select auth.uid()) or public.is_admin()));

create policy "trip_report_photos_select_audience"
  on public.trip_report_photos for select to authenticated
  using (public.can_see_report(report_id));

create policy "trip_report_photos_insert_editor"
  on public.trip_report_photos for insert to authenticated
  with check (public.can_edit_report(report_id) and public.report_photo_fits(report_id, photo_id));

create policy "trip_report_photos_delete_editor"
  on public.trip_report_photos for delete to authenticated
  using (public.can_edit_report(report_id));

create policy "trip_report_comments_select_audience"
  on public.trip_report_comments for select to authenticated
  using (public.can_see_report(report_id));

create policy "trip_report_comments_insert_own"
  on public.trip_report_comments for insert to authenticated
  with check (author_id = (select auth.uid()) and public.can_see_report(report_id));

create policy "trip_report_comments_delete_author_or_admin"
  on public.trip_report_comments for delete to authenticated
  using (public.can_see_report(report_id) and (author_id = (select auth.uid()) or public.is_admin()));

-- Column grants: nobody sets ids or times, moves a report to another event
-- or circle, or rewrites someone's comment.
revoke all on public.trip_reports, public.trip_report_photos, public.trip_report_comments from anon;
revoke insert, update, delete on public.trip_reports, public.trip_report_photos, public.trip_report_comments
  from authenticated;

grant insert (
  id, event_id, circle_id, author_id, kind, trip_date, title, place_name, body,
  cond_road, cond_trail, cond_snow, cond_water, cond_bugs, cond_crowds,
  miles, gain_ft, duration_minutes, difficulty, rating, haul
) on public.trip_reports to authenticated;
grant update (
  album_id, kind, trip_date, title, place_name, body,
  cond_road, cond_trail, cond_snow, cond_water, cond_bugs, cond_crowds,
  miles, gain_ft, duration_minutes, difficulty, rating, haul
) on public.trip_reports to authenticated;
grant delete on public.trip_reports to authenticated;

grant insert (report_id, photo_id) on public.trip_report_photos to authenticated;
grant delete on public.trip_report_photos to authenticated;

grant insert (id, report_id, author_id, body) on public.trip_report_comments to authenticated;
grant delete on public.trip_report_comments to authenticated;

-- ---------------------------------------------------------------------------
-- Push settings
-- ---------------------------------------------------------------------------

alter table public.notification_settings
  add column push_trip_reports boolean not null default true,
  add column push_report_comments boolean not null default true;

grant insert (push_trip_reports, push_report_comments) on public.notification_settings to authenticated;
grant update (push_trip_reports, push_report_comments) on public.notification_settings to authenticated;

-- ---------------------------------------------------------------------------
-- Points
-- ---------------------------------------------------------------------------

insert into public.point_values (key, points, label, sort) values
  ('trip_report', 5, 'Wrote a trip report', 15);

-- As in the check_ins_and_points migration, plus a row per trip report for
-- its author: on the event's start, or a standalone report's trip date.
-- report_id is set only on those rows.
create or replace view public.points_ledger with (security_invoker = true) as
with ev as (
  select e.id, e.kind, e.created_by, e.starts_at,
         public.event_ends_at(e.starts_at, e.ends_at) as ends_at,
         public.event_nights(e.starts_at, e.ends_at) as nights
  from public.events e
  where e.starts_at <= now()
),
was_there as (
  select c.event_id, c.member_id from public.event_check_ins c where c.attended
),
counted as (
  select w.member_id, ev.id as event_id, 'attend_' || ev.kind as reason, 1 as times
  from ev join was_there w on w.event_id = ev.id
  union all
  select ev.created_by, ev.id, 'made_event', 1
  from ev where ev.created_by is not null
  union all
  select r.member_id, ev.id, r.role, count(*)::int
  from ev join public.event_roles r on r.event_id = ev.id
  where public.role_fits(ev.kind, r.role) and r.night <= ev.nights
  group by r.member_id, ev.id, r.role
  union all
  select c.driver_id, ev.id, 'driver_rider', count(*)::int
  from ev
  join public.event_cars c on c.event_id = ev.id
  join was_there w on w.event_id = ev.id and w.member_id = c.driver_id
  join public.event_car_riders cr on cr.car_id = c.id
  group by c.driver_id, ev.id
  union all
  select i.claimed_by, ev.id, 'brought_item', count(*)::int
  from ev
  join public.event_bring_items i on i.event_id = ev.id
  join was_there w on w.event_id = ev.id and w.member_id = i.claimed_by
  group by i.claimed_by, ev.id
  union all
  select r.member_id, ev.id, 'no_show', 1
  from ev join public.event_rsvps r on r.event_id = ev.id and r.status = 'going'
  where now() >= ev.ends_at + interval '48 hours'
    and not exists (select 1 from was_there w where w.event_id = ev.id and w.member_id = r.member_id)
),
reports as (
  select r.id, r.author_id, r.event_id,
         coalesce(e.starts_at, r.trip_date::timestamp at time zone 'America/Los_Angeles') as earned_at
  from public.trip_reports r
  left join public.events e on e.id = r.event_id
  where r.author_id is not null
)
select c.member_id, c.event_id, ev.starts_at as earned_at, c.reason, c.times, c.times * v.points as points,
       null::uuid as report_id
from counted c
join ev on ev.id = c.event_id
join public.point_values v on v.key = c.reason
union all
select r.author_id, r.event_id, r.earned_at, 'trip_report', 1, v.points, r.id
from reports r
join public.point_values v on v.key = 'trip_report'
where r.earned_at <= now();

-- ---------------------------------------------------------------------------
-- Unread dots
-- ---------------------------------------------------------------------------

alter table public.last_seen drop constraint last_seen_place_check;
alter table public.last_seen add constraint last_seen_place_check
  check (place in ('baseline', 'everyone', 'circle', 'event', 'report'));
alter table public.last_seen drop constraint last_seen_place_id;
alter table public.last_seen add constraint last_seen_place_id
  check ((place in ('circle', 'event', 'report')) = (place_id is not null));

-- As in the unread migration, plus 'report'.
create or replace function public.mark_seen(what text, what_id uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if what = 'baseline' then
    if what_id is not null or not public.is_active_member() then
      raise exception 'Not allowed.' using errcode = 'insufficient_privilege';
    end if;
  elsif what = 'report' then
    if what_id is null or not public.can_see_report(what_id) then
      raise exception 'Not allowed.' using errcode = 'insufficient_privilege';
    end if;
  elsif what not in ('everyone', 'circle', 'event')
     or (what = 'everyone') <> (what_id is null)
     or not public.can_see_chat(
          what,
          case when what = 'circle' then what_id end,
          case when what = 'event' then what_id end) then
    raise exception 'Not allowed.' using errcode = 'insufficient_privilege';
  end if;

  insert into public.last_seen (member_id, place, place_id, seen_at)
    values ((select auth.uid()), what, what_id, clock_timestamp())
    on conflict on constraint last_seen_one_row do update set seen_at = excluded.seen_at;
end;
$$;

-- As in the unread migration, plus ('report', id): a report someone else
-- wrote, or a comment from someone else, since the person last opened it.
create or replace function public.my_unread()
returns table (place text, place_id uuid)
language sql stable security invoker set search_path = ''
as $$
  with me as (
    select m.id,
           greatest(
             m.created_at,
             (select s.seen_at from public.last_seen s
               where s.member_id = m.id and s.place = 'baseline')
           ) as since
    from public.members m
    where m.id = (select auth.uid()) and m.status = 'active'
  ),
  seen as (
    select s.place, s.place_id, greatest(s.seen_at, me.since) as since
    from public.last_seen s
    join me on s.member_id = me.id
    where s.place in ('everyone', 'circle', 'event', 'report')
  ),
  new_messages as (
    select c.room, c.circle_id, c.event_id, max(c.created_at) as latest
    from public.chat_messages c
    cross join me
    where c.deleted_at is null
      and c.author_id is distinct from me.id
      and c.created_at > me.since
    group by c.room, c.circle_id, c.event_id
  )
  select 'event'::text, e.id
  from public.events e
  cross join me
  left join seen on seen.place = 'event' and seen.place_id = e.id
  where e.starts_at > now() - interval '14 days'
    and (
      (e.created_by is distinct from me.id
        and e.updated_at > coalesce(seen.since, me.since))
      or exists (
        select 1 from new_messages n
        where n.room = 'event' and n.event_id = e.id
          and n.latest > coalesce(seen.since, me.since))
      or (e.created_by = me.id and exists (
        select 1 from public.event_rsvps r
        where r.event_id = e.id and r.member_id <> me.id
          and r.updated_at > coalesce(seen.since, me.since)))
    )

  union all

  select 'circle', cm.circle_id
  from public.circle_members cm
  join me on cm.member_id = me.id
  left join seen on seen.place = 'circle' and seen.place_id = cm.circle_id
  where exists (
    select 1 from new_messages n
    where n.room = 'circle' and n.circle_id = cm.circle_id
      and n.latest > coalesce(seen.since, me.since))

  union all

  select 'everyone', null::uuid
  from me
  left join seen on seen.place = 'everyone'
  where exists (
    select 1 from new_messages n
    where n.room = 'everyone' and n.latest > coalesce(seen.since, me.since))

  union all

  select 'report', r.id
  from public.trip_reports r
  cross join me
  left join seen on seen.place = 'report' and seen.place_id = r.id
  where (r.author_id is distinct from me.id
         and r.created_at > coalesce(seen.since, me.since))
     or exists (
       select 1 from public.trip_report_comments c
       where c.report_id = r.id and c.author_id is distinct from me.id
         and c.created_at > coalesce(seen.since, me.since));
$$;
