-- Deleting a member's account keeps their chat messages, with the author
-- left blank ("a former member"). The delete trigger from the chat
-- migration got in the way: it refused any change to a deleted message and
-- quietly cancelled changes to live ones, so deleting someone who had a
-- deleted message failed, and their other messages kept pointing at an
-- account that no longer existed.
--
-- Now a change that only blanks the author goes through. People can't make
-- that change themselves: their only update permission on chat_messages is
-- deleted_at. Everything else works as before.

create or replace function public.chat_message_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The author's account was deleted (members.id ... on delete set null).
  if new.author_id is null and old.author_id is not null
     and new.body = old.body
     and new.deleted_at is not distinct from old.deleted_at
     and new.room = old.room
     and new.circle_id is not distinct from old.circle_id
     and new.event_id is not distinct from old.event_id
     and new.created_at = old.created_at then
    return new;
  end if;

  if old.deleted_at is not null then
    raise exception 'That message was already deleted.' using errcode = 'P0001';
  end if;
  if new.deleted_at is null then
    return old;
  end if;
  new.body := '';
  new.deleted_at := now();
  return new;
end;
$$;
