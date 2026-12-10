-- Whole-shift production corrections may omit a closed customer's delivery
-- from the browser payload. Preserve that frozen row instead of treating the
-- omission as permission to delete or recalculate its historic rate.
create or replace function public.save_milk_entry(
  p_date date, p_shift text, p_total numeric, p_mode text,
  p_animals jsonb, p_deliveries jsonb
) returns uuid language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if p_shift not in ('morning','noon','evening') or p_mode not in ('total','per_animal')
     or p_total < 0 or p_total > 5000 then raise exception 'MILK_INVALID'; end if;
  if p_shift = 'noon' and not public.noon_enabled_on(p_date)
    and not exists (select 1 from public.milk_shifts where milk_date = p_date and shift = 'noon') then
    raise exception 'NOON_SHIFT_OFF';
  end if;
  if exists (select 1 from jsonb_array_elements(p_deliveries) x where (x->>'litres')::numeric < 0) then
    raise exception 'MILK_INVALID'; end if;
  if p_mode = 'per_animal' and
     coalesce((select sum((x->>'litres')::numeric) from jsonb_array_elements(p_animals) x),0) <> p_total then
    raise exception 'MILK_INVALID'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_deliveries) as d(
      customer_id uuid, litres numeric, rate numeric, amount_override numeric, receipt_account_id uuid
    ) join public.customers c on c.id = d.customer_id
    where (d.rate is not null and (d.rate <= 0 or d.rate > 1000000 or d.rate <> round(d.rate, 2)))
      or (d.receipt_account_id is not null and c.kind <> 'cash')
      or (d.amount_override is not null and (d.amount_override <= 0 or d.amount_override > 9999999999 or c.kind <> 'cash'))
  ) then
    raise exception 'MILK_RATE_OR_ACCOUNT_INVALID' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_deliveries) as d(customer_id uuid, litres numeric)
    join public.customers c on c.id = d.customer_id
    where not c.active and not exists (
      select 1 from public.milk_deliveries md
      where md.delivery_date = p_date and md.shift = p_shift and md.customer_id = d.customer_id
        and md.litres is not distinct from d.litres
    )
  ) then
    raise exception 'CUSTOMER_CLOSED_MILK_ALLOCATION' using errcode = 'P0001';
  end if;
  insert into public.milk_shifts(milk_date,shift,total_litres,mode)
    values(p_date,p_shift,p_total,p_mode)
    on conflict(milk_date,shift) do update set total_litres=excluded.total_litres,
      mode=excluded.mode, updated_at=now() returning id into v_id;
  if p_mode = 'per_animal' then
    delete from public.animal_milk am where am.shift_id = v_id
      and not exists (select 1 from jsonb_array_elements(p_animals) x
        where (x->>'animal_id')::uuid = am.animal_id);
    insert into public.animal_milk(shift_id,animal_id,litres)
      select v_id,(x->>'animal_id')::uuid,(x->>'litres')::numeric from jsonb_array_elements(p_animals) x
      on conflict(shift_id,animal_id) do update set litres=excluded.litres;
  else
    delete from public.animal_milk where shift_id = v_id;
  end if;
  delete from public.milk_deliveries md where md.delivery_date=p_date and md.shift=p_shift
    and exists (select 1 from public.customers c where c.id = md.customer_id and c.active)
    and not exists (select 1 from jsonb_array_elements(p_deliveries) x
      where (x->>'customer_id')::uuid=md.customer_id and (x->>'litres')::numeric>0);
  insert into public.milk_deliveries(delivery_date,shift,customer_id,litres,rate,amount_override,receipt_account_id)
    select p_date,p_shift,d.customer_id,d.litres,d.rate,d.amount_override,d.receipt_account_id
    from jsonb_to_recordset(p_deliveries) as d(
      customer_id uuid, litres numeric, rate numeric, amount_override numeric, receipt_account_id uuid
    ) where d.litres > 0
      and not exists (select 1 from public.customers c where c.id = d.customer_id and not c.active)
    on conflict(delivery_date,shift,customer_id) do update
      set litres=excluded.litres,
          rate=coalesce(excluded.rate, public.milk_deliveries.rate),
          amount_override=excluded.amount_override,
          receipt_account_id=coalesce(excluded.receipt_account_id, public.milk_deliveries.receipt_account_id);
  return v_id;
end $$;

revoke all on function public.save_milk_entry(date,text,numeric,text,jsonb,jsonb) from public;
grant execute on function public.save_milk_entry(date,text,numeric,text,jsonb,jsonb) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.save_milk_entry(date,text,numeric,text,jsonb,jsonb) to anon;
  end if;
end $$;
