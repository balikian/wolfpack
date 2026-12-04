-- Pack names: each member has a real name (display_name, as before) and,
-- optionally, a pack name such as "Air Wolf". The site shows them as
-- "Scott Balikian (Air Wolf)", or just the real name until a pack name is
-- picked.
--
-- No two members share a pack name, ignoring capitals and spaces at the
-- ends ("air wolf" is taken once "Air Wolf" is).

alter table public.members
  add column pack_name text
  constraint members_pack_name_valid
    check (pack_name = btrim(pack_name) and length(pack_name) between 1 and 40);

create unique index members_pack_name_unique on public.members (lower(pack_name));

-- Each member sets their own, like their name and phone (the update rule
-- from access_core already limits people to their own row).
grant update (pack_name) on public.members to authenticated;
