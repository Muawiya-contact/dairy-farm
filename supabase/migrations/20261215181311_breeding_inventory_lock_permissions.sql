-- Fix semen stock lookup for the staging demo role without granting direct inventory table updates.

create or replace function public.insert_breeding_record(
  p_animal_id uuid,
  p_service_date date,
  p_service_shift text,
  p_service_time time,
  p_method text,
  p_semen_type text,
  p_semen_name text,
  p_sire_animal_id uuid,
  p_technician text,
  p_service_cost numeric,
  p_notes text,
  p_ultrasound_override date default null,
  p_checkup_override date default null,
  p_dry_off_override date default null,
  p_calving_override date default null
) returns uuid
language plpgsql security invoker set search_path = public, private, pg_temp as $$
declare
  v_animal public.animals;
  v_sire public.animals;
  v_rules public.breeding_species_settings;
  v_material public.inventory_items;
  v_attempt integer;
  v_id uuid;
  v_semen_name text;
begin
  if p_animal_id is null then raise exception 'BREEDING_ANIMAL_REQUIRED'; end if;
  if p_service_date is null or p_service_date > public.farm_today() then raise exception 'BREEDING_DATE_FUTURE'; end if;
  if p_service_shift not in ('morning', 'evening', 'exact')
     or (p_service_shift = 'exact' and p_service_time is null)
     or (p_service_shift in ('morning', 'evening') and p_service_time is not null) then
    raise exception 'BREEDING_SHIFT_INVALID';
  end if;
  if p_method not in ('ai', 'natural') then raise exception 'BREEDING_METHOD_INVALID'; end if;
  if p_service_cost is null or p_service_cost < 0 or p_service_cost > 9999999999.99
     or p_service_cost <> round(p_service_cost, 2) then raise exception 'BREEDING_COST_INVALID'; end if;
  if length(coalesce(p_technician, '')) > 100 or length(coalesce(p_notes, '')) > 500 then raise exception 'BREEDING_TEXT_TOO_LONG'; end if;

  select * into v_animal from public.animals where id = p_animal_id for update;
  if not found or v_animal.life_status <> 'active' or v_animal.sex <> 'female' or v_animal.category = 'calf' then
    raise exception 'BREEDING_ANIMAL_NOT_ELIGIBLE';
  end if;
  if (v_animal.birth_date is not null and p_service_date < v_animal.birth_date)
    or (v_animal.arrival_date is not null and p_service_date < v_animal.arrival_date) then
    raise exception 'BREEDING_BEFORE_ON_FARM';
  end if;
  if exists (select 1 from public.inseminations where animal_id = p_animal_id and service_date > p_service_date)
     or exists (select 1 from public.calvings where animal_id = p_animal_id and calving_date > p_service_date) then
    raise exception 'BREEDING_BEFORE_LAST_EVENT';
  end if;
  if v_animal.milking_status = 'dry' then raise exception 'BREEDING_ANIMAL_DRY'; end if;
  if exists (select 1 from public.inseminations where animal_id = p_animal_id and status in ('pending', 'pregnant')) then
    raise exception 'BREEDING_CYCLE_ALREADY_OPEN';
  end if;
  select * into v_rules from public.breeding_species_settings where species = v_animal.species;
  if not found then raise exception 'BREEDING_SPECIES_SETTINGS_MISSING'; end if;
  if exists (
    select 1 from public.calvings c where c.animal_id = p_animal_id
      and c.calving_date + v_rules.fresh_days > p_service_date
  ) then raise exception 'BREEDING_FRESH_PERIOD_ACTIVE'; end if;

  if p_method = 'ai' then
    v_semen_name := trim(coalesce(p_semen_name, ''));
    if p_semen_type not in ('normal', 'sexed') or length(v_semen_name) not between 1 and 100 or p_sire_animal_id is not null then
      raise exception 'BREEDING_SEMEN_INVALID';
    end if;
    if not exists (
      select 1 from public.breeding_materials m
      where m.species = v_animal.species and m.active and lower(trim(m.name)) = lower(v_semen_name)
    ) then raise exception 'BREEDING_SEMEN_SPECIES_MISMATCH'; end if;
  else
    if p_semen_type is distinct from 'bull' or p_sire_animal_id is null then raise exception 'BREEDING_BULL_REQUIRED'; end if;
    select * into v_sire from public.animals where id = p_sire_animal_id;
    if not found or v_sire.life_status <> 'active' or v_sire.sex <> 'male' or v_sire.species <> v_animal.species then
      raise exception 'BREEDING_BULL_SPECIES_MISMATCH';
    end if;
    v_semen_name := trim(v_sire.tag) || case when nullif(trim(v_sire.name), '') is null then '' else ' · ' || trim(v_sire.name) end;
  end if;

  if (p_ultrasound_override is not null and p_ultrasound_override < p_service_date)
    or (p_checkup_override is not null and p_checkup_override < p_service_date)
    or (p_dry_off_override is not null and p_dry_off_override < p_service_date)
    or (p_calving_override is not null and p_calving_override < p_service_date) then
    raise exception 'BREEDING_DUE_DATE_BEFORE_SERVICE';
  end if;
  if coalesce(p_ultrasound_override, p_service_date + v_rules.ultrasound_days) >= coalesce(p_checkup_override, p_service_date + v_rules.checkup_days)
    or coalesce(p_checkup_override, p_service_date + v_rules.checkup_days) >= coalesce(p_dry_off_override, p_service_date + v_rules.dry_off_days)
    or coalesce(p_dry_off_override, p_service_date + v_rules.dry_off_days) >= coalesce(p_calving_override, p_service_date + v_rules.calving_days) then
    raise exception 'BREEDING_DUE_DATE_ORDER_INVALID';
  end if;

  select coalesce(max(attempt_number), 0) + 1 into v_attempt from public.inseminations where animal_id = p_animal_id;
  if v_attempt > 32767 then raise exception 'BREEDING_ATTEMPT_LIMIT'; end if;
  insert into public.inseminations(
    animal_id, service_date, service_shift, service_time, method, semen_type, semen_name, sire_animal_id,
    technician, service_cost, attempt_number, notes, ultrasound_due_override,
    checkup_due_override, dry_off_due_override, calving_due_override, status
  ) values (
    p_animal_id, p_service_date, p_service_shift, p_service_time, p_method, case when p_method = 'natural' then 'bull' else p_semen_type end,
    v_semen_name, p_sire_animal_id, nullif(trim(coalesce(p_technician, '')), ''), p_service_cost, v_attempt,
    nullif(trim(coalesce(p_notes, '')), ''), p_ultrasound_override, p_checkup_override, p_dry_off_override, p_calving_override, 'pending'
  ) returning id into v_id;

  -- A matching semen stock item is optional. When present, consume one unit
  -- through the inventory ledger in this transaction; missing stock rolls back
  -- the breeding record instead of allowing a negative balance.
  if p_method = 'ai' then
    -- record_inventory_usage takes the row lock in its SECURITY DEFINER RPC.
    -- This lookup only needs SELECT, which keeps the anon demo role least-privileged.
    select * into v_material from public.inventory_items
      where active and item_type = 'consumable' and lower(btrim(name)) = lower(v_semen_name);
    if found then
      perform public.record_inventory_usage(v_id, v_material.id, 1, v_material.base_unit,
        p_service_date, 'Breeding semen', null, 'Insemination ' || v_id::text);
    end if;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'BREEDING_CYCLE_ALREADY_OPEN';
end $$;

revoke all on function public.insert_breeding_record(uuid,date,text,time,text,text,text,uuid,text,numeric,text,date,date,date,date) from public, anon, authenticated;
grant execute on function public.insert_breeding_record(uuid,date,text,time,text,text,text,uuid,text,numeric,text,date,date,date,date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.insert_breeding_record(uuid,date,text,time,text,text,text,uuid,text,numeric,text,date,date,date,date) to anon;
  end if;
end $$;
