-- Approval flow (#010). Rules live in Postgres (ADR 0002).
-- Bills from regular Members stay Pending until the Creator or a Moderator approves
-- or rejects them. Bills from the Creator or a Moderator are approved at once.
-- The Payer can edit or withdraw a Bill only while it is Pending.

alter table public.bills drop constraint bill_status;
alter table public.bills add constraint bill_status check (status in ('pending', 'approved', 'rejected', 'withdrawn', 'voided'));
alter table public.bills add column reject_note text;
alter table public.bills add constraint bill_reject_note_length check (reject_note is null or length(reject_note) <= 1000);

-- Validate a Bill's fields and resolve its split as the Payer `me`. Shared by posting and editing.
-- Returns {"title", "description", "split"}; the split carries the Payer's own portion.
create function public.resolve_bill(p_room_id text, me uuid, p_title text, p_description text, p_amount integer, p_shares jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  title text := btrim(coalesce(p_title, ''));
  descr text := nullif(btrim(coalesce(p_description, '')), '');
  split jsonb;
  entry jsonb;
  entry_account uuid;
  entry_amount integer;
  seen uuid[] := '{}';
  total bigint := 0;
  debtors integer := 0;
  member_count integer;
begin
  if title = '' then
    raise exception 'Give the Bill a title.' using errcode = '22023';
  end if;
  if length(title) > 100 then
    raise exception 'The title is too long (100 characters at most).' using errcode = '22023';
  end if;
  if descr is not null and length(descr) > 1000 then
    raise exception 'The description is too long (1000 characters at most).' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'The amount must be a positive whole number of pesos.' using errcode = '22023';
  end if;

  if p_shares is null then
    select count(*) into member_count from public.room_members where room_id = p_room_id and left_at is null;
    select coalesce(jsonb_agg(jsonb_build_object(
        'account_id', m.account_id,
        'amount', p_amount / member_count + case when m.account_id = me then p_amount % member_count else 0 end)), '[]')
      into split
      from public.room_members m where m.room_id = p_room_id and m.left_at is null;
  else
    if jsonb_typeof(p_shares) <> 'array' then
      raise exception 'The shares must be a list.' using errcode = '22023';
    end if;
    split := '[]';
    for entry in select * from jsonb_array_elements(p_shares) loop
      if jsonb_typeof(entry -> 'amount') is distinct from 'number' or (entry ->> 'amount') !~ '^[0-9]{1,9}$' then
        raise exception 'Every amount must be a whole number of pesos.' using errcode = '22023';
      end if;
      entry_amount := (entry ->> 'amount')::integer;
      select m.account_id into entry_account
        from public.room_members m join public.accounts a on a.id = m.account_id
        where m.room_id = p_room_id and m.left_at is null
          and a.username = lower(btrim(coalesce(entry ->> 'username', '')));
      if not found then
        raise exception '% is not a Member of this Room.', coalesce(entry ->> 'username', 'That person') using errcode = '42501';
      end if;
      if entry_account = any (seen) then
        raise exception 'Each Member can appear only once.' using errcode = '22023';
      end if;
      if entry_account <> me and entry_amount = 0 then
        raise exception 'Leave out Members who owe nothing.' using errcode = '22023';
      end if;
      seen := seen || entry_account;
      total := total + entry_amount;
      split := split || jsonb_build_object('account_id', entry_account, 'amount', entry_amount);
    end loop;
    if total <> p_amount then
      raise exception 'The amounts add up to %, not the total of %.', total, p_amount using errcode = '22023';
    end if;
  end if;

  select count(*) into debtors from jsonb_array_elements(split) e
    where (e ->> 'account_id')::uuid <> me and (e ->> 'amount')::integer > 0;
  if debtors = 0 then
    raise exception 'Pick at least one other Member who owes you.' using errcode = '22023';
  end if;
  return jsonb_build_object('title', title, 'description', descr, 'split', split);
end $$;
revoke all on function public.resolve_bill(text, uuid, text, text, integer, jsonb) from public, anon, authenticated;

-- Post a Bill as the Payer. The Creator's and Moderators' Bills are approved at once.
create or replace function public.post_bill(p_room_id text, p_title text, p_description text, p_amount integer, p_shares jsonb default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  creator uuid;
  i_moderate boolean;
  resolved jsonb;
  bill_id bigint;
begin
  if me is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select r.creator_id into creator from public.rooms r where r.id = p_room_id for update;
  select m.is_moderator into i_moderate from public.room_members m
    where m.room_id = p_room_id and m.account_id = me and m.left_at is null;
  if not found then
    raise exception 'You are not a Member of this Room.' using errcode = '42501';
  end if;
  resolved := public.resolve_bill(p_room_id, me, p_title, p_description, p_amount, p_shares);

  insert into public.bills (room_id, payer_id, title, description, amount, split)
  values (p_room_id, me, resolved ->> 'title', resolved ->> 'description', p_amount, resolved -> 'split')
  returning id into bill_id;
  perform public.record_audit_event(p_room_id, me, 'bill_posted', null, bill_id);

  if me = creator or i_moderate then
    update public.bills set status = 'approved' where id = bill_id;
    perform public.create_shares_for_bill(bill_id);
    perform public.record_audit_event(p_room_id, me, 'bill_approved', null, bill_id);
  end if;
  return bill_id;
end $$;

-- Lock a Bill for a decision and return it. Refuses unless the caller is the Room's Creator or a
-- current Moderator and the Bill is still Pending. Not callable from the API.
create function public.lock_bill_for_decision(p_bill_id bigint) returns public.bills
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
  if not exists (select 1 from public.rooms where id = bill.room_id and creator_id = me)
     and not exists (
       select 1 from public.room_members
       where room_id = bill.room_id and account_id = me and left_at is null and is_moderator
     ) then
    raise exception 'Only the Creator or a Moderator can approve or reject Bills.' using errcode = '42501';
  end if;
  select b.* into bill from public.bills b where b.id = p_bill_id for update;
  if bill.status <> 'pending' then
    raise exception 'That Bill is no longer pending.' using errcode = '22023';
  end if;
  return bill;
end $$;
revoke all on function public.lock_bill_for_decision(bigint) from public, anon, authenticated;

-- Approve a Pending Bill: its Shares are created.
create function public.approve_bill(p_bill_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  bill public.bills := public.lock_bill_for_decision(p_bill_id);
begin
  -- Membership may have changed since posting: never create Shares nobody can see or settle.
  if exists (
    select 1
    from (select bill.payer_id as account_id union select (e ->> 'account_id')::uuid from jsonb_array_elements(bill.split) e) who
    where not exists (
      select 1 from public.room_members m
      where m.room_id = bill.room_id and m.account_id = who.account_id and m.left_at is null
    )
  ) then
    raise exception 'The Payer or someone in the split is no longer a Member of this Room. Reject the Bill so it can be reposted.' using errcode = '22023';
  end if;
  update public.bills set status = 'approved' where id = bill.id;
  perform public.create_shares_for_bill(bill.id);
  perform public.record_audit_event(bill.room_id, auth.uid(), 'bill_approved_by', bill.payer_id, bill.id);
end $$;

-- Reject a Pending Bill with an optional note for the Payer. No Shares are created.
create function public.reject_bill(p_bill_id bigint, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  bill public.bills := public.lock_bill_for_decision(p_bill_id);
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if note is not null and length(note) > 1000 then
    raise exception 'The note is too long (1000 characters at most).' using errcode = '22023';
  end if;
  update public.bills set status = 'rejected', reject_note = note where id = bill.id;
  perform public.record_audit_event(bill.room_id, auth.uid(), 'bill_rejected', bill.payer_id, bill.id);
end $$;

revoke all on function public.approve_bill(bigint), public.reject_bill(bigint, text) from public, anon;
grant execute on function public.approve_bill(bigint), public.reject_bill(bigint, text) to authenticated;

-- A Bill's split as [{"username", "amount"}], in posted order. Not callable from the API.
create function public.bill_split_usernames(p_split jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('username', a.username, 'amount', (e.value ->> 'amount')::integer) order by e.ord), '[]')
  from jsonb_array_elements(p_split) with ordinality as e(value, ord)
  join public.accounts a on a.id = (e.value ->> 'account_id')::uuid;
$$;
revoke all on function public.bill_split_usernames(jsonb) from public, anon, authenticated;

-- The Pending Bills of a Room, oldest first. Only the Creator or a Moderator can see them all.
create function public.pending_bills(p_room_id text)
returns table (id bigint, payer_username text, title text, description text, amount integer, shares jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not exists (select 1 from public.rooms where rooms.id = p_room_id and creator_id = auth.uid())
     and not exists (
       select 1 from public.room_members m
       where m.room_id = p_room_id and m.account_id = auth.uid() and m.left_at is null and m.is_moderator
     ) then
    raise exception 'Only the Creator or a Moderator can see Bills awaiting approval.' using errcode = '42501';
  end if;
  return query
    select b.id, a.username, b.title, b.description, b.amount, public.bill_split_usernames(b.split), b.created_at
    from public.bills b join public.accounts a on a.id = b.payer_id
    where b.room_id = p_room_id and b.status = 'pending'
    order by b.created_at, b.id;
end $$;

-- The caller's own Bills in a Room that still need their attention: Pending, or Rejected with a note.
create function public.my_bills(p_room_id text)
returns table (id bigint, title text, description text, amount integer, status text, reject_note text, shares jsonb, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.id, b.title, b.description, b.amount, b.status, b.reject_note, public.bill_split_usernames(b.split), b.created_at
  from public.bills b
  where b.room_id = p_room_id and b.payer_id = auth.uid() and b.status in ('pending', 'rejected')
    and public.is_room_member(p_room_id)
  order by b.created_at desc, b.id desc;
$$;

-- Lock a Bill for its Payer to change. Refuses anyone else, and any Bill that is no longer Pending.
create function public.lock_bill_for_payer(p_bill_id bigint) returns public.bills
language plpgsql security definer set search_path = '' as $$
declare
  bill public.bills;
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select b.* into bill from public.bills b where b.id = p_bill_id;
  if not found then
    raise exception 'There is no such Bill.' using errcode = '42704';
  end if;
  if bill.payer_id <> auth.uid() then
    raise exception 'Only the Payer can edit or withdraw a Bill.' using errcode = '42501';
  end if;
  -- Same lock order as post_bill and approval: Room first, then the Bill.
  perform 1 from public.rooms where id = bill.room_id for update;
  select b.* into bill from public.bills b where b.id = p_bill_id for update;
  if bill.status <> 'pending' then
    raise exception 'That Bill is no longer pending, so it cannot be changed.' using errcode = '22023';
  end if;
  return bill;
end $$;
revoke all on function public.lock_bill_for_payer(bigint) from public, anon, authenticated;

-- Edit the caller's own Pending Bill; same fields and checks as posting.
create function public.edit_bill(p_bill_id bigint, p_title text, p_description text, p_amount integer, p_shares jsonb default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  bill public.bills := public.lock_bill_for_payer(p_bill_id);
  resolved jsonb;
begin
  if not exists (
    select 1 from public.room_members where room_id = bill.room_id and account_id = auth.uid() and left_at is null
  ) then
    raise exception 'You are not a Member of this Room.' using errcode = '42501';
  end if;
  resolved := public.resolve_bill(bill.room_id, auth.uid(), p_title, p_description, p_amount, p_shares);
  update public.bills
    set title = resolved ->> 'title', description = resolved ->> 'description', amount = p_amount, split = resolved -> 'split'
    where id = bill.id;
  perform public.record_audit_event(bill.room_id, auth.uid(), 'bill_edited', null, bill.id);
end $$;

-- Withdraw the caller's own Pending Bill. No Shares were ever created.
create function public.withdraw_bill(p_bill_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  bill public.bills := public.lock_bill_for_payer(p_bill_id);
begin
  update public.bills set status = 'withdrawn' where id = bill.id;
  perform public.record_audit_event(bill.room_id, auth.uid(), 'bill_withdrawn', null, bill.id);
end $$;

revoke all on function public.pending_bills(text), public.my_bills(text),
  public.edit_bill(bigint, text, text, integer, jsonb), public.withdraw_bill(bigint) from public, anon;
grant execute on function public.pending_bills(text), public.my_bills(text),
  public.edit_bill(bigint, text, text, integer, jsonb), public.withdraw_bill(bigint) to authenticated;
