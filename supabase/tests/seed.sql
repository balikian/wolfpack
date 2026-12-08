-- Real-looking data for the local test runner (supabase/tests/run.mjs).
--
-- The live database already has real members, circles, events and chat, so
-- each test must ignore rows it didn't make. Loading this before the tests
-- proves they do. Only the runner uses this file; never run it on Supabase.

insert into auth.users (id, email, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'real-1@example.invalid', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'real-2@example.invalid', 'authenticated', 'authenticated');
insert into public.members (id, display_name, pack_name, role, status, phone) values
  ('11111111-1111-4111-8111-111111111111', 'Real One', 'Air Wolf', 'admin', 'active', '(206) 555-0100'),
  ('22222222-2222-4222-8222-222222222222', 'Real Two', 'Hotdog', 'member', 'active', null);
insert into public.circles (id, name, kind) values
  ('33333333-3333-4333-8333-333333333333', 'Real Open', 'open'),
  ('44444444-4444-4444-8444-444444444444', 'Real Secret', 'secret');
insert into public.circle_members (circle_id, member_id, is_manager) values
  ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', true),
  ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', true);
insert into public.circle_join_requests (circle_id, member_id) values
  ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222');
insert into public.events (id, circle_id, created_by, kind, title, starts_at) values
  ('55555555-5555-4555-8555-555555555555', null, '11111111-1111-4111-8111-111111111111', 'hike', 'Real hike', now() + interval '3 days'),
  ('66666666-6666-4666-8666-666666666666', '33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'party', 'Real party', now() - interval '3 days');
insert into public.event_rsvps (event_id, member_id, status) values
  ('55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', 'going');
insert into public.chat_messages (room, circle_id, event_id, author_id, body) values
  ('everyone', null, null, '11111111-1111-4111-8111-111111111111', 'Real hello'),
  ('everyone', null, null, '22222222-2222-4222-8222-222222222222', 'Real reply'),
  ('event', null, '55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', 'Real carpool?'),
  ('circle', '33333333-3333-4333-8333-333333333333', null, '11111111-1111-4111-8111-111111111111', 'Real circle chat');
update public.chat_messages set deleted_at = now() where body = 'Real reply';
-- Real people have opened rooms (unread dots, "Seen by").
insert into public.last_seen (member_id, place, place_id, seen_at) values
  ('11111111-1111-4111-8111-111111111111', 'everyone', null, now()),
  ('22222222-2222-4222-8222-222222222222', 'everyone', null, now()),
  ('11111111-1111-4111-8111-111111111111', 'circle', '33333333-3333-4333-8333-333333333333', now());
insert into public.spots (circle_id, created_by, kind, name, lat, lng) values
  (null, '11111111-1111-4111-8111-111111111111', 'fishing', 'Real spot', 47.5, -123.7);
insert into public.invites (email, token_hash, invited_by, expires_at) values
  ('real-3@example.invalid', 'realhash', '11111111-1111-4111-8111-111111111111', now() + interval '7 days');
insert into storage.objects (bucket_id, name, metadata) values
  ('photos', '11111111-1111-4111-8111-111111111111/77777777-7777-4777-8777-777777777777.jpg', '{"size": 800000}'),
  ('photos', '11111111-1111-4111-8111-111111111111/77777777-7777-4777-8777-777777777777-thumb.jpg', '{"size": 40000}'),
  ('photos', '22222222-2222-4222-8222-222222222222/88888888-8888-4888-8888-888888888888.jpg', '{"size": 700000}'),
  ('photos', '22222222-2222-4222-8222-222222222222/88888888-8888-4888-8888-888888888888-thumb.jpg', '{"size": 35000}'),
  ('photos', '11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-avatar.jpg', '{"size": 50000}');
update public.members set avatar_path = '11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-avatar.jpg'
  where id = '11111111-1111-4111-8111-111111111111';
insert into public.albums (id, circle_id, created_by, title) values
  ('99999999-9999-4999-8999-999999999999', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'Real secret album');
insert into public.photos (album_id, event_id, uploaded_by, path, thumb_path, width, height) values
  ('99999999-9999-4999-8999-999999999999', null, '11111111-1111-4111-8111-111111111111',
   '11111111-1111-4111-8111-111111111111/77777777-7777-4777-8777-777777777777.jpg',
   '11111111-1111-4111-8111-111111111111/77777777-7777-4777-8777-777777777777-thumb.jpg', 2048, 1536),
  (null, '55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222',
   '22222222-2222-4222-8222-222222222222/88888888-8888-4888-8888-888888888888.jpg',
   '22222222-2222-4222-8222-222222222222/88888888-8888-4888-8888-888888888888-thumb.jpg', 1536, 2048);
-- A carpool and a bring list on the real hike.
insert into public.event_cars (id, event_id, driver_id, seats, leaving_from) values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '55555555-5555-4555-8555-555555555555', '11111111-1111-4111-8111-111111111111', 3, 'Real park and ride');
insert into public.event_car_riders (car_id, rider_id) values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222');
insert into public.event_bring_items (event_id, added_by, name, claimed_by) values
  ('55555555-5555-4555-8555-555555555555', '11111111-1111-4111-8111-111111111111', 'Real bear spray', '22222222-2222-4222-8222-222222222222'),
  ('55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', 'Real trail snacks', null);
