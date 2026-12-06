-- Sharing events with people outside the Wolfpack ("guests").
--
-- Rules:
--   * Any member who can see an event can make its share link; there's one
--     link per event. Anyone with the link sees the event (not its chat,
--     photos, rides or points, and not the circle's name) and can RSVP with
--     a name and email, without signing in. The event's maker or an admin
--     can turn the link off, or swap it for a new one (the old one stops).
--   * Each guest gets their own link (event_guests.token) for changing their
--     answer and using the bring list. It keeps working if the share link
--     is turned off.
--   * Guests answer going / maybe / can't, with how many people they're
--     bringing (0 to 10). Answers close when the event starts, like
--     members'. The same email can only be on an event's guest list once:
--     answering again with it changes nothing (the site emails that person
--     their own link instead), so nobody can change someone else's answer.
--     An event takes at most 150 guests, to keep bots from filling it.
--   * Guests claim bring-list items, let go of their own claims, and add
--     items (at most 40 added by guests per event) until the event ends;
--     they can remove items they added.
--   * Members who can see the event see its guests' names and answers, not
--     their emails or links. The event's maker or an admin can remove a
--     guest.
--   * Guests never sign in: the site's server does everything for them with
--     the secret key, through the guest_* functions below, which only it can
--     call. Guests don't check in or get points.

-- ---------------------------------------------------------------------------
-- Share links
-- ---------------------------------------------------------------------------

create table public.event_shares (
  event_id uuid primary key references public.events (id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.event_shares enable row level security;

create policy "event_shares_select_audience"
  on public.event_shares for select to authenticated
  using (public.can_see_event(event_id));

revoke all on public.event_shares from anon;
revoke insert, update, delete on public.event_shares from authenticated;

-- The event's share link, made now if it doesn't have one yet.
create function public.share_event(event uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare t text;
begin
  if not public.can_see_event(event) then
    raise exception 'Not allowed.' using errcode = 'insufficient_privilege';
  end if;
  insert into public.event_shares (event_id, created_by)
    values (event, (select auth.uid()))
    on conflict (event_id) do nothing;
  select s.token into t from public.event_shares s where s.event_id = event;
  return t;
end;
$$;

-- The event's maker or an admin turns the link off, or (renew) swaps it
-- for a new one. Returns the new link, or null.
create function public.unshare_event(event uuid, renew boolean)
returns text
language plpgsql security definer set search_path = ''
as $$
declare t text;
begin
  if not public.can_see_event(event) or not (public.is_event_maker(event) or public.is_admin()) then
    raise exception 'Not allowed.' using errcode = 'insufficient_privilege';
  end if;
  delete from public.event_shares where event_id = event;
  if renew then
    insert into public.event_shares (event_id, created_by)
      values (event, (select auth.uid()))
      returning token into t;
  end if;
  return t;
end;
$$;

revoke execute on function public.share_event(uuid), public.unshare_event(uuid, boolean) from public, anon;
grant execute on function public.share_event(uuid), public.unshare_event(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Guests
-- ---------------------------------------------------------------------------

create table public.event_guests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  -- Kept lowercase, so the same address can't be added twice.
  email text not null check (
    email = lower(email) and length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  status text not null check (status in ('going', 'maybe', 'no')),
  -- People they're bringing, not counting themselves.
  extra smallint not null default 0 check (extra between 0 and 10),
  -- Their own link. Never shown to members.
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  -- When the site last emailed them their link (to avoid emailing someone
  -- over and over when their address is typed in again).
  link_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint event_guests_one_email unique (event_id, email)
);

create index event_guests_event_id_idx on public.event_guests (event_id, created_at);

alter table public.event_guests enable row level security;

create policy "event_guests_select_audience"
  on public.event_guests for select to authenticated
  using (public.can_see_event(event_id));

create policy "event_guests_delete_maker_or_admin"
  on public.event_guests for delete to authenticated
  using (public.can_see_event(event_id) and (public.is_event_maker(event_id) or public.is_admin()));

revoke all on public.event_guests from anon, authenticated;
-- Not email, token or link_sent_at.
grant select (id, event_id, name, status, extra, created_at, updated_at) on public.event_guests to authenticated;
grant delete on public.event_guests to authenticated;

-- ---------------------------------------------------------------------------
-- Guests on the bring list
-- ---------------------------------------------------------------------------

alter table public.event_bring_items
  add column added_by_guest uuid references public.event_guests (id) on delete set null,
  add column claimed_by_guest uuid references public.event_guests (id) on delete set null,
  add constraint event_bring_items_one_claimer check (claimed_by is null or claimed_by_guest is null);

create index event_bring_items_claimed_by_guest_idx on public.event_bring_items (claimed_by_guest);
create index event_bring_items_added_by_guest_idx on public.event_bring_items (added_by_guest);

-- A claim by a member or a guest records when it was made.
create or replace function public.event_bring_items_claimed_at()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT'
     or new.claimed_by is distinct from old.claimed_by
     or new.claimed_by_guest is distinct from old.claimed_by_guest then
    new.claimed_at := case when coalesce(new.claimed_by, new.claimed_by_guest) is null then null else now() end;
  end if;
  return new;
end;
$$;

drop trigger event_bring_items_claimed_at on public.event_bring_items;
create trigger event_bring_items_claimed_at
  before insert or update of claimed_by, claimed_by_guest on public.event_bring_items
  for each row execute function public.event_bring_items_claimed_at();

-- Members can't take an item a guest is bringing.
drop policy "event_bring_items_update_claim" on public.event_bring_items;
create policy "event_bring_items_update_claim"
  on public.event_bring_items for update to authenticated
  using (
    public.can_see_event(event_id)
    and claimed_by_guest is null
    and (claimed_by is null or claimed_by = (select auth.uid()))
  )
  with check (claimed_by is null or claimed_by = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- What the site does for guests (secret key only)
-- ---------------------------------------------------------------------------

-- The guest with this personal link, and their event.
create function public.guest_by_token(guest text)
returns public.event_guests
language plpgsql stable set search_path = ''
as $$
declare g public.event_guests;
begin
  select * into g from public.event_guests where token = guest;
  if not found then
    raise exception 'That link doesn''t work any more.' using errcode = 'P0001';
  end if;
  return g;
end;
$$;

create function public.guest_check_open(event uuid)
returns void
language plpgsql stable set search_path = ''
as $$
begin
  if exists (select 1 from public.events e where e.id = event and e.starts_at <= now()) then
    raise exception 'It''s already started, so answers are closed.' using errcode = 'P0001';
  end if;
end;
$$;

create function public.guest_check_not_over(event uuid)
returns void
language plpgsql stable set search_path = ''
as $$
begin
  if exists (select 1 from public.events e where e.id = event
             and public.event_ends_at(e.starts_at, e.ends_at) <= now()) then
    raise exception 'It''s over, so the bring list is closed.' using errcode = 'P0001';
  end if;
end;
$$;

-- Someone with the share link answers. If their email is already on the
-- list, nothing changes and `already` is true.
create function public.guest_rsvp(share text, guest_name text, guest_email text, answer text, extra_people int)
returns table (guest_id uuid, guest_token text, already boolean, event_id uuid)
language plpgsql set search_path = ''
as $$
declare
  ev uuid;
  g public.event_guests;
  mail text := lower(trim(guest_email));
begin
  select s.event_id into ev from public.event_shares s where s.token = share;
  if ev is null then
    raise exception 'This link has been turned off.' using errcode = 'P0001';
  end if;
  perform public.guest_check_open(ev);

  select * into g from public.event_guests eg where eg.event_id = ev and eg.email = mail;
  if found then
    return query select g.id, g.token, true, ev;
    return;
  end if;
  if (select count(*) from public.event_guests eg where eg.event_id = ev) >= 150 then
    raise exception 'The guest list is full.' using errcode = 'P0001';
  end if;

  insert into public.event_guests (event_id, name, email, status, extra)
    values (ev, trim(guest_name), mail, answer, extra_people)
    returning * into g;
  return query select g.id, g.token, false, ev;
end;
$$;

-- A guest changes their answer.
create function public.guest_answer(guest text, answer text, extra_people int)
returns uuid
language plpgsql set search_path = ''
as $$
declare g public.event_guests := public.guest_by_token(guest);
begin
  perform public.guest_check_open(g.event_id);
  update public.event_guests
    set status = answer, extra = extra_people, updated_at = now()
    where id = g.id;
  return g.event_id;
end;
$$;

-- A guest says they'll bring something, or lets go of their claim.
create function public.guest_claim_item(guest text, item uuid, claim boolean)
returns void
language plpgsql set search_path = ''
as $$
declare g public.event_guests := public.guest_by_token(guest);
begin
  perform public.guest_check_not_over(g.event_id);
  if claim then
    update public.event_bring_items
      set claimed_by_guest = g.id
      where id = item and event_id = g.event_id and claimed_by is null and claimed_by_guest is null;
    if not found then
      raise exception 'Someone''s already bringing that.' using errcode = 'P0001';
    end if;
  else
    update public.event_bring_items
      set claimed_by_guest = null
      where id = item and event_id = g.event_id and claimed_by_guest = g.id;
  end if;
end;
$$;

-- A guest adds something to the bring list, optionally as theirs to bring.
create function public.guest_add_item(guest text, item_name text, mine boolean)
returns void
language plpgsql set search_path = ''
as $$
declare g public.event_guests := public.guest_by_token(guest);
begin
  perform public.guest_check_not_over(g.event_id);
  if (select count(*) from public.event_bring_items i
      where i.event_id = g.event_id and i.added_by_guest is not null) >= 40 then
    raise exception 'The bring list is full.' using errcode = 'P0001';
  end if;
  insert into public.event_bring_items (event_id, name, added_by_guest, claimed_by_guest)
    values (g.event_id, trim(item_name), g.id, case when mine then g.id end);
end;
$$;

-- A guest removes something they added.
create function public.guest_remove_item(guest text, item uuid)
returns void
language plpgsql set search_path = ''
as $$
declare g public.event_guests := public.guest_by_token(guest);
begin
  perform public.guest_check_not_over(g.event_id);
  delete from public.event_bring_items
    where id = item and event_id = g.event_id and added_by_guest = g.id;
end;
$$;

revoke execute on function
  public.guest_by_token(text), public.guest_check_open(uuid), public.guest_check_not_over(uuid),
  public.guest_rsvp(text, text, text, text, int), public.guest_answer(text, text, int),
  public.guest_claim_item(text, uuid, boolean), public.guest_add_item(text, text, boolean),
  public.guest_remove_item(text, uuid)
from public, anon, authenticated;
grant execute on function
  public.guest_by_token(text), public.guest_check_open(uuid), public.guest_check_not_over(uuid),
  public.guest_rsvp(text, text, text, text, int), public.guest_answer(text, text, int),
  public.guest_claim_item(text, uuid, boolean), public.guest_add_item(text, text, boolean),
  public.guest_remove_item(text, uuid)
to service_role;
