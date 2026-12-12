-- Keep the older calving RPC compatible with the explicit farm_status check.
-- It predates farm_status and omits the column when recording a stillbirth.
create function public.normalize_legacy_calf_farm_status() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if new.animal_id is null and new.outcome in ('stillborn','died') and new.farm_status='on_farm' then
    new.farm_status:='dead';
  end if;
  return new;
end $$;
create trigger normalize_legacy_calf_farm_status before insert on public.calving_offspring
for each row execute function public.normalize_legacy_calf_farm_status();
revoke all on function public.normalize_legacy_calf_farm_status() from public,anon,authenticated;
