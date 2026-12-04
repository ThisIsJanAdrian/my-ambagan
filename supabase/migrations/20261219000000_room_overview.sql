-- Room overview (#025): per Room the caller is currently in, their net and Needs-your-action count.
-- The figures use the same rules as that Room's Home (room_balances, my_shares, awaiting_confirmation).
-- #027 adds a Notification count as another column.
create function public.room_overview()
returns table (room_id text, net integer, action_count integer)
language sql stable security definer set search_path = '' as $$
  select m.room_id,
    coalesce((
      select sum(case when b.payer_id = auth.uid() then s.amount else -s.amount end)
      from public.shares s join public.bills b on b.id = s.bill_id
      where b.room_id = m.room_id and b.status = 'approved' and s.status in ('unpaid', 'marked_paid')
        and s.debtor_id <> b.payer_id and (b.payer_id = auth.uid() or s.debtor_id = auth.uid())
    ), 0)::integer,
    (
      select count(*) from public.shares s join public.bills b on b.id = s.bill_id
      where b.room_id = m.room_id and b.status = 'approved'
        and ((s.debtor_id = auth.uid() and s.status = 'unpaid') or (b.payer_id = auth.uid() and s.status = 'marked_paid'))
    )::integer
  from public.room_members m
  join public.rooms r on r.id = m.room_id
  where m.account_id = auth.uid() and m.left_at is null;
$$;

revoke all on function public.room_overview() from public, anon;
grant execute on function public.room_overview() to authenticated;
