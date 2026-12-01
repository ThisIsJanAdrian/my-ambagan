-- Review fixes.

-- void_bill: check Room membership before revealing anything about the Bill, so outsiders
-- cannot probe Bill ids through differing errors. Non-Members and missing Bills get the same error.
create or replace function public.void_bill(p_bill_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  bill public.bills;
begin
  if me is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select b.* into bill from public.bills b where b.id = p_bill_id;
  if not found then
    raise exception 'There is no such Bill.' using errcode = '42704';
  end if;
  -- Same lock order as post_bill: Room first, then the Bill.
  perform 1 from public.rooms where id = bill.room_id for update;
  if not exists (
    select 1 from public.room_members m
    where m.room_id = bill.room_id and m.account_id = me and m.left_at is null
  ) then
    raise exception 'There is no such Bill.' using errcode = '42704';
  end if;
  select b.* into bill from public.bills b where b.id = p_bill_id for update;
  if not (
    me = bill.payer_id
    or exists (select 1 from public.room_members m where m.room_id = bill.room_id and m.account_id = me and m.left_at is null and m.is_moderator)
    or me = (select r.creator_id from public.rooms r where r.id = bill.room_id)
  ) then
    raise exception 'Only the Payer, the Creator or a Moderator can void a Bill.' using errcode = '42501';
  end if;
  if bill.status = 'voided' then
    raise exception 'That Bill is already voided.' using errcode = '22023';
  end if;
  if exists (select 1 from public.shares where bill_id = bill.id and status = 'settled') then
    raise exception 'That Bill cannot be voided: one of its Shares is already Settled.' using errcode = '22023';
  end if;
  update public.shares set status = 'cancelled' where bill_id = bill.id;
  update public.bills set status = 'voided' where id = bill.id;
  perform public.record_audit_event(bill.room_id, me, 'bill_voided', null, bill.id);
end $$;

-- The Audit log is the only "history": rename settled_history to settled_shares.
drop function public.settled_history(text);
create function public.settled_shares(p_room_id text)
returns table (id bigint, payer_username text, debtor_username text, title text, amount integer, settled_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, pa.username, d.username, b.title, s.amount,
    (select max(p.created_at) from public.share_payments p where p.share_id = s.id and p.kind = 'confirmed') as settled_at
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts pa on pa.id = b.payer_id
  join public.accounts d on d.id = s.debtor_id
  where b.room_id = p_room_id and s.status = 'settled' and (s.debtor_id = auth.uid() or b.payer_id = auth.uid())
    and public.is_room_member(p_room_id)
  order by settled_at desc, s.id desc;
$$;
revoke all on function public.settled_shares(text) from public, anon;
grant execute on function public.settled_shares(text) to authenticated;
