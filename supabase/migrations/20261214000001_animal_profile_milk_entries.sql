-- Keep animal-level profile entries in the existing Doodh tables while adding
-- the per-animal notes, entry timestamps and audit trail the profile needs.
alter table public.animal_milk
  add column notes text,
  add column created_by uuid references auth.users(id) on delete set null,
  add column created_at timestamptz,
  add column updated_at timestamptz;

-- The original per-animal milk table capped a shift at 60 L. This feature's
-- profile entry contract allows up to 100 L (with a confirmation above 50).
-- Preserve existing rows while aligning the shared table constraint.
alter table public.animal_milk drop constraint animal_milk_litres_check;
alter table public.animal_milk add constraint animal_milk_litres_check
  check (litres >= 0 and litres <= 100);

-- Backfill legacy rows from their parent shift timestamps where possible;
-- those are the closest existing record timestamps available.
update public.animal_milk am
set created_at = coalesce(ms.created_at, clock_timestamp()),
    updated_at = coalesce(ms.updated_at, ms.created_at, clock_timestamp())
from public.milk_shifts ms
where ms.id = am.shift_id;
alter table public.animal_milk alter column created_at set default clock_timestamp();
alter table public.animal_milk alter column created_at set not null;
alter table public.animal_milk alter column updated_at set default clock_timestamp();
alter table public.animal_milk alter column updated_at set not null;

create table private.animal_milk_audit (
  id uuid primary key default gen_random_uuid(),
  animal_id uuid not null references public.animals(id) on delete restrict,
  milk_date date not null,
  milk_shift text not null check (milk_shift in ('morning','noon','evening')),
  action text not null check (action in ('insert','update','delete')),
  before_row jsonb,
  after_row jsonb,
  actor_id uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default clock_timestamp()
);
revoke all on private.animal_milk_audit from public, anon, authenticated;

create index animal_milk_animal_history_idx
  on public.animal_milk(animal_id, shift_id);
create index animal_milk_audit_animal_history_idx
  on private.animal_milk_audit(animal_id, milk_date desc, changed_at desc);

create or replace function private.log_animal_milk_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_row public.animal_milk%rowtype;
  v_date date;
  v_shift text;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  select milk_date, shift into v_date, v_shift from public.milk_shifts where id=v_row.shift_id;
  insert into private.animal_milk_audit(animal_id,milk_date,milk_shift,action,before_row,after_row,actor_id)
    values(v_row.animal_id,v_date,v_shift,lower(tg_op),
      case when tg_op='INSERT' then null else to_jsonb(old) end,
      case when tg_op='DELETE' then null else to_jsonb(new) end,auth.uid());
  return null;
end $$;
revoke all on function private.log_animal_milk_change() from public, anon, authenticated;
create trigger animal_milk_audit after insert or update or delete on public.animal_milk
  for each row execute function private.log_animal_milk_change();

