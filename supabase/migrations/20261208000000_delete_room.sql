-- Delete a Room (#015): the Creator hard-deletes the Room with all its Members, Bills, Shares,
-- payment records and Audit log entries. This is the only permitted removal of Audit log entries;
-- the append-only trigger still refuses every other delete, update and truncate.

-- Row deletes are allowed only while delete_room is deleting that very Room (a transaction-local flag).
create or replace function public.audit_log_refuse_change() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and tg_level = 'ROW'
     and current_setting('ambagan.deleting_room', true) is not distinct from old.room_id then
    return old;
  end if;
  raise exception 'The Audit log is append-only.' using errcode = '42501';
end $$;

create function public.delete_room(p_room_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  -- Room lock first, like post_bill and void_bill, so nothing lands mid-delete.
  perform 1 from public.rooms where id = p_room_id and creator_id = auth.uid() for update;
  if not found then
    if exists (select 1 from public.room_members where room_id = p_room_id and account_id = auth.uid() and left_at is null) then
      raise exception 'Only the Creator can delete the Room.' using errcode = '42501';
    end if;
    raise exception 'You are not a Member of this Room.' using errcode = '42501';
  end if;
  perform set_config('ambagan.deleting_room', p_room_id, true);
  delete from public.share_payments where share_id in (
    select s.id from public.shares s join public.bills b on b.id = s.bill_id where b.room_id = p_room_id);
  delete from public.shares where bill_id in (select id from public.bills where room_id = p_room_id);
  delete from public.audit_log where room_id = p_room_id;
  delete from public.bills where room_id = p_room_id;
  delete from public.room_members where room_id = p_room_id;
  delete from public.rooms where id = p_room_id;
  perform set_config('ambagan.deleting_room', '', true);
end $$;
revoke all on function public.delete_room(text) from public, anon;
grant execute on function public.delete_room(text) to authenticated;
