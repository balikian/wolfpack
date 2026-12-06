-- Email invites to people outside the Wolfpack, members' saved contacts,
-- and guests' email choices.
--
-- Rules:
--   * Any member who can see an event can invite people to it by email,
--     until it starts. An invite adds them to the guest list with no answer
--     yet (status null) and emails them their own link, which opens with
--     their name and email already known. An email already on the list
--     isn't added twice. Invites count toward the 150-guest limit.
--   * Someone who has asked for no more Wolfpack emails (email_opt_outs) is
--     never invited again. They can still answer from a share link if they
--     choose to, but get no emails.
--   * Each invite saves the name and email to the inviting member's own
--     contacts (member_contacts), for next time. Nobody else sees them.
--   * Guests get emails about the event they're on (changes, cancellation,
--     a reminder the day before if they're in) until they stop them, for
--     that event (event_guests.unsubscribed) or for good (email_opt_outs).

-- ---------------------------------------------------------------------------
-- Invited guests
-- ---------------------------------------------------------------------------

-- No answer yet = invited. The check on status still allows only
-- going / maybe / no otherwise.
alter table public.event_guests alter column status drop not null;

alter table public.event_guests
  add column invited_by uuid references public.members (id) on delete set null,
  -- Stopped emails about this event.
  add column unsubscribed boolean not null default false,
  -- When the day-before reminder went (so it goes once).
  add column reminded_at timestamptz;

grant select (invited_by) on public.event_guests to authenticated;

-- ---------------------------------------------------------------------------
-- No more Wolfpack emails, ever (server only)
-- ---------------------------------------------------------------------------

create table public.email_opt_outs (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);

alter table public.email_opt_outs enable row level security;
revoke all on public.email_opt_outs from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Members' saved contacts
-- ---------------------------------------------------------------------------

create table public.member_contacts (
  member_id uuid not null references public.members (id) on delete cascade,
  email text not null check (
    email = lower(email) and length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  name text not null check (length(trim(name)) between 1 and 60),
  last_invited_at timestamptz not null default now(),
  primary key (member_id, email)
);

alter table public.member_contacts enable row level security;

create policy "member_contacts_own"
  on public.member_contacts for all to authenticated
  using (member_id = (select auth.uid()) and public.is_active_member())
  with check (member_id = (select auth.uid()) and public.is_active_member());

revoke all on public.member_contacts from anon;
grant select, insert, update, delete on public.member_contacts to authenticated;

-- ---------------------------------------------------------------------------
-- Inviting
-- ---------------------------------------------------------------------------

-- The caller invites one person. outcome is:
--   invited      added to the guest list (email them)
--   waiting      already invited, no answer yet (email them again, maybe)
--   answered     already answered (leave them be)
--   opted_out    asked for no more Wolfpack emails (leave them be)
create function public.invite_guest(event uuid, guest_name text, guest_email text)
returns table (guest_id uuid, outcome text)
language plpgsql security definer set search_path = ''
as $$
declare
  g public.event_guests;
  mail text := lower(trim(guest_email));
begin
  if not public.is_active_member() or not public.can_see_event(event) then
    raise exception 'Not allowed.' using errcode = 'insufficient_privilege';
  end if;
  perform public.guest_check_open(event);

  select * into g from public.event_guests eg where eg.event_id = event and eg.email = mail;
  if found then
    return query select g.id, case when g.status is null then 'waiting' else 'answered' end;
    return;
  end if;
  if exists (select 1 from public.email_opt_outs o where o.email = mail) then
    return query select null::uuid, 'opted_out';
    return;
  end if;
  if (select count(*) from public.event_guests eg where eg.event_id = event) >= 150 then
    raise exception 'The guest list is full.' using errcode = 'P0001';
  end if;

  insert into public.event_guests (event_id, name, email, status, invited_by)
    values (event, trim(guest_name), mail, null, (select auth.uid()))
    returning * into g;
  return query select g.id, 'invited';
end;
$$;

revoke execute on function public.invite_guest(uuid, text, text) from public, anon;
grant execute on function public.invite_guest(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Stopping emails (secret key only, from the guest's own link)
-- ---------------------------------------------------------------------------

-- everything = false: no more emails about this event. true: none from the
-- Wolfpack at all, for any event, and no more invites.
create function public.guest_unsubscribe(guest text, everything boolean)
returns void
language plpgsql set search_path = ''
as $$
declare g public.event_guests := public.guest_by_token(guest);
begin
  update public.event_guests set unsubscribed = true where id = g.id;
  if everything then
    update public.event_guests set unsubscribed = true where email = g.email;
    insert into public.email_opt_outs (email) values (g.email) on conflict do nothing;
  end if;
end;
$$;

-- May this address get emails about this guest's event?
create function public.guest_emailable(guest uuid)
returns boolean
language sql stable set search_path = ''
as $$
  select exists (
    select 1 from public.event_guests g
    where g.id = guest and not g.unsubscribed
      and not exists (select 1 from public.email_opt_outs o where o.email = g.email)
  );
$$;

revoke execute on function public.guest_unsubscribe(text, boolean), public.guest_emailable(uuid)
  from public, anon, authenticated;
grant execute on function public.guest_unsubscribe(text, boolean), public.guest_emailable(uuid)
  to service_role;
