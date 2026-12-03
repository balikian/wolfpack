-- Spots saved offline: a random key the phone makes for each new spot, so a
-- spot that uploads twice (say, the connection dropped before the phone heard
-- back) is saved only once.
--
-- The key is unique per person, so a key someone else already used never
-- blocks you or tells you anything about their spots.

alter table public.spots add column client_key uuid;

create unique index spots_created_by_client_key on public.spots (created_by, client_key);

-- Set when a spot is added; never changed afterwards.
grant insert (client_key) on public.spots to authenticated;
