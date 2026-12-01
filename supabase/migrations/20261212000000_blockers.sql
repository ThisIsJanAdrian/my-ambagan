-- Ask before confirming: let the app learn that leaving or kicking is blocked by unsettled Shares
-- BEFORE it shows a confirmation, instead of after. Read-only; the rule itself is unchanged and
-- leave_room / kick_member still enforce it.

-- The Shares (Unpaid or Marked paid, as Payer or debtor) that stop an Account leaving or being kicked, as one
-- sentence fragment, or null when there are none. Shared by the guard and the two questions below.
create function public.unsettled_shares_text(p_room_id text, p_account_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(
           format('"%s" (%s, %s)', b.title, s.amount, case when b.payer_id = p_account_id then 'owed to them by ' || d.username else 'they owe ' || pa.username end),
           '; ' order by s.id)
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts d on d.id = s.debtor_id
  join public.accounts pa on pa.id = b.payer_id
  where b.room_id = p_room_id
    and s.status in ('unpaid', 'marked_paid')
    and (s.debtor_id = p_account_id or b.payer_id = p_account_id);
$$;

create or replace function public.assert_no_unsettled_shares(p_room_id text, p_account_id uuid, p_kick boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  blocking text := public.unsettled_shares_text(p_room_id, p_account_id);
begin
  if blocking is null then
    return;
  end if;
  if p_kick then
    raise exception 'That Member has unsettled Shares: %. Void the relevant Bills first.', blocking using errcode = '23514';
  end if;
  raise exception 'You cannot leave while you have unsettled Shares: %.', blocking using errcode = '23514';
end $$;

-- Why the caller cannot leave right now (the same sentence leave_room would raise), or null when they can.
create function public.leave_blocker(p_room_id text) returns text
language sql stable security definer set search_path = '' as $$
  select format('You cannot leave while you have unsettled Shares: %s.', public.unsettled_shares_text(p_room_id, auth.uid()))
  where public.is_room_member(p_room_id) and public.unsettled_shares_text(p_room_id, auth.uid()) is not null;
$$;

-- Why the named Member cannot be kicked right now, or null. Members can already read every Share in their Room.
create function public.kick_blocker(p_room_id text, p_username text) returns text
language sql stable security definer set search_path = '' as $$
  select format('That Member has unsettled Shares: %s. Void the relevant Bills first.', public.unsettled_shares_text(p_room_id, m.account_id))
  from public.room_members m
  join public.accounts a on a.id = m.account_id
  where public.is_room_member(p_room_id) and m.room_id = p_room_id and m.left_at is null
    and a.username = lower(btrim(coalesce(p_username, '')))
    and public.unsettled_shares_text(p_room_id, m.account_id) is not null;
$$;

revoke all on function public.unsettled_shares_text(text, uuid) from public, anon, authenticated;
revoke all on function public.leave_blocker(text), public.kick_blocker(text, text) from public, anon;
grant execute on function public.leave_blocker(text), public.kick_blocker(text, text) to authenticated;
