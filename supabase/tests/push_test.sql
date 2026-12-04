-- Push notification tests. Run after the push_notifications migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people inside one transaction, checks the rules, then rolls
-- everything back.
--
--   * Every check passed: the editor shows one row, "All push tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people: B and C are members. C has a phone set up for notifications.

begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated');

insert into public.members (id, display_name, role, status) values
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active');

insert into public.push_subscriptions (endpoint, member_id, p256dh, auth) values
  ('https://fcm.googleapis.com/fcm/send/test-c', '00000000-0000-4000-8000-00000000000c', 'key', 'auth');
insert into public.notification_settings (member_id) values ('00000000-0000-4000-8000-00000000000c');

-- The table keeps out anything that isn't a web address.
do $$
begin
  begin
    insert into public.push_subscriptions (endpoint, member_id, p256dh, auth)
      values ('http://example.invalid/x', '00000000-0000-4000-8000-00000000000c', 'key', 'auth');
    raise exception 'FAIL: a push address without https was saved';
  exception when check_violation then null;
  end;
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  -- Devices are the server's business: people can't list, add or remove them.
  begin
    perform 1 from public.push_subscriptions;
    raise exception 'FAIL: B could read the list of devices';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.push_subscriptions (endpoint, member_id, p256dh, auth)
      values ('https://fcm.googleapis.com/fcm/send/test-b', '00000000-0000-4000-8000-00000000000b', 'key', 'auth');
    raise exception 'FAIL: B could add a device directly';
  exception when insufficient_privilege then null;
  end;
  begin
    -- No WHERE, so this tests deleting itself, not reading.
    delete from public.push_subscriptions;
    raise exception 'FAIL: B could remove devices';
  exception when insufficient_privilege then null;
  end;

  -- B's push choices: the defaults, then changed.
  insert into public.notification_settings (member_id) values ('00000000-0000-4000-8000-00000000000b');
  assert (select push_new_events and push_event_changes and push_reminders and push_chat_circles
                 and push_chat_events and not push_chat_everyone
          from public.notification_settings where member_id = '00000000-0000-4000-8000-00000000000b'),
    'FAIL: push defaults should be on for everything except the Pack chat';

  with u as (update public.notification_settings set push_chat_everyone = true, push_new_events = false
    where member_id = '00000000-0000-4000-8000-00000000000b' returning 1) select count(*) into n from u;
  assert n = 1, 'FAIL: B could not change their push choices';

  with u as (update public.notification_settings set push_chat_everyone = true
    where member_id = '00000000-0000-4000-8000-00000000000c' returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: B changed C''s push choices';
end $$;

reset role;

set local role anon;
do $$
begin
  begin
    perform 1 from public.push_subscriptions;
    raise exception 'FAIL: a signed-out visitor could read the list of devices';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$
begin
  assert (select count(*) from public.push_subscriptions where member_id = '00000000-0000-4000-8000-00000000000c') = 1,
    'FAIL: C''s device was removed';
  assert not (select push_chat_everyone from public.notification_settings
    where member_id = '00000000-0000-4000-8000-00000000000c'), 'FAIL: C''s push choices were changed';
  assert (select push_chat_everyone and not push_new_events from public.notification_settings
    where member_id = '00000000-0000-4000-8000-00000000000b'), 'FAIL: B''s push choices weren''t saved';
end $$;

select 'All push tests passed' as result;

rollback;
