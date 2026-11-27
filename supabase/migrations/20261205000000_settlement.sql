-- Settlement (#011): a debtor marks a Share paid, the Payer confirms or rejects it.
-- Every step is a payment record against the Share, so partial payments later are a UI change only;
-- in v1 a mark always covers the Share's full amount.

create table public.share_payments (
  id bigint generated always as identity primary key,
  share_id bigint not null references public.shares (id) on delete restrict,
  kind text not null,
  amount integer not null,
  actor_id uuid not null references public.accounts (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint share_payment_kind check (kind in ('marked', 'confirmed', 'rejected')),
  constraint share_payment_amount_positive check (amount > 0)
);
create index share_payments_share_idx on public.share_payments (share_id, id desc);
alter table public.share_payments enable row level security;
revoke all on public.share_payments from anon, authenticated;

-- Load a Share for a settlement step: Room lock first (same order as post_bill and void_bill), then the Share.
-- Raises when the caller is not a current Member or the Share does not exist or is Cancelled.
create function public.lock_share_for_settlement(p_share_id bigint) returns public.shares
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sh public.shares;
  b public.bills;
begin
  if me is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select s.* into sh from public.shares s where s.id = p_share_id;
  if not found then
    raise exception 'There is no such Share.' using errcode = '42704';
  end if;
  select bb.* into b from public.bills bb where bb.id = sh.bill_id;
  perform 1 from public.rooms where id = b.room_id for update;
  if not exists (select 1 from public.room_members m where m.room_id = b.room_id and m.account_id = me and m.left_at is null) then
    raise exception 'There is no such Share.' using errcode = '42704';
  end if;
  select s.* into sh from public.shares s where s.id = p_share_id for update;
  return sh;
end $$;
revoke all on function public.lock_share_for_settlement(bigint) from public, anon, authenticated;

-- The debtor says they paid the Payer outside the app, for the Share's full amount.
create function public.mark_share_paid(p_share_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sh public.shares;
  b public.bills;
begin
  sh := public.lock_share_for_settlement(p_share_id);
  if sh.debtor_id <> me then
    raise exception 'Only the person who owes a Share can mark it paid.' using errcode = '42501';
  end if;
  if sh.status = 'marked_paid' then
    raise exception 'That Share is already marked paid.' using errcode = '22023';
  end if;
  if sh.status = 'settled' then
    raise exception 'That Share is already settled.' using errcode = '22023';
  end if;
  if sh.status <> 'unpaid' then
    raise exception 'That Share was cancelled.' using errcode = '22023';
  end if;
  select bb.* into b from public.bills bb where bb.id = sh.bill_id;
  update public.shares set status = 'marked_paid' where id = sh.id;
  insert into public.share_payments (share_id, kind, amount, actor_id) values (sh.id, 'marked', sh.amount, me);
  perform public.record_audit_event(b.room_id, me, 'share_marked_paid', b.payer_id, b.id);
end $$;

-- Shared body of confirm and reject: only the Payer, only on a Marked-paid Share.
create function public.decide_marked_share(p_share_id bigint, p_confirm boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sh public.shares;
  b public.bills;
begin
  sh := public.lock_share_for_settlement(p_share_id);
  select bb.* into b from public.bills bb where bb.id = sh.bill_id;
  if b.payer_id <> me then
    raise exception 'Only the Payer can confirm or reject a payment.' using errcode = '42501';
  end if;
  if sh.status = 'settled' then
    raise exception 'That Share is already settled.' using errcode = '22023';
  end if;
  if sh.status = 'cancelled' then
    raise exception 'That Share was cancelled.' using errcode = '22023';
  end if;
  if sh.status <> 'marked_paid' then
    raise exception 'That Share has not been marked paid.' using errcode = '22023';
  end if;
  update public.shares set status = case when p_confirm then 'settled' else 'unpaid' end where id = sh.id;
  insert into public.share_payments (share_id, kind, amount, actor_id)
  values (sh.id, case when p_confirm then 'confirmed' else 'rejected' end, sh.amount, me);
  perform public.record_audit_event(b.room_id, me, case when p_confirm then 'share_confirmed' else 'share_rejected' end, sh.debtor_id, b.id);
end $$;
revoke all on function public.decide_marked_share(bigint, boolean) from public, anon, authenticated;

create function public.confirm_share_paid(p_share_id bigint) returns void
language sql security definer set search_path = '' as $$
  select public.decide_marked_share(p_share_id, true);
$$;
create function public.reject_share_paid(p_share_id bigint) returns void
language sql security definer set search_path = '' as $$
  select public.decide_marked_share(p_share_id, false);
$$;

-- The caller's own Shares. `rejected` is true for an Unpaid Share whose last payment record is a rejection.
drop function public.my_shares(text);
create function public.my_shares(p_room_id text)
returns table (id bigint, bill_id bigint, payer_username text, title text, amount integer, status text, rejected boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.bill_id, a.username, b.title, s.amount, s.status,
    s.status = 'unpaid' and coalesce((select p.kind = 'rejected' from public.share_payments p where p.share_id = s.id order by p.id desc limit 1), false),
    s.created_at
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts a on a.id = b.payer_id
  where b.room_id = p_room_id and s.debtor_id = auth.uid() and s.status <> 'cancelled' and public.is_room_member(p_room_id)
  order by s.created_at desc, s.id desc;
$$;

-- Marked-paid Shares waiting for the caller (as Payer) to confirm or reject, oldest claim first.
create function public.awaiting_confirmation(p_room_id text)
returns table (id bigint, debtor_username text, title text, amount integer, marked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, d.username, b.title, s.amount,
    (select max(p.created_at) from public.share_payments p where p.share_id = s.id and p.kind = 'marked') as marked_at
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts d on d.id = s.debtor_id
  where b.room_id = p_room_id and b.payer_id = auth.uid() and s.status = 'marked_paid' and public.is_room_member(p_room_id)
  order by marked_at, s.id;
$$;

-- Settled Shares the caller paid or was paid, newest first.
create function public.settled_history(p_room_id text)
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

revoke all on function public.mark_share_paid(bigint), public.confirm_share_paid(bigint), public.reject_share_paid(bigint),
  public.my_shares(text), public.awaiting_confirmation(text), public.settled_history(text) from public, anon;
grant execute on function public.mark_share_paid(bigint), public.confirm_share_paid(bigint), public.reject_share_paid(bigint),
  public.my_shares(text), public.awaiting_confirmation(text), public.settled_history(text) to authenticated;
