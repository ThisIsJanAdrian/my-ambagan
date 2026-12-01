-- Room name: an optional display name the Creator can give a Room. It never replaces the Room ID;
-- joining is always by Room ID. Clearing it brings back the default.
alter table public.rooms add column name text;
alter table public.rooms add constraint room_name_length check (name is null or char_length(name) between 1 and 40);

-- Rename (or, with a blank name, un-name) a Room. Creator only. Recorded in the Audit log.
create function public.rename_room(p_room_id text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  clean text := nullif(btrim(coalesce(p_name, '')), '');
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  perform 1 from public.rooms where id = p_room_id for update;
  if not exists (select 1 from public.rooms where id = p_room_id and creator_id = auth.uid()) then
    raise exception 'Only the Creator can rename the Room.' using errcode = '42501';
  end if;
  if clean is not null and char_length(clean) > 40 then
    raise exception 'A Room name is at most 40 characters.' using errcode = '22023';
  end if;
  update public.rooms set name = clean where id = p_room_id;
  perform public.record_audit_event(p_room_id, auth.uid(), 'room_renamed');
end $$;

revoke all on function public.rename_room(text, text) from public, anon;
grant execute on function public.rename_room(text, text) to authenticated;
