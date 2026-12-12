-- Keep onboarding status separate from recorded inseminations and calvings.
-- This avoids inventing historical events while allowing the dashboard to
-- show the farm's current status and future schedule.
create table public.breeding_existing_status (
  id uuid primary key default gen_random_uuid(),
  animal_id uuid not null references public.animals(id) on delete restrict,
  status text not null check (status in ('open', 'ai_done', 'pregnant', 'dry', 'fresh')),
  service_date date,
  last_calving_date date,
  semen_detail text check (semen_detail is null or length(semen_detail) <= 100),
  ultrasound_due date,
  checkup_due date,
  dry_off_due date,
  calving_due date,
  ultrasound_due_override date,
  checkup_due_override date,
  dry_off_due_override date,
  calving_due_override date,
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint breeding_existing_service_date_required check ((status in ('ai_done', 'pregnant')) = (service_date is not null)),
  constraint breeding_existing_schedule_needs_service check ((service_date is not null) or
    (ultrasound_due_override is null and checkup_due_override is null and dry_off_due_override is null and calving_due_override is null)),
  constraint breeding_existing_ultrasound_after_service check (ultrasound_due_override is null or ultrasound_due_override >= service_date),
  constraint breeding_existing_checkup_after_service check (checkup_due_override is null or checkup_due_override >= service_date),
  constraint breeding_existing_dry_after_service check (dry_off_due_override is null or dry_off_due_override >= service_date),
  constraint breeding_existing_calving_after_service check (calving_due_override is null or calving_due_override >= service_date)
);
create unique index breeding_existing_status_current_uq on public.breeding_existing_status(animal_id) where is_current;
create index breeding_existing_status_schedule_idx on public.breeding_existing_status(status, ultrasound_due, checkup_due, dry_off_due, calving_due) where is_current;
create trigger breeding_existing_status_touch before update on public.breeding_existing_status
  for each row execute function public.trg_touch();
create trigger subscription_write_guard before insert or update or delete on public.breeding_existing_status
  for each row execute function private.guard_subscription_write();
alter table public.breeding_existing_status enable row level security;
create policy owner_all on public.breeding_existing_status for all to authenticated
  using ((select private.is_app_owner())) with check ((select private.is_app_owner()));
revoke all on public.breeding_existing_status from public, anon;
grant select, insert, update on public.breeding_existing_status to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select, insert, update on public.breeding_existing_status to anon;
    create policy demo_all on public.breeding_existing_status for all to anon
      using ((select private.demo_access_enabled())) with check ((select private.demo_access_enabled()));
  end if;
end $$;

create table public.breeding_status_audit (
  id uuid primary key default gen_random_uuid(),
  animal_id uuid not null references public.animals(id) on delete restrict,
  action text not null check (action in ('status_set', 'status_updated', 'status_superseded')),
  before_state jsonb,
  after_state jsonb not null,
  actor_id uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default clock_timestamp()
);
create index breeding_status_audit_animal_idx on public.breeding_status_audit(animal_id, changed_at desc);
alter table public.breeding_status_audit enable row level security;
create policy owner_read on public.breeding_status_audit for select to authenticated
  using ((select private.is_app_owner()));
revoke all on public.breeding_status_audit from public, anon, authenticated;
grant select on public.breeding_status_audit to authenticated;
create trigger subscription_write_guard before insert or update or delete on public.breeding_status_audit
  for each row execute function private.guard_subscription_write();
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select on public.breeding_status_audit to anon;
    create policy demo_read on public.breeding_status_audit for select to anon
      using ((select private.demo_access_enabled()));
  end if;
end $$;

create function public.audit_breeding_existing_status() returns trigger
language plpgsql security definer set search_path = public, auth, pg_temp as $$
begin
  insert into public.breeding_status_audit(animal_id, action, before_state, after_state, actor_id)
  values (new.animal_id,
    case when tg_op = 'INSERT' then 'status_set'
      when old.is_current and not new.is_current then 'status_superseded' else 'status_updated' end,
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    to_jsonb(new), auth.uid());
  return null;
end $$;
revoke all on function public.audit_breeding_existing_status() from public, anon, authenticated;
create trigger audit_breeding_existing_status after insert or update on public.breeding_existing_status
  for each row execute function public.audit_breeding_existing_status();

