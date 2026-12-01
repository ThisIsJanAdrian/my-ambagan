-- Room-wide feed, Bill detail and last-opened Room (#020). Read-side only plus one preference column;
-- no rule changes. Members can already read the whole Audit log, which names every share's debtor,
-- so showing Members every Bill in their Room reveals nothing new.

-- Bill status is derived, never stored: Voided; else Open while any Share is Unpaid; else Awaiting
-- confirmation while any is Marked paid; else Settled.
create function public.derive_bill_status(p_voided boolean, p_unpaid bigint, p_marked bigint)
returns text language sql immutable set search_path = '' as $$
  select case when p_voided then 'voided'
              when p_unpaid > 0 then 'open'
              when p_marked > 0 then 'awaiting_confirmation'
              else 'settled' end;
$$;

-- Every Bill in a Room, newest first, with the caller's own position on each.
-- owed_to_me: what is still unsettled on a Bill the caller posted. i_owe: the caller's own unsettled Share.
-- my_share_settled: null when the caller has no Share on the Bill.
create function public.room_bills(p_room_id text)
returns table (id bigint, title text, amount integer, payer_username text, created_at timestamptz, voided boolean,
               share_count bigint, settled_count bigint, status text,
               i_am_payer boolean, owed_to_me integer, i_owe integer, my_share_settled boolean)
language sql stable security definer set search_path = '' as $$
  select b.id, b.title, b.amount, pa.username, b.created_at, b.status = 'voided',
    count(s.id), count(s.id) filter (where s.status = 'settled'),
    public.derive_bill_status(b.status = 'voided', count(s.id) filter (where s.status = 'unpaid'),
                              count(s.id) filter (where s.status = 'marked_paid')),
    b.payer_id = auth.uid(),
    case when b.status = 'voided' then 0
         else coalesce(sum(s.amount) filter (where b.payer_id = auth.uid() and s.status in ('unpaid', 'marked_paid')), 0)::integer end,
    case when b.status = 'voided' then 0
         else coalesce(sum(s.amount) filter (where s.debtor_id = auth.uid() and s.status in ('unpaid', 'marked_paid')), 0)::integer end,
    case when bool_or(s.debtor_id = auth.uid()) then coalesce(bool_or(s.debtor_id = auth.uid() and s.status = 'settled'), false) end
  from public.bills b
  join public.accounts pa on pa.id = b.payer_id
  left join public.shares s on s.bill_id = b.id
  where b.room_id = p_room_id and b.status in ('approved', 'voided') and public.is_room_member(p_room_id)
  group by b.id, pa.username
  order by b.created_at desc, b.id desc;
$$;

-- One Bill: a line per Share with the header repeated. Empty unless the caller is a current Member of the Bill's Room.
create function public.bill_detail(p_bill_id bigint)
returns table (bill_id bigint, title text, description text, amount integer, payer_username text, created_at timestamptz,
               status text, voided boolean, share_id bigint, debtor_username text, share_amount integer,
               share_status text, rejected boolean)
language sql stable security definer set search_path = '' as $$
  with b as (
    select bb.* from public.bills bb
    where bb.id = p_bill_id and bb.status in ('approved', 'voided') and public.is_room_member(bb.room_id)
  ), st as (
    select count(*) filter (where s.status = 'unpaid') as unpaid, count(*) filter (where s.status = 'marked_paid') as marked
    from public.shares s where s.bill_id = p_bill_id
  )
  select b.id, b.title, b.description, b.amount, pa.username, b.created_at,
    public.derive_bill_status(b.status = 'voided', st.unpaid, st.marked), b.status = 'voided',
    s.id, d.username, s.amount, s.status,
    s.status = 'unpaid' and coalesce((select p.kind = 'rejected' from public.share_payments p where p.share_id = s.id order by p.id desc limit 1), false)
  from b
  cross join st
  join public.accounts pa on pa.id = b.payer_id
  join public.shares s on s.bill_id = b.id
  join public.accounts d on d.id = s.debtor_id
  order by s.id;
$$;

-- The Bill's own history from the Audit log (same entries, same event names), newest first.
create function public.bill_events(p_bill_id bigint)
returns table (id bigint, event_type text, actor_username text, target_username text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, l.event_type, a.username, t.username, l.created_at
  from public.audit_log l
  join public.bills b on b.id = l.bill_id and b.room_id = l.room_id
  join public.accounts a on a.id = l.actor_id
  left join public.accounts t on t.id = l.target_id
  where l.bill_id = p_bill_id and l.event_type <> 'bill_approved' and public.is_room_member(l.room_id)
  order by l.created_at desc, l.id desc;
$$;

-- Last-opened Room. A plain column; it is only ever returned while the Account is still a current
-- Member, so leaving or being kicked hides it, and the FK clears it when the Room is deleted.
alter table public.accounts add column last_room_id text references public.rooms (id) on delete set null;

-- Same rule as before (a Username is permanent; delete_account stamps deleted_at once), but last_room_id
-- may change when nothing else does. Direct writes are still impossible: no role has UPDATE on accounts.
create or replace function public.accounts_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.id = old.id and new.username = old.username and new.created_at = old.created_at then
    if new.deleted_at is not distinct from old.deleted_at then
      return new;
    end if;
    if current_setting('ambagan.deleting_account', true) is not distinct from old.id::text
       and old.deleted_at is null and new.deleted_at is not null then
      return new;
    end if;
  end if;
  raise exception 'A Username is permanent and cannot be changed or removed.'
    using errcode = 'P0001';
end $$;

create function public.set_last_room(p_room_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not public.is_room_member(p_room_id) then
    raise exception 'You are not a Member of this Room.' using errcode = '42501';
  end if;
  update public.accounts set last_room_id = p_room_id where id = auth.uid();
end $$;

create function public.last_room() returns text
language sql stable security definer set search_path = '' as $$
  select a.last_room_id from public.accounts a
  where a.id = auth.uid() and a.last_room_id is not null and public.is_room_member(a.last_room_id);
$$;

-- delete_account also clears the reference (same body as #016 plus last_room_id = null).
create or replace function public.delete_account() returns void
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

  for r in select room_id from public.room_members where account_id = me and left_at is null order by room_id loop
    update public.room_members set left_at = now(), is_moderator = false
      where room_id = r.room_id and account_id = me and left_at is null;
    perform public.record_audit_event(r.room_id, me, 'member_left');
  end loop;

  delete from public.join_attempts where account_id = me;
  perform set_config('ambagan.deleting_account', me::text, true);
  update public.accounts set deleted_at = now(), last_room_id = null where id = me;
  perform set_config('ambagan.deleting_account', '', true);
  delete from auth.users where id = me;
end $$;

revoke all on function public.derive_bill_status(boolean, bigint, bigint) from public, anon, authenticated;
revoke all on function public.room_bills(text), public.bill_detail(bigint), public.bill_events(bigint),
  public.set_last_room(text), public.last_room() from public, anon;
grant execute on function public.room_bills(text), public.bill_detail(bigint), public.bill_events(bigint),
  public.set_last_room(text), public.last_room() to authenticated;
