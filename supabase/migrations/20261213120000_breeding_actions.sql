-- Record breeding checks, dry-off and calving as transactional farm events.
-- Onboarding snapshots remain separate from real inseminations.

alter table public.animals add column lactation_no integer not null default 0
  check (lactation_no >= 0);
update public.animals a set lactation_no = c.total
from (select animal_id, count(*)::integer total from public.calvings group by animal_id) c
where c.animal_id = a.id and a.lactation_no = 0;

alter table public.breeding_existing_status
  drop constraint breeding_existing_service_date_required,
  add constraint breeding_existing_service_date_required
    check (status not in ('ai_done', 'pregnant') or service_date is not null),
  add column ultrasound_date date,
  add column ultrasound_result text check (ultrasound_result is null or ultrasound_result in ('pregnant', 'empty')),
  add column checkup_date date,
  add column checkup_result text check (checkup_result is null or checkup_result in ('pregnant', 'empty')),
  add column dry_off_date date;

alter table public.calving_offspring
  add column farm_status text not null default 'on_farm'
    check (farm_status in ('on_farm', 'sold', 'dead'));
-- This schema backfill initializes metadata on old rows. Keep the application
-- immutability guard enabled for normal writes, but bypass it for this migration.
alter table public.calving_offspring disable trigger guard_calving_offspring_write;
update public.calving_offspring set farm_status = case when outcome = 'alive' then 'on_farm' else 'dead' end;
alter table public.calving_offspring enable trigger guard_calving_offspring_write;
alter table public.calving_offspring
  drop constraint calving_offspring_outcome_check,
  add constraint calving_offspring_outcome_check check (outcome in ('alive', 'stillborn', 'died')),
  drop constraint calving_alive_has_animal,
  add constraint calving_offspring_farm_animal_check check ((farm_status = 'on_farm') = (animal_id is not null)),
  add constraint calving_offspring_farm_status_outcome_check check (
    (farm_status = 'on_farm' and outcome = 'alive') or
    (farm_status = 'sold' and outcome = 'alive') or
    (farm_status = 'dead' and outcome in ('stillborn', 'died'))
  );
alter table public.calvings add column recorded_by uuid references auth.users(id) on delete set null;

create table public.breeding_pregnancy_checks (
  id uuid primary key default gen_random_uuid(),
  animal_id uuid not null references public.animals(id) on delete restrict,
  insemination_id uuid references public.inseminations(id) on delete restrict,
  existing_status_id uuid references public.breeding_existing_status(id) on delete restrict,
  kind text not null check (kind in ('ultrasound', 'checkup')),
  check_date date not null,
  result text not null check (result in ('pregnant', 'not_pregnant', 'doubtful')),
  next_check_date date,
  checked_by text check (checked_by is null or length(checked_by) <= 100),
  remarks text check (remarks is null or length(remarks) <= 500),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint breeding_check_one_source check ((insemination_id is null) <> (existing_status_id is null)),
  constraint breeding_check_doubtful_followup check (
    (result = 'doubtful' and next_check_date is not null and next_check_date > check_date) or
    (result <> 'doubtful' and next_check_date is null)
  ),
  constraint breeding_check_source_animal_uq unique (id, animal_id)
);
create index breeding_pregnancy_checks_animal_idx on public.breeding_pregnancy_checks(animal_id, check_date desc);
create index breeding_pregnancy_checks_cycle_idx on public.breeding_pregnancy_checks(insemination_id, kind, check_date desc)
  where insemination_id is not null;
create index breeding_pregnancy_checks_existing_idx on public.breeding_pregnancy_checks(existing_status_id, kind, check_date desc)
  where existing_status_id is not null;
alter table public.breeding_pregnancy_checks enable row level security;
create policy owner_all on public.breeding_pregnancy_checks for all to authenticated
  using ((select private.is_app_owner())) with check ((select private.is_app_owner()));
revoke all on public.breeding_pregnancy_checks from public, anon;
grant select, insert on public.breeding_pregnancy_checks to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select, insert on public.breeding_pregnancy_checks to anon;
    create policy demo_all on public.breeding_pregnancy_checks for all to anon
      using ((select private.demo_access_enabled())) with check ((select private.demo_access_enabled()));
  end if;
