-- Sharing events with guests: tests. Run after the event_sharing migration.
--
-- Paste the whole file into the Supabase SQL editor and run it. It creates
-- test people, a secret circle and events inside one transaction, checks
-- share links, guest answers and the bring list, then rolls everything back.
--
--   * Every check passed: the editor shows one row, "All event sharing tests passed".
--   * A check failed: it stops with an error that starts with "FAIL:".
--
-- Test people:
--   A  admin; not in the secret circle
--   B  member; made e1, e2, e3 and e4; in Test Hideout (secret)
--   C  member
--
-- Test events (all for Everyone except e2):
--   e1  party tomorrow
--   e2  party in Test Hideout tomorrow
--   e3  get-together that started an hour ago and ends in 3 hours
--   e4  party that ended yesterday
--
-- "The site" below is the service_role, which is what the server uses for
-- guests.

begin;

-- ---------------------------------------------------------------------------
-- Setup (runs as the database owner, so row-level security doesn't apply)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-00000000000a', 'test-a@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000b', 'test-b@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000c', 'test-c@example.invalid', 'authenticated', 'authenticated');

insert into public.members (id, display_name, role, status) values
  ('00000000-0000-4000-8000-00000000000a', 'Test A', 'admin', 'active'),
  ('00000000-0000-4000-8000-00000000000b', 'Test B', 'member', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Test C', 'member', 'active');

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
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-00000000000b', null, 'party', 'Test old party',
   now() - interval '2 days', now() - interval '1 day');

insert into public.event_bring_items (id, event_id, added_by, name) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', 'Test ice'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000b', 'Test chips'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000b', 'Test secret snacks'),
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-00000000000b', 'Test old cups');

-- Shared already (by the owner), so the site can test with them.
insert into public.event_shares (event_id, token) values
  ('00000000-0000-4000-8000-0000000000e3', 'test-share-e3'),
  ('00000000-0000-4000-8000-0000000000e4', 'test-share-e4');

-- e3 has a guest from before it started; e4 one from before it ended.
insert into public.event_guests (id, event_id, name, email, status, token) values
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000e3', 'Test Early', 'early@example.invalid', 'going', 'test-guest-e3'),
  ('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000e4', 'Test Late', 'late@example.invalid', 'going', 'test-guest-e4');

-- Links made during the test are passed between steps in settings that
-- last until the rollback (test.e1_first, test.e1), not in a table.

set local role authenticated;

-- ---------------------------------------------------------------------------
-- C shares e1; B swaps the link; C can't turn it off or share e2
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare tok text;
begin
  tok := public.share_event('00000000-0000-4000-8000-0000000000e1');
  assert tok is not null and length(tok) = 32, 'FAIL: C could not share e1';
  assert public.share_event('00000000-0000-4000-8000-0000000000e1') = tok, 'FAIL: sharing again made a second link';
  perform set_config('test.e1_first', tok, true);

  begin
    perform public.share_event('00000000-0000-4000-8000-0000000000e2');
    raise exception 'FAIL: C shared a secret event C can''t see';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.unshare_event('00000000-0000-4000-8000-0000000000e1', false);
    raise exception 'FAIL: C turned off a link to an event C didn''t make';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.event_shares (event_id, token) values ('00000000-0000-4000-8000-0000000000e2', 'test-sneaky');
    raise exception 'FAIL: C made a link directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.guest_rsvp(tok, 'Test Sneaky', 'sneaky@example.invalid', 'going', 0);
    raise exception 'FAIL: a member called the site''s guest functions';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
do $$
declare tok text;
begin
  tok := public.unshare_event('00000000-0000-4000-8000-0000000000e1', true);
  assert tok is not null and tok <> current_setting('test.e1_first'), 'FAIL: B''s new link should differ';
  perform set_config('test.e1', tok, true);
  -- B can share their secret event.
  assert public.share_event('00000000-0000-4000-8000-0000000000e2') is not null, 'FAIL: B could not share e2';