create function public.trg_breeding_existing_due_dates() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_rules public.breeding_species_settings%rowtype; v_species text; v_delta integer;
begin
  if new.service_date is null then
    new.ultrasound_due := null; new.checkup_due := null; new.dry_off_due := null; new.calving_due := null;
    return new;
  end if;
  if tg_op = 'INSERT' or old.service_date is null then
    select species into v_species from public.animals where id = new.animal_id;
    select * into v_rules from public.breeding_species_settings where species = v_species;
    if not found then raise exception 'BREEDING_SPECIES_SETTINGS_MISSING'; end if;
    new.ultrasound_due := new.service_date + v_rules.ultrasound_days;
    new.checkup_due := new.service_date + v_rules.checkup_days;
    new.dry_off_due := new.service_date + v_rules.dry_off_days;
    new.calving_due := new.service_date + v_rules.calving_days;
  else
    v_delta := new.service_date - old.service_date;
    new.ultrasound_due := old.ultrasound_due + v_delta;
    new.checkup_due := old.checkup_due + v_delta;
    new.dry_off_due := old.dry_off_due + v_delta;
    new.calving_due := old.calving_due + v_delta;
  end if;
  return new;
end $$;
create trigger breeding_existing_due_dates before insert or update on public.breeding_existing_status
  for each row execute function public.trg_breeding_existing_due_dates();
revoke all on function public.trg_breeding_existing_due_dates() from public, anon, authenticated;

create function public.set_breeding_existing_status(
  p_animal_id uuid, p_status text, p_service_date date default null,
  p_last_calving_date date default null, p_semen_detail text default null,
  p_ultrasound_override date default null, p_checkup_override date default null,
  p_dry_off_override date default null, p_calving_override date default null
) returns uuid
language plpgsql security invoker set search_path = public, private, pg_temp as $$
declare
  v_animal public.animals%rowtype;
  v_rules public.breeding_species_settings%rowtype;
  v_latest_calving date;
  v_id uuid;
  v_dates date[];
