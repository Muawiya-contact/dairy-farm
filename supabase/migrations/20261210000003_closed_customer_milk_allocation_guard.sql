-- Closing a Khata freezes that customer's saved milk deliveries. Keep an
-- unchanged row in whole-shift saves so unrelated allocations can continue,
-- while requiring the owner to reopen the Khata before changing its history.
create function public.trg_closed_customer_milk_delivery_guard()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_old_active boolean;
  v_new_active boolean;
  v_unchanged boolean;
begin
  if tg_op = 'INSERT' then
    select active into v_new_active from public.customers where id = new.customer_id for update;
    if not coalesce(v_new_active, false) then
      -- Whole-shift saves upsert every saved delivery. Let that insert reach
      -- ON CONFLICT only when it is byte-for-byte the same financial row.
      if not exists (
        select 1 from public.milk_deliveries d
        where d.delivery_date = new.delivery_date and d.shift = new.shift and d.customer_id = new.customer_id
          and d.litres is not distinct from new.litres
          and d.rate is not distinct from new.rate
          and d.amount is not distinct from new.amount
          and d.amount_override is not distinct from new.amount_override
          and d.receipt_account_id is not distinct from new.receipt_account_id
      ) then
        raise exception 'CUSTOMER_CLOSED_MILK_ALLOCATION' using errcode = 'P0001';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    select active into v_old_active from public.customers where id = old.customer_id for update;
    if not coalesce(v_old_active, false) then
      raise exception 'CUSTOMER_CLOSED_MILK_ALLOCATION' using errcode = 'P0001';
    end if;
    return old;
  end if;

  -- Match the customer-close RPC's row lock and use a stable lock order if an
  -- update changes customer identity. The active check and closure are now
  -- serialized with each milk write.
  perform 1 from public.customers
    where id in (old.customer_id, new.customer_id)
    order by id for update;
  select active into v_old_active from public.customers where id = old.customer_id;
  select active into v_new_active from public.customers where id = new.customer_id;

  v_unchanged := old.id is not distinct from new.id
    and old.delivery_date is not distinct from new.delivery_date
    and old.shift is not distinct from new.shift
    and old.customer_id is not distinct from new.customer_id
    and old.litres is not distinct from new.litres
    and old.rate is not distinct from new.rate
    and old.amount is not distinct from new.amount
    and old.amount_override is not distinct from new.amount_override
    and old.receipt_account_id is not distinct from new.receipt_account_id
    and old.created_at is not distinct from new.created_at;

  if (not coalesce(v_old_active, false) or not coalesce(v_new_active, false)) and not v_unchanged then
    raise exception 'CUSTOMER_CLOSED_MILK_ALLOCATION' using errcode = 'P0001';
  end if;
  return new;
end $$;

revoke all on function public.trg_closed_customer_milk_delivery_guard() from public, anon, authenticated;
create trigger zz_closed_customer_milk_delivery_guard
  before insert or update or delete on public.milk_deliveries
  for each row execute function public.trg_closed_customer_milk_delivery_guard();