create or replace function public.animal_profile_save_milk(
  p_animal_id uuid,
  p_date date,
  p_shift text,
  p_litres numeric,
  p_notes text default null,
  p_record_id uuid default null,
  p_confirm_update boolean default false
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_animal public.animals%rowtype;
  v_shift_id uuid;
  v_old public.animal_milk%rowtype;
  v_duplicate public.animal_milk%rowtype;
  v_target public.animal_milk%rowtype;
  v_action text;
  v_old_date date;
  v_old_shift text;
  v_permission text;
begin
  v_permission := case when p_record_id is null then 'milk.create' else 'milk.edit' end;
  if not (private.has_farm_permission(v_permission) or private.demo_access_enabled()) then
    raise exception 'ANIMAL_MILK_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_animal_id is null or p_date is null or p_date > public.farm_today()
     or p_shift is null or p_shift not in ('morning','noon','evening')
     or p_litres is null or p_litres <= 0 or p_litres > 100
     or p_litres <> round(p_litres, 1)
     or char_length(coalesce(p_notes,'')) > 500 then
    raise exception 'ANIMAL_MILK_INVALID' using errcode = 'P0001';
  end if;
  select * into v_animal from public.animals where id = p_animal_id for share;
  if v_animal.id is null or v_animal.sex <> 'female'
     or (v_animal.life_status <> 'active' and (v_animal.exit_date is null or p_date >= v_animal.exit_date))
     or (v_animal.arrival_date is not null and p_date < v_animal.arrival_date) then
    raise exception 'ANIMAL_NOT_MILKING' using errcode = 'P0001';
  end if;

  if p_record_id is not null then
    select * into v_old from public.animal_milk where id = p_record_id and animal_id = p_animal_id for update;
    if v_old.id is null then raise exception 'ANIMAL_MILK_NOT_FOUND' using errcode = 'P0001'; end if;
    select milk_date, shift into v_old_date, v_old_shift from public.milk_shifts where id = v_old.shift_id;
  end if;

  insert into public.milk_shifts(milk_date, shift, total_litres, mode)
    values (p_date, p_shift, 0, 'per_animal')
    on conflict (milk_date, shift) do nothing;
  select id into v_shift_id from public.milk_shifts where milk_date = p_date and shift = p_shift for update;
  if exists (select 1 from public.milk_shifts where id = v_shift_id and mode <> 'per_animal') then
    raise exception 'ANIMAL_MILK_SHIFT_TOTAL_MODE' using errcode = 'P0001';
  end if;
  if p_shift = 'noon' and not public.noon_enabled_on(p_date)
     and not exists (select 1 from public.animal_milk where shift_id = v_shift_id) then
    raise exception 'NOON_SHIFT_OFF' using errcode = 'P0001';
  end if;

  select * into v_duplicate from public.animal_milk
    where shift_id = v_shift_id and animal_id = p_animal_id
      and (p_record_id is null or id <> p_record_id)
    for update;
  if v_duplicate.id is not null and not p_confirm_update then
    return jsonb_build_object('duplicate', true, 'old_litres', v_duplicate.litres,
      'new_litres', p_litres, 'record_id', v_duplicate.id);
  end if;
  if v_duplicate.id is not null and p_confirm_update
     and not (private.has_farm_permission('milk.edit') or private.demo_access_enabled()) then
    raise exception 'ANIMAL_MILK_NOT_ALLOWED' using errcode = '42501';
  end if;

  if p_record_id is not null then
    if v_duplicate.id is not null then
      delete from public.animal_milk where id = v_old.id;
      update public.animal_milk set litres = p_litres, notes = nullif(trim(p_notes),''),
        updated_at = clock_timestamp() where id = v_duplicate.id returning * into v_target;
      v_action := 'update';
    else
      update public.animal_milk set shift_id = v_shift_id, litres = p_litres,
        notes = nullif(trim(p_notes),''), updated_at = clock_timestamp()
        where id = p_record_id returning * into v_target;
      v_action := 'update';
    end if;
  elsif v_duplicate.id is not null then
    update public.animal_milk set litres = p_litres, notes = nullif(trim(p_notes),''),
      updated_at = clock_timestamp() where id = v_duplicate.id returning * into v_target;
    v_action := 'update';
  else
    insert into public.animal_milk(shift_id, animal_id, litres, notes, created_by, created_at, updated_at)
      values (v_shift_id, p_animal_id, p_litres, nullif(trim(p_notes),''), auth.uid(), clock_timestamp(), clock_timestamp())
      returning * into v_target;
    v_action := 'insert';
  end if;

  -- The existing after trigger recalculates per-animal shifts on insert/delete.
  -- An edit that moves a row must refresh both the old and new shift totals.
  if p_record_id is not null and v_old.shift_id <> v_shift_id then
    update public.milk_shifts set total_litres = (select coalesce(sum(litres),0) from public.animal_milk where shift_id = v_old.shift_id), updated_at = clock_timestamp()
      where id = v_old.shift_id and mode = 'per_animal';
  end if;
  return jsonb_build_object('duplicate', false, 'record_id', v_target.id,
    'action', v_action, 'old_date', v_old_date, 'old_shift', v_old_shift);
end $$;

create or replace function public.animal_profile_save_milk_bulk(
  p_animal_id uuid,
  p_entries jsonb,
  p_confirm_updates boolean default false
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_entry record;
  v_duplicate record;
  v_note text;
  v_saved integer := 0;
  v_updated integer := 0;
  v_create_needed boolean := false;
  v_edit_needed boolean := false;
  v_conflicts jsonb := '[]'::jsonb;
  v_result jsonb;
begin
  if p_entries is null or jsonb_typeof(p_entries) <> 'array'
     or jsonb_array_length(p_entries) > 93 or jsonb_array_length(p_entries)=0 then
    raise exception 'ANIMAL_MILK_BULK_INVALID' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.animals a where a.id=p_animal_id and a.sex='female') then
    raise exception 'ANIMAL_NOT_MILKING' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_entries) as e(milk_date date, milk_shift text, litres numeric, notes text)
    where milk_date is null or milk_date > public.farm_today() or milk_shift not in ('morning','noon','evening')
       or litres is null or litres <= 0 or litres > 100 or litres <> round(litres,1)
       or char_length(coalesce(notes,'')) > 500
  ) then raise exception 'ANIMAL_MILK_INVALID' using errcode = 'P0001'; end if;
  if (select max(e.milk_date)-min(e.milk_date) from jsonb_to_recordset(p_entries) as e(milk_date date)) > 30 then
    raise exception 'ANIMAL_MILK_RANGE_INVALID' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_entries) as e(milk_date date, milk_shift text, litres numeric, notes text)
    group by milk_date,milk_shift having count(*) > 1
  ) then raise exception 'ANIMAL_MILK_BULK_DUPLICATE' using errcode = 'P0001'; end if;

  for v_entry in select * from jsonb_to_recordset(p_entries) as e(milk_date date, milk_shift text, litres numeric, notes text)
  loop
    select am.id, am.litres, am.notes into v_duplicate from public.animal_milk am
      join public.milk_shifts ms on ms.id=am.shift_id
      where am.animal_id=p_animal_id and ms.milk_date=v_entry.milk_date and ms.shift=v_entry.milk_shift;
    if not found then
      v_create_needed := true;
    elsif v_duplicate.litres <> v_entry.litres then
      v_edit_needed := true;
    end if;
    if found and (v_duplicate.litres <> v_entry.litres) and not p_confirm_updates then
      v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object('date',v_entry.milk_date,
        'shift',v_entry.milk_shift,'old_litres',v_duplicate.litres,'new_litres',v_entry.litres));
    end if;
  end loop;
  if (v_create_needed and not private.has_farm_permission('milk.create'))
     or (v_edit_needed and not private.has_farm_permission('milk.edit')) then
    if not private.demo_access_enabled() then
      raise exception 'ANIMAL_MILK_NOT_ALLOWED' using errcode = '42501';
    end if;
  end if;
  if jsonb_array_length(v_conflicts) > 0 then
    return jsonb_build_object('confirm_updates',true,'conflicts',v_conflicts);
  end if;

  for v_entry in select * from jsonb_to_recordset(p_entries) as e(milk_date date, milk_shift text, litres numeric, notes text)
  loop
    select am.id, am.litres, am.notes into v_duplicate from public.animal_milk am
      join public.milk_shifts ms on ms.id=am.shift_id
      where am.animal_id=p_animal_id and ms.milk_date=v_entry.milk_date and ms.shift=v_entry.milk_shift;
    if v_duplicate.id is null then
      v_result := public.animal_profile_save_milk(p_animal_id,v_entry.milk_date,v_entry.milk_shift,v_entry.litres,v_entry.notes,null,true);
      v_saved := v_saved + 1;
    elsif v_duplicate.litres <> v_entry.litres then
      v_note := coalesce(nullif(trim(v_entry.notes),''),v_duplicate.notes);
      -- Use the existing record ID so edit-only workers do not need the
      -- separate create permission for an update.
      v_result := public.animal_profile_save_milk(p_animal_id,v_entry.milk_date,v_entry.milk_shift,v_entry.litres,v_note,v_duplicate.id,true);
      v_updated := v_updated + 1;
    end if;
  end loop;
  return jsonb_build_object('confirm_updates',false,'saved',v_saved,'updated',v_updated);