end $$;

-- C can't see e2's link.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
do $$
begin
  assert not exists (select 1 from public.event_shares where event_id = '00000000-0000-4000-8000-0000000000e2'),
    'FAIL: C sees the link to a secret event';
  assert exists (select 1 from public.event_shares where event_id = '00000000-0000-4000-8000-0000000000e1'),
    'FAIL: C can''t see e1''s link';
end $$;

-- ---------------------------------------------------------------------------
-- Not signed in: nothing
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
do $$
begin
  begin
    perform 1 from public.event_shares;
    raise exception 'FAIL: anon read share links';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.event_guests;
    raise exception 'FAIL: anon read guests';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.guest_rsvp('test-share-e3', 'Test Bot', 'bot@example.invalid', 'going', 0);
    raise exception 'FAIL: anon called guest_rsvp';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- The site, for guests
-- ---------------------------------------------------------------------------
reset role;
set local role service_role;

do $$
declare
  r record;
  old_link text := current_setting('test.e1_first');
  link text := current_setting('test.e1');
  ann text;
  ev uuid;
begin
  -- The old link was swapped out.
  begin
    perform public.guest_rsvp(old_link, 'Test Ann', 'ann@example.invalid', 'going', 0);
    raise exception 'FAIL: the swapped-out link still worked';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  select * into r from public.guest_rsvp(link, '  Test Ann  ', ' Ann@Example.invalid ', 'going', 2);
  assert not r.already and r.event_id = '00000000-0000-4000-8000-0000000000e1', 'FAIL: Ann could not RSVP';
  assert (select name = 'Test Ann' and email = 'ann@example.invalid' and extra = 2 from public.event_guests where id = r.guest_id),
    'FAIL: Ann''s name and email should be trimmed and lowercase';
  ann := r.guest_token;

  -- Someone types Ann's email again: nothing changes.
  select * into r from public.guest_rsvp(link, 'Test Impostor', 'ANN@example.invalid', 'no', 0);
  assert r.already and r.guest_token = ann, 'FAIL: the same email should come back as already on the list';
  assert (select status = 'going' and name = 'Test Ann' from public.event_guests where token = ann),
    'FAIL: answering with Ann''s email changed her answer';

  begin
    perform public.guest_rsvp(link, 'Test Bad', 'not-an-email', 'going', 0);
    raise exception 'FAIL: a bad email was accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.guest_rsvp(link, 'Test Crowd', 'crowd@example.invalid', 'going', 11);
    raise exception 'FAIL: 11 extra people were accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.guest_rsvp('test-share-e3', 'Test Tardy', 'tardy@example.invalid', 'going', 0);
    raise exception 'FAIL: a guest RSVPed after the start';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  -- Ann changes her answer.
  ev := public.guest_answer(ann, 'maybe', 0);
  assert ev = '00000000-0000-4000-8000-0000000000e1', 'FAIL: guest_answer should return the event';
  assert (select status = 'maybe' and extra = 0 from public.event_guests where token = ann), 'FAIL: Ann could not change her answer';
  begin
    perform public.guest_answer('test-guest-e3', 'no', 0);
    raise exception 'FAIL: a guest changed their answer after the start';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    perform public.guest_answer('no-such-link', 'no', 0);
    raise exception 'FAIL: a made-up guest link worked';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  -- The bring list.
  perform public.guest_claim_item(ann, '00000000-0000-4000-8000-0000000000b1', true);
  assert (select claimed_by_guest = r.guest_id and claimed_at is not null from public.event_bring_items
          where id = '00000000-0000-4000-8000-0000000000b1'), 'FAIL: Ann could not claim the ice';
  begin
    perform public.guest_claim_item(ann, '00000000-0000-4000-8000-0000000000b3', true);
    raise exception 'FAIL: Ann claimed an item from another event';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  perform public.guest_add_item(ann, ' Test cake ', true);
  assert (select claimed_by_guest = added_by_guest and name = 'Test cake' from public.event_bring_items where name = 'Test cake'),
    'FAIL: Ann could not add the cake as hers';
  -- Still open during the event; closed once it's over.
  perform public.guest_add_item('test-guest-e3', 'Test napkins', false);
  begin
    perform public.guest_claim_item('test-guest-e4', '00000000-0000-4000-8000-0000000000b4', true);
    raise exception 'FAIL: a guest claimed an item after the event ended';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  -- Ann can't remove the chips (B added them); she can remove her cake.
  perform public.guest_remove_item(ann, '00000000-0000-4000-8000-0000000000b2');
  assert exists (select 1 from public.event_bring_items where id = '00000000-0000-4000-8000-0000000000b2'),
    'FAIL: Ann removed an item she didn''t add';
  perform public.guest_remove_item(ann, (select id from public.event_bring_items where name = 'Test cake'));
  assert not exists (select 1 from public.event_bring_items where name = 'Test cake'), 'FAIL: Ann could not remove her cake';
