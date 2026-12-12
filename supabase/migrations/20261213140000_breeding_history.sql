-- Keep the lactation number on each real calving so it remains stable as the animal's
-- current lactation advances.
alter table public.calvings add column lactation_no integer check (lactation_no between 1 and 1000);
with ranked as (
  select id,row_number() over(partition by animal_id order by calving_date,id)::integer lactation_no
  from public.calvings
)
update public.calvings c set lactation_no=ranked.lactation_no from ranked where ranked.id=c.id;
create index calvings_history_idx on public.calvings(animal_id,lactation_no,calving_date desc);

create function public.set_calving_lactation_snapshot() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if new.lactation_no is null then
    select greatest(a.lactation_no+1,coalesce((select max(c.lactation_no)+1 from public.calvings c where c.animal_id=new.animal_id),1))
      into new.lactation_no from public.animals a where a.id=new.animal_id;
  end if;
  return new;
end $$;
create trigger set_calving_lactation_snapshot before insert on public.calvings
  for each row execute function public.set_calving_lactation_snapshot();
revoke all on function public.set_calving_lactation_snapshot() from public,anon,authenticated;

create table public.breeding_past_records (
  id uuid primary key default gen_random_uuid(),
  animal_id uuid not null references public.animals(id) on delete restrict,
  lactation_no integer not null check (lactation_no between 1 and 1000),
  service_date date,
  dry_off_date date,
  semen_detail text check (semen_detail is null or length(trim(semen_detail)) between 1 and 160),
  calving_date date not null,
  calf_sex text not null check (calf_sex in ('female','male')),
  calf_tag text check (calf_tag is null or length(trim(calf_tag)) <= 60),
  calf_status text not null check (calf_status in ('on_farm','sold','dead')),
  notes text check (notes is null or length(notes) <= 1000),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(animal_id,lactation_no),
  constraint breeding_past_record_dates check (
    (service_date is null or service_date <= calving_date) and
    (dry_off_date is null or dry_off_date <= calving_date) and
    (service_date is null or dry_off_date is null or service_date <= dry_off_date)
  )
);
create index breeding_past_records_animal_idx on public.breeding_past_records(animal_id,calving_date desc);
create index breeding_past_records_year_idx on public.breeding_past_records(calving_date desc);
create trigger subscription_write_guard before insert or update or delete on public.breeding_past_records
  for each row execute function private.guard_subscription_write();
alter table public.breeding_past_records enable row level security;
create policy owner_read on public.breeding_past_records for select to authenticated
  using ((select private.is_app_owner()));
create policy owner_insert on public.breeding_past_records for insert to authenticated
  with check ((select private.is_app_owner()));
revoke all on public.breeding_past_records from public,anon,authenticated;
grant select,insert on public.breeding_past_records to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant select,insert on public.breeding_past_records to anon;
    create policy demo_read on public.breeding_past_records for select to anon
      using ((select private.demo_access_enabled()));
    create policy demo_insert on public.breeding_past_records for insert to anon
      with check ((select private.demo_access_enabled()));
  end if;
end $$;

create table public.breeding_past_record_audit (
  id uuid primary key default gen_random_uuid(),
  past_record_id uuid not null references public.breeding_past_records(id) on delete restrict,
  animal_id uuid not null references public.animals(id) on delete restrict,
  action text not null check (action='past_record_added'),
  after_row jsonb not null,
  actor_id uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default clock_timestamp()
);
create index breeding_past_record_audit_animal_idx on public.breeding_past_record_audit(animal_id,changed_at desc);
alter table public.breeding_past_record_audit enable row level security;
create policy owner_read on public.breeding_past_record_audit for select to authenticated
  using ((select private.is_app_owner()));
revoke all on public.breeding_past_record_audit from public,anon,authenticated;
grant select on public.breeding_past_record_audit to authenticated;
create trigger subscription_write_guard before insert or update or delete on public.breeding_past_record_audit
  for each row execute function private.guard_subscription_write();
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant select on public.breeding_past_record_audit to anon;
    create policy demo_read on public.breeding_past_record_audit for select to anon
      using ((select private.demo_access_enabled()));
  end if;
