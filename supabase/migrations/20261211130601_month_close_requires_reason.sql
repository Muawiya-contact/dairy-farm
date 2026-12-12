-- Require an audit reason for a new month close. Repeating an already-applied
-- close stays idempotent, even if the retry arrives without the original note.
create or replace function public.close_farm_month(p_month date, p_note text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_month date;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then
    raise exception 'MONTH_FORBIDDEN: ijazat nahi hai' using errcode = 'P0001';
  end if;
  v_month := date_trunc('month', p_month)::date;
  if p_month is null or p_month <> v_month
     or v_month >= date_trunc('month', public.farm_today())::date
     or length(coalesce(p_note, '')) > 500 then
    raise exception 'MONTH_INVALID: sirf guzra hua poora maheena band karein' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(1499, (extract(year from v_month)::integer * 12 + extract(month from v_month)::integer));
  lock table public.accounts, public.customers, public.expense_categories in share mode;
  insert into public.month_locks (month, note) values (v_month, nullif(btrim(p_note), ''))
    on conflict (month) do nothing;
  if not found then return false; end if;
  if length(btrim(coalesce(p_note, ''))) < 5 then
    raise exception 'MONTH_REASON_REQUIRED: band karne ki wajah likhein' using errcode = 'P0001';
  end if;
  insert into public.month_lock_events (month, action, reason, actor_id)
    values (v_month, 'close', nullif(btrim(p_note), ''), auth.uid());
  return true;
end $$;

revoke all on function public.close_farm_month(date, text) from public;
grant execute on function public.close_farm_month(date, text) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.close_farm_month(date, text) to anon;
  end if;
end $$;
