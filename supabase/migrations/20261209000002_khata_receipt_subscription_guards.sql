-- Receipt snapshots follow the same subscription write lock as their source records.
create trigger subscription_write_guard
  before insert or update or delete on public.khata_milk_receipts
  for each row execute function private.guard_subscription_write();

create trigger subscription_write_guard
  before insert or update or delete on public.khata_payment_receipts
  for each row execute function private.guard_subscription_write();
