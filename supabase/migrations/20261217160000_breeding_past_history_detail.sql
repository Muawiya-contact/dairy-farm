-- Add a separate, reminder-free source for imported historical breeding cycles.
create table public.breeding_past_history_detail (
  animal_id uuid primary key references public.animals(id) on delete restrict,
  cycles jsonb not null default '[]'::jsonb check (jsonb_typeof(cycles) = 'array'),
  summary jsonb check (summary is null or jsonb_typeof(summary) = 'object'),
  possible_double_count boolean not null default false,
  updated_at timestamptz not null default now(),
  actor_id uuid references auth.users(id) on delete set null
);
create index breeding_past_history_updated_idx on public.breeding_past_history_detail(updated_at desc);
alter table public.breeding_past_history_detail enable row level security;
create policy owner_read on public.breeding_past_history_detail for select to authenticated
  using ((select private.is_app_owner()));
create policy owner_insert on public.breeding_past_history_detail for insert to authenticated
  with check ((select private.is_app_owner()));
create policy owner_update on public.breeding_past_history_detail for update to authenticated
  using ((select private.is_app_owner())) with check ((select private.is_app_owner()));
create trigger subscription_write_guard before insert or update or delete on public.breeding_past_history_detail
  for each row execute function private.guard_subscription_write();
revoke all on public.breeding_past_history_detail from public, anon, authenticated;
grant select,insert,update on public.breeding_past_history_detail to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant select,insert,update on public.breeding_past_history_detail to anon;
    create policy demo_read on public.breeding_past_history_detail for select to anon
      using ((select private.demo_access_enabled()));
    create policy demo_insert on public.breeding_past_history_detail for insert to anon
      with check ((select private.demo_access_enabled()));
    create policy demo_update on public.breeding_past_history_detail for update to anon
      using ((select private.demo_access_enabled())) with check ((select private.demo_access_enabled()));
  end if;
end $$;

create function public.guard_breeding_past_history_detail() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if current_setting('app.save_breeding_past_history',true) is distinct from 'on' then
    raise exception 'BREEDING_PAST_HISTORY_USE_RPC';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard_breeding_past_history_detail before insert or update on public.breeding_past_history_detail
  for each row execute function public.guard_breeding_past_history_detail();
revoke all on function public.guard_breeding_past_history_detail() from public,anon,authenticated;