begin
  if p_animal_id is null or p_status is null or p_status not in ('open', 'ai_done', 'pregnant', 'dry', 'fresh') then
    raise exception 'BREEDING_EXISTING_STATUS_INVALID';
  end if;
  if length(coalesce(p_semen_detail, '')) > 100 then raise exception 'BREEDING_TEXT_TOO_LONG'; end if;
  select * into v_animal from public.animals where id = p_animal_id for update;
  if not found or v_animal.life_status <> 'active' or v_animal.sex <> 'female' or v_animal.category = 'calf' then
    raise exception 'BREEDING_ANIMAL_NOT_ELIGIBLE';
  end if;
  if exists (select 1 from public.inseminations where animal_id = p_animal_id and status in ('pending', 'pregnant')) then
    raise exception 'BREEDING_CYCLE_ALREADY_OPEN';
  end if;
  if p_status in ('ai_done', 'pregnant') and p_service_date is null then
    raise exception 'BREEDING_EXISTING_SERVICE_DATE_REQUIRED';
  end if;
  if p_status = 'fresh' and p_last_calving_date is null then
    raise exception 'BREEDING_EXISTING_CALVING_DATE_REQUIRED';
  end if;
  if (p_service_date is not null and (p_service_date > public.farm_today()
      or (v_animal.birth_date is not null and p_service_date < v_animal.birth_date)
      or (v_animal.arrival_date is not null and p_service_date < v_animal.arrival_date)))
     or (p_last_calving_date is not null and (p_last_calving_date > public.farm_today()
      or (v_animal.birth_date is not null and p_last_calving_date < v_animal.birth_date)
      or (v_animal.arrival_date is not null and p_last_calving_date < v_animal.arrival_date))) then
    raise exception 'BREEDING_EXISTING_DATE_INVALID';
  end if;
  select max(calving_date) into v_latest_calving from public.calvings where animal_id = p_animal_id;
  if (p_service_date is not null and v_latest_calving > p_service_date)
     or (p_last_calving_date is not null and v_latest_calving > p_last_calving_date)
     or (p_service_date is not null and p_last_calving_date is not null and p_service_date < p_last_calving_date) then
    raise exception 'BREEDING_EXISTING_DATE_INVALID';
  end if;
  select * into v_rules from public.breeding_species_settings where species = v_animal.species;
  if not found then raise exception 'BREEDING_SPECIES_SETTINGS_MISSING'; end if;
  if p_status in ('open', 'fresh') then
    if p_last_calving_date is null then
      select max(calving_date) into p_last_calving_date from public.calvings where animal_id = p_animal_id;
    end if;
    if p_status = 'fresh' and p_last_calving_date < public.farm_today() - v_rules.fresh_days then
      raise exception 'BREEDING_EXISTING_FRESH_PERIOD_COMPLETE';
    end if;
    if p_status = 'open' and p_last_calving_date is not null
       and p_last_calving_date + v_rules.fresh_days >= public.farm_today() then
      raise exception 'BREEDING_EXISTING_FRESH_PERIOD_ACTIVE';
    end if;
  end if;
  if p_service_date is not null then
    v_dates := array[
      coalesce(p_ultrasound_override, p_service_date + v_rules.ultrasound_days),
      coalesce(p_checkup_override, p_service_date + v_rules.checkup_days),
      coalesce(p_dry_off_override, p_service_date + v_rules.dry_off_days),
      coalesce(p_calving_override, p_service_date + v_rules.calving_days)
    ];
    if v_dates[1] < p_service_date or v_dates[2] < p_service_date or v_dates[3] < p_service_date or v_dates[4] < p_service_date
       or v_dates[1] >= v_dates[2] or v_dates[2] >= v_dates[3] or v_dates[3] >= v_dates[4] then
      raise exception 'BREEDING_DUE_DATE_ORDER_INVALID';
    end if;
  elsif p_ultrasound_override is not null or p_checkup_override is not null or p_dry_off_override is not null or p_calving_override is not null then
    raise exception 'BREEDING_EXISTING_DATE_INVALID';
  end if;
  insert into public.breeding_existing_status(animal_id, status, service_date, last_calving_date,
    semen_detail, ultrasound_due_override, checkup_due_override, dry_off_due_override, calving_due_override, is_current)
  values (p_animal_id, p_status, p_service_date, p_last_calving_date, nullif(trim(p_semen_detail), ''),
    p_ultrasound_override, p_checkup_override, p_dry_off_override, p_calving_override, true)
  on conflict (animal_id) where is_current do update set status = excluded.status,
    service_date = excluded.service_date, last_calving_date = excluded.last_calving_date,
    semen_detail = excluded.semen_detail, ultrasound_due_override = excluded.ultrasound_due_override,
    checkup_due_override = excluded.checkup_due_override, dry_off_due_override = excluded.dry_off_due_override,
    calving_due_override = excluded.calving_due_override
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.set_breeding_existing_status(uuid,text,date,date,text,date,date,date,date) from public, anon, authenticated;
grant execute on function public.set_breeding_existing_status(uuid,text,date,date,text,date,date,date,date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.set_breeding_existing_status(uuid,text,date,date,text,date,date,date,date) to anon;
  end if;
end $$;

create function public.supersede_breeding_existing_status() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  update public.breeding_existing_status set is_current = false
  where animal_id = new.animal_id and is_current;
  return new;
end $$;
create trigger supersede_breeding_existing_status before insert on public.inseminations
  for each row execute function public.supersede_breeding_existing_status();
revoke all on function public.supersede_breeding_existing_status() from public, anon, authenticated;

-- Use per-species reminder windows, and include only future onboarding events.
create or replace function public.animal_breeding_alerts(p_today date)
returns table(alert_kind text, severity text, due_date date, animal_id uuid,
  tag text, message text, days_left integer)
language sql stable security invoker set search_path = public, pg_temp as $$
  with due as (
    select 'ultrasound'::text kind, coalesce(i.ultrasound_due_override, i.ultrasound_due) due,
      a.id animal, a.tag, 'ultrasound'::text action, s.reminder_days window_days, false as existing_setup
    from public.inseminations i join public.animals a on a.id=i.animal_id join public.breeding_species_settings s on s.species=a.species
    where a.life_status='active' and i.status='pending' and i.ultrasound_date is null
    union all
    select 'checkup', coalesce(i.checkup_due_override, i.checkup_due), a.id, a.tag, 'checkup', s.reminder_days, false
    from public.inseminations i join public.animals a on a.id=i.animal_id join public.breeding_species_settings s on s.species=a.species
    where a.life_status='active' and i.status='pregnant' and i.checkup_date is null
    union all
    select 'dry_off', coalesce(i.dry_off_due_override, i.dry_off_due), a.id, a.tag, 'khushk karna', s.reminder_days, false
    from public.inseminations i join public.animals a on a.id=i.animal_id join public.breeding_species_settings s on s.species=a.species
    where a.life_status='active' and i.status='pregnant' and a.milking_status='milking' and i.dry_off_date is null
    union all
    select 'calving', coalesce(i.calving_due_override, i.calving_due), a.id, a.tag, 'bachay ki paidaish', s.calving_reminder_days, false
    from public.inseminations i join public.animals a on a.id=i.animal_id join public.breeding_species_settings s on s.species=a.species
    where a.life_status='active' and i.status='pregnant'
    union all
    select 'ultrasound', coalesce(e.ultrasound_due_override,e.ultrasound_due), a.id, a.tag, 'ultrasound', s.reminder_days, true
    from public.breeding_existing_status e join public.animals a on a.id=e.animal_id join public.breeding_species_settings s on s.species=a.species
    where e.is_current and e.status='ai_done' and a.life_status='active'
    union all
    select 'checkup', coalesce(e.checkup_due_override,e.checkup_due), a.id, a.tag, 'checkup', s.reminder_days, true
    from public.breeding_existing_status e join public.animals a on a.id=e.animal_id join public.breeding_species_settings s on s.species=a.species
    where e.is_current and e.status='pregnant' and a.life_status='active'
  ), visible as (
    select *, due - p_today left_days from due
    where due <= p_today + window_days and (not existing_setup or due >= p_today)
  )
  select kind, case when left_days < 0 then 'overdue' when left_days = 0 then 'today' when left_days <= 3 then 'soon' else 'upcoming' end,
    due, animal, tag,
    tag || ': ' || action || ' — ' || case when left_days < 0 then (-left_days)::text || ' din late'
      when left_days = 0 then 'Aaj' when left_days = 1 then 'Kal' else left_days::text || ' din baad' end || ' (' || to_char(due, 'FMDD Mon') || ')', left_days
  from visible order by left_days, due, tag, kind
$$;
revoke all on function public.animal_breeding_alerts(date) from public, anon, authenticated;
grant execute on function public.animal_breeding_alerts(date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.animal_breeding_alerts(date) to anon;
  end if;
end $$;

-- Use the repository-wide guard trigger name on every breeding write table.
drop trigger if exists breeding_species_settings_subscription_guard on public.breeding_species_settings;
drop trigger if exists breeding_materials_subscription_guard on public.breeding_materials;
create trigger subscription_write_guard before insert or update or delete on public.breeding_species_settings
  for each row execute function private.guard_subscription_write();
create trigger subscription_write_guard before insert or update or delete on public.breeding_materials
  for each row execute function private.guard_subscription_write();

-- Dashboard statuses from onboarding are read-only snapshots until a real
-- insemination is recorded. They are not written into the historical records.
drop function public.breeding_dashboard(text, text, text, text, integer, integer, text);
create function public.breeding_dashboard(
  p_search text default '', p_species text default '', p_method text default '', p_phase text default '',
  p_page integer default 1, p_page_size integer default 8, p_sort text default 'urgent'
) returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with herd as materialized (
    select a.id, a.tag, a.name, a.species, a.breed, a.photo_path, a.milking_status, a.created_at,
      c.id cycle_id, c.service_date, c.semen_type, c.semen_name, c.status cycle_status,
      c.ultrasound_date, coalesce(c.ultrasound_due_override,c.ultrasound_due) ultrasound_due,
      c.checkup_date, coalesce(c.checkup_due_override,c.checkup_due) checkup_due,
      c.dry_off_date, coalesce(c.dry_off_due_override,c.dry_off_due) dry_off_due,
      coalesce(c.calving_due_override,c.calving_due) calving_due,
      r.service_date recent_service_date, r.semen_name recent_semen_name,
      cal.calving_date, s.fresh_days, s.calving_days,
      e.id existing_id, e.status existing_phase, e.service_date existing_service_date,
      e.last_calving_date existing_calving_date, e.semen_detail existing_semen_detail,
      coalesce(e.ultrasound_due_override,e.ultrasound_due) existing_ultrasound_due,
      coalesce(e.checkup_due_override,e.checkup_due) existing_checkup_due,
      coalesce(e.dry_off_due_override,e.dry_off_due) existing_dry_off_due,
      coalesce(e.calving_due_override,e.calving_due) existing_calving_due
    from public.animals a
    join public.breeding_species_settings s on s.species=a.species
    left join lateral (select i.* from public.inseminations i where i.animal_id=a.id and i.status in ('pending','pregnant') order by i.service_date desc,i.id desc limit 1) c on true
    left join lateral (select i.service_date,i.semen_name from public.inseminations i where i.animal_id=a.id order by i.service_date desc,i.id desc limit 1) r on true
    left join lateral (select c2.calving_date from public.calvings c2 where c2.animal_id=a.id order by c2.calving_date desc,c2.id desc limit 1) cal on true
    left join lateral (select es.* from public.breeding_existing_status es where es.animal_id=a.id and es.is_current order by es.updated_at desc limit 1) e on true
    where a.life_status='active' and a.sex='female' and a.category<>'calf'
  ), phased as materialized (
    select h.*,
      case when h.existing_id is not null then h.existing_phase
        when h.cycle_status='pending' then 'ai_done'
        when h.cycle_status='pregnant' and h.dry_off_date is not null then 'dry'
        when h.cycle_status='pregnant' then 'pregnant'
        when h.milking_status='dry' then 'dry'
        when h.calving_date is not null and h.calving_date >= public.farm_today()-h.fresh_days then 'fresh' else 'open' end phase,
      coalesce(h.cycle_status='pregnant' and h.calving_due < public.farm_today()-15, false) calving_overdue,
      case when h.existing_id is not null and h.existing_phase='ai_done' then 'Ultrasound / PD check'
        when h.existing_id is not null and h.existing_phase='pregnant' then 'Checkup'
        when h.existing_id is not null and h.existing_phase in ('fresh','open') then 'AI ready'
        when h.existing_id is not null and h.existing_phase='dry' then 'Expected calving'
        when h.cycle_status='pending' and h.ultrasound_date is null then 'Ultrasound / PD check'
        when h.cycle_status='pending' and h.checkup_date is null then 'Checkup'
        when h.cycle_status='pregnant' and h.dry_off_date is null then 'Dry-off check'
        when h.cycle_status='pregnant' then 'Expected calving' else 'AI ready' end next_event,
      case when h.existing_id is not null and h.existing_phase='ai_done' then h.existing_ultrasound_due
        when h.existing_id is not null and h.existing_phase='pregnant' then h.existing_checkup_due
        when h.existing_id is not null and h.existing_phase='fresh' then h.existing_calving_date+h.fresh_days
        when h.existing_id is not null and h.existing_phase='open' then public.farm_today()
        when h.existing_id is not null and h.existing_phase='dry' then coalesce(h.existing_calving_due,public.farm_today())
        when h.cycle_status='pending' and h.ultrasound_date is null then h.ultrasound_due
        when h.cycle_status='pending' and h.checkup_date is null then h.checkup_due
        when h.cycle_status='pregnant' and h.dry_off_date is null then h.dry_off_due
        when h.cycle_status='pregnant' then h.calving_due
        when h.calving_date is not null then h.calving_date+h.fresh_days else public.farm_today() end next_date,
      case when h.existing_id is not null then coalesce(h.existing_service_date,h.existing_calving_date,h.created_at::date)
        when h.cycle_status in ('pending','pregnant') then h.service_date else coalesce(h.calving_date,h.recent_service_date,h.created_at::date) end phase_started_on,
      case when h.existing_id is not null and h.existing_phase='dry' then 'Dry-off done'
        when h.existing_id is not null and h.existing_phase in ('ai_done','pregnant') then 'AI' || case when coalesce(h.existing_semen_detail,'')<>'' then ' · '||h.existing_semen_detail else '' end
        when h.existing_id is not null and h.existing_calving_date is not null then 'Calved'
        when h.cycle_status in ('pending','pregnant') then 'AI'||case when coalesce(h.semen_name,'')<>'' then ' · '||h.semen_name else '' end
        when h.calving_date is not null then 'Calved'
        when h.recent_service_date is not null then 'Previous AI'||case when coalesce(h.recent_semen_name,'')<>'' then ' · '||h.recent_semen_name else '' end
        else 'No breeding record' end last_detail
    from herd h
  ), filtered as materialized (
    select p.*, greatest(0,public.farm_today()-p.phase_started_on)::integer days_in_phase,
      (p.next_date-public.farm_today())::integer days_left
    from phased p where (coalesce(p_species,'')='' or p.species=p_species)
      and (coalesce(p_method,'')='' or (p.existing_id is null and ((p_method='ai' and p.semen_type in ('normal','sexed')) or (p_method='natural' and p.semen_type='bull'))))
      and (coalesce(p_phase,'')='' or p.phase=p_phase)
      and (coalesce(trim(p_search),'')='' or lower(concat_ws(' ',p.tag,p.name,p.breed,p.phase,p.semen_name,p.recent_semen_name,p.existing_semen_detail)) like '%'||lower(trim(p_search))||'%')
  ), numbered as materialized (
    select f.*,row_number() over(order by case when coalesce(p_sort,'urgent')='tag' then 0 else case when f.calving_overdue then 0 when f.next_date<public.farm_today() and f.existing_id is null then 1 when f.next_date<=public.farm_today()+7 then 2 else 3 end end,
      case when coalesce(p_sort,'urgent')='next' then f.next_date end asc nulls last,lower(f.tag),f.id) position from filtered f
  ), counts as (
    select jsonb_object_agg(phase,count) value from (select phase,count(*)::integer count from phased group by phase union all select 'all',count(*)::integer from phased) c
  )
  select jsonb_build_object('counts',coalesce((select value from counts),'{}'::jsonb),'total_herd',(select count(*)::integer from phased),
    'breeding_active',(select count(*)::integer from phased where phase in ('ai_done','pregnant')),
    'late_count',(select count(*)::integer from phased where existing_id is null and (case when calving_overdue then calving_due else next_date end)<public.farm_today()),
    'due_this_week',(select count(*)::integer from phased where (case when calving_overdue then calving_due else next_date end) between public.farm_today() and public.farm_today()+7),
    'total',(select count(*)::integer from filtered),'page',greatest(coalesce(p_page,1),1),'page_size',least(greatest(coalesce(p_page_size,8),1),100),
    'rows',coalesce((select jsonb_agg(jsonb_build_object('animal_id',n.id,'tag',n.tag,'name',n.name,'species',n.species,'breed',n.breed,'photo_path',n.photo_path,
      'phase',n.phase,'breeding_id',coalesce(n.cycle_id,n.existing_id),'existing_status',n.existing_id is not null,'calving_overdue',n.calving_overdue,
      'last_event_date',case when n.existing_id is not null then coalesce(n.existing_service_date,n.existing_calving_date) when n.cycle_status in ('pending','pregnant') then n.service_date else coalesce(n.calving_date,n.recent_service_date) end,
      'last_detail',n.last_detail,'next_event',n.next_event,'next_date',n.next_date,'days_in_phase',n.days_in_phase,'days_left',n.days_left) order by n.position)
      from numbered n where n.position between (greatest(coalesce(p_page,1),1)-1)*least(greatest(coalesce(p_page_size,8),1),100)+1 and greatest(coalesce(p_page,1),1)*least(greatest(coalesce(p_page_size,8),1),100)),'[]'::jsonb))
$$;
revoke all on function public.breeding_dashboard(text,text,text,text,integer,integer,text) from public, anon;
grant execute on function public.breeding_dashboard(text,text,text,text,integer,integer,text) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id=1) then grant execute on function public.breeding_dashboard(text,text,text,text,integer,integer,text) to anon; end if;
end $$;
