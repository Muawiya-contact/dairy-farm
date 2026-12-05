-- Keep the delivery snapshot and linked receipt in sync when the audited
-- cash-sale editor changes its receiving account.
create or replace function public.edit_cash_sale(
  p_entry_id uuid,
  p_expected_litres numeric,
  p_expected_rate numeric,
  p_expected_amount numeric,
  p_expected_account_id uuid,
  p_litres numeric,
  p_rate numeric,
  p_amount numeric,
  p_account_id uuid,
  p_reason text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_delivery public.milk_deliveries%rowtype;
  v_customer public.customers%rowtype;
  v_payment public.payments%rowtype;
  v_account public.accounts%rowtype;
  v_new_amount numeric(12,2);
  v_previous_account_setting text;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) not between 3 and 500
    or p_litres is null or p_litres <= 0 or p_litres > 3000
    or p_rate is null or p_rate <= 0 or p_amount is null or p_amount < 0
    or p_litres <> round(p_litres, 2) or p_rate <> round(p_rate, 2)
    or p_amount <> round(p_amount, 2) then
    raise exception 'CASH_SALE_EDIT_INVALID' using errcode = 'P0001';
  end if;

  select * into v_delivery from public.milk_deliveries where id = p_entry_id for update;
  if v_delivery.id is null then raise exception 'CASH_SALE_NOT_FOUND' using errcode = 'P0001'; end if;
  select * into v_customer from public.customers where id = v_delivery.customer_id;
  if v_customer.kind <> 'cash' then raise exception 'CASH_SALE_NOT_CASH' using errcode = 'P0001'; end if;
  select * into v_payment from public.payments where delivery_id = p_entry_id for update;
  if v_delivery.litres is distinct from p_expected_litres
    or v_delivery.rate is distinct from p_expected_rate
    or v_delivery.amount is distinct from p_expected_amount
    or v_payment.account_id is distinct from p_expected_account_id then
    raise exception 'CASH_SALE_STALE' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.month_locks where month = date_trunc('month', v_delivery.delivery_date)::date) then
    raise exception 'MONTH_LOCKED' using errcode = 'P0001';
  end if;
  select * into v_account from public.accounts where id = p_account_id and active
    and opening_date <= v_delivery.delivery_date;
  if v_account.id is null then raise exception 'CASH_SALE_ACCOUNT_INVALID' using errcode = 'P0001'; end if;

  v_previous_account_setting := current_setting('app.cash_sale_account_id', true);
  perform set_config('app.cash_sale_account_id', p_account_id::text, true);
  update public.milk_deliveries
    set litres = p_litres, rate = p_rate, amount_override = p_amount,
        receipt_account_id = p_account_id
    where id = p_entry_id returning amount into v_new_amount;
  perform set_config('app.cash_sale_account_id', coalesce(v_previous_account_setting, ''), true);
  if v_new_amount is distinct from p_amount then raise exception 'CASH_SALE_AMOUNT_INVALID' using errcode = 'P0001'; end if;
  if v_new_amount > 0 and not exists (
    select 1 from public.payments where delivery_id = p_entry_id and account_id = p_account_id
  ) then
    raise exception 'CASH_SALE_PAYMENT_MISSING' using errcode = 'P0001';
  end if;
  insert into private.cash_sale_edit_audit (
    entry_id, original_sale_date, customer_id, previous_litres, updated_litres,
    previous_rate, updated_rate, previous_amount, updated_amount,
    previous_account_id, updated_account_id, reason, actor_id, actor_label
  ) values (
    v_delivery.id, v_delivery.delivery_date, v_delivery.customer_id, v_delivery.litres, p_litres,
    v_delivery.rate, p_rate, v_delivery.amount, v_new_amount,
    v_payment.account_id, case when v_new_amount > 0 then p_account_id else null end,
    trim(p_reason), auth.uid(), coalesce(auth.uid()::text, 'anonymous demo visitor')
  );
  return v_delivery.id;
end $$;
