-- Email notification settings tests. Run after the email_notifications migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people inside one transaction, checks the rules, then rolls
-- everything back.
--
--   * Every check passed: the editor shows one row, "All notification tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people: B, C and E are members (E never saves settings); D is
-- deactivated and already has a settings row.

begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000d', 'test-d@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000e', 'test-e@example.invalid', 'authenticated', 'authenticated');

insert into public.members (id, display_name, role, status) values
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000d', 'Test D', 'member', 'deactivated'),
  ('00000000-0000-4000-8000-00000000000e', 'Test E', 'member', 'active');

insert into public.notification_settings (member_id, new_events) values
  ('00000000-0000-4000-8000-00000000000d', 'weekly');
insert into public.notifications_sent (kind, member_id, key) values
  ('weekly', '00000000-0000-4000-8000-00000000000d', '2026-12-07');

set local role authenticated;

-- C saves their settings first, so B has someone else's row to try.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
insert into public.notification_settings (member_id, new_events, event_changes, reminders)
  values ('00000000-0000-4000-8000-00000000000c', 'off', false, false);

-- B: makes, reads and changes only their own row.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  insert into public.notification_settings (member_id) values ('00000000-0000-4000-8000-00000000000b');
  assert (select new_events from public.notification_settings
    where member_id = '00000000-0000-4000-8000-00000000000b') = 'each',
    'FAIL: a new settings row did not default to an email for each new event';
  assert (select event_changes and reminders from public.notification_settings
    where member_id = '00000000-0000-4000-8000-00000000000b'),
    'FAIL: a new settings row did not default to change emails and reminders';

  with u as (update public.notification_settings set new_events = 'weekly', reminders = false
    where member_id = '00000000-0000-4000-8000-00000000000b' returning 1) select count(*) into n from u;
  assert n = 1, 'FAIL: B could not change their own settings';

  select count(*) into n from public.notification_settings;
  assert n = 1, format('FAIL: B should see only their own settings, saw %s rows', n);

  with u as (update public.notification_settings set new_events = 'each'
    where member_id = '00000000-0000-4000-8000-00000000000c' returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: B changed C''s settings';

  begin
    insert into public.notification_settings (member_id) values ('00000000-0000-4000-8000-00000000000e');
    raise exception 'FAIL: B made a settings row for E';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.notification_settings set member_id = '00000000-0000-4000-8000-00000000000c'
      where member_id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: B was allowed to try moving their settings to C';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.notification_settings set new_events = 'hourly'
      where member_id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAIL: an unknown new-events choice was saved';
  exception when check_violation then null;
  end;

  -- The record of sent emails is the server's alone.
  begin
    perform 1 from public.notifications_sent;
    raise exception 'FAIL: B could read the sent-email record';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.notifications_sent (kind, member_id, key)
      values ('reminder', '00000000-0000-4000-8000-00000000000b', 'x');
    raise exception 'FAIL: B could write to the sent-email record';
  exception when insufficient_privilege then null;
  end;
end $$;

-- D (deactivated): can't read or change their old row, or make a new one.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  select count(*) into n from public.notification_settings;
  assert n = 0, 'FAIL: a deactivated member could read their settings';

  with u as (update public.notification_settings set new_events = 'each'
    where member_id = '00000000-0000-4000-8000-00000000000d' returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: a deactivated member changed their settings';
end $$;

reset role;

-- Signed out: nothing at all.
set local role anon;
do $$
begin
  begin
    perform 1 from public.notification_settings;
    raise exception 'FAIL: a signed-out visitor could read settings';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$
begin
  assert (select new_events from public.notification_settings
    where member_id = '00000000-0000-4000-8000-00000000000c') = 'off', 'FAIL: C''s settings were changed';
  assert (select new_events from public.notification_settings
    where member_id = '00000000-0000-4000-8000-00000000000d') = 'weekly', 'FAIL: D''s settings were changed';
  assert (select count(*) from public.notifications_sent
    where member_id = '00000000-0000-4000-8000-00000000000b') = 0, 'FAIL: a sent-email record was written for B';
  assert not exists (select 1 from public.notification_settings
    where member_id = '00000000-0000-4000-8000-00000000000e'), 'FAIL: a settings row was made for E';
end $$;

select 'All notification tests passed' as result;

rollback;
