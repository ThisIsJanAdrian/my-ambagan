-- Safety ceiling on the two unbounded feeds: a phone should never download more than the newest 500 rows.
-- shortcut: no paging, the oldest rows past 500 drop out of these lists; add "Load more" when a Room gets near it.
create or replace function public.room_audit_log(p_room_id text)
returns table (id bigint, actor_username text, event_type text, target_username text, bill_title text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, a.username, l.event_type, t.username, b.title, l.created_at
  from public.audit_log l
  join public.accounts a on a.id = l.actor_id
  left join public.accounts t on t.id = l.target_id
  left join public.bills b on b.id = l.bill_id
  where l.room_id = p_room_id and public.is_room_member(p_room_id)
  order by l.created_at desc, l.id desc
  limit 500;
$$;

create or replace function public.room_bills(p_room_id text)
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
  order by b.created_at desc, b.id desc
  limit 500;
$$;
