-- Physical inventory counts are immutable snapshots. Finalization writes the
-- variance through the existing audited inventory adjustment path, without
-- creating a Kharcha, account, or payment entry.

create table public.inventory_stocktakes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  request_payload jsonb not null,
  snapshot_date date not null,
  status text not null default 'draft'
    check (status in ('draft', 'finalized', 'cancelled')),
  started_at timestamptz not null default clock_timestamp(),
  created_by uuid references auth.users(id) on delete set null,
  finalized_at timestamptz,
  finalized_by uuid references auth.users(id) on delete set null,
  finalize_request_id uuid unique,
  result jsonb,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  constraint inventory_stocktake_state_audit check (
    (status = 'draft' and finalized_at is null and finalize_request_id is null
      and result is null and cancelled_at is null)
    or (status = 'finalized' and finalized_at is not null and finalize_request_id is not null
      and result is not null and cancelled_at is null)
    or (status = 'cancelled' and finalized_at is null and finalize_request_id is null
      and result is null and cancelled_at is not null)
  )
);
create unique index inventory_stocktakes_one_draft_idx
  on public.inventory_stocktakes ((status)) where status = 'draft';
create index inventory_stocktakes_created_idx
  on public.inventory_stocktakes (started_at desc, id desc);

create table public.inventory_stocktake_lines (
  id uuid primary key default gen_random_uuid(),
  stocktake_id uuid not null references public.inventory_stocktakes(id) on delete restrict,
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  expected_quantity numeric(14,6) not null check (expected_quantity >= 0),
  movement_high_water bigint not null check (movement_high_water >= 0),
  counted_quantity numeric(14,6) check (counted_quantity is null or counted_quantity >= 0),
  reason text check (reason is null or char_length(reason) <= 500),
  movement_id uuid unique references public.inventory_movements(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  unique (stocktake_id, item_id),
  constraint inventory_stocktake_count_precision check (
    counted_quantity is null or counted_quantity = round(counted_quantity, 6)
  ),
  constraint inventory_stocktake_movement_state check (
    movement_id is null or counted_quantity is not null
  )
);
create index inventory_stocktake_lines_item_idx
  on public.inventory_stocktake_lines (item_id, stocktake_id);
create index inventory_movements_item_seq_idx
  on public.inventory_movements (item_id, movement_seq);

alter table public.inventory_stocktakes enable row level security;
alter table public.inventory_stocktake_lines enable row level security;
create policy inventory_stocktakes_owner_read on public.inventory_stocktakes
  for select to authenticated using (
    (select private.has_farm_permission('inventory.view'))
  );
create policy inventory_stocktake_lines_owner_read on public.inventory_stocktake_lines
  for select to authenticated using (
    (select private.has_farm_permission('inventory.view'))
  );
create policy inventory_stocktakes_demo_read on public.inventory_stocktakes
  for select to anon using ((select private.demo_access_enabled()));
create policy inventory_stocktake_lines_demo_read on public.inventory_stocktake_lines
  for select to anon using ((select private.demo_access_enabled()));
revoke all on public.inventory_stocktakes, public.inventory_stocktake_lines from public, anon, authenticated;
grant select on public.inventory_stocktakes, public.inventory_stocktake_lines to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select on public.inventory_stocktakes, public.inventory_stocktake_lines to anon;
  end if;
end $$;

create trigger subscription_write_guard before insert or update or delete on public.inventory_stocktakes
  for each row execute function private.guard_subscription_write();
create trigger subscription_write_guard before insert or update or delete on public.inventory_stocktake_lines
  for each row execute function private.guard_subscription_write();

create function public.inventory_stocktakes_page(p_limit integer default 20, p_offset integer default 0)
returns table (
  id uuid, snapshot_date date, status text, started_at timestamptz, finalized_at timestamptz,
  item_count bigint, counted_count bigint, variance_count bigint, adjustment_count bigint,
  matched_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.has_farm_permission('inventory.view') then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 or p_offset is null or p_offset < 0 then
    raise exception 'INVENTORY_STOCKTAKE_PAGE_INVALID' using errcode = 'P0001';
  end if;
  return query
  with session_page as materialized (
    select s.id, s.snapshot_date, s.status, s.started_at, s.finalized_at, count(*) over () matched_count
    from public.inventory_stocktakes s
    order by (s.status = 'draft') desc, s.started_at desc, s.id desc
    limit p_limit offset p_offset
  ), line_counts as (
    select l.stocktake_id, count(*) item_count, count(l.counted_quantity) counted_count,
      count(*) filter (where l.counted_quantity is not null and l.counted_quantity <> l.expected_quantity) variance_count,
      count(l.movement_id) adjustment_count
    from public.inventory_stocktake_lines l join session_page p on p.id = l.stocktake_id
    group by l.stocktake_id
  )
  select p.id, p.snapshot_date, p.status, p.started_at, p.finalized_at,
    coalesce(c.item_count, 0), coalesce(c.counted_count, 0), coalesce(c.variance_count, 0),
    coalesce(c.adjustment_count, 0), p.matched_count
  from session_page p left join line_counts c on c.stocktake_id = p.id
  order by (p.status = 'draft') desc, p.started_at desc, p.id desc;
end $$;
revoke all on function public.inventory_stocktakes_page(integer, integer) from public, anon, authenticated;
grant execute on function public.inventory_stocktakes_page(integer, integer) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.inventory_stocktakes_page(integer, integer) to anon;
  end if;
end $$;

create function public.inventory_stocktake_lines(
  p_stocktake_id uuid, p_search text default null, p_limit integer default 50, p_offset integer default 0
)
returns table (
  line_id uuid, item_id uuid, item_name text, base_unit text, expected_quantity numeric,
  counted_quantity numeric, variance numeric, reason text, movement_id uuid,
  matched_count bigint, total_count bigint, counted_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.has_farm_permission('inventory.view') then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_stocktake_id is null or p_limit is null or p_limit < 1 or p_limit > 500
     or p_offset is null or p_offset < 0 or char_length(coalesce(p_search, '')) > 100 then
    raise exception 'INVENTORY_STOCKTAKE_PAGE_INVALID' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.inventory_stocktakes s where s.id = p_stocktake_id) then
    raise exception 'INVENTORY_STOCKTAKE_NOT_FOUND' using errcode = 'P0001';
  end if;
  return query
  with line_rows as materialized (
    select l.id, l.item_id, i.name, i.base_unit, l.expected_quantity, l.counted_quantity,
      l.counted_quantity - l.expected_quantity as variance, l.reason, l.movement_id
    from public.inventory_stocktake_lines l
    join public.inventory_items i on i.id = l.item_id
    where l.stocktake_id = p_stocktake_id
      and (nullif(btrim(p_search), '') is null or i.name ilike '%' || btrim(p_search) || '%')
  ), all_counts as (
    select count(*)::bigint total_count,
      count(*) filter (where l.counted_quantity is not null)::bigint counted_count
    from public.inventory_stocktake_lines l where l.stocktake_id = p_stocktake_id
  )
  select r.id, r.item_id, r.name, r.base_unit, r.expected_quantity, r.counted_quantity,
    r.variance, r.reason, r.movement_id, count(*) over (), c.total_count, c.counted_count
  from line_rows r cross join all_counts c
  order by r.name, r.item_id
  limit p_limit offset p_offset;
end $$;
revoke all on function public.inventory_stocktake_lines(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.inventory_stocktake_lines(uuid, text, integer, integer) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.inventory_stocktake_lines(uuid, text, integer, integer) to anon;
  end if;
end $$;

create function public.create_inventory_stocktake(p_request_id uuid, p_snapshot_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_payload jsonb;
  v_saved jsonb;
  v_count integer;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.has_farm_permission('inventory.edit') then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_request_id is null then raise exception 'INVENTORY_REQUEST_REQUIRED' using errcode = 'P0001'; end if;
  if p_snapshot_date is null or p_snapshot_date <> public.farm_today() then
    raise exception 'INVENTORY_STOCKTAKE_DATE_INVALID' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('inventory-stocktake:' || p_request_id::text));
  v_payload := jsonb_build_object('operation', 'stocktake.create', 'snapshot_date', p_snapshot_date);
  select id, request_payload into v_id, v_saved
  from public.inventory_stocktakes where request_id = p_request_id for update;
  if v_id is not null then
    if v_saved <> v_payload then raise exception 'INVENTORY_REQUEST_CHANGED' using errcode = 'P0001'; end if;
    return v_id;
  end if;
  if exists (select 1 from public.inventory_stocktakes where status = 'draft') then
    raise exception 'INVENTORY_STOCKTAKE_DRAFT_EXISTS' using errcode = 'P0001';
  end if;
  -- Inventory write RPCs lock the item row. Lock every active item before the
  -- snapshot so a movement cannot slip between the expected balance and its
  -- movement-sequence high-water mark.
  lock table public.inventory_items in share mode;
  perform i.id from public.inventory_items i where i.active order by i.id for update;
  insert into public.inventory_stocktakes(request_id, request_payload, snapshot_date, created_by)
  values (p_request_id, v_payload, p_snapshot_date, auth.uid()) returning id into v_id;
  insert into public.inventory_stocktake_lines(stocktake_id, item_id, expected_quantity, movement_high_water)
  select v_id, i.id, greatest(coalesce(sum(m.quantity_delta) filter (where m.movement_date <= p_snapshot_date), 0), 0),
    coalesce(max(m.movement_seq), 0)
  from public.inventory_items i
  left join public.inventory_movements m on m.item_id = i.id
  where i.active
  group by i.id;
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'INVENTORY_STOCKTAKE_NO_ITEMS' using errcode = 'P0001'; end if;
  return v_id;
exception when unique_violation then
  if exists (select 1 from public.inventory_stocktakes where status = 'draft') then
    raise exception 'INVENTORY_STOCKTAKE_DRAFT_EXISTS' using errcode = 'P0001';
  end if;
  raise;
end $$;
revoke all on function public.create_inventory_stocktake(uuid, date) from public, anon, authenticated;
grant execute on function public.create_inventory_stocktake(uuid, date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.create_inventory_stocktake(uuid, date) to anon;
  end if;
end $$;

create function public.save_inventory_stocktake_counts(p_stocktake_id uuid, p_counts jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_count integer;
  v_saved integer := 0;
  v_row record;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.has_farm_permission('inventory.edit') then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_stocktake_id is null or p_counts is null or jsonb_typeof(p_counts) <> 'array' then
    raise exception 'INVENTORY_STOCKTAKE_COUNTS_INVALID' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_counts) < 1 or jsonb_array_length(p_counts) > 50 then
    raise exception 'INVENTORY_STOCKTAKE_COUNTS_INVALID' using errcode = 'P0001';
  end if;
  select status into v_status from public.inventory_stocktakes where id = p_stocktake_id for update;
  if not found then raise exception 'INVENTORY_STOCKTAKE_NOT_FOUND' using errcode = 'P0001'; end if;
  if v_status <> 'draft' then raise exception 'INVENTORY_STOCKTAKE_NOT_DRAFT' using errcode = 'P0001'; end if;
  select count(*) into v_count from jsonb_to_recordset(p_counts) as x(line_id uuid, counted_quantity numeric, reason text);
  if v_count <> jsonb_array_length(p_counts)
     or (select count(distinct x.line_id) from jsonb_to_recordset(p_counts) as x(line_id uuid, counted_quantity numeric, reason text)) <> v_count then
    raise exception 'INVENTORY_STOCKTAKE_COUNTS_INVALID' using errcode = 'P0001';
  end if;
  for v_row in select * from jsonb_to_recordset(p_counts) as x(line_id uuid, counted_quantity numeric, reason text)
  loop
    if v_row.line_id is null or v_row.counted_quantity < 0
       or v_row.counted_quantity > 99999999.999999
       or v_row.counted_quantity <> round(v_row.counted_quantity, 6)
       or char_length(coalesce(v_row.reason, '')) > 500 then
      raise exception 'INVENTORY_STOCKTAKE_COUNTS_INVALID' using errcode = 'P0001';
    end if;
    update public.inventory_stocktake_lines
    set counted_quantity = v_row.counted_quantity,
      reason = case when v_row.counted_quantity is null then null else nullif(btrim(v_row.reason), '') end
    where id = v_row.line_id and stocktake_id = p_stocktake_id;
    if not found then raise exception 'INVENTORY_STOCKTAKE_LINE_INVALID' using errcode = 'P0001'; end if;
    v_saved := v_saved + 1;
  end loop;
  return v_saved;
end $$;
revoke all on function public.save_inventory_stocktake_counts(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_inventory_stocktake_counts(uuid, jsonb) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.save_inventory_stocktake_counts(uuid, jsonb) to anon;
  end if;
end $$;

create function public.finalize_inventory_stocktake(p_stocktake_id uuid, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_take public.inventory_stocktakes;
  v_line record;
  v_movement uuid;
  v_adjustment_count integer := 0;
  v_result jsonb;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.has_farm_permission('inventory.edit') then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_stocktake_id is null or p_request_id is null then
    raise exception 'INVENTORY_REQUEST_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_take from public.inventory_stocktakes where id = p_stocktake_id for update;
  if not found then raise exception 'INVENTORY_STOCKTAKE_NOT_FOUND' using errcode = 'P0001'; end if;
  if v_take.status = 'finalized' then
    if v_take.finalize_request_id = p_request_id then return v_take.result; end if;
    raise exception 'INVENTORY_STOCKTAKE_ALREADY_FINALIZED' using errcode = 'P0001';
  end if;
  if v_take.status <> 'draft' then raise exception 'INVENTORY_STOCKTAKE_NOT_DRAFT' using errcode = 'P0001'; end if;
  if v_take.snapshot_date <> public.farm_today() then
    raise exception 'INVENTORY_STOCKTAKE_DATE_INVALID' using errcode = 'P0001';
  end if;
  -- Serialize with ordinary item writes, then reject a count if any movement
  -- happened during the counting window or an active item was added meanwhile.
  lock table public.inventory_items in share mode;
  perform i.id from public.inventory_items i where i.active order by i.id for update;
  if exists (
    select 1 from public.inventory_items i
    left join public.inventory_stocktake_lines l on l.stocktake_id = v_take.id and l.item_id = i.id
    where i.active and l.id is null
  ) or exists (
    select 1 from public.inventory_stocktake_lines l
    join public.inventory_items i on i.id = l.item_id
    where l.stocktake_id = v_take.id and not i.active
  ) or exists (
    select 1 from public.inventory_stocktake_lines l
    join public.inventory_movements m on m.item_id = l.item_id
      and (m.movement_seq > l.movement_high_water or m.created_at > v_take.started_at)
    where l.stocktake_id = v_take.id
  ) then
    raise exception 'INVENTORY_STOCKTAKE_STALE' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.inventory_stocktake_lines where stocktake_id = v_take.id and counted_quantity is null) then
    raise exception 'INVENTORY_STOCKTAKE_COUNTS_MISSING' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.inventory_stocktake_lines
    where stocktake_id = v_take.id and counted_quantity <> expected_quantity
      and length(coalesce(nullif(btrim(reason), ''), '')) < 3) then
    raise exception 'INVENTORY_STOCKTAKE_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  for v_line in
    select l.*, i.base_unit from public.inventory_stocktake_lines l
    join public.inventory_items i on i.id = l.item_id
    where l.stocktake_id = v_take.id and l.counted_quantity <> l.expected_quantity
    order by l.item_id
  loop
    v_movement := private.record_inventory_adjustment_core(
      gen_random_uuid(), v_line.item_id, abs(v_line.counted_quantity - v_line.expected_quantity),
      v_line.base_unit, (case when v_line.counted_quantity > v_line.expected_quantity then 1 else -1 end)::smallint,
      v_take.snapshot_date, 'adjustment', v_line.reason,
      'Stock take ' || v_take.id::text, null, null, null
    );
    update public.inventory_stocktake_lines set movement_id = v_movement where id = v_line.id;
    v_adjustment_count := v_adjustment_count + 1;
  end loop;
  v_result := jsonb_build_object(
    'stocktake_id', v_take.id, 'snapshot_date', v_take.snapshot_date,
    'item_count', (select count(*) from public.inventory_stocktake_lines where stocktake_id = v_take.id),
    'adjustment_count', v_adjustment_count,
    'variance_count', (select count(*) from public.inventory_stocktake_lines
      where stocktake_id = v_take.id and counted_quantity <> expected_quantity),
    'money_effect', false
  );
  update public.inventory_stocktakes set status = 'finalized', finalized_at = clock_timestamp(),
    finalized_by = auth.uid(), finalize_request_id = p_request_id, result = v_result
  where id = v_take.id;
  return v_result;
end $$;
revoke all on function public.finalize_inventory_stocktake(uuid, uuid) from public, anon, authenticated;
grant execute on function public.finalize_inventory_stocktake(uuid, uuid) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.finalize_inventory_stocktake(uuid, uuid) to anon;
  end if;
end $$;

create function public.cancel_inventory_stocktake(p_stocktake_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.has_farm_permission('inventory.edit') then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501';
  end if;
  select status into v_status from public.inventory_stocktakes where id = p_stocktake_id for update;
  if not found then raise exception 'INVENTORY_STOCKTAKE_NOT_FOUND' using errcode = 'P0001'; end if;
  if v_status = 'cancelled' then return true; end if;
  if v_status <> 'draft' then raise exception 'INVENTORY_STOCKTAKE_NOT_DRAFT' using errcode = 'P0001'; end if;
  update public.inventory_stocktakes set status = 'cancelled', cancelled_at = clock_timestamp(), cancelled_by = auth.uid()
  where id = p_stocktake_id;
  return true;
end $$;
revoke all on function public.cancel_inventory_stocktake(uuid) from public, anon, authenticated;
grant execute on function public.cancel_inventory_stocktake(uuid) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.cancel_inventory_stocktake(uuid) to anon;
  end if;
end $$;
