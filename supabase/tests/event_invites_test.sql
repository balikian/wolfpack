-- Email invites, saved contacts and guests' email choices: tests. Run after
-- the event_invites migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, a secret circle and events inside one transaction, checks
-- inviting, contacts and stopping emails, then rolls everything back.
--
--   * Every check passed: the editor shows one row, "All event invite tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   B  member; made e1, e2, e3 and e4; in Test Hideout (secret)
--   C  member
--   D  deactivated member
--
-- Test events (all for Everyone except e2):
--   e1  party tomorrow
--   e2  party in Test Hideout tomorrow
--   e3  get-together that started an hour ago
--   e4  party next week
--
-- "The site" below is the service_role, which is what the server uses for
-- guests.

begin;

-- ---------------------------------------------------------------------------
-- Setup (runs as the database owner, so row-level security doesn't apply)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000d', 'test-d@example.invalid', 'authenticated', 'authenticated');

insert into public.members (id, display_name, role, status) values
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000d', 'Test D', 'member', 'deactivated');

insert into public.circles (id, name, kind) values
  ('00000000-0000-4000-8000-0000000000c1', 'Test Hideout', 'secret');
insert into public.circle_members (circle_id, member_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b');

insert into public.events (id, created_by, circle_id, kind, title, starts_at, ends_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', null, 'party', 'Test party',
   now() + interval '1 day', null),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000c1', 'party', 'Test secret party',
   now() + interval '1 day', null),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-00000000000b', null, 'hangout', 'Test get-together',
   now() - interval '1 hour', now() + interval '3 hours'),
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-00000000000b', null, 'party', 'Test later party',
   now() + interval '7 days', null);

-- Bob is already a guest of e1 and e4 (from share links).
insert into public.event_guests (event_id, name, email, status, token) values
  ('00000000-0000-4000-8000-0000000000e1', 'Test Bob', 'bob@example.invalid', 'going', 'test-bob-e1'),
  ('00000000-0000-4000-8000-0000000000e4', 'Test Bob', 'bob@example.invalid', 'going', 'test-bob-e4');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- C invites
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare r record;
begin
  select * into r from public.invite_guest('00000000-0000-4000-8000-0000000000e1', ' Test Ann ', 'Ann@Example.invalid');
  assert r.outcome = 'invited' and r.guest_id is not null, format('FAIL: C could not invite Ann (%s)', r.outcome);
end $$;