end $$;
create function public.audit_breeding_past_record() returns trigger
language plpgsql security definer set search_path=public,auth,pg_temp as $$
begin
  insert into public.breeding_past_record_audit(past_record_id,animal_id,action,after_row,actor_id)
  values(new.id,new.animal_id,'past_record_added',to_jsonb(new),auth.uid());
  return null;
end $$;
revoke all on function public.audit_breeding_past_record() from public,anon,authenticated;
create trigger audit_breeding_past_record after insert on public.breeding_past_records
  for each row execute function public.audit_breeding_past_record();

create function public.guard_breeding_past_record_write() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if tg_op<>'INSERT' or current_setting('app.add_breeding_past_record',true) is distinct from 'on' then
    raise exception 'BREEDING_PAST_RECORD_USE_RPC';
  end if;
  return new;
end $$;
create trigger guard_breeding_past_record_write before insert or update or delete on public.breeding_past_records
  for each row execute function public.guard_breeding_past_record_write();
revoke all on function public.guard_breeding_past_record_write() from public,anon,authenticated;

create function public.add_breeding_past_record(
  p_animal_id uuid,p_lactation_no integer,p_service_date date,p_dry_off_date date,
  p_semen_detail text,p_calving_date date,p_calf_sex text,p_calf_tag text,
  p_calf_status text,p_notes text
) returns uuid language plpgsql security invoker set search_path=public,private,pg_temp as $$
declare v_animal public.animals%rowtype;v_id uuid;
begin
  if p_animal_id is null or p_lactation_no is null or p_lactation_no not between 1 and 1000 or p_calving_date is null or
     p_calving_date>public.farm_today() or p_calf_sex is null or p_calf_sex not in ('female','male') or
     p_calf_status is null or p_calf_status not in ('on_farm','sold','dead') or length(coalesce(p_semen_detail,''))>160 or
     length(coalesce(p_calf_tag,''))>60 or length(coalesce(p_notes,''))>1000 or
     (p_service_date is not null and p_service_date>p_calving_date) or
     (p_dry_off_date is not null and p_dry_off_date>p_calving_date) or
     (p_service_date is not null and p_dry_off_date is not null and p_service_date>p_dry_off_date) then
    raise exception 'BREEDING_PAST_RECORD_INVALID';
  end if;
  select * into v_animal from public.animals where id=p_animal_id for update;
  if not found or v_animal.sex<>'female' or v_animal.category='calf' then raise exception 'BREEDING_PAST_ANIMAL_INVALID'; end if;
  if (v_animal.birth_date is not null and p_calving_date<v_animal.birth_date) or
     (v_animal.arrival_date is not null and p_calving_date<v_animal.arrival_date) then
    raise exception 'BREEDING_PAST_RECORD_OUTSIDE_FARM_DATES';
  end if;
  if exists(select 1 from public.calvings c where c.animal_id=p_animal_id and c.lactation_no=p_lactation_no) or
     exists(select 1 from public.breeding_past_records p where p.animal_id=p_animal_id and p.lactation_no=p_lactation_no) then
    raise exception 'BREEDING_PAST_CYCLE_CONFLICT';
  end if;
  perform set_config('app.add_breeding_past_record','on',true);
  insert into public.breeding_past_records(animal_id,lactation_no,service_date,dry_off_date,semen_detail,
    calving_date,calf_sex,calf_tag,calf_status,notes,actor_id)
  values(p_animal_id,p_lactation_no,p_service_date,p_dry_off_date,nullif(trim(p_semen_detail),''),
    p_calving_date,p_calf_sex,nullif(trim(p_calf_tag),''),p_calf_status,nullif(trim(p_notes),''),auth.uid()) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.add_breeding_past_record(uuid,integer,date,date,text,date,text,text,text,text) from public,anon,authenticated;
