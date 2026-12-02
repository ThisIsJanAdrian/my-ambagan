-- A Share the Payer settled directly (#021) has a payment record of kind 'settled', not 'confirmed'.
-- The settled-history readers took the time only from 'confirmed' records, so such Shares came back with a
-- null settled_at and sorted ahead of newer ones. Read either kind.
create or replace function public.settled_history(p_room_id text)
returns table (id bigint, payer_username text, debtor_username text, title text, amount integer, settled_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, pa.username, d.username, b.title, s.amount,
    (select max(p.created_at) from public.share_payments p where p.share_id = s.id and p.kind in ('confirmed', 'settled')) as settled_at
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts pa on pa.id = b.payer_id
  join public.accounts d on d.id = s.debtor_id
  where b.room_id = p_room_id and s.status = 'settled' and (s.debtor_id = auth.uid() or b.payer_id = auth.uid())
    and public.is_room_member(p_room_id)
  order by settled_at desc, s.id desc;
$$;

create or replace function public.settled_shares(p_room_id text)
returns table (id bigint, payer_username text, debtor_username text, title text, amount integer, settled_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, pa.username, d.username, b.title, s.amount,
    (select max(p.created_at) from public.share_payments p where p.share_id = s.id and p.kind in ('confirmed', 'settled')) as settled_at
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts pa on pa.id = b.payer_id
  join public.accounts d on d.id = s.debtor_id
  where b.room_id = p_room_id and s.status = 'settled' and (s.debtor_id = auth.uid() or b.payer_id = auth.uid())
    and public.is_room_member(p_room_id)
  order by settled_at desc, s.id desc;
$$;
