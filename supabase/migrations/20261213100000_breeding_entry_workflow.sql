-- Preserve the method, effort, technician, cost and selected sire for new cycles.
alter table public.inseminations
  add column method text not null default 'unknown' check (method in ('ai', 'natural', 'unknown')),
  add column service_shift text check (service_shift is null or service_shift in ('morning', 'evening', 'exact')),
  add column service_time time,
  add column attempt_number smallint check (attempt_number is null or attempt_number between 1 and 32767),
  add column service_cost numeric(12,2) check (service_cost is null or service_cost between 0 and 9999999999.99),
  add column sire_animal_id uuid references public.animals(id) on delete restrict;

alter table public.inseminations add constraint inseminations_service_time_check
  check ((service_shift = 'exact' and service_time is not null)
      or (service_shift in ('morning', 'evening') and service_time is null)
      or service_shift is null);

-- Older records did not preserve whether service was natural or AI. Do not
-- mislabel them; new app-created records always set an explicit method.
update public.inseminations set method = 'unknown';
with ranked as (
  select id, row_number() over (partition by animal_id order by service_date, id) as attempt
  from public.inseminations
)
update public.inseminations i set attempt_number = ranked.attempt::smallint
from ranked where ranked.id = i.id and ranked.attempt <= 32767;

create unique index inseminations_attempt_number_uq
  on public.inseminations(animal_id, attempt_number) where attempt_number is not null;
create index inseminations_service_history_idx
  on public.inseminations(animal_id, service_date desc, id desc);

create table public.breeding_audit (
  id uuid primary key default gen_random_uuid(),
  animal_id uuid not null references public.animals(id) on delete restrict,
  insemination_id uuid not null references public.inseminations(id) on delete restrict,
  action text not null check (action in ('breeding_record_created', 'breeding_record_updated')),
  before_row jsonb,
  after_row jsonb not null,
  actor_id uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default clock_timestamp()
);
create index breeding_audit_animal_idx on public.breeding_audit(animal_id, changed_at desc);
alter table public.breeding_audit enable row level security;
create policy owner_read on public.breeding_audit for select to authenticated
  using ((select private.is_app_owner()));
revoke all on public.breeding_audit from public, anon, authenticated;
grant select on public.breeding_audit to authenticated;
create trigger subscription_write_guard before insert or update or delete on public.breeding_audit
  for each row execute function private.guard_subscription_write();
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select on public.breeding_audit to anon;
    create policy demo_read on public.breeding_audit for select to anon
      using ((select private.demo_access_enabled()));
  end if;
end $$;

create function public.audit_breeding_record_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.breeding_audit(animal_id, insemination_id, action, before_row, after_row, actor_id)
  values (new.animal_id, new.id,
    case when tg_op = 'INSERT' then 'breeding_record_created' else 'breeding_record_updated' end,
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    to_jsonb(new), auth.uid());
  return null;
end $$;
revoke all on function public.audit_breeding_record_change() from public, anon, authenticated;
create trigger audit_breeding_record_change after insert or update on public.inseminations
  for each row execute function public.audit_breeding_record_change();

create table public.breeding_materials (
  id uuid primary key default gen_random_uuid(),
  species text not null check (species in ('cow', 'buffalo')),
  name text not null check (length(trim(name)) between 1 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index breeding_materials_species_name_uq
  on public.breeding_materials(species, lower(trim(name)));
insert into public.breeding_materials(species, name)
select distinct a.species, trim(i.semen_name)
from public.inseminations i join public.animals a on a.id = i.animal_id
where i.semen_name is not null and length(trim(i.semen_name)) between 1 and 100
on conflict do nothing;

-- Keep calculated due dates separate from per-record overrides. The date
-- columns retain the original schedule so clearing an override restores it;
-- reminders and the UI display coalesce the override over the calculation.
-- When a service date moves, preserve each record's frozen calculated offset.
create or replace function public.trg_insem_due_dates() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_species text;
  v_rules public.breeding_species_settings;
  v_delta integer;
begin
  if tg_op = 'INSERT' then
    select a.species into v_species from public.animals a where a.id = new.animal_id;
    select * into v_rules from public.breeding_species_settings where species = v_species;
    if not found then raise exception 'BREEDING_SPECIES_SETTINGS_MISSING'; end if;
    new.ultrasound_due := new.service_date + v_rules.ultrasound_days;
    new.checkup_due := new.service_date + v_rules.checkup_days;
    new.dry_off_due := new.service_date + v_rules.dry_off_days;
    new.calving_due := new.service_date + v_rules.calving_days;
    return new;
  end if;

  v_delta := new.service_date - old.service_date;
  new.ultrasound_due := old.ultrasound_due + v_delta;
  new.checkup_due := old.checkup_due + v_delta;
  new.dry_off_due := old.dry_off_due + v_delta;
  new.calving_due := old.calving_due + v_delta;
  return new;
end $$;

create trigger breeding_materials_touch before update on public.breeding_materials
for each row execute function public.trg_touch();
create trigger breeding_materials_subscription_guard before insert or update or delete on public.breeding_materials
for each row execute function private.guard_subscription_write();
alter table public.breeding_materials enable row level security;
create policy owner_all on public.breeding_materials for all to authenticated
  using ((select private.is_app_owner())) with check ((select private.is_app_owner()));
revoke all on public.breeding_materials from public, anon;
grant select, insert, update, delete on public.breeding_materials to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select, insert, update, delete on public.breeding_materials to anon;
    create policy demo_all on public.breeding_materials for all to anon
      using ((select private.demo_access_enabled())) with check ((select private.demo_access_enabled()));
  end if;
end $$;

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
    select * into v_material from public.inventory_items
      where active and item_type = 'consumable' and lower(btrim(name)) = lower(v_semen_name)
      for update;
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
