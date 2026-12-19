-- Per-species breeding offsets. Existing insemination due dates remain frozen;
-- only new cycles use these settings.
create table public.breeding_species_settings (
  species text primary key check (species in ('cow', 'buffalo')),
  ultrasound_days integer not null check (ultrasound_days between 1 and 400),
  checkup_days integer not null check (checkup_days between 1 and 400),
  dry_off_days integer not null check (dry_off_days between 1 and 400),
  calving_days integer not null check (calving_days between 200 and 320),
  fresh_days integer not null check (fresh_days between 1 and 200),
  calving_reminder_days integer not null check (calving_reminder_days between 1 and 60),
  reminder_days integer not null check (reminder_days between 1 and 30),
  updated_at timestamptz not null default now()
);

insert into public.breeding_species_settings (
  species, ultrasound_days, checkup_days, dry_off_days, calving_days,
  fresh_days, calving_reminder_days, reminder_days
)
select 'cow', ultrasound_days, checkup_days, dry_off_days, calving_days,
  fresh_days, calving_reminder_days, reminder_days
from public.settings where id = 1;

insert into public.breeding_species_settings (
  species, ultrasound_days, checkup_days, dry_off_days, calving_days,
  fresh_days, calving_reminder_days, reminder_days
)
select 'buffalo', ultrasound_days, checkup_days, 250, 310,
  fresh_days, calving_reminder_days, reminder_days
from public.settings where id = 1;

create trigger breeding_species_settings_touch
before update on public.breeding_species_settings
for each row execute function public.trg_touch();
create trigger breeding_species_settings_subscription_guard
before insert or update or delete on public.breeding_species_settings
for each row execute function private.guard_subscription_write();

alter table public.breeding_species_settings enable row level security;
create policy owner_all on public.breeding_species_settings for all to authenticated
  using ((select private.is_app_owner())) with check ((select private.is_app_owner()));
revoke all on public.breeding_species_settings from public, anon;
grant select, insert, update, delete on public.breeding_species_settings to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select, insert, update, delete on public.breeding_species_settings to anon;
    create policy demo_all on public.breeding_species_settings for all to anon
      using ((select private.demo_access_enabled())) with check ((select private.demo_access_enabled()));
  end if;
end $$;

-- New-cycle checkup dates use the guide's service-date + checkup offset.
-- Updates preserve each existing schedule, including historical schedules that
-- were originally calculated from an ultrasound date.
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
