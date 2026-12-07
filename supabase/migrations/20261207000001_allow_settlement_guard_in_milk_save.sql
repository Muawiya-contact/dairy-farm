-- The cash-receipt upsert fires this guard even while saving a Khata line
-- alongside an existing cash sale. The guard needs to check private settlement
-- metadata without granting callers access to the settlement table.
alter function public.trg_closed_settlement_payment_guard() security definer;
alter function public.trg_closed_settlement_payment_guard() set search_path = '';
revoke execute on function public.trg_closed_settlement_payment_guard() from public, anon, authenticated;
