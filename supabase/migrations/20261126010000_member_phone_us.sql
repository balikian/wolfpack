-- Phone numbers: US numbers must be real US numbers.
--
-- member_phone only counted digits, so a mistyped US number with an extra
-- digit was accepted. Now a phone is either
--   * a US number stored in one style, (206) 555-0123, with an area code and
--     exchange that don't start with 0 or 1 (the site formats what people
--     type), or
--   * a number from another country, starting with + and its country code,
--     7 to 15 digits.

alter table public.members drop constraint members_phone_format;

-- Phones saved under the old rule: US numbers are put in the new style, and
-- anything that isn't a valid number is cleared so its owner can enter it again.
update public.members m
set phone = case
  when c.d ~ '^1?[2-9][0-9]{2}[2-9][0-9]{6}$' then
    format('(%s) %s-%s', substr(right(c.d, 10), 1, 3), substr(right(c.d, 10), 4, 3), substr(right(c.d, 10), 7, 4))
  else null
end
from (
  select id, regexp_replace(phone, '[^0-9]', '', 'g') as d
  from public.members
  where phone is not null and phone !~ '^\+'
) c
where m.id = c.id;

alter table public.members
  add constraint members_phone_format check (
    phone is null
    or phone ~ '^\([2-9][0-9]{2}\) [2-9][0-9]{2}-[0-9]{4}$'
    or (
      length(phone) <= 25
      and phone ~ '^\+[0-9 ().-]+$'
      and length(regexp_replace(phone, '[^0-9]', '', 'g')) between 7 and 15
    )
  );

comment on column public.members.phone is
  'Optional. A US number as (206) 555-0123, or +country code for others. Every active member can see it, as call and text links.';
