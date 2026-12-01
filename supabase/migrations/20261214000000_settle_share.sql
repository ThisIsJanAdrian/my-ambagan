-- The Payer settles a Share themselves (#021): money can reach the Payer without the debtor ever tapping
-- "Mark paid" (cash in hand, a transfer the debtor forgot to log). Only the Payer, only on an unsettled
-- Share, and it is stored and audited like every other step so the records stay complete.

alter table public.share_payments drop constraint share_payment_kind;
alter table public.share_payments add constraint share_payment_kind check (kind in ('marked', 'confirmed', 'rejected', 'settled'));

create function public.settle_share(p_share_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sh public.shares;
  b public.bills;
begin
  sh := public.lock_share_for_settlement(p_share_id);
  select bb.* into b from public.bills bb where bb.id = sh.bill_id;
  if b.payer_id <> me then
    raise exception 'Only the Payer can mark a Share settled.' using errcode = '42501';
  end if;
  if sh.status = 'settled' then
    raise exception 'That Share is already settled.' using errcode = '22023';
  end if;
  if sh.status = 'cancelled' then
    raise exception 'That Share was cancelled.' using errcode = '22023';
  end if;
  update public.shares set status = 'settled' where id = sh.id;
  insert into public.share_payments (share_id, kind, amount, actor_id) values (sh.id, 'settled', sh.amount, me);
  perform public.record_audit_event(b.room_id, me, 'share_settled', sh.debtor_id, b.id);
end $$;

revoke all on function public.settle_share(bigint) from public, anon;
grant execute on function public.settle_share(bigint) to authenticated;
