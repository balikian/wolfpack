-- Phone numbers on profiles.
--
-- People already edit their own display name and phone (granted in
-- access_core). This makes sure a phone is something that looks like a phone
-- number, because the site turns it into call and text links for the pack:
-- 7 to 15 digits, written with spaces, dashes, dots, brackets or a leading +.

alter table public.members
  add constraint members_phone_format check (
    phone is null
    or (
      length(phone) <= 25
      and phone ~ '^\+?[0-9 ().-]+$'
      and length(regexp_replace(phone, '[^0-9]', '', 'g')) between 7 and 15
    )
  );

comment on column public.members.phone is
  'Optional. Every active member can see it, as call and text links.';
