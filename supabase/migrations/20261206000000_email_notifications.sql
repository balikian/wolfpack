-- Email notifications: each person's choices, and a record of the scheduled
-- emails already sent so a retried job never sends one twice.
--
-- Someone with no settings row gets the defaults: an email for each new
-- event, emails when an event they're going to changes or is cancelled, and
-- a reminder the day before. The emails themselves are sent by the site's
-- server (the secret key reads addresses), never from the browser.

create table public.notification_settings (
  member_id uuid primary key references public.members (id) on delete cascade,
  -- New events: an email each, a weekly roundup on Mondays, or none.
  new_events text not null default 'each' check (new_events in ('each', 'weekly', 'off')),
  -- Changes to or cancellation of an event you said "I'm in" or "Maybe" to.
  event_changes boolean not null default true,
  -- The morning before an event you said "I'm in" to.
  reminders boolean not null default true,
  updated_at timestamptz not null default now()
);

create trigger notification_settings_set_updated_at
  before update on public.notification_settings
  for each row execute function public.set_updated_at();

alter table public.notification_settings enable row level security;

-- Each person sees and changes only their own row.
create policy "notification_settings_select_own"
  on public.notification_settings for select to authenticated
  using (member_id = (select auth.uid()) and public.is_active_member());

create policy "notification_settings_insert_own"
  on public.notification_settings for insert to authenticated
  with check (member_id = (select auth.uid()) and public.is_active_member());

create policy "notification_settings_update_own"
  on public.notification_settings for update to authenticated
  using (member_id = (select auth.uid()) and public.is_active_member())
  with check (member_id = (select auth.uid()) and public.is_active_member());

revoke all on public.notification_settings from anon, authenticated;
grant select on public.notification_settings to authenticated;
grant insert (member_id, new_events, event_changes, reminders) on public.notification_settings to authenticated;
grant update (new_events, event_changes, reminders) on public.notification_settings to authenticated;

-- Scheduled emails already sent. `key` is what makes one unique: the event
-- and its day for a reminder (a moved event gets a new one), the Monday's
-- date for a roundup. Only the server's daily job reads or writes this.
create table public.notifications_sent (
  kind text not null check (kind in ('reminder', 'weekly')),
  member_id uuid not null references public.members (id) on delete cascade,
  key text not null check (length(key) between 1 and 100),
  sent_at timestamptz not null default now(),
  primary key (kind, member_id, key)
);

alter table public.notifications_sent enable row level security;
revoke all on public.notifications_sent from anon, authenticated;