create function public.save_breeding_past_history(p_animal_id uuid,p_cycles jsonb,p_summary jsonb default null)
returns jsonb language plpgsql security invoker set search_path=public,private,pg_temp as $$
declare v_animal public.animals%rowtype; v_cycle jsonb; v_item jsonb; v_prior text:=''; v_date text; v_success integer; v_order integer; v_cycle_no integer:=0;
begin
  if p_animal_id is null or jsonb_typeof(p_cycles)<>'array' or jsonb_array_length(p_cycles)>100 or
     (p_summary is not null and jsonb_typeof(p_summary)<>'object') then raise exception 'BREEDING_PAST_HISTORY_INVALID'; end if;
  select * into v_animal from public.animals where id=p_animal_id for update;
  if not found or v_animal.sex<>'female' or v_animal.category='calf' then raise exception 'BREEDING_PAST_ANIMAL_INVALID'; end if;
  for v_cycle in select value from jsonb_array_elements(p_cycles) loop
    v_cycle_no:=v_cycle_no+1;
    if coalesce(v_cycle->>'outcome','') not in ('calved','aborted','pregnant_ongoing','not_pregnant') or
       coalesce(v_cycle->>'cycleNo','') !~ '^\d+$' or (v_cycle->>'cycleNo')::integer<>v_cycle_no or
       jsonb_typeof(v_cycle->'inseminations')<>'array' or jsonb_array_length(v_cycle->'inseminations')=0 or
       jsonb_array_length(v_cycle->'inseminations')>20 or
       coalesce(v_cycle->>'femaleCalves','0') !~ '^\d+$' or coalesce(v_cycle->>'maleCalves','0') !~ '^\d+$' or
       (v_cycle->>'femaleCalves')::integer>20 or (v_cycle->>'maleCalves')::integer>20 or length(coalesce(v_cycle->>'notes',''))>1000 then raise exception 'BREEDING_PAST_HISTORY_INVALID'; end if;
    v_order:=0; v_success:=0;
    for v_item in select value from jsonb_array_elements(v_cycle->'inseminations') loop
      v_date:=coalesce(v_item->>'date','');
      if v_date !~ '^\d{4}-\d{2}-\d{2}$' or v_date::date>public.farm_today() or
         coalesce(trim(v_item->>'semen'),'')='' or length(v_item->>'semen')>160 or
         coalesce(v_item->>'result','') not in ('pregnant','not_pregnant') or
         (v_prior<>'' and v_date::date<=v_prior::date) then
        raise exception 'BREEDING_PAST_HISTORY_INVALID';
      end if;
      if v_item->>'result'='pregnant' then v_success:=v_success+1; if v_order<>jsonb_array_length(v_cycle->'inseminations')-1 then raise exception 'BREEDING_PAST_HISTORY_INVALID'; end if; end if;
      v_prior:=v_date; v_order:=v_order+1;
    end loop;
    if v_success>1 or (v_cycle->>'outcome' in ('calved','aborted','pregnant_ongoing') and v_success=0) or
       (v_cycle->>'outcome'='not_pregnant' and v_success>0) or
       (v_cycle->>'outcome' in ('calved','aborted') and (v_success=0 or coalesce(v_cycle->>'outcomeDate','') !~ '^\d{4}-\d{2}-\d{2}$' or (v_cycle->>'outcomeDate')::date<=v_prior::date or (v_cycle->>'outcomeDate')::date>public.farm_today())) or
       (v_cycle->>'outcome'='calved' and coalesce((v_cycle->>'femaleCalves')::integer,0)+coalesce((v_cycle->>'maleCalves')::integer,0)<1) then raise exception 'BREEDING_PAST_HISTORY_INVALID'; end if;
    if v_cycle->>'outcome' in ('calved','aborted') then v_prior:=v_cycle->>'outcomeDate'; end if;
  end loop;
  if p_summary is not null then
    if coalesce(p_summary->>'totalInseminations','') !~ '^\d+$' or coalesce(p_summary->>'totalPregnancies','') !~ '^\d+$' or
       coalesce(p_summary->>'femaleCalves','') !~ '^\d+$' or coalesce(p_summary->>'maleCalves','') !~ '^\d+$' or
       coalesce(p_summary->>'calvings','') !~ '^\d+$' or
       (p_summary->>'totalPregnancies')::integer>(p_summary->>'totalInseminations')::integer then raise exception 'BREEDING_PAST_SUMMARY_INVALID'; end if;
  end if;
  perform set_config('app.save_breeding_past_history','on',true);
  insert into public.breeding_past_history_detail(animal_id,cycles,summary,possible_double_count,actor_id)
  values(p_animal_id,p_cycles,p_summary,
    p_summary is not null and jsonb_array_length(p_cycles)>0,auth.uid())
  on conflict(animal_id) do update set cycles=excluded.cycles,summary=excluded.summary,
    possible_double_count=excluded.possible_double_count,actor_id=excluded.actor_id;
  return jsonb_build_object('saved',true,'possible_double_count',p_summary is not null and jsonb_array_length(p_cycles)>0);
