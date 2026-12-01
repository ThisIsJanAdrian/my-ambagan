-- Delete an Account (#016). The auth.users row (email, credentials, sessions) is removed; the
-- public.accounts row stays, marked deleted, so the Username is retired for good and old Audit log
-- entries, Bills and Shares keep showing it.

-- The accounts row no longer depends on an auth.users row, which is what lets login data go.
alter table public.accounts drop constraint accounts_id_fkey;
alter table public.accounts add column deleted_at timestamptz;

-- Still no DELETE, and no UPDATE, except delete_account stamping deleted_at once (transaction-local flag).
create or replace function public.accounts_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE'
     and current_setting('ambagan.deleting_account', true) is not distinct from old.id::text
     and old.deleted_at is null and new.deleted_at is not null
     and new.id = old.id and new.username = old.username and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'A Username is permanent and cannot be changed or removed.'
    using errcode = 'P0001';
end $$;

create function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  blocking text;
  created_rooms text;
  r record;
begin
  if me is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not exists (select 1 from public.accounts where id = me and deleted_at is null) then
    raise exception 'This Account does not exist or was already deleted.' using errcode = '42501';
  end if;

  -- Lock every Room the Account is in (in a fixed order), like post_bill, so no Bill lands mid-check.
  perform 1 from public.rooms
    where id in (select room_id from public.room_members where account_id = me and left_at is null)
       or creator_id = me
    order by id for update;

  select string_agg(format('%s', id), ', ' order by id) into created_rooms
    from public.rooms where creator_id = me;
  if created_rooms is not null then
    raise exception 'You are the Creator of Room(s) %. Delete those Rooms first.', created_rooms using errcode = '23514';
  end if;

  select string_agg(
           format('"%s" in %s (%s, %s)', b.title, b.room_id, s.amount,
                  case when b.payer_id = me then 'owed to you by ' || d.username else 'you owe ' || pa.username end),
           '; ' order by s.id)
    into blocking
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts d on d.id = s.debtor_id
  join public.accounts pa on pa.id = b.payer_id
  where s.status in ('unpaid', 'marked_paid')
    and (s.debtor_id = me or b.payer_id = me);
  if blocking is not null then
    raise exception 'You have unsettled Shares: %. Settle or void them first.', blocking using errcode = '23514';
  end if;

  -- Leave every Room, leaving a trace in each Audit log.
  for r in select room_id from public.room_members where account_id = me and left_at is null order by room_id loop
    update public.room_members set left_at = now(), is_moderator = false
      where room_id = r.room_id and account_id = me and left_at is null;
    perform public.record_audit_event(r.room_id, me, 'member_left');
  end loop;

  delete from public.join_attempts where account_id = me;
  perform set_config('ambagan.deleting_account', me::text, true);
  update public.accounts set deleted_at = now() where id = me;
  perform set_config('ambagan.deleting_account', '', true);
  -- Email, password, identities and sessions.
  delete from auth.users where id = me;
end $$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