end $$;
create function public.guard_breeding_check_write() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if tg_op <> 'INSERT' or current_setting('app.record_breeding_action', true) is distinct from 'on' then
    raise exception 'BREEDING_ACTION_USE_RPC';
  end if;
  return new;
end $$;
create trigger guard_breeding_check_write before insert or update or delete on public.breeding_pregnancy_checks
  for each row execute function public.guard_breeding_check_write();
create trigger subscription_write_guard before insert or update or delete on public.breeding_pregnancy_checks
  for each row execute function private.guard_subscription_write();
revoke all on function public.guard_breeding_check_write() from public, anon, authenticated;

create function public.record_breeding_check(
  p_animal_id uuid, p_kind text, p_result text, p_check_date date,
  p_checked_by text default null, p_remarks text default null, p_next_check_date date default null
) returns uuid
language plpgsql security invoker set search_path = public, private, pg_temp as $$
declare
  v_animal public.animals%rowtype;
  v_cycle public.inseminations%rowtype;
  v_existing public.breeding_existing_status%rowtype;
  v_previous public.breeding_pregnancy_checks%rowtype;
  v_id uuid;
begin
  if p_animal_id is null or p_kind is null or p_kind not in ('ultrasound', 'checkup') or
     p_result is null or p_result not in ('pregnant', 'not_pregnant', 'doubtful') or
     p_check_date is null or p_check_date > public.farm_today() or
     length(coalesce(p_checked_by, '')) > 100 or length(coalesce(p_remarks, '')) > 500 then
    raise exception 'BREEDING_CHECK_INVALID';
  end if;
  if p_result = 'doubtful' then
    if p_next_check_date is null or p_next_check_date <= p_check_date then
      raise exception 'BREEDING_DOUBTFUL_FOLLOWUP_REQUIRED';
    end if;
  elsif p_next_check_date is not null then
    raise exception 'BREEDING_CHECK_INVALID';
  end if;

  select * into v_animal from public.animals where id = p_animal_id for update;
  if not found or v_animal.life_status <> 'active' or v_animal.sex <> 'female' or v_animal.category = 'calf' then
    raise exception 'BREEDING_ANIMAL_NOT_ELIGIBLE';
  end if;
  select * into v_cycle from public.inseminations
    where animal_id = p_animal_id and status in ('pending', 'pregnant')
    order by service_date desc, id desc limit 1 for update;

  if found then
    if p_check_date < v_cycle.service_date then raise exception 'BREEDING_CHECK_BEFORE_SERVICE'; end if;
    select * into v_previous from public.breeding_pregnancy_checks
      where insemination_id = v_cycle.id and kind = p_kind order by check_date desc, created_at desc limit 1;
    if found and p_check_date <= v_previous.check_date then raise exception 'BREEDING_CHECK_DATE_ORDER_INVALID'; end if;
    if p_kind = 'ultrasound' then
      if v_cycle.status <> 'pending' or (found and v_previous.result <> 'doubtful') then
        raise exception 'BREEDING_CHECK_NOT_AVAILABLE';
      end if;
    elsif v_cycle.status <> 'pregnant' or v_cycle.checkup_date is not null or (found and v_previous.result <> 'doubtful') then
      raise exception 'BREEDING_CHECK_NOT_AVAILABLE';
    end if;
    if p_kind = 'checkup' and v_cycle.ultrasound_date is not null and p_check_date < v_cycle.ultrasound_date then
      raise exception 'BREEDING_CHECK_DATE_ORDER_INVALID';
    end if;
    perform set_config('app.record_breeding_action', 'on', true);
    insert into public.breeding_pregnancy_checks(animal_id, insemination_id, kind, check_date, result,
      next_check_date, checked_by, remarks, actor_id)
    values (p_animal_id, v_cycle.id, p_kind, p_check_date, p_result, p_next_check_date,
      nullif(trim(p_checked_by), ''), nullif(trim(p_remarks), ''), auth.uid()) returning id into v_id;

    if p_kind = 'ultrasound' then
      update public.inseminations set ultrasound_date = p_check_date,
        ultrasound_result = case when p_result = 'pregnant' then 'pregnant' when p_result = 'not_pregnant' then 'empty' else null end,
        ultrasound_due_override = case when p_result = 'doubtful' then p_next_check_date else ultrasound_due_override end,
        status = case when p_result = 'pregnant' then 'pregnant' when p_result = 'not_pregnant' then 'empty' else status end
      where id = v_cycle.id;
    else
      update public.inseminations set checkup_date = case when p_result='doubtful' then null else p_check_date end,
        checkup_result = case when p_result='doubtful' then null when p_result='not_pregnant' then 'empty' else 'pregnant' end,
        checkup_due_override = case when p_result='doubtful' then p_next_check_date else checkup_due_override end,
        status = case when p_result='not_pregnant' then 'empty' else status end
      where id = v_cycle.id;
    end if;
    return v_id;
  end if;

  select * into v_existing from public.breeding_existing_status
    where animal_id = p_animal_id and is_current for update;
  if not found then raise exception 'BREEDING_CHECK_NOT_AVAILABLE'; end if;
  if v_existing.service_date is null or p_check_date < v_existing.service_date then
    raise exception 'BREEDING_CHECK_BEFORE_SERVICE';
  end if;
  select * into v_previous from public.breeding_pregnancy_checks
    where existing_status_id = v_existing.id and kind = p_kind order by check_date desc, created_at desc limit 1;
  if found and p_check_date <= v_previous.check_date then raise exception 'BREEDING_CHECK_DATE_ORDER_INVALID'; end if;
  if p_kind = 'ultrasound' then
    if v_existing.status <> 'ai_done' or (found and v_previous.result <> 'doubtful') then
      raise exception 'BREEDING_CHECK_NOT_AVAILABLE';
    end if;
  elsif v_existing.status <> 'pregnant' or v_existing.checkup_date is not null or (found and v_previous.result <> 'doubtful') then
    raise exception 'BREEDING_CHECK_NOT_AVAILABLE';
  end if;
  if p_kind = 'checkup' and v_existing.ultrasound_date is not null and p_check_date < v_existing.ultrasound_date then
    raise exception 'BREEDING_CHECK_DATE_ORDER_INVALID';
  end if;
  perform set_config('app.record_breeding_action', 'on', true);
  insert into public.breeding_pregnancy_checks(animal_id, existing_status_id, kind, check_date, result,
    next_check_date, checked_by, remarks, actor_id)
  values (p_animal_id, v_existing.id, p_kind, p_check_date, p_result, p_next_check_date,
    nullif(trim(p_checked_by), ''), nullif(trim(p_remarks), ''), auth.uid()) returning id into v_id;
  if p_kind = 'ultrasound' then
    update public.breeding_existing_status set ultrasound_date = p_check_date,
      ultrasound_result = case when p_result = 'pregnant' then 'pregnant' when p_result = 'not_pregnant' then 'empty' else null end,
      ultrasound_due_override = case when p_result = 'doubtful' then p_next_check_date else ultrasound_due_override end,
      status = case when p_result = 'pregnant' then 'pregnant' when p_result = 'not_pregnant' then 'open' else status end,
      service_date = case when p_result = 'not_pregnant' then null else service_date end
    where id = v_existing.id;
  else
    update public.breeding_existing_status set checkup_date = case when p_result='doubtful' then null else p_check_date end,
      checkup_result = case when p_result='doubtful' then null when p_result='not_pregnant' then 'empty' else 'pregnant' end,
      checkup_due_override = case when p_result='doubtful' then p_next_check_date else checkup_due_override end,
      status = case when p_result='not_pregnant' then 'open' else status end,
      service_date = case when p_result='not_pregnant' then null else service_date end
    where id = v_existing.id;
  end if;
  return v_id;