end $$;
revoke all on function public.save_breeding_past_history(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_breeding_past_history(uuid,jsonb,jsonb) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.save_breeding_past_history(uuid,jsonb,jsonb) to anon; end if; end $$;

create function public.breeding_past_history_detail(p_animal_id uuid)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  select coalesce((select jsonb_build_object('cycles',h.cycles,'summary',h.summary,'possible_double_count',h.possible_double_count)
    from public.breeding_past_history_detail h where h.animal_id=p_animal_id),'{}'::jsonb)
$$;
revoke all on function public.breeding_past_history_detail(uuid) from public,anon,authenticated;
grant execute on function public.breeding_past_history_detail(uuid) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.breeding_past_history_detail(uuid) to anon; end if; end $$;

create function public.breeding_past_history_animals(p_search text default '',p_page integer default 1,p_page_size integer default 20)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  with animals as (
    select a.id animal_id,a.tag,a.name,a.species,a.breed,a.lactation_no,
      coalesce(h.cycles,'[]'::jsonb) cycles,h.summary,h.possible_double_count,
      greatest(0,coalesce(jsonb_array_length(h.cycles),0)) detailed_cycles
    from public.animals a left join public.breeding_past_history_detail h on h.animal_id=a.id
    where a.sex='female' and a.category<>'calf' and (coalesce(trim(p_search),'')='' or
      lower(concat_ws(' ',a.tag,a.name,a.breed)) like '%'||lower(trim(p_search))||'%')
  ), page as (
    select * from animals order by tag limit least(greatest(coalesce(p_page_size,20),1),100)
      offset (greatest(coalesce(p_page,1),1)-1)*least(greatest(coalesce(p_page_size,20),1),100)
  ) select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]'::jsonb),
    'total',(select count(*) from animals),'page',greatest(coalesce(p_page,1),1),
    'page_size',least(greatest(coalesce(p_page_size,20),1),100))
$$;
revoke all on function public.breeding_past_history_animals(text,integer,integer) from public,anon,authenticated;
grant execute on function public.breeding_past_history_animals(text,integer,integer) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.breeding_past_history_animals(text,integer,integer) to anon; end if; end $$;

-- Make detailed past cycles available to the established breeding history and reports.
create or replace view public.breeding_history_cycles with (security_invoker=true) as
  select p.animal_id,p.id::text record_id,p.lactation_no cycle_no,'past'::text source,p.service_date,p.dry_off_date,
    p.semen_detail,null::text method,p.calving_date,1::integer calf_count,
    case when p.calf_sex='female' then 1 else 0 end::integer female_count,
    case when p.calf_sex='male' then 1 else 0 end::integer male_count,
    jsonb_build_array(jsonb_build_object('sex',p.calf_sex,'tag',p.calf_tag,'status',p.calf_status)) calves,p.notes
  from public.breeding_past_records p
  union all
  select c.animal_id,c.id::text,c.lactation_no,'recorded'::text,i.service_date,i.dry_off_date,i.semen_name,i.method,c.calving_date,
    count(o.id)::integer,count(o.id) filter(where o.sex='female')::integer,count(o.id) filter(where o.sex='male')::integer,
    coalesce(jsonb_agg(jsonb_build_object('sex',o.sex,'tag',o.tag_at_birth,'status',o.farm_status) order by o.birth_order) filter(where o.id is not null),'[]'::jsonb),c.notes
  from public.calvings c left join public.inseminations i on i.id=c.insemination_id
  left join public.calving_offspring o on o.calving_id=c.id
  group by c.id,c.animal_id,c.lactation_no,i.service_date,i.dry_off_date,i.semen_name,i.method,c.calving_date,c.notes
  union all
  select h.animal_id,('past_detail:'||h.animal_id::text||':'||coalesce(d.cycle->>'cycleNo','0')),coalesce((d.cycle->>'cycleNo')::integer,0),
    'past_detail'::text,(d.cycle->'inseminations'->0->>'date')::date,null::date,d.cycle->'inseminations'->0->>'semen',null::text,
    nullif(d.cycle->>'outcomeDate','')::date,
    (coalesce((d.cycle->>'femaleCalves')::integer,0)+coalesce((d.cycle->>'maleCalves')::integer,0))::integer,
    coalesce((d.cycle->>'femaleCalves')::integer,0),coalesce((d.cycle->>'maleCalves')::integer,0),
    (select coalesce(jsonb_agg(jsonb_build_object('sex',v.sex,'tag',null,'status','unknown')),'[]'::jsonb)
      from (select 'female' sex from generate_series(1,coalesce((d.cycle->>'femaleCalves')::integer,0)) union all select 'male' from generate_series(1,coalesce((d.cycle->>'maleCalves')::integer,0))) v),
    nullif(d.cycle->>'notes','')
  from public.breeding_past_history_detail h
  cross join lateral jsonb_array_elements(h.cycles) d(cycle)
  where d.cycle->>'outcome'='calved';
grant select on public.breeding_history_cycles to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant select on public.breeding_history_cycles to anon; end if; end $$;
