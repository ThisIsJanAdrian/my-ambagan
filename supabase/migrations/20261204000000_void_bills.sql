-- No approval step for Bills (ADR 0004, replaces the approval flow of #010).
-- A posted Bill takes effect at once. The Payer, the Creator or a Moderator can Void it
-- (cancelling its Shares) as long as none of its Shares is Settled.

-- Convert anything the approval flow left behind: Pending Bills take effect, Rejected and Withdrawn ones are Voided.
select public.create_shares_for_bill(id) from public.bills where status = 'pending';
update public.bills set status = 'approved' where status = 'pending';
update public.bills set status = 'voided' where status in ('rejected', 'withdrawn');

drop function public.approve_bill(bigint), public.reject_bill(bigint, text), public.edit_bill(bigint, text, text, integer, jsonb),
  public.withdraw_bill(bigint), public.pending_bills(text), public.my_bills(text);
drop function public.lock_bill_for_decision(bigint), public.lock_bill_for_payer(bigint), public.bill_split_usernames(jsonb);

alter table public.bills drop constraint bill_status;
alter table public.bills add constraint bill_status check (status in ('approved', 'voided'));
alter table public.bills alter column status set default 'approved';
alter table public.bills drop constraint bill_reject_note_length;
alter table public.bills drop column reject_note;

alter table public.shares drop constraint share_status;
alter table public.shares add constraint share_status check (status in ('unpaid', 'marked_paid', 'settled', 'cancelled'));

-- Post a Bill as the Payer. It takes effect at once: one Share per debtor.
create or replace function public.post_bill(p_room_id text, p_title text, p_description text, p_amount integer, p_shares jsonb default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  resolved jsonb;
  bill_id bigint;
begin
  if me is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  perform 1 from public.rooms r where r.id = p_room_id for update;
  if not found or not exists (
    select 1 from public.room_members where room_id = p_room_id and account_id = me and left_at is null
  ) then
    raise exception 'You are not a Member of this Room.' using errcode = '42501';
  end if;
  resolved := public.resolve_bill(p_room_id, me, p_title, p_description, p_amount, p_shares);

  insert into public.bills (room_id, payer_id, title, description, amount, split)
  values (p_room_id, me, resolved ->> 'title', resolved ->> 'description', p_amount, resolved -> 'split')
  returning id into bill_id;
  perform public.create_shares_for_bill(bill_id);
  perform public.record_audit_event(p_room_id, me, 'bill_posted', null, bill_id);
  return bill_id;
end $$;

-- Cancelled Shares (from a Voided Bill) never show up in a debtor's feed.
create or replace function public.my_shares(p_room_id text)
returns table (id bigint, bill_id bigint, payer_username text, title text, amount integer, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.bill_id, a.username, b.title, s.amount, s.status, s.created_at
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts a on a.id = b.payer_id
  where b.room_id = p_room_id and s.debtor_id = auth.uid() and s.status <> 'cancelled' and public.is_room_member(p_room_id)
  order by s.created_at desc, s.id desc;
$$;

-- Void a Bill: the Payer, the Creator or a Moderator, while none of its Shares is Settled.
-- Every unsettled Share, Marked paid ones included, is cancelled. Nothing is deleted.
create function public.void_bill(p_bill_id bigint) returns void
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
      and (m.account_id = bill.payer_id or m.is_moderator or m.account_id = (select r.creator_id from public.rooms r where r.id = bill.room_id))
  ) then
    raise exception 'Only the Payer, the Creator or a Moderator can void a Bill.' using errcode = '42501';
  end if;
  select b.* into bill from public.bills b where b.id = p_bill_id for update;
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

-- The live Bills of a Room that the caller may void, newest first: their own, or all of them for the Creator or a Moderator.
-- Bills with a Settled Share are left out because they can no longer be voided.
create function public.voidable_bills(p_room_id text)
returns table (id bigint, payer_username text, title text, amount integer, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.id, a.username, b.title, b.amount, b.created_at
  from public.bills b
  join public.accounts a on a.id = b.payer_id
  join public.room_members m on m.room_id = b.room_id and m.account_id = auth.uid() and m.left_at is null
  where b.room_id = p_room_id and b.status = 'approved'
    and (b.payer_id = auth.uid() or m.is_moderator or auth.uid() = (select r.creator_id from public.rooms r where r.id = p_room_id))
    and not exists (select 1 from public.shares s where s.bill_id = b.id and s.status = 'settled')
  order by b.created_at desc, b.id desc;
$$;

revoke all on function public.void_bill(bigint), public.voidable_bills(text) from public, anon;
grant execute on function public.void_bill(bigint), public.voidable_bills(text) to authenticated;
