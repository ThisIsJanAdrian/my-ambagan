-- Feed and summary (#012). Balances are display-only: settlement stays per Share.

-- The caller's running balance with each other Member of one Room, counting only live (not Voided),
-- unsettled Shares (Unpaid or Marked paid). Computed per Room, so different Rooms never mix.
-- `owed_to_me` is what they owe the caller, `i_owe` what the caller owes them, `net` is the difference
-- (positive: they owe me; negative: I owe them).
create function public.room_balances(p_room_id text)
returns table (username text, owed_to_me integer, i_owe integer, net integer)
language sql stable security definer set search_path = '' as $$
  select a.username,
    coalesce(sum(s.amount) filter (where b.payer_id = auth.uid()), 0)::integer,
    coalesce(sum(s.amount) filter (where s.debtor_id = auth.uid()), 0)::integer,
    (coalesce(sum(s.amount) filter (where b.payer_id = auth.uid()), 0)
      - coalesce(sum(s.amount) filter (where s.debtor_id = auth.uid()), 0))::integer
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts a on a.id = case when b.payer_id = auth.uid() then s.debtor_id else b.payer_id end
  where b.room_id = p_room_id and b.status = 'approved' and s.status in ('unpaid', 'marked_paid')
    and s.debtor_id <> b.payer_id and (b.payer_id = auth.uid() or s.debtor_id = auth.uid())
    and public.is_room_member(p_room_id)
  group by a.username
  order by a.username;
$$;

-- Voided Bills the caller posted or had a Share on, newest first, so they stay visible in history.
create function public.voided_bills(p_room_id text)
returns table (id bigint, payer_username text, title text, amount integer, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.id, a.username, b.title, b.amount, b.created_at
  from public.bills b
  join public.accounts a on a.id = b.payer_id
  where b.room_id = p_room_id and b.status = 'voided' and public.is_room_member(p_room_id)
    and (b.payer_id = auth.uid() or exists (select 1 from public.shares s where s.bill_id = b.id and s.debtor_id = auth.uid()))
  order by b.created_at desc, b.id desc;
$$;

revoke all on function public.room_balances(text), public.voided_bills(text) from public, anon;
grant execute on function public.room_balances(text), public.voided_bills(text) to authenticated;
