-- settled_history and settled_shares returned the same rows from two copies of one query, which could drift apart.
-- settled_history now simply reads settled_shares.
create or replace function public.settled_history(p_room_id text)
returns table (id bigint, payer_username text, debtor_username text, title text, amount integer, settled_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select * from public.settled_shares(p_room_id);
$$;
