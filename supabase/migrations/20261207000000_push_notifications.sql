-- Push notifications to phones (and desktop browsers): the devices each
-- person turned them on for, and what they want pushed.
--
-- A device is identified by its push endpoint, a URL at the browser maker's
-- push service. Only the site's server reads or writes these rows (the
-- secret-key client, after checking who's asking): when someone signs in on
-- a phone that was set up for someone else, the server moves the device to
-- them, which row-level security wouldn't allow.

create table public.push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) <= 1000),
  member_id uuid not null references public.members (id) on delete cascade,
  -- The device's keys for encrypting what's sent to it.
  p256dh text not null check (length(p256dh) between 1 and 200),
  auth text not null check (length(auth) between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index push_subscriptions_member_id_idx on public.push_subscriptions (member_id);

create trigger push_subscriptions_set_updated_at
  before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- What each person wants pushed. Defaults: everything about events, chat in
-- their circles and in events they're going to, but not the Everyone room.
alter table public.notification_settings
  add column push_new_events boolean not null default true,
  add column push_event_changes boolean not null default true,
  add column push_reminders boolean not null default true,
  add column push_chat_circles boolean not null default true,
  add column push_chat_events boolean not null default true,
  add column push_chat_everyone boolean not null default false;

grant insert (
  push_new_events, push_event_changes, push_reminders,
  push_chat_circles, push_chat_events, push_chat_everyone
) on public.notification_settings to authenticated;
grant update (
  push_new_events, push_event_changes, push_reminders,
  push_chat_circles, push_chat_events, push_chat_everyone
) on public.notification_settings to authenticated;
