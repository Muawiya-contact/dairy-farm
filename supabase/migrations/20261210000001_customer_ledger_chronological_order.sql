-- Same-day ledger rows need a stable chronological order before their running
-- balances are calculated. UUID ordering can otherwise place a later payment
-- before an earlier sale or collection.
create or replace function public.customer_period_ledger(p_customer uuid, p_from date, p_to date)
returns table (
  entry_date date, entry_kind text, detail text, litres numeric,
  charge numeric, credit numeric, payment numeric, discount numeric, refund numeric,
  balance_adjustment numeric, running_balance numeric, reference_id uuid
)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  perform public.assert_report_period(p_from, p_to);
  if not exists (select 1 from public.customers where id = p_customer) then
    raise exception 'CUSTOMER_NOT_FOUND';
  end if;
  return query
  with all_lines as (
    select d.delivery_date as entry_date, 'delivery'::text as entry_kind,
      case d.shift when 'morning' then 'Subah doodh' when 'noon' then 'Dopehr doodh' else 'Shaam doodh' end as detail,
      d.litres, d.amount as charge, 0::numeric as payment, 0::numeric as discount, 0::numeric as refund,
      0::numeric as balance_adjustment, d.created_at as activity_at, 1 as sort_order, d.id as reference_id
    from public.milk_deliveries d where d.customer_id = p_customer
    union all
    select b.to_date, 'company_bill', 'Company parchi (' || b.from_date || ' - ' || b.to_date || ')',
      b.litres, b.amount, 0::numeric, 0::numeric, 0::numeric, 0::numeric, b.created_at, 2, b.id
    from public.company_bills b where b.customer_id = p_customer
    union all
    select p.payment_date, p.kind,
      case p.kind when 'discount' then 'Riayat' when 'refund' then 'Customer advance wapas' else 'Wusooli' end,
      null::numeric, 0::numeric,
      case when p.kind = 'payment' then p.amount else 0::numeric end,
      case when p.kind = 'discount' then p.amount else 0::numeric end,
      case when p.kind = 'refund' then p.amount else 0::numeric end,
      0::numeric, p.created_at,
      case p.kind when 'payment' then 3 when 'discount' then 4 else 5 end, p.id
    from public.payments p where p.customer_id = p_customer
    union all
    select a.adjustment_date, 'balance_adjustment', 'Purana Khata: ' || a.reason,
      null::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric,
      a.balance_change, a.created_at, 0, a.id
    from public.customer_balance_adjustments a where a.customer_id = p_customer
  ), opening as (
    select c.opening_balance + coalesce(sum(l.charge - l.payment - l.discount + l.refund + l.balance_adjustment)
      filter (where l.entry_date < p_from), 0) as balance
    from public.customers c left join all_lines l on true
    where c.id = p_customer group by c.opening_balance
  ), selected as (
    select * from all_lines where all_lines.entry_date between p_from and p_to
  )
  select l.entry_date, l.entry_kind, l.detail, l.litres, l.charge,
    l.payment + l.discount - l.refund, l.payment, l.discount, l.refund, l.balance_adjustment,
    o.balance + sum(l.charge - l.payment - l.discount + l.refund + l.balance_adjustment)
      over (order by l.entry_date, l.activity_at, l.sort_order, l.reference_id), l.reference_id
  from selected l cross join opening o
  order by l.entry_date, l.activity_at, l.sort_order, l.reference_id;
end $$;