grant execute on function public.add_breeding_past_record(uuid,integer,date,date,text,date,text,text,text,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.add_breeding_past_record(uuid,integer,date,date,text,date,text,text,text,text) to anon; end if; end $$;

create or replace view public.breeding_history_cycles with (security_invoker=true) as
  select p.animal_id,p.id::text record_id,p.lactation_no cycle_no,'past'::text source,p.service_date,p.dry_off_date,
    p.semen_detail,null::text method,p.calving_date,1::integer calf_count,
    case when p.calf_sex='female' then 1 else 0 end::integer female_count,
    case when p.calf_sex='male' then 1 else 0 end::integer male_count,
    jsonb_build_array(jsonb_build_object('sex',p.calf_sex,'tag',p.calf_tag,'status',p.calf_status)) calves,p.notes
  from public.breeding_past_records p
union all
  select c.animal_id,c.id::text record_id,c.lactation_no cycle_no,'recorded'::text source,i.service_date,
    i.dry_off_date,i.semen_name semen_detail,i.method,c.calving_date,count(o.id)::integer calf_count,
    count(o.id) filter(where o.sex='female')::integer female_count,
    count(o.id) filter(where o.sex='male')::integer male_count,
    coalesce(jsonb_agg(jsonb_build_object('sex',o.sex,'tag',o.tag_at_birth,'status',o.farm_status)
      order by o.birth_order) filter(where o.id is not null),'[]'::jsonb) calves,c.notes
  from public.calvings c
  left join public.inseminations i on i.id=c.insemination_id
  left join public.calving_offspring o on o.calving_id=c.id
  group by c.id,c.animal_id,c.lactation_no,i.service_date,i.dry_off_date,i.semen_name,i.method,c.calving_date,c.notes;
grant select on public.breeding_history_cycles to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant select on public.breeding_history_cycles to anon; end if; end $$;

create or replace view public.breeding_history_summary with (security_invoker=true) as
select a.id animal_id,a.tag,a.name,a.species,a.breed,a.lactation_no current_lactation,
  count(h.record_id)::integer total_cycles,coalesce(sum(h.calf_count),0)::integer total_calves,
  coalesce(sum(h.female_count),0)::integer female_calves,coalesce(sum(h.male_count),0)::integer male_calves,
  max(h.calving_date) last_calving,max(h.cycle_no) last_lactation,
  coalesce(i.service_date,e.service_date) current_service_date,
  (array_agg(h.semen_detail order by h.calving_date desc,h.cycle_no desc))[1] last_semen,
  (array_agg(h.method order by h.calving_date desc,h.cycle_no desc))[1] last_method,
  case when e.status is not null then case e.status when 'open' then 'Open / Khali' when 'ai_done' then 'AI Done / Intezar'
    when 'pregnant' then 'Pregnant / Gabhan' when 'dry' then 'Dry / Khushk' when 'fresh' then 'Fresh / Doodh Wale' end
    when i.status='pending' then 'AI Done / Intezar'
    when i.status='pregnant' and i.dry_off_date is not null then 'Dry / Khushk'
    when i.status='pregnant' then 'Pregnant / Gabhan'
    when a.sex='female' and lc.calving_date is not null and lc.calving_date>=public.farm_today()-coalesce(r.fresh_days,60) then 'Fresh / Doodh Wale'
    else 'Open / Khali' end current_status
from public.animals a
join public.breeding_history_cycles h on h.animal_id=a.id
left join lateral (select x.status,x.dry_off_date,x.service_date from public.inseminations x where x.animal_id=a.id and x.status in ('pending','pregnant') order by x.service_date desc,x.id desc limit 1) i on true
left join lateral (select c.calving_date from public.calvings c where c.animal_id=a.id order by c.calving_date desc,c.id desc limit 1) lc on true
left join lateral (select s.status,s.service_date from public.breeding_existing_status s where s.animal_id=a.id and s.is_current limit 1) e on true
left join public.breeding_species_settings r on r.species=a.species
where a.sex='female' and a.category<>'calf'
group by a.id,a.tag,a.name,a.species,a.breed,a.lactation_no,e.status,e.service_date,i.status,i.dry_off_date,i.service_date,lc.calving_date,r.fresh_days;
grant select on public.breeding_history_summary to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant select on public.breeding_history_summary to anon; end if; end $$;

create function public.breeding_history_list(
  p_search text default '',p_year integer default null,p_species text default '',p_sort text default 'recent',
  p_page integer default 1,p_page_size integer default 4
) returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare v_page integer:=greatest(coalesce(p_page,1),1);v_size integer:=least(greatest(coalesce(p_page_size,4),1),50);v_total integer;v_rows jsonb;
begin
  with filtered as (
    select s.* from public.breeding_history_summary s
    where (coalesce(p_species,'')='' or s.species=p_species)
      and (coalesce(trim(p_search),'')='' or lower(concat_ws(' ',s.tag,s.breed)) like '%'||lower(trim(p_search))||'%')
      and (p_year is null or exists(select 1 from public.breeding_history_cycles h where h.animal_id=s.animal_id and extract(year from h.calving_date)=p_year))
  ) select count(*)::integer into v_total from filtered;
  with filtered as (
    select s.* from public.breeding_history_summary s
    where (coalesce(p_species,'')='' or s.species=p_species)
      and (coalesce(trim(p_search),'')='' or lower(concat_ws(' ',s.tag,s.breed)) like '%'||lower(trim(p_search))||'%')
      and (p_year is null or exists(select 1 from public.breeding_history_cycles h where h.animal_id=s.animal_id and extract(year from h.calving_date)=p_year))
  ) select coalesce(jsonb_agg(to_jsonb(page_rows)), '[]'::jsonb) into v_rows from (
    select f.* from filtered f
    order by case when p_sort='tag' then f.tag end asc nulls last,
      case when p_sort='oldest' then f.last_calving end asc nulls last,
      case when coalesce(p_sort,'recent') not in ('tag','oldest') then f.last_calving end desc nulls last,
      f.tag asc
    limit v_size offset (v_page-1)*v_size
  ) page_rows;
  return jsonb_build_object('rows',v_rows,'total',v_total,'page',v_page,'page_size',v_size);
end $$;
revoke all on function public.breeding_history_list(text,integer,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.breeding_history_list(text,integer,text,text,integer,integer) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.breeding_history_list(text,integer,text,text,integer,integer) to anon; end if; end $$;

create function public.breeding_full_history(p_animal_id uuid) returns jsonb
language sql stable security invoker set search_path=public,pg_temp as $$
select jsonb_build_object('animal',jsonb_build_object('animal_id',s.animal_id,'tag',s.tag,'name',s.name,'species',s.species,
    'breed',s.breed,'current_status',s.current_status,'current_service_date',s.current_service_date,'total_cycles',s.total_cycles,'total_calves',s.total_calves,
    'female_calves',s.female_calves,'male_calves',s.male_calves),
  'cycles',coalesce((select jsonb_agg(to_jsonb(h) order by h.calving_date desc,h.cycle_no desc)
    from public.breeding_history_cycles h where h.animal_id=s.animal_id),'[]'::jsonb))
from public.breeding_history_summary s where s.animal_id=p_animal_id
$$;
revoke all on function public.breeding_full_history(uuid) from public,anon,authenticated;
grant execute on function public.breeding_full_history(uuid) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.breeding_full_history(uuid) to anon; end if; end $$;

create function public.breeding_history_years() returns integer[]
language sql stable security invoker set search_path=public,pg_temp as $$
  select coalesce(array_agg(distinct extract(year from calving_date)::integer order by extract(year from calving_date)::integer desc),'{}'::integer[])
  from public.breeding_history_cycles
$$;
revoke all on function public.breeding_history_years() from public,anon,authenticated;
grant execute on function public.breeding_history_years() to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.breeding_history_years() to anon; end if; end $$;
