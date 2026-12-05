-- Preserve receipt destinations selected by the earlier cash-sale editor,
-- which stored the account on payments before milk_deliveries had this field.
update public.milk_deliveries as delivery
set receipt_account_id = payment.account_id
from public.payments as payment
join public.customers as customer on customer.id = payment.customer_id
where payment.delivery_id = delivery.id
  and customer.kind = 'cash'
  and delivery.receipt_account_id is null
  and payment.account_id is not null;
