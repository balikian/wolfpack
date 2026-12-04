-- When a spot is good: the months of the year (1 = January ... 12 = December)
-- it's worth going, such as chanterelles from August to November. Empty when
-- nobody has said.

alter table public.spots
  add column good_months smallint[] not null default '{}'
  constraint spots_good_months_valid
    check (good_months <@ array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]::smallint[]);

-- Set when a spot is added and changed with the rest of it.
grant insert (good_months), update (good_months) on public.spots to authenticated;
