-- Compact Breeding Dashboard: keep one farm-scoped, server-side query while
-- promoting overdue calvings above stale intermediate reminders.

drop function if exists public.breeding_dashboard(text, text, text, text, integer, integer);

create function public.breeding_dashboard(
  p_search text default '',
  p_species text default '',
  p_method text default '',
  p_phase text default '',
  p_page integer default 1,
  p_page_size integer default 8,
  p_sort text default 'urgent'
) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with constants as (
    select public.farm_today() as today,
      (select fresh_days from public.settings where id = 1) as fresh_days,
      (select calving_days from public.settings where id = 1) as calving_days
  ), herd as materialized (
    select a.id, a.tag, a.name, a.species, a.breed, a.photo_path, a.milking_status, a.created_at,
      current_cycle.id as breeding_id, current_cycle.service_date, current_cycle.semen_type,
      current_cycle.semen_name, current_cycle.status as cycle_status,
      current_cycle.ultrasound_date, current_cycle.ultrasound_due,
      current_cycle.checkup_date, current_cycle.checkup_due,
      current_cycle.dry_off_date, current_cycle.dry_off_due, current_cycle.calving_due,
      recent_cycle.service_date as recent_service_date, recent_cycle.semen_name as recent_semen_name,
      latest_calving.calving_date, c.today, c.fresh_days, c.calving_days
    from public.animals a cross join constants c
    left join lateral (
      select i.* from public.inseminations i
      where i.animal_id = a.id and i.status in ('pending', 'pregnant')
      order by i.service_date desc, i.id desc limit 1
    ) current_cycle on true
    left join lateral (
      select i.service_date, i.semen_name from public.inseminations i
      where i.animal_id = a.id order by i.service_date desc, i.id desc limit 1
    ) recent_cycle on true
    left join lateral (
      select c2.calving_date from public.calvings c2
      where c2.animal_id = a.id order by c2.calving_date desc, c2.id desc limit 1
    ) latest_calving on true
    where a.life_status = 'active' and a.sex = 'female' and a.category <> 'calf'
  ), phased as materialized (
    select h.*,
      case
        when h.cycle_status = 'pending' then 'ai_done'
        when h.cycle_status = 'pregnant' and h.dry_off_date is not null then 'dry'
        when h.cycle_status = 'pregnant' then 'pregnant'
        when h.calving_date is not null and h.calving_date >= h.today - h.fresh_days then 'fresh'
        when h.milking_status = 'dry' then 'dry'
        else 'open'
      end as phase,
      h.cycle_status = 'pregnant' and h.calving_due < h.today - 15 as calving_overdue,
      case
        when h.cycle_status = 'pregnant' and h.calving_due < h.today - 15 then 'Calving overdue'
        when h.cycle_status = 'pending' and h.ultrasound_date is null then 'Ultrasound / PD check'
        when h.cycle_status = 'pending' and h.checkup_date is null then 'Checkup'
        when h.cycle_status = 'pregnant' and h.dry_off_date is null then 'Dry-off check'
        when h.cycle_status = 'pregnant' then 'Expected calving'
        when h.calving_date is not null and h.calving_date >= h.today - h.fresh_days then 'AI ready'
        else 'AI ready'
      end as next_event,
      case
        when h.cycle_status = 'pregnant' and h.calving_due < h.today - 15 then h.calving_due
        when h.cycle_status = 'pending' and h.ultrasound_date is null then h.ultrasound_due
        when h.cycle_status = 'pending' and h.checkup_date is null then h.checkup_due
        when h.cycle_status = 'pregnant' and h.dry_off_date is null then h.dry_off_due
        when h.cycle_status = 'pregnant' then h.calving_due
        when h.calving_date is not null then h.calving_date + h.fresh_days
        else h.today
      end as next_date,
      case when h.cycle_status in ('pending', 'pregnant') then h.service_date else coalesce(h.calving_date, h.recent_service_date, h.created_at::date) end as phase_started_on,
      case
        when h.cycle_status in ('pending', 'pregnant') then 'AI' || case when coalesce(h.semen_name, '') <> '' then ' · ' || h.semen_name else '' end
        when h.calving_date is not null then 'Calved'
        when h.recent_service_date is not null then 'Previous AI' || case when coalesce(h.recent_semen_name, '') <> '' then ' · ' || h.recent_semen_name else '' end
        else 'No breeding record'
      end as last_detail
    from herd h
  ), filtered as materialized (
    select p.*, greatest(0, p.today - p.phase_started_on)::integer as days_in_phase,
      (p.next_date - p.today)::integer as days_left
    from phased p
    where (coalesce(p_species, '') = '' or p.species = p_species)
      and (coalesce(p_method, '') = ''
        or (p_method = 'ai' and p.semen_type in ('normal', 'sexed'))
        or (p_method = 'natural' and p.semen_type = 'bull')
        or p.semen_type = p_method)
      and (coalesce(p_phase, '') = '' or p.phase = p_phase)
      and (coalesce(trim(p_search), '') = '' or lower(concat_ws(' ', p.tag, p.name, p.breed, p.phase, p.semen_name, p.recent_semen_name)) like '%' || lower(trim(p_search)) || '%')
  ), numbered as materialized (
    select f.*, row_number() over (order by
      case when coalesce(p_sort, 'urgent') = 'tag' then 0 else case when f.calving_overdue then 0 when f.next_date < f.today then 1 when f.next_date <= f.today + 7 then 2 else 3 end end,
      case when coalesce(p_sort, 'urgent') = 'next' then f.next_date end asc nulls last,
      lower(f.tag), f.id) as position
    from filtered f
  ), counts as (
    select jsonb_object_agg(phase, count) as value from (
      select phase, count(*)::integer as count from phased group by phase
      union all select 'all', count(*)::integer from phased
    ) c
  )
  select jsonb_build_object(
    'counts', coalesce((select value from counts), '{}'::jsonb),
    'total_herd', (select count(*)::integer from phased),
    'breeding_active', (select count(*)::integer from phased where phase in ('ai_done', 'pregnant', 'dry', 'fresh')),
    'late_count', (select count(*)::integer from phased where (case when calving_overdue then calving_due else next_date end) < today),
    'due_this_week', (select count(*)::integer from phased where (case when calving_overdue then calving_due else next_date end) between today and today + 7),
    'total', (select count(*)::integer from filtered), 'page', greatest(coalesce(p_page, 1), 1),
    'page_size', least(greatest(coalesce(p_page_size, 8), 1), 100),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'animal_id', n.id, 'tag', n.tag, 'name', n.name, 'species', n.species, 'breed', n.breed, 'photo_path', n.photo_path,
      'phase', n.phase, 'breeding_id', n.breeding_id, 'calving_overdue', n.calving_overdue,
      'last_event_date', case when n.cycle_status in ('pending', 'pregnant') then n.service_date else coalesce(n.calving_date, n.recent_service_date) end,
      'last_detail', n.last_detail, 'next_event', n.next_event, 'next_date', n.next_date,
      'days_in_phase', n.days_in_phase, 'days_left', n.days_left
    ) order by n.position) from numbered n
      where n.position between (greatest(coalesce(p_page, 1), 1) - 1) * least(greatest(coalesce(p_page_size, 8), 1), 100) + 1
        and greatest(coalesce(p_page, 1), 1) * least(greatest(coalesce(p_page_size, 8), 1), 100)), '[]'::jsonb)
  )
$$;

revoke all on function public.breeding_dashboard(text, text, text, text, integer, integer, text) from public, anon;
grant execute on function public.breeding_dashboard(text, text, text, text, integer, integer, text) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.breeding_dashboard(text, text, text, text, integer, integer, text) to anon;
  end if;
end $$;