end $$;

create or replace function public.animal_profile_delete_milk(p_record_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_row public.animal_milk%rowtype;
begin
  if not (private.has_farm_permission('milk.delete') or private.demo_access_enabled()) then
    raise exception 'ANIMAL_MILK_NOT_ALLOWED' using errcode = '42501';
  end if;
  select am.* into v_row
    from public.animal_milk am join public.milk_shifts ms on ms.id=am.shift_id
    where am.id=p_record_id for update of am,ms;
  if v_row.id is null then raise exception 'ANIMAL_MILK_NOT_FOUND' using errcode = 'P0001'; end if;
  delete from public.animal_milk where id=p_record_id;
end $$;

revoke all on function public.animal_profile_save_milk(uuid,date,text,numeric,text,uuid,boolean) from public, anon, authenticated;
revoke all on function public.animal_profile_save_milk_bulk(uuid,jsonb,boolean) from public, anon, authenticated;
revoke all on function public.animal_profile_delete_milk(uuid) from public, anon, authenticated;
grant execute on function public.animal_profile_save_milk(uuid,date,text,numeric,text,uuid,boolean),
  public.animal_profile_save_milk_bulk(uuid,jsonb,boolean), public.animal_profile_delete_milk(uuid) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant execute on function public.animal_profile_save_milk(uuid,date,text,numeric,text,uuid,boolean),
      public.animal_profile_save_milk_bulk(uuid,jsonb,boolean), public.animal_profile_delete_milk(uuid) to anon;
  end if;
end $$;
