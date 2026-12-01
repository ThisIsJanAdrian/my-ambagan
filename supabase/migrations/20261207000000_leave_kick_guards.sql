-- Leave and kick guards (#014): nobody leaves or is kicked from a Room while a Share they are party to
-- (as Payer or debtor) is unsettled. Unpaid and Marked-paid Shares both count; Settled and Cancelled do not.

-- Raises when the account has any unsettled Share in the Room. p_kick picks the wording of the refusal.
create function public.assert_no_unsettled_shares(p_room_id text, p_account_id uuid, p_kick boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  blocking text;
begin
  select string_agg(
           format('"%s" (%s, %s)', b.title, s.amount, case when b.payer_id = p_account_id then 'owed to them by ' || d.username else 'they owe ' || pa.username end),
           '; ' order by s.id)
    into blocking
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts d on d.id = s.debtor_id
  join public.accounts pa on pa.id = b.payer_id
  where b.room_id = p_room_id
    and s.status in ('unpaid', 'marked_paid')
    and (s.debtor_id = p_account_id or b.payer_id = p_account_id);
  if blocking is null then
    return;
  end if;
  if p_kick then
    raise exception 'That Member has unsettled Shares: %. Void the relevant Bills first.', blocking using errcode = '23514';
  end if;
  raise exception 'You cannot leave while you have unsettled Shares: %.', blocking using errcode = '23514';
end $$;
revoke all on function public.assert_no_unsettled_shares(text, uuid, boolean) from public, anon, authenticated;

create or replace function public.leave_room(p_room_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if exists (select 1 from public.rooms where id = p_room_id and creator_id = auth.uid()) then
    raise exception 'The Creator cannot leave the Room.' using errcode = '42501';
  end if;
  -- Room lock first, like post_bill and void_bill, so no Bill lands between the check and the leave.
  perform 1 from public.rooms where id = p_room_id for update;
  if not exists (select 1 from public.room_members where room_id = p_room_id and account_id = auth.uid() and left_at is null) then
    raise exception 'You are not a Member of this Room.' using errcode = '42501';
  end if;
  perform public.assert_no_unsettled_shares(p_room_id, auth.uid(), false);
  update public.room_members set left_at = now(), is_moderator = false
    where room_id = p_room_id and account_id = auth.uid() and left_at is null;
  perform public.record_audit_event(p_room_id, auth.uid(), 'member_left');
end $$;

create or replace function public.kick_member(p_room_id text, p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor_is_creator boolean;
  actor_is_moderator boolean;
  target public.room_members;
  target_is_creator boolean;
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  perform 1 from public.rooms where id = p_room_id for update;
  actor_is_creator := exists (select 1 from public.rooms where id = p_room_id and creator_id = auth.uid());
  actor_is_moderator := exists (
    select 1 from public.room_members
    where room_id = p_room_id and account_id = auth.uid() and left_at is null and is_moderator);
  if not (actor_is_creator or actor_is_moderator) then
    raise exception 'You cannot kick Members.' using errcode = '42501';
  end if;
  select m.* into target from public.room_members m
    join public.accounts a on a.id = m.account_id
    where m.room_id = p_room_id and m.left_at is null and a.username = lower(btrim(coalesce(p_username, '')));
  if not found then
    raise exception 'That person is not a Member of this Room.' using errcode = '42501';
  end if;
  target_is_creator := exists (select 1 from public.rooms where id = p_room_id and creator_id = target.account_id);
  if target_is_creator then
    if actor_is_creator then
      raise exception 'The Creator cannot be kicked.' using errcode = '42501';
    end if;
    raise exception 'Moderators cannot kick the Creator.' using errcode = '42501';
  end if;
  if target.is_moderator and not actor_is_creator then
    raise exception 'Moderators cannot kick another Moderator.' using errcode = '42501';
  end if;
  perform public.assert_no_unsettled_shares(p_room_id, target.account_id, true);
  update public.room_members set left_at = now(), is_moderator = false
    where room_id = p_room_id and account_id = target.account_id;
  perform public.record_audit_event(p_room_id, auth.uid(), 'member_kicked', target.account_id);
end $$;