end $$;

-- A full guest list.
reset role;
insert into public.event_guests (event_id, name, email, status)
  select '00000000-0000-4000-8000-0000000000e2', 'Test Crowd ' || n, 'crowd' || n || '@example.invalid', 'going'
  from generate_series(1, 150) n;
set local role service_role;
do $$
begin
  perform public.guest_rsvp((select token from public.event_shares where event_id = '00000000-0000-4000-8000-0000000000e2'),
    'Test One Too Many', 'toomany@example.invalid', 'going', 0);
  raise exception 'FAIL: the 151st guest got in';
exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Members: see guests' names, not their emails; can't take a guest's item
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  assert (select status from public.event_guests where name = 'Test Ann') = 'maybe', 'FAIL: C can''t see Ann''s answer';
  assert not exists (select 1 from public.event_guests where event_id = '00000000-0000-4000-8000-0000000000e2'),
    'FAIL: C sees the guests of a secret event';
  begin
    perform email from public.event_guests;
    raise exception 'FAIL: C read guests'' emails';
  exception when insufficient_privilege then null;
  end;
  begin
    perform token from public.event_guests;
    raise exception 'FAIL: C read guests'' links';
  exception when insufficient_privilege then null;
  end;
  with u as (update public.event_bring_items set claimed_by = '00000000-0000-4000-8000-00000000000c'
    where id = '00000000-0000-4000-8000-0000000000b1' returning 1) select count(*) into n from u;
  assert n = 0, 'FAIL: C took the ice Ann is bringing';
  begin
    update public.event_bring_items set claimed_by_guest = null where id = '00000000-0000-4000-8000-0000000000b1';
    raise exception 'FAIL: C changed a guest''s claim directly';
  exception when insufficient_privilege then null;
  end;
  -- C didn't make e1: can't remove Ann.
  with d as (delete from public.event_guests where name = 'Test Ann' returning 1) select count(*) into n from d;
  assert n = 0, 'FAIL: C removed a guest from an event C didn''t make';
end $$;

-- B made e1: removes Ann; her claim goes with her.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
do $$
declare n int;
begin
  with d as (delete from public.event_guests where name = 'Test Ann' returning 1) select count(*) into n from d;
  assert n = 1, 'FAIL: B could not remove a guest';
  assert (select claimed_by_guest is null from public.event_bring_items where id = '00000000-0000-4000-8000-0000000000b1'),
    'FAIL: a removed guest''s claim should be let go';
end $$;

-- A (admin) turns e1's link off.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
do $$
begin
  assert public.unshare_event('00000000-0000-4000-8000-0000000000e1', false) is null, 'FAIL: turning off should return null';
  assert not exists (select 1 from public.event_shares where event_id = '00000000-0000-4000-8000-0000000000e1'),
    'FAIL: A could not turn off e1''s link';
end $$;

reset role;
select 'All event sharing tests passed' as result;

rollback;