-- (Members can't read guests' emails, so the owner checks Ann's row.)
reset role;
do $$
begin
  assert (select status is null and name = 'Test Ann' and invited_by = '00000000-0000-4000-8000-00000000000c'
          from public.event_guests where email = 'ann@example.invalid'),
    'FAIL: Ann should be on the list with no answer, invited by C';
end $$;
set local role authenticated;

do $$
declare r record;
begin
  -- Again: already waiting.
  select * into r from public.invite_guest('00000000-0000-4000-8000-0000000000e1', 'Test Ann', 'ann@example.invalid');
  assert r.outcome = 'waiting', format('FAIL: inviting Ann twice should say waiting, said %s', r.outcome);
  -- Bob already answered.
  select * into r from public.invite_guest('00000000-0000-4000-8000-0000000000e1', 'Test Bob', 'bob@example.invalid');
  assert r.outcome = 'answered', format('FAIL: inviting Bob should say answered, said %s', r.outcome);
  assert (select status from public.event_guests where name = 'Test Bob' and event_id = '00000000-0000-4000-8000-0000000000e1') = 'going',
    'FAIL: inviting Bob changed his answer';

  begin
    perform public.invite_guest('00000000-0000-4000-8000-0000000000e2', 'Test Sneaky', 'sneaky@example.invalid');
    raise exception 'FAIL: C invited someone to a secret event C can''t see';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.invite_guest('00000000-0000-4000-8000-0000000000e3', 'Test Late', 'late@example.invalid');
    raise exception 'FAIL: C invited someone after the event started';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    perform public.invite_guest('00000000-0000-4000-8000-0000000000e1', 'Test Bad', 'not-an-email');
    raise exception 'FAIL: a bad email was invited';
  exception when check_violation then null;
  end;
  begin
    perform 1 from public.email_opt_outs;
    raise exception 'FAIL: C read the opt-out list';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.guest_unsubscribe('test-bob-e1', true);
    raise exception 'FAIL: a member called guest_unsubscribe';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- C's contacts are C's own
-- ---------------------------------------------------------------------------

insert into public.member_contacts (member_id, email, name)
  values ('00000000-0000-4000-8000-00000000000c', 'ann@example.invalid', 'Test Ann');
-- Saving again (the next invite) updates the name.
insert into public.member_contacts (member_id, email, name)
  values ('00000000-0000-4000-8000-00000000000c', 'ann@example.invalid', 'Test Annie')
  on conflict (member_id, email) do update set name = excluded.name, last_invited_at = now();

do $$
begin
  assert (select name from public.member_contacts where email = 'ann@example.invalid') = 'Test Annie',
    'FAIL: C could not update a contact';
  begin
    insert into public.member_contacts (member_id, email, name)
      values ('00000000-0000-4000-8000-00000000000b', 'planted@example.invalid', 'Test Planted');
    raise exception 'FAIL: C added a contact to B''s list';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
do $$
declare n int;
begin
  assert not exists (select 1 from public.member_contacts), 'FAIL: B sees C''s contacts';
  with d as (delete from public.member_contacts returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: B deleted C''s contacts';
end $$;

-- D is deactivated: no contacts, no invites.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);
do $$
begin
  begin
    perform public.invite_guest('00000000-0000-4000-8000-0000000000e1', 'Test Dee', 'dee@example.invalid');
    raise exception 'FAIL: a deactivated member invited someone';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Not signed in: nothing
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
do $$
begin
  begin
    perform public.invite_guest('00000000-0000-4000-8000-0000000000e1', 'Test Bot', 'bot@example.invalid');
    raise exception 'FAIL: anon invited someone';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.member_contacts;
    raise exception 'FAIL: anon read contacts';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- The site: Ann answers; Bob stops emails
-- ---------------------------------------------------------------------------
reset role;
set local role service_role;

do $$
declare ann text := (select token from public.event_guests where email = 'ann@example.invalid');
begin
  perform public.guest_answer(ann, 'going', 1);
  assert (select status = 'going' and extra = 1 from public.event_guests where token = ann), 'FAIL: Ann could not answer her invite';
  assert public.guest_emailable((select id from public.event_guests where token = ann)), 'FAIL: Ann should get emails';

  -- Bob stops emails about e1 only.
  perform public.guest_unsubscribe('test-bob-e1', false);
  assert not public.guest_emailable((select id from public.event_guests where token = 'test-bob-e1')),
    'FAIL: Bob still gets emails about e1';
  assert public.guest_emailable((select id from public.event_guests where token = 'test-bob-e4')),
    'FAIL: stopping e1''s emails stopped e4''s too';
  assert not exists (select 1 from public.email_opt_outs where email = 'bob@example.invalid'),
    'FAIL: stopping one event''s emails opted Bob out of everything';

  -- Ann stops everything.
  perform public.guest_unsubscribe(ann, true);
  assert exists (select 1 from public.email_opt_outs where email = 'ann@example.invalid'), 'FAIL: Ann is not on the opt-out list';
  assert not public.guest_emailable((select id from public.event_guests where token = ann)), 'FAIL: Ann still gets emails';
end $$;

-- Later Ann answers e4 from its share link herself: still no emails.
reset role;
insert into public.event_guests (event_id, name, email, status, token) values
  ('00000000-0000-4000-8000-0000000000e4', 'Test Ann', 'ann@example.invalid', 'going', 'test-ann-e4');
set local role service_role;
do $$
begin
  assert not public.guest_emailable((select id from public.event_guests where token = 'test-ann-e4')),
    'FAIL: Ann gets emails about e4 after opting out of everything';
end $$;
delete from public.event_guests where token = 'test-ann-e4';

-- Ann can't be invited again, to anything.
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
do $$
declare r record;
begin
  select * into r from public.invite_guest('00000000-0000-4000-8000-0000000000e4', 'Test Ann', 'ann@example.invalid');
  assert r.outcome = 'opted_out' and r.guest_id is null, format('FAIL: inviting Ann after she opted out said %s', r.outcome);
  assert not exists (select 1 from public.event_guests where event_id = '00000000-0000-4000-8000-0000000000e4' and name = 'Test Ann'),
    'FAIL: Ann was added after she opted out';
end $$;

-- A full guest list.
reset role;
insert into public.event_guests (event_id, name, email, status)
  select '00000000-0000-4000-8000-0000000000e4', 'Test Crowd ' || n, 'crowd' || n || '@example.invalid', 'going'
  from generate_series(1, 149) n;
set local role authenticated;
do $$
begin
  perform public.invite_guest('00000000-0000-4000-8000-0000000000e4', 'Test One Too Many', 'toomany@example.invalid');
  raise exception 'FAIL: the 151st guest was invited';
exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
end $$;

reset role;
select 'All event invite tests passed' as result;

rollback;
