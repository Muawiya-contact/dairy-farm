-- Treat quality readings from zero-production shifts as unmeasured for
-- litre-weighted coverage, and expose bounded per-shift detail for reports.
create or replace function public.milk_quality_daily(p_from date, p_to date)
returns table(
  report_date date, shift_count bigint,
  fat_coverage bigint, fat_percent numeric,
  snf_coverage bigint, snf_percent numeric,
  lr_coverage bigint, lr numeric,
  temperature_coverage bigint, temperature_avg_c numeric, temperature_min_c numeric, temperature_max_c numeric
) language sql stable security invoker set search_path = public, pg_temp as $$
  select s.milk_date, count(*)::bigint,
    count(*) filter (where s.fat_percent is not null and s.total_litres > 0)::bigint,
    round(sum(s.total_litres * s.fat_percent) filter (where s.fat_percent is not null and s.total_litres > 0) / nullif(sum(s.total_litres) filter (where s.fat_percent is not null and s.total_litres > 0),0),2),
    count(*) filter (where s.snf_percent is not null and s.total_litres > 0)::bigint,
    round(sum(s.total_litres * s.snf_percent) filter (where s.snf_percent is not null and s.total_litres > 0) / nullif(sum(s.total_litres) filter (where s.snf_percent is not null and s.total_litres > 0),0),2),
    count(*) filter (where s.lr is not null and s.total_litres > 0)::bigint,
    round(sum(s.total_litres * s.lr) filter (where s.lr is not null and s.total_litres > 0) / nullif(sum(s.total_litres) filter (where s.lr is not null and s.total_litres > 0),0),2),
    count(*) filter (where s.temperature_c is not null)::bigint,
    round(avg(s.temperature_c) filter (where s.temperature_c is not null),1),
    min(s.temperature_c) filter (where s.temperature_c is not null),
    max(s.temperature_c) filter (where s.temperature_c is not null)
  from public.milk_shifts s
  where s.milk_date between p_from and p_to
  group by s.milk_date order by s.milk_date;
$$;

create or replace function public.milk_quality_summary(p_from date, p_to date)
returns table(
  shift_count bigint,
  fat_coverage bigint, fat_percent numeric,
  snf_coverage bigint, snf_percent numeric,
  lr_coverage bigint, lr numeric,
  temperature_coverage bigint, temperature_avg_c numeric, temperature_min_c numeric, temperature_max_c numeric
) language sql stable security invoker set search_path = public, pg_temp as $$
  select count(*)::bigint,
    count(*) filter (where s.fat_percent is not null and s.total_litres > 0)::bigint,
    round(sum(s.total_litres * s.fat_percent) filter (where s.fat_percent is not null and s.total_litres > 0) / nullif(sum(s.total_litres) filter (where s.fat_percent is not null and s.total_litres > 0),0),2),
    count(*) filter (where s.snf_percent is not null and s.total_litres > 0)::bigint,
    round(sum(s.total_litres * s.snf_percent) filter (where s.snf_percent is not null and s.total_litres > 0) / nullif(sum(s.total_litres) filter (where s.snf_percent is not null and s.total_litres > 0),0),2),
    count(*) filter (where s.lr is not null and s.total_litres > 0)::bigint,
    round(sum(s.total_litres * s.lr) filter (where s.lr is not null and s.total_litres > 0) / nullif(sum(s.total_litres) filter (where s.lr is not null and s.total_litres > 0),0),2),
    count(*) filter (where s.temperature_c is not null)::bigint,
    round(avg(s.temperature_c) filter (where s.temperature_c is not null),1),
    min(s.temperature_c) filter (where s.temperature_c is not null),
    max(s.temperature_c) filter (where s.temperature_c is not null)
  from public.milk_shifts s where s.milk_date between p_from and p_to;
$$;

create function public.milk_quality_shifts(p_from date, p_to date)
returns table(
  report_date date, milk_shift text, total_litres numeric,
  fat_percent numeric, snf_percent numeric, lr numeric, temperature_c numeric
) language sql stable security invoker set search_path = public, pg_temp as $$
  select s.milk_date, s.shift, s.total_litres,
    s.fat_percent, s.snf_percent, s.lr,
    s.temperature_c
  from public.milk_shifts s
  where s.milk_date between p_from and p_to
  order by s.milk_date desc,
    case s.shift when 'morning' then 1 when 'noon' then 2 when 'evening' then 3 else 4 end;
$$;

revoke all on function public.milk_quality_daily(date,date), public.milk_quality_summary(date,date), public.milk_quality_shifts(date,date) from public, anon, authenticated;
grant execute on function public.milk_quality_daily(date,date), public.milk_quality_summary(date,date), public.milk_quality_shifts(date,date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.milk_quality_daily(date,date), public.milk_quality_summary(date,date), public.milk_quality_shifts(date,date) to anon;
  end if;
end $$;
