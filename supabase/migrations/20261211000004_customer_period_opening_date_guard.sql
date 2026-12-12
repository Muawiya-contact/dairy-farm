-- A customer's opening balance is effective on its opening date. Reject
-- periods that start earlier so the report cannot show that balance before
-- the Khata existed.
create or replace function public.customer_period_ledger(p_customer uuid, p_from date, p_to date)
returns table (
  entry_date date, entry_kind text, detail text, litres numeric,
  charge numeric, credit numeric, payment numeric, discount numeric, refund numeric,
  balance_adjustment numeric, running_balance numeric, reference_id uuid
)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v_opening_date date;
begin
  perform public.assert_report_period(p_from, p_to);
  select c.opening_date into v_opening_date from public.customers c where c.id = p_customer;
  if not found then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  if p_from < v_opening_date then
    raise exception 'CUSTOMER_PERIOD_BEFORE_OPENING_DATE' using errcode = 'P0001';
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

create or replace function public.customer_period_ledger_summary(p_customer uuid, p_from date, p_to date)
returns table (
  opening_balance numeric, litres numeric, charges numeric, payments numeric,
  discounts numeric, refunds numeric, balance_adjustments numeric, closing_balance numeric
)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v_opening_date date;
begin
  perform public.assert_report_period(p_from, p_to);
  select c.opening_date into v_opening_date from public.customers c where c.id = p_customer;
  if not found then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  if p_from < v_opening_date then
    raise exception 'CUSTOMER_PERIOD_BEFORE_OPENING_DATE' using errcode = 'P0001';
  end if;
  return query
  with all_lines as (
    select d.delivery_date as entry_date, d.litres, d.amount as charge, 0::numeric as payment,
      0::numeric as discount, 0::numeric as refund, 0::numeric as balance_adjustment
    from public.milk_deliveries d where d.customer_id = p_customer
    union all select b.to_date, b.litres, b.amount, 0::numeric, 0::numeric, 0::numeric, 0::numeric
      from public.company_bills b where b.customer_id = p_customer
    union all select p.payment_date, null::numeric, 0::numeric,
      case when p.kind = 'payment' then p.amount else 0::numeric end,
      case when p.kind = 'discount' then p.amount else 0::numeric end,
      case when p.kind = 'refund' then p.amount else 0::numeric end, 0::numeric
      from public.payments p where p.customer_id = p_customer
    union all select a.adjustment_date, null::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, a.balance_change
      from public.customer_balance_adjustments a where a.customer_id = p_customer
  ), totals as (
    select c.opening_balance + coalesce(sum(l.charge - l.payment - l.discount + l.refund + l.balance_adjustment)
        filter (where l.entry_date < p_from), 0) as opening_balance,
      coalesce(sum(l.litres) filter (where l.entry_date between p_from and p_to), 0) as litres,
      coalesce(sum(l.charge) filter (where l.entry_date between p_from and p_to), 0) as charges,
      coalesce(sum(l.payment) filter (where l.entry_date between p_from and p_to), 0) as payments,
      coalesce(sum(l.discount) filter (where l.entry_date between p_from and p_to), 0) as discounts,
      coalesce(sum(l.refund) filter (where l.entry_date between p_from and p_to), 0) as refunds,
      coalesce(sum(l.balance_adjustment) filter (where l.entry_date between p_from and p_to), 0) as balance_adjustments
    from public.customers c left join all_lines l on true
    where c.id = p_customer group by c.opening_balance
  )
  select t.opening_balance, t.litres, t.charges, t.payments, t.discounts, t.refunds,
    t.balance_adjustments,
    t.opening_balance + t.charges - t.payments - t.discounts + t.refunds + t.balance_adjustments
  from totals t;
end $$;
