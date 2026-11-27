-- Bills and Shares (#009). Rules live in Postgres (ADR 0002).
-- A Bill is posted by its Payer. Only an approved Bill creates Shares. Here only
-- the Creator's own Bills are approved (automatically); everyone else's stay
-- Pending until the approval flow (#010).

create table public.bills (
  id bigint generated always as identity primary key,
  room_id text not null references public.rooms (id) on delete restrict,
  payer_id uuid not null references public.accounts (id) on delete restrict,
  title text not null,
  description text,
  amount integer not null,
  status text not null default 'pending',
  -- The resolved split as posted, Payer's own portion included: [{"account_id": "...", "amount": 100}].
  split jsonb not null,
  created_at timestamptz not null default now(),
  constraint bill_title_present check (btrim(title) <> '' and length(title) <= 100),
  constraint bill_description_length check (description is null or length(description) <= 1000),
  constraint bill_amount_positive check (amount > 0),
  constraint bill_status check (status in ('pending', 'approved', 'rejected', 'voided'))
);
create index bills_room_idx on public.bills (room_id, created_at desc);

-- One Share per debtor of an approved Bill. The Payer never owes themselves.
create table public.shares (
  id bigint generated always as identity primary key,
  bill_id bigint not null references public.bills (id) on delete restrict,
  debtor_id uuid not null references public.accounts (id) on delete restrict,
  amount integer not null,
  status text not null default 'unpaid',
  created_at timestamptz not null default now(),
  constraint share_amount_positive check (amount > 0),
  constraint share_status check (status in ('unpaid', 'marked_paid', 'settled')),
  unique (bill_id, debtor_id)
);
create index shares_debtor_idx on public.shares (debtor_id);

-- Reads go through the API functions below; nothing is directly readable or writable.
alter table public.bills enable row level security;
alter table public.shares enable row level security;
revoke all on public.bills, public.shares from anon, authenticated;

-- Turn a Bill's stored split into Shares. Not callable from the API; #010 reuses it on approval.
create function public.create_shares_for_bill(p_bill_id bigint) returns void
language sql security definer set search_path = '' as $$
  insert into public.shares (bill_id, debtor_id, amount)
  select b.id, (e ->> 'account_id')::uuid, (e ->> 'amount')::integer
  from public.bills b, jsonb_array_elements(b.split) e
  where b.id = p_bill_id and (e ->> 'account_id')::uuid <> b.payer_id and (e ->> 'amount')::integer > 0;
$$;
revoke all on function public.create_shares_for_bill(bigint) from public, anon, authenticated;

-- Post a Bill as the Payer.
-- p_shares is a JSON array of {"username", "amount"} entries covering the whole total,
-- the Payer's own portion included. When null, the Bill is split equally among all
-- current Members, with the remainder going to the Payer.
create function public.post_bill(p_room_id text, p_title text, p_description text, p_amount integer, p_shares jsonb default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  creator uuid;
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
  bill_id bigint;
begin
  if me is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select r.creator_id into creator from public.rooms r where r.id = p_room_id for update;
  if not found or not exists (
    select 1 from public.room_members where room_id = p_room_id and account_id = me and left_at is null
  ) then
    raise exception 'You are not a Member of this Room.' using errcode = '42501';
  end if;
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

  insert into public.bills (room_id, payer_id, title, description, amount, split)
  values (p_room_id, me, title, descr, p_amount, split)
  returning id into bill_id;
  perform public.record_audit_event(p_room_id, me, 'bill_posted');

  if me = creator then
    update public.bills set status = 'approved' where id = bill_id;
    perform public.create_shares_for_bill(bill_id);
    perform public.record_audit_event(p_room_id, me, 'bill_approved');
  end if;
  return bill_id;
end $$;

-- The caller's own Shares in a Room, newest first: what they owe, to whom, for what.
create function public.my_shares(p_room_id text)
returns table (id bigint, bill_id bigint, payer_username text, title text, amount integer, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.bill_id, a.username, b.title, s.amount, s.status, s.created_at
  from public.shares s
  join public.bills b on b.id = s.bill_id
  join public.accounts a on a.id = b.payer_id
  where b.room_id = p_room_id and s.debtor_id = auth.uid() and public.is_room_member(p_room_id)
  order by s.created_at desc, s.id desc;
$$;

revoke all on function public.post_bill(text, text, text, integer, jsonb), public.my_shares(text) from public, anon;
grant execute on function public.post_bill(text, text, text, integer, jsonb), public.my_shares(text) to authenticated;
