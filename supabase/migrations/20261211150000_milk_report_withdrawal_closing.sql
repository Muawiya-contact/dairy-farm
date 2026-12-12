-- Treatment-withheld milk leaves the chiller balance even though it is not a sale.
-- Keep the existing report row shape; the withdrawal report presents this
-- movement separately while daily and period closing balances include it.
create or replace function public.milk_report_daily(p_from date, p_to date)
returns table (
  report_date date, opening_litres numeric, produced_litres numeric, available_litres numeric,
  sold_litres numeric, charity_litres numeric, farm_use_litres numeric, wasted_litres numeric,
  waste_reason text, day_wasted_litres numeric, day_waste_reason text, closing_litres numeric
)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  perform public.assert_report_period(p_from,p_to);
  return query with days as (
    select d::date report_date from generate_series(p_from,p_to,interval '1 day') d
  ), produced as (
    select milk_date, sum(total_litres) litres from public.milk_shifts where milk_date <= p_to group by milk_date
  ), delivered as (
    select d.delivery_date, sum(d.litres) total,
      sum(d.litres) filter (where c.kind='free') charity
    from public.milk_deliveries d join public.customers c on c.id=d.customer_id
    where d.delivery_date <= p_to group by d.delivery_date
  ), dispositions as (
    select milk_date,
      coalesce(sum(litres) filter (where disposition_type='free'),0) free_litres,
      coalesce(sum(litres) filter (where disposition_type='internal'),0) farm_use_litres,
      coalesce(sum(litres) filter (where disposition_type='wastage'),0) wasted_litres,
      coalesce(sum(litres) filter (where disposition_type='withheld'),0) withheld_litres,
      string_agg(distinct note,'; ' order by note) filter (where disposition_type='wastage') waste_reason,
      coalesce(sum(litres) filter (where disposition_type='wastage' and shift_id is null),0) day_wasted_litres,
      string_agg(distinct note,'; ' order by note) filter (where disposition_type='wastage' and shift_id is null) day_waste_reason
    from public.milk_dispositions where milk_date <= p_to group by milk_date
  ), movements as (
    select days.report_date, coalesce(p.litres,0) produced, coalesce(d.total,0) delivered,
      coalesce(d.charity,0) old_charity, coalesce(x.free_litres,0) new_free,
      coalesce(x.farm_use_litres,0) farm_use, coalesce(x.wasted_litres,0) wasted,
      coalesce(x.withheld_litres,0) withheld,
      x.waste_reason, coalesce(x.day_wasted_litres,0) day_wasted, x.day_waste_reason
    from days left join produced p on p.milk_date=days.report_date
      left join delivered d on d.delivery_date=days.report_date
      left join dispositions x on x.milk_date=days.report_date
  ), opening as (
    select coalesce((select sum(total_litres) from public.milk_shifts where milk_date < p_from),0)
      - coalesce((select sum(litres) from public.milk_deliveries where delivery_date < p_from),0)
      - coalesce((select sum(litres) from public.milk_dispositions where milk_date < p_from),0) value
  ), balances as (
    select m.*,
      o.value + coalesce(sum(m.produced-m.delivered-m.new_free-m.farm_use-m.wasted-m.withheld) over
        (order by m.report_date rows between unbounded preceding and 1 preceding),0) opening,
      o.value + sum(m.produced-m.delivered-m.new_free-m.farm_use-m.wasted-m.withheld) over (order by m.report_date) closing
    from movements m cross join opening o
  )
  select b.report_date,b.opening,b.produced,b.opening+b.produced,
    b.delivered-b.old_charity,b.old_charity+b.new_free,b.farm_use,b.wasted,b.waste_reason,
    b.day_wasted,b.day_waste_reason,b.closing
  from balances b order by b.report_date;
end $$;