end $$;
revoke all on function public.record_breeding_check(uuid,text,text,date,text,text,date) from public, anon, authenticated;
grant execute on function public.record_breeding_check(uuid,text,text,date,text,text,date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.record_breeding_check(uuid,text,text,date,text,text,date) to anon;
  end if;
end $$;

create function public.record_breeding_dry_off(p_animal_id uuid, p_dry_off_date date, p_notes text default null)
returns void language plpgsql security invoker set search_path = public, private, pg_temp as $$
declare
  v_cycle public.inseminations%rowtype;
  v_existing public.breeding_existing_status%rowtype;
  v_animal public.animals%rowtype;
begin
  if p_animal_id is null or p_dry_off_date is null or p_dry_off_date > public.farm_today() or
     length(coalesce(p_notes, '')) > 500 then raise exception 'BREEDING_DRY_OFF_INVALID'; end if;
  select * into v_animal from public.animals where id = p_animal_id for update;
  if not found or v_animal.life_status <> 'active' or v_animal.sex <> 'female' or v_animal.category = 'calf' then
    raise exception 'BREEDING_ANIMAL_NOT_ELIGIBLE';
  end if;
  select * into v_cycle from public.inseminations where animal_id=p_animal_id and status='pregnant'
    order by service_date desc,id desc limit 1 for update;
  if found then
    if p_dry_off_date < v_cycle.service_date or (v_cycle.checkup_date is null) or p_dry_off_date < v_cycle.checkup_date or v_cycle.dry_off_date is not null then raise exception 'BREEDING_DRY_OFF_NOT_AVAILABLE'; end if;
    update public.inseminations set dry_off_date=p_dry_off_date,
      notes=concat_ws(E'\n', nullif(notes,''), nullif(trim(p_notes),'')) where id=v_cycle.id;
  else
    select * into v_existing from public.breeding_existing_status where animal_id=p_animal_id and is_current for update;
    if not found or v_existing.status <> 'pregnant' or v_existing.service_date is null or v_existing.checkup_date is null or
       p_dry_off_date < v_existing.service_date or p_dry_off_date < v_existing.checkup_date or v_existing.dry_off_date is not null then
      raise exception 'BREEDING_DRY_OFF_NOT_AVAILABLE';
    end if;
    update public.breeding_existing_status set status='dry',dry_off_date=p_dry_off_date where id=v_existing.id;
  end if;
  update public.animals set milking_status='dry' where id=p_animal_id;
end $$;
revoke all on function public.record_breeding_dry_off(uuid,date,text) from public, anon, authenticated;
grant execute on function public.record_breeding_dry_off(uuid,date,text) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.record_breeding_dry_off(uuid,date,text) to anon;
  end if;
end $$;

create function public.record_breeding_calving(
  p_request_id uuid, p_animal_id uuid, p_insemination_id uuid, p_calving_date date,
  p_offspring jsonb, p_notes text default null
) returns uuid language plpgsql security invoker set search_path = public, private, pg_temp as $$
declare
  v_animal public.animals%rowtype;
  v_cycle public.inseminations%rowtype;
  v_existing_status public.breeding_existing_status%rowtype;
  v_existing_calving public.calvings%rowtype;
  v_id uuid;
  v_hash text;
  v_child jsonb;
  v_order integer := 0;
  v_count integer;
  v_child_tag text;
  v_child_sex text;
  v_farm_status text;
  v_outcome text;
  v_calf_id uuid;
  v_first_calf_id uuid;
begin
  if p_request_id is null or p_animal_id is null or p_calving_date is null or
     p_calving_date > public.farm_today() or jsonb_typeof(p_offspring) is distinct from 'array' or
     length(coalesce(p_notes,'')) > 500 then raise exception 'CALVING_INVALID'; end if;
  v_count := jsonb_array_length(p_offspring);
  if v_count not between 1 and 2 then raise exception 'CALVING_INVALID'; end if;
  v_hash := md5(jsonb_build_object('animal',p_animal_id,'insemination',p_insemination_id,
    'date',p_calving_date,'offspring',p_offspring,'notes',nullif(trim(p_notes),''))::text);
  select * into v_existing_calving from public.calvings where request_id=p_request_id;
  if found then
    if v_existing_calving.request_hash is distinct from v_hash then raise exception 'CALVING_REQUEST_CHANGED'; end if;
    return v_existing_calving.id;
  end if;
  select * into v_animal from public.animals where id=p_animal_id for update;
  if not found or v_animal.life_status <> 'active' or v_animal.sex <> 'female' or v_animal.category='calf' or
     (v_animal.birth_date is not null and p_calving_date < v_animal.birth_date) or
     (v_animal.arrival_date is not null and p_calving_date < v_animal.arrival_date) then
    raise exception 'CALVING_OUTSIDE_FARM_DATES';
  end if;
  if p_insemination_id is not null then
    select * into v_cycle from public.inseminations where id=p_insemination_id and animal_id=p_animal_id for update;
    if not found or v_cycle.status not in ('pending','pregnant') or p_calving_date < v_cycle.service_date then
      raise exception 'BREEDING_NOT_OPEN';
    end if;
    if exists(select 1 from public.calvings where insemination_id=p_insemination_id) then raise exception 'CALVING_ALREADY_RECORDED'; end if;
  else
    select * into v_existing_status from public.breeding_existing_status where animal_id=p_animal_id and is_current for update;
    if not found or v_existing_status.status not in ('pregnant','dry') or
       (v_existing_status.service_date is not null and p_calving_date < v_existing_status.service_date) or
       (v_existing_status.last_calving_date is not null and p_calving_date < v_existing_status.last_calving_date) then
      raise exception 'BREEDING_NOT_OPEN';
    end if;
  end if;
  if exists(select 1 from public.calvings where animal_id=p_animal_id and calving_date > p_calving_date) then
    raise exception 'CALVING_BEFORE_LAST_CALVING';
  end if;

  perform set_config('app.record_calving','on',true);
  insert into public.calvings(animal_id,insemination_id,calving_date,outcome,notes,request_id,request_hash,recorded_by)
  values(p_animal_id,p_insemination_id,p_calving_date,
    case when v_count=2 then 'twins' else case when p_offspring->0->>'farm_status'='dead' then 'dead' else 'alive' end end,
    nullif(trim(p_notes),''),p_request_id,v_hash,auth.uid()) returning id into v_id;

  for v_child in select value from jsonb_array_elements(p_offspring) loop
    v_order := v_order + 1;
    if jsonb_typeof(v_child) is distinct from 'object' then raise exception 'CALVING_INVALID_CHILD'; end if;
    v_child_sex := v_child->>'sex';
    v_child_tag := nullif(trim(v_child->>'tag'), '');
    v_farm_status := v_child->>'farm_status';
    if v_child_sex not in ('female','male') or v_farm_status not in ('on_farm','sold','dead') or
       (v_child_tag is not null and length(v_child_tag)>60) then raise exception 'CALVING_INVALID_CHILD'; end if;
    v_outcome := case when v_farm_status='dead' then 'died' else 'alive' end;
    v_calf_id := null;
    if v_farm_status='on_farm' then
      v_calf_id := gen_random_uuid();
      v_child_tag := coalesce(v_child_tag,'TEMP-'||substring(replace(v_calf_id::text,'-',''),1,12));
      insert into public.animals(id,tag,species,sex,category,birth_date,arrival_date,mother_id,sire,source,milking_status,lactation_no)
      values(v_calf_id,v_child_tag,v_animal.species,v_child_sex,'calf',p_calving_date,p_calving_date,p_animal_id,
        coalesce(nullif(trim(v_cycle.semen_name),''),nullif(trim(v_existing_status.semen_detail),'')),'born','none',0);
      v_first_calf_id := coalesce(v_first_calf_id,v_calf_id);
    end if;
    insert into public.calving_offspring(calving_id,birth_order,outcome,animal_id,sex,tag_at_birth,farm_status)
    values(v_id,v_order,v_outcome,v_calf_id,v_child_sex,v_child_tag,v_farm_status);
  end loop;
  update public.calvings set calf_id=v_first_calf_id where id=v_id;
  if p_insemination_id is not null then
    update public.inseminations set status='calved' where id=p_insemination_id;
  else
    update public.breeding_existing_status set status='fresh',service_date=null,last_calving_date=p_calving_date,
      ultrasound_due_override=null,checkup_due_override=null,dry_off_due_override=null,calving_due_override=null,
      ultrasound_date=null,ultrasound_result=null,checkup_date=null,checkup_result=null,dry_off_date=null
    where id=v_existing_status.id;
  end if;
  update public.animals set milking_status='milking',lactation_no=lactation_no+1 where id=p_animal_id;
  return v_id;
end $$;
revoke all on function public.record_breeding_calving(uuid,uuid,uuid,date,jsonb,text) from public, anon, authenticated;
grant execute on function public.record_breeding_calving(uuid,uuid,uuid,date,jsonb,text) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.record_breeding_calving(uuid,uuid,uuid,date,jsonb,text) to anon;
  end if;
end $$;

-- A positive ultrasound needs a checkup before dry-off becomes the next event.
drop function public.breeding_dashboard(text, text, text, text, integer, integer, text);
create function public.breeding_dashboard(
  p_search text default '', p_species text default '', p_method text default '', p_phase text default '',
  p_page integer default 1, p_page_size integer default 8, p_sort text default 'urgent'
) returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with herd as materialized (
    select a.id,a.tag,a.name,a.species,a.breed,a.photo_path,a.milking_status,a.created_at,
      c.id cycle_id,c.service_date,c.semen_type,c.semen_name,c.status cycle_status,c.ultrasound_date,
      coalesce(c.ultrasound_due_override,c.ultrasound_due) ultrasound_due,c.checkup_date,
      coalesce(c.checkup_due_override,c.checkup_due) checkup_due,c.dry_off_date,
      coalesce(c.dry_off_due_override,c.dry_off_due) dry_off_due,coalesce(c.calving_due_override,c.calving_due) calving_due,
      r.service_date recent_service_date,r.semen_name recent_semen_name,cal.calving_date,s.fresh_days,s.calving_days,
      e.id existing_id,e.status existing_phase,e.service_date existing_service_date,e.last_calving_date existing_calving_date,
      e.semen_detail existing_semen_detail,coalesce(e.ultrasound_due_override,e.ultrasound_due) existing_ultrasound_due,
      coalesce(e.checkup_due_override,e.checkup_due) existing_checkup_due,
      coalesce(e.dry_off_due_override,e.dry_off_due) existing_dry_off_due,
      coalesce(e.calving_due_override,e.calving_due) existing_calving_due,e.ultrasound_date existing_ultrasound_date,
      e.checkup_date existing_checkup_date,e.dry_off_date existing_dry_off_date
    from public.animals a join public.breeding_species_settings s on s.species=a.species
    left join lateral (select i.* from public.inseminations i where i.animal_id=a.id and i.status in ('pending','pregnant') order by i.service_date desc,i.id desc limit 1) c on true
    left join lateral (select i.service_date,i.semen_name from public.inseminations i where i.animal_id=a.id order by i.service_date desc,i.id desc limit 1) r on true
    left join lateral (select c2.calving_date from public.calvings c2 where c2.animal_id=a.id order by c2.calving_date desc,c2.id desc limit 1) cal on true
    left join lateral (select es.* from public.breeding_existing_status es where es.animal_id=a.id and es.is_current order by es.updated_at desc limit 1) e on true
    where a.life_status='active' and a.sex='female' and a.category<>'calf'
  ), phased as materialized (
    select h.*,
      case when h.existing_id is not null then h.existing_phase when h.cycle_status='pending' then 'ai_done'
        when h.cycle_status='pregnant' and (h.dry_off_date is not null or h.milking_status='dry') then 'dry'
        when h.cycle_status='pregnant' then 'pregnant' when h.milking_status='dry' then 'dry'
        when h.calving_date is not null and h.calving_date>=public.farm_today()-h.fresh_days then 'fresh' else 'open' end phase,
      coalesce(h.cycle_status='pregnant' and h.calving_due<public.farm_today()-15,false) calving_overdue,
      case when h.cycle_status='pregnant' and h.calving_due<public.farm_today()-15 then 'Calving overdue'
        when h.existing_id is not null and h.existing_phase='ai_done' then 'Ultrasound / PD check'
        when h.existing_id is not null and h.existing_phase='pregnant' and h.existing_checkup_date is null then 'Checkup'
        when h.existing_id is not null and h.existing_phase='pregnant' and h.existing_dry_off_date is null then 'Dry-off check'
        when h.existing_id is not null and h.existing_phase in ('pregnant','dry') then 'Expected calving'
        when h.existing_id is not null then 'AI ready'
        when h.cycle_status='pending' then 'Ultrasound / PD check'
        when h.cycle_status='pregnant' and h.checkup_date is null then 'Checkup'
        when h.cycle_status='pregnant' and h.dry_off_date is null then 'Dry-off check'
        when h.cycle_status='pregnant' then 'Expected calving' else 'AI ready' end next_event,
      case when h.cycle_status='pregnant' and h.calving_due<public.farm_today()-15 then h.calving_due
        when h.existing_id is not null and h.existing_phase='ai_done' then h.existing_ultrasound_due
        when h.existing_id is not null and h.existing_phase='pregnant' and h.existing_checkup_date is null then h.existing_checkup_due
        when h.existing_id is not null and h.existing_phase='pregnant' and h.existing_dry_off_date is null then h.existing_dry_off_due
        when h.existing_id is not null and h.existing_phase in ('pregnant','dry') then coalesce(h.existing_calving_due,public.farm_today())
        when h.existing_id is not null and h.existing_phase='fresh' then h.existing_calving_date+h.fresh_days
        when h.existing_id is not null and h.existing_phase='open' then public.farm_today()
        when h.cycle_status='pending' then h.ultrasound_due
        when h.cycle_status='pregnant' and h.checkup_date is null then h.checkup_due
        when h.cycle_status='pregnant' and h.dry_off_date is null then h.dry_off_due
        when h.cycle_status='pregnant' then h.calving_due
        when h.calving_date is not null then h.calving_date+h.fresh_days else public.farm_today() end next_date,
      case when h.existing_id is not null then coalesce(h.existing_service_date,h.existing_calving_date,h.created_at::date)
        when h.cycle_status in ('pending','pregnant') then h.service_date else coalesce(h.calving_date,h.recent_service_date,h.created_at::date) end phase_started_on,
      case when h.existing_id is not null and h.existing_dry_off_date is not null then 'Dry-off done'
        when h.existing_id is not null and h.existing_phase in ('ai_done','pregnant','dry') then 'AI'||case when coalesce(h.existing_semen_detail,'')<>'' then ' · '||h.existing_semen_detail else '' end
        when h.existing_id is not null and h.existing_calving_date is not null then 'Calved'
        when h.cycle_status in ('pending','pregnant') then 'AI'||case when coalesce(h.semen_name,'')<>'' then ' · '||h.semen_name else '' end
        when h.calving_date is not null then 'Calved'
        when h.recent_service_date is not null then 'Previous AI'||case when coalesce(h.recent_semen_name,'')<>'' then ' · '||h.recent_semen_name else '' end
        else 'No breeding record' end last_detail
    from herd h
  ), filtered as materialized (
    select p.*,greatest(0,public.farm_today()-p.phase_started_on)::integer days_in_phase,
      (p.next_date-public.farm_today())::integer days_left from phased p
    where (coalesce(p_species,'')='' or p.species=p_species)
      and (coalesce(p_method,'')='' or (p.existing_id is null and (
        (p_method='ai' and p.semen_type in ('normal','sexed')) or
        (p_method in ('normal','sexed') and p.semen_type=p_method) or
        (p_method in ('natural','bull') and p.semen_type='bull')
      )))
      and (coalesce(p_phase,'')='' or p.phase=p_phase)
      and (coalesce(trim(p_search),'')='' or lower(concat_ws(' ',p.tag,p.name,p.breed,p.phase,p.semen_name,p.recent_semen_name,p.existing_semen_detail)) like '%'||lower(trim(p_search))||'%')
  ), numbered as materialized (
    select f.*,row_number() over(order by case when coalesce(p_sort,'urgent')='tag' then 0 else case when f.calving_overdue then 0 when f.next_date<public.farm_today() and f.existing_id is null then 1 when f.next_date<=public.farm_today()+7 then 2 else 3 end end,
      case when coalesce(p_sort,'urgent')='next' then f.next_date end asc nulls last,
      case when coalesce(p_sort,'urgent')='urgent' and (f.calving_overdue or f.next_date<public.farm_today()) then f.days_left end asc nulls last,
      lower(f.tag),f.id) position from filtered f
  ), counts as (select jsonb_object_agg(phase,count) value from (select phase,count(*)::integer count from phased group by phase union all select 'all',count(*)::integer from phased) c)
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
