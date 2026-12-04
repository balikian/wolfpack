-- Event posters: an event can show one of its own photos large, under its
-- name.
--
-- Rules:
--   * The poster is a photo in the event's own album, so it has the event's
--     audience and goes away with the event like any of its photos. The
--     foreign key below refuses a photo from another event or an album.
--   * Choosing or removing the poster is an edit to the event: its maker or
--     an admin who can see it (the events update policy).
--   * Deleting the poster photo just leaves the event without a poster.

alter table public.photos
  add constraint photos_id_event_id unique (id, event_id);

alter table public.events
  add column poster_photo_id uuid,
  add constraint events_poster_is_own_photo
    foreign key (poster_photo_id, id) references public.photos (id, event_id)
    on delete set null (poster_photo_id);

create index events_poster_photo_id_idx on public.events (poster_photo_id);

grant update (poster_photo_id) on public.events to authenticated;
