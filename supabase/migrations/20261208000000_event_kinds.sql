-- More kinds of event: fishing trips, mushroom hunts and camping trips join
-- hikes, parties, get-togethers and other. Existing events keep their kind.

alter table public.events drop constraint events_kind_check;
alter table public.events add constraint events_kind_check
  check (kind in ('hike', 'fishing', 'mushrooms', 'camping', 'party', 'hangout', 'other'));
