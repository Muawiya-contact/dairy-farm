-- Inventory lots are immutable receipts. Usage and adjustments carry signed
-- lot allocations, so the append-only movement ledger remains authoritative.
alter table public.settings
  add column if not exists inventory_expiry_warning_days integer not null default 30;
alter table public.settings
  add constraint settings_inventory_expiry_warning_days_check
  check (inventory_expiry_warning_days between 1 and 180);

create table public.inventory_lots (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  received_date date not null,
  batch_code text,
  expiry_date date,
  is_legacy boolean not null default false,
  source_movement_id uuid unique references public.inventory_movements(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  constraint inventory_lots_code_length check (batch_code is null or char_length(btrim(batch_code)) between 1 and 100),
  constraint inventory_lots_expiry_after_receipt check (expiry_date is null or expiry_date >= received_date),
  constraint inventory_lots_legacy_shape check (not is_legacy or (batch_code is null and expiry_date is null))
);
create index inventory_lots_item_expiry_idx
  on public.inventory_lots(item_id, expiry_date, received_date, id);
create index inventory_lots_expiry_idx
  on public.inventory_lots(expiry_date, item_id) where expiry_date is not null;

create table public.inventory_lot_allocations (
  id uuid primary key default gen_random_uuid(),
  movement_id uuid not null references public.inventory_movements(id) on delete restrict,
  lot_id uuid not null references public.inventory_lots(id) on delete restrict,
  quantity_delta numeric(14,6) not null check (quantity_delta <> 0),
  created_at timestamptz not null default clock_timestamp(),
  unique (movement_id, lot_id)
);
create index inventory_lot_allocations_lot_movement_idx on public.inventory_lot_allocations(lot_id, movement_id);

create table public.inventory_lot_reclassifications (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  from_lot_id uuid not null references public.inventory_lots(id) on delete restrict,
  to_lot_id uuid not null references public.inventory_lots(id) on delete restrict,
  movement_date date not null,
  movement_seq bigint not null unique default nextval('public.inventory_movement_seq'),
  quantity numeric(14,6) not null check (quantity > 0),
  request_id uuid not null unique,
  request_payload jsonb not null,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  check (from_lot_id <> to_lot_id)
);
create index inventory_lot_reclassifications_from_idx on public.inventory_lot_reclassifications(from_lot_id, movement_date, movement_seq);
create index inventory_lot_reclassifications_to_idx on public.inventory_lot_reclassifications(to_lot_id, movement_date, movement_seq);

alter table public.inventory_lots enable row level security;
alter table public.inventory_lot_allocations enable row level security;
alter table public.inventory_lot_reclassifications enable row level security;
revoke all on public.inventory_lots, public.inventory_lot_allocations, public.inventory_lot_reclassifications from public, anon, authenticated;

create function public.inventory_lot_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'INVENTORY_LOT_IMMUTABLE: record an audited lot allocation instead' using errcode = 'P0001';
end $$;
revoke all on function public.inventory_lot_immutable() from public, anon, authenticated;
create trigger inventory_lots_immutable before update or delete on public.inventory_lots
  for each row execute function public.inventory_lot_immutable();
create trigger inventory_lot_allocations_immutable before update or delete on public.inventory_lot_allocations
  for each row execute function public.inventory_lot_immutable();
create trigger inventory_lot_reclassifications_immutable before update or delete on public.inventory_lot_reclassifications
  for each row execute function public.inventory_lot_immutable();

create trigger subscription_write_guard before insert on public.inventory_lots
  for each row execute function private.guard_subscription_write();
create trigger subscription_write_guard before insert on public.inventory_lot_allocations
  for each row execute function private.guard_subscription_write();
create trigger subscription_write_guard before insert on public.inventory_lot_reclassifications
  for each row execute function private.guard_subscription_write();
create trigger inventory_lot_reclassifications_month_lock before insert on public.inventory_lot_reclassifications
  for each row execute function public.trg_month_lock('movement_date');

create table private.inventory_alert_episodes (
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  alert_kind text not null check (alert_kind in ('low_stock', 'expiry_soon', 'expired_stock')),
  episode_number bigint not null default 0 check (episode_number >= 0),
  active boolean not null default false,
  started_at timestamptz,
  closed_at timestamptz,
  primary key (item_id, alert_kind),
  check ((active and started_at is not null and closed_at is null) or (not active and closed_at is not null or not active and started_at is null))
);
create table private.inventory_alert_seen (
  user_id uuid not null references auth.users(id) on delete cascade,
  alert_id text not null check (char_length(alert_id) between 1 and 200),
  seen_at timestamptz not null default clock_timestamp(),
  primary key (user_id, alert_id)
);
create index inventory_alert_seen_prune_idx on private.inventory_alert_seen(user_id, seen_at desc);
revoke all on private.inventory_alert_episodes, private.inventory_alert_seen from public, anon, authenticated;

create function private.inventory_lot_balance_at(p_lot_id uuid, p_as_of date, p_before_seq bigint default null)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(events.delta), 0)::numeric
  from (
    select a.quantity_delta as delta
    from public.inventory_lot_allocations a
    join public.inventory_movements m on m.id = a.movement_id
    where a.lot_id = p_lot_id and m.movement_date <= p_as_of
      and (p_before_seq is null or m.movement_date < p_as_of or m.movement_seq < p_before_seq)
    union all
    select case when r.from_lot_id = p_lot_id then -r.quantity else r.quantity end
    from public.inventory_lot_reclassifications r
    where (r.from_lot_id = p_lot_id or r.to_lot_id = p_lot_id)
      and r.movement_date <= p_as_of
      and (p_before_seq is null or r.movement_date < p_as_of or r.movement_seq < p_before_seq)
  ) events
$$;
revoke all on function private.inventory_lot_balance_at(uuid, date, bigint) from public, anon, authenticated;

create function private.allocate_inventory_movement_lots(p_movement public.inventory_movements, p_allow_expired boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_remaining numeric(14,6);
  v_take numeric(14,6);
  v_total numeric(14,6);
  v_lot record;
  v_choice record;
  v_selected jsonb := p_movement.request_payload -> 'lot_allocations';
  v_restore jsonb := p_movement.request_payload -> 'lot_restore_allocations';
  v_lot_id uuid;
  v_quantity numeric(14,6);
begin
  if p_movement.quantity_delta > 0 then
    if v_restore is not null and jsonb_typeof(v_restore) = 'array' then
      select coalesce(sum((part ->> 'quantity')::numeric), 0)::numeric(14,6)
        into v_total from jsonb_array_elements(v_restore) part;
      if v_total <> p_movement.quantity_delta then
        raise exception 'INVENTORY_FEED_LOT_RESTORE_FAILED' using errcode = 'P0001';
      end if;
      for v_choice in select (part ->> 'lot_id')::uuid as lot_id,
        (part ->> 'quantity')::numeric(14,6) as quantity from jsonb_array_elements(v_restore) part
      loop
        if v_choice.quantity <= 0 or not exists (
          select 1 from public.inventory_lots l where l.id = v_choice.lot_id
            and l.item_id = p_movement.item_id and l.received_date <= p_movement.movement_date
        ) then
          raise exception 'INVENTORY_FEED_LOT_RESTORE_FAILED' using errcode = 'P0001';
        end if;
        insert into public.inventory_lot_allocations(movement_id, lot_id, quantity_delta)
        values (p_movement.id, v_choice.lot_id, v_choice.quantity);
      end loop;
    else
      insert into public.inventory_lots(item_id, received_date, batch_code, expiry_date, is_legacy, source_movement_id, created_by)
      values (p_movement.item_id, p_movement.movement_date, nullif(btrim(p_movement.batch_code), ''),
        p_movement.expiry_date,
        nullif(btrim(p_movement.batch_code), '') is null and p_movement.expiry_date is null,
        p_movement.id, p_movement.actor_id);
      insert into public.inventory_lot_allocations(movement_id, lot_id, quantity_delta)
      select p_movement.id, id, p_movement.quantity_delta from public.inventory_lots where source_movement_id = p_movement.id;
    end if;
  elsif p_movement.quantity_delta < 0 then
    v_remaining := -p_movement.quantity_delta;
    if v_selected is not null and jsonb_typeof(v_selected) <> 'array' then
      raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode = 'P0001';
    end if;
    if v_selected is not null and jsonb_typeof(v_selected) = 'array' then
      select coalesce(sum((part ->> 'quantity')::numeric), 0)::numeric(14,6),
        count(*)::int, count(distinct (part ->> 'lot_id'))::int
      into v_total, v_take, v_quantity from jsonb_array_elements(v_selected) part;
      if v_total <> v_remaining or v_take = 0 or v_take <> v_quantity then
        raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode = 'P0001';
      end if;
      for v_choice in select (part ->> 'lot_id')::uuid as lot_id,
        (part ->> 'quantity')::numeric(14,6) as quantity from jsonb_array_elements(v_selected) part
      loop
        select l.*, private.inventory_lot_balance_at(l.id, p_movement.movement_date, p_movement.movement_seq) as balance
          into v_lot from public.inventory_lots l
          where l.id = v_choice.lot_id and l.item_id = p_movement.item_id
            and l.received_date <= p_movement.movement_date for update;
        if not found then raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode = 'P0001'; end if;
        if v_choice.quantity is null or v_choice.quantity <= 0 or v_lot.balance < v_choice.quantity then
          raise exception 'INVENTORY_LOT_INSUFFICIENT' using errcode = 'P0001';
        end if;
        if not p_allow_expired and v_lot.expiry_date is not null and v_lot.expiry_date < p_movement.movement_date then
          raise exception 'INVENTORY_LOT_EXPIRED' using errcode = 'P0001';
        end if;
        insert into public.inventory_lot_allocations(movement_id, lot_id, quantity_delta)
        values (p_movement.id, v_lot.id, -v_choice.quantity);
        v_remaining := v_remaining - v_choice.quantity;
      end loop;
    else
      for v_lot in
        select l.id, l.expiry_date, l.is_legacy, l.received_date, b.balance
        from public.inventory_lots l
        cross join lateral (select private.inventory_lot_balance_at(l.id, p_movement.movement_date, p_movement.movement_seq) as balance) b
        where l.item_id = p_movement.item_id and l.received_date <= p_movement.movement_date
          and b.balance > 0
          and (p_allow_expired or l.expiry_date is null or l.expiry_date >= p_movement.movement_date)
        order by l.is_legacy,
          case when p_allow_expired and l.expiry_date < p_movement.movement_date then 0 else 1 end,
          (l.expiry_date is null), l.expiry_date, l.received_date, l.id
      loop
        exit when v_remaining <= 0;
        v_take := least(v_remaining, v_lot.balance);
        insert into public.inventory_lot_allocations(movement_id, lot_id, quantity_delta)
        values (p_movement.id, v_lot.id, -v_take);
        v_remaining := v_remaining - v_take;
      end loop;
    end if;
    if v_remaining > 0 then raise exception 'INVENTORY_LOT_INSUFFICIENT' using errcode = 'P0001'; end if;
  else
    raise exception 'INVENTORY_LOT_MOVEMENT_INVALID' using errcode = 'P0001';
  end if;

  if exists (
    with lot_events as (
      select a.lot_id, m.movement_date as event_date, m.movement_seq as event_seq, a.quantity_delta as delta
      from public.inventory_lot_allocations a join public.inventory_movements m on m.id = a.movement_id
      where m.item_id = p_movement.item_id
      union all
      select r.from_lot_id, r.movement_date, r.movement_seq, -r.quantity from public.inventory_lot_reclassifications r where r.item_id = p_movement.item_id
      union all
      select r.to_lot_id, r.movement_date, r.movement_seq, r.quantity from public.inventory_lot_reclassifications r where r.item_id = p_movement.item_id
    ), balances as (
      select sum(delta) over (partition by lot_id order by event_date, event_seq rows between unbounded preceding and current row) as balance
      from lot_events
    ) select 1 from balances where balance < 0
  ) then raise exception 'INVENTORY_LOT_HISTORICAL_NEGATIVE' using errcode = 'P0001'; end if;
end $$;
revoke all on function private.allocate_inventory_movement_lots(public.inventory_movements, boolean) from public, anon, authenticated;

create function private.inventory_lot_movement_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.allocate_inventory_movement_lots(new, new.movement_type = 'wastage');
  return new;
end $$;
revoke all on function private.inventory_lot_movement_after_insert() from public, anon, authenticated;

-- Backfill every historic receipt first, then allocate old issues chronologically.
insert into public.inventory_lots(item_id, received_date, batch_code, expiry_date, is_legacy, source_movement_id, created_by)
select m.item_id, m.movement_date, nullif(btrim(m.batch_code), ''), m.expiry_date,
  nullif(btrim(m.batch_code), '') is null and m.expiry_date is null,
  m.id, m.actor_id
from public.inventory_movements m where m.quantity_delta > 0;
insert into public.inventory_lot_allocations(movement_id, lot_id, quantity_delta)
select m.id, l.id, m.quantity_delta
from public.inventory_movements m join public.inventory_lots l on l.source_movement_id = m.id
where m.quantity_delta > 0;
do $$ declare v_movement public.inventory_movements; begin
  for v_movement in select * from public.inventory_movements where quantity_delta < 0 order by movement_date, movement_seq loop
    perform private.allocate_inventory_movement_lots(v_movement, true);
  end loop;
end $$;
create trigger inventory_movements_allocate_lots after insert on public.inventory_movements
  for each row execute function private.inventory_lot_movement_after_insert();

create function public.inventory_lot_balances(p_item_id uuid default null, p_as_of date default null)
returns table (
  lot_id uuid, item_id uuid, item_name text, category_id uuid, category_name text, base_unit text,
  received_date date, batch_code text, expiry_date date, is_legacy boolean,
  received_quantity numeric, remaining_quantity numeric, usable_quantity numeric, expired_quantity numeric,
  minimum_stock numeric, alert_status text
)
language plpgsql stable security definer set search_path = '' as $$
declare v_day date := coalesce(p_as_of, public.farm_today()); v_warning integer;
begin
  if not (private.has_farm_permission('inventory.view') or private.demo_access_enabled()) then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_day is null or v_day > public.farm_today() then raise exception 'INVENTORY_DATE_INVALID' using errcode = 'P0001'; end if;
  select inventory_expiry_warning_days into v_warning from public.settings where id = 1;
  return query
  select l.id, i.id, i.name, i.category_id, c.name, i.base_unit, l.received_date, l.batch_code,
    l.expiry_date, l.is_legacy,
    coalesce(src.quantity_delta, incoming.quantity, 0)::numeric,
    balance.remaining::numeric,
    case when l.expiry_date is null or l.expiry_date >= v_day then balance.remaining else 0 end::numeric,
    case when l.expiry_date is not null and l.expiry_date < v_day then balance.remaining else 0 end::numeric,
    i.minimum_stock,
    case when l.expiry_date is not null and l.expiry_date < v_day then 'expired'
      when l.expiry_date is not null and l.expiry_date <= v_day + v_warning then 'expiring_soon'
      when l.is_legacy then 'purana' else 'available' end
  from public.inventory_lots l
  join public.inventory_items i on i.id = l.item_id
  join public.inventory_categories c on c.id = i.category_id
  left join public.inventory_movements src on src.id = l.source_movement_id
  left join lateral (select sum(r.quantity)::numeric as quantity from public.inventory_lot_reclassifications r where r.to_lot_id = l.id and r.movement_date <= v_day) incoming on true
  cross join lateral (select private.inventory_lot_balance_at(l.id, v_day) as remaining) balance
  where l.received_date <= v_day and balance.remaining > 0 and (p_item_id is null or i.id = p_item_id)
  order by i.active desc, i.name, (l.expiry_date is null), l.expiry_date, l.received_date, l.id;
end $$;
revoke all on function public.inventory_lot_balances(uuid, date) from public, anon, authenticated;
grant execute on function public.inventory_lot_balances(uuid, date) to authenticated;
do $$ begin if (select enabled from private.demo_access where id = 1) then grant execute on function public.inventory_lot_balances(uuid, date) to anon; end if; end $$;

create function public.assign_legacy_stock_to_lot(
  p_request_id uuid, p_legacy_lot_id uuid, p_quantity numeric, p_batch_code text, p_expiry_date date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_item_id uuid; v_base_unit text; v_new_lot uuid; v_seq bigint; v_payload jsonb; v_saved jsonb;
  v_balance numeric(14,6); v_existing public.inventory_lot_reclassifications;
begin
  if not (private.has_farm_permission('inventory.edit') or private.demo_access_enabled()) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_request_id is null then raise exception 'INVENTORY_REQUEST_REQUIRED' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext(p_request_id::text));
  v_payload := jsonb_build_object('operation','legacy.reclassify','legacy_lot_id',p_legacy_lot_id,
    'quantity',p_quantity,'batch_code',nullif(btrim(p_batch_code),''),'expiry_date',p_expiry_date,'date',public.farm_today());
  select * into v_existing from public.inventory_lot_reclassifications where request_id = p_request_id for update;
  if found then
    v_payload := jsonb_build_object('operation','legacy.reclassify','legacy_lot_id',p_legacy_lot_id,
      'quantity',p_quantity,'batch_code',nullif(btrim(p_batch_code),''),'expiry_date',p_expiry_date,'date',v_existing.movement_date);
    if v_existing.request_payload <> v_payload then raise exception 'INVENTORY_REQUEST_CHANGED' using errcode = 'P0001'; end if;
    return v_existing.to_lot_id;
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity <> round(p_quantity,6)
     or nullif(btrim(p_batch_code),'') is null or char_length(btrim(p_batch_code)) > 100
     or (p_expiry_date is not null and p_expiry_date < public.farm_today()) then
    raise exception 'INVENTORY_LOT_ASSIGNMENT_INVALID' using errcode = 'P0001';
  end if;
  select item_id into v_item_id from public.inventory_lots where id = p_legacy_lot_id and is_legacy for update;
  if not found then raise exception 'INVENTORY_LEGACY_LOT_UNAVAILABLE' using errcode = 'P0001'; end if;
  select base_unit into v_base_unit from public.inventory_items where id = v_item_id for update;
  v_seq := nextval('public.inventory_movement_seq');
  v_balance := private.inventory_lot_balance_at(p_legacy_lot_id, public.farm_today(), v_seq);
  if p_quantity > v_balance then raise exception 'INVENTORY_LOT_INSUFFICIENT' using errcode = 'P0001'; end if;
  insert into public.inventory_lots(item_id,received_date,batch_code,expiry_date,is_legacy,created_by)
    values(v_item_id,(select received_date from public.inventory_lots where id=p_legacy_lot_id),btrim(p_batch_code),p_expiry_date,false,auth.uid()) returning id into v_new_lot;
  insert into public.inventory_lot_reclassifications(item_id,from_lot_id,to_lot_id,movement_date,movement_seq,quantity,request_id,request_payload,actor_id)
    values(v_item_id,p_legacy_lot_id,v_new_lot,public.farm_today(),v_seq,p_quantity,p_request_id,v_payload,auth.uid());
  if exists (
    with events as (
      select a.lot_id,m.movement_date,m.movement_seq,a.quantity_delta delta from public.inventory_lot_allocations a join public.inventory_movements m on m.id=a.movement_id where m.item_id=v_item_id
      union all select r.from_lot_id,r.movement_date,r.movement_seq,-r.quantity from public.inventory_lot_reclassifications r where r.item_id=v_item_id
      union all select r.to_lot_id,r.movement_date,r.movement_seq,r.quantity from public.inventory_lot_reclassifications r where r.item_id=v_item_id
    ), balances as (select sum(delta) over(partition by lot_id order by movement_date,movement_seq rows between unbounded preceding and current row) balance from events)
    select 1 from balances where balance < 0
  ) then raise exception 'INVENTORY_LOT_HISTORICAL_NEGATIVE' using errcode = 'P0001'; end if;
  return v_new_lot;
end $$;
revoke all on function public.assign_legacy_stock_to_lot(uuid,uuid,numeric,text,date) from public,anon,authenticated;
grant execute on function public.assign_legacy_stock_to_lot(uuid,uuid,numeric,text,date) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.assign_legacy_stock_to_lot(uuid,uuid,numeric,text,date) to anon; end if; end $$;

create function public.create_inventory_item_with_opening_lot(
  p_request_id uuid, p_name text, p_category_id uuid, p_base_unit text, p_item_type text,
  p_minimum_stock numeric, p_opening_quantity numeric default 0, p_opening_unit text default null,
  p_opening_date date default null, p_batch_code text default null, p_expiry_date date default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_movement_id uuid; v_lot_id uuid; v_qty numeric(14,6); v_request uuid;
begin
  if p_opening_quantity = 0 and (nullif(btrim(p_batch_code),'') is not null or p_expiry_date is not null) then
    raise exception 'INVENTORY_LOT_ASSIGNMENT_INVALID' using errcode='P0001';
  end if;
  v_id := public.create_inventory_item_once(p_request_id,p_name,p_category_id,p_base_unit,p_item_type,
    p_minimum_stock,p_opening_quantity,p_opening_unit,p_opening_date);
  if p_opening_quantity > 0 and nullif(btrim(p_batch_code),'') is not null then
    select id, quantity_delta into v_movement_id,v_qty from public.inventory_movements
      where request_id=p_request_id and movement_type='opening';
    select id into v_lot_id from public.inventory_lots where source_movement_id=v_movement_id and is_legacy;
    v_request := (substr(md5(p_request_id::text||':opening-lot'),1,8)||'-'||substr(md5(p_request_id::text||':opening-lot'),9,4)||'-'||substr(md5(p_request_id::text||':opening-lot'),13,4)||'-'||substr(md5(p_request_id::text||':opening-lot'),17,4)||'-'||substr(md5(p_request_id::text||':opening-lot'),21,12))::uuid;
    perform public.assign_legacy_stock_to_lot(v_request,v_lot_id,v_qty,btrim(p_batch_code),p_expiry_date);
  elsif p_expiry_date is not null then
    raise exception 'INVENTORY_LOT_ASSIGNMENT_INVALID' using errcode='P0001';
  end if;
  return v_id;
end $$;
revoke all on function public.create_inventory_item_with_opening_lot(uuid,text,uuid,text,text,numeric,numeric,text,date,text,date) from public,anon,authenticated;
grant execute on function public.create_inventory_item_with_opening_lot(uuid,text,uuid,text,text,numeric,numeric,text,date,text,date) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.create_inventory_item_with_opening_lot(uuid,text,uuid,text,text,numeric,numeric,text,date,text,date) to anon; end if; end $$;

create function private.record_inventory_usage_core(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_movement_date date,
  p_purpose text,p_staff_id uuid,p_note text,p_lot_allocations jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_item public.inventory_items; v_payload jsonb; v_saved jsonb; v_movement_id uuid; v_delta numeric(14,6); v_before numeric(14,6); v_after numeric(14,6); v_seq bigint;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_request_id is null then raise exception 'INVENTORY_REQUEST_REQUIRED' using errcode='P0001'; end if;
  perform pg_advisory_xact_lock(hashtext(p_request_id::text));
  v_payload := jsonb_build_object('operation','usage','item_id',p_item_id,'quantity',p_quantity,'unit',p_unit,
    'date',p_movement_date,'purpose',nullif(btrim(p_purpose),''),'staff_id',p_staff_id,'note',nullif(btrim(p_note),''));
  if p_lot_allocations is not null then v_payload := v_payload || jsonb_build_object('lot_allocations',p_lot_allocations); end if;
  select id,request_payload into v_movement_id,v_saved from public.inventory_movements where request_id=p_request_id for update;
  if v_movement_id is not null then if v_saved<>v_payload then raise exception 'INVENTORY_REQUEST_CHANGED' using errcode='P0001'; end if; return v_movement_id; end if;
  if p_movement_date is null or p_movement_date>public.farm_today() or p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,6)
    or nullif(btrim(p_purpose),'') is null or char_length(coalesce(p_purpose,''))>300 or char_length(coalesce(p_note,''))>1000 then
    raise exception 'INVENTORY_USAGE_INVALID' using errcode='P0001'; end if;
  select * into v_item from public.inventory_items where id=p_item_id for update;
  if not found or not v_item.active then raise exception 'INVENTORY_ITEM_UNAVAILABLE' using errcode='P0001'; end if;
  if p_staff_id is not null and not exists(select 1 from public.staff where id=p_staff_id and active) then raise exception 'INVENTORY_STAFF_UNAVAILABLE' using errcode='P0001'; end if;
  v_delta := -public.inventory_convert_quantity(p_quantity,p_unit,v_item.base_unit);
  v_seq := nextval('public.inventory_movement_seq');
  select coalesce(sum(quantity_delta),0) into v_before from public.inventory_movements where item_id=p_item_id and (movement_date,movement_seq)<(p_movement_date,v_seq);
  v_after := v_before+v_delta;
  if v_after<0 then raise exception 'INVENTORY_INSUFFICIENT_STOCK' using errcode='P0001'; end if;
  v_movement_id:=gen_random_uuid();
  insert into public.inventory_movements(id,movement_seq,item_id,movement_date,movement_type,quantity_delta,entered_quantity,entered_unit,stock_unit,recorded_stock_before,recorded_stock_after,staff_id,purpose,note,actor_id,request_id,request_payload)
    values(v_movement_id,v_seq,p_item_id,p_movement_date,'usage',v_delta,p_quantity,p_unit,v_item.base_unit,v_before,v_after,p_staff_id,btrim(p_purpose),nullif(btrim(p_note),''),auth.uid(),p_request_id,v_payload);
  if exists(select 1 from (select sum(quantity_delta) over(order by movement_date,movement_seq) balance from public.inventory_movements where item_id=p_item_id) ledger where balance<0) then raise exception 'INVENTORY_INSUFFICIENT_STOCK' using errcode='P0001'; end if;
  return v_movement_id;
end $$;
revoke all on function private.record_inventory_usage_core(uuid,uuid,numeric,text,date,text,uuid,text,jsonb) from public,anon,authenticated;

create or replace function public.record_inventory_usage(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_movement_date date,
  p_purpose text,p_staff_id uuid default null,p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
begin return private.record_inventory_usage_core(p_request_id,p_item_id,p_quantity,p_unit,p_movement_date,p_purpose,p_staff_id,p_note,null); end $$;
create function public.record_inventory_usage_with_lots(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_movement_date date,
  p_purpose text,p_lot_allocations jsonb,p_staff_id uuid default null,p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
begin return private.record_inventory_usage_core(p_request_id,p_item_id,p_quantity,p_unit,p_movement_date,p_purpose,p_staff_id,p_note,p_lot_allocations); end $$;
revoke all on function public.record_inventory_usage_with_lots(uuid,uuid,numeric,text,date,text,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.record_inventory_usage_with_lots(uuid,uuid,numeric,text,date,text,jsonb,uuid,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.record_inventory_usage_with_lots(uuid,uuid,numeric,text,date,text,jsonb,uuid,text) to anon; end if; end $$;

create function private.record_inventory_adjustment_core(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_direction smallint,
  p_movement_date date,p_movement_type text,p_reason text,p_note text,p_lot_allocations jsonb,
  p_batch_code text,p_expiry_date date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_item public.inventory_items; v_payload jsonb; v_saved jsonb; v_movement_id uuid; v_delta numeric(14,6); v_before numeric(14,6); v_after numeric(14,6); v_seq bigint;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_request_id is null then raise exception 'INVENTORY_REQUEST_REQUIRED' using errcode='P0001'; end if;
  perform pg_advisory_xact_lock(hashtext(p_request_id::text));
  v_payload:=jsonb_build_object('operation','adjustment','item_id',p_item_id,'quantity',p_quantity,'unit',p_unit,'direction',p_direction,'date',p_movement_date,'movement_type',p_movement_type,'reason',nullif(btrim(p_reason),''),'note',nullif(btrim(p_note),''));
  if p_lot_allocations is not null then v_payload:=v_payload||jsonb_build_object('lot_allocations',p_lot_allocations); end if;
  if nullif(btrim(p_batch_code),'') is not null or p_expiry_date is not null then v_payload:=v_payload||jsonb_build_object('batch_code',nullif(btrim(p_batch_code),''),'expiry_date',p_expiry_date); end if;
  select id,request_payload into v_movement_id,v_saved from public.inventory_movements where request_id=p_request_id for update;
  if v_movement_id is not null then if v_saved<>v_payload then raise exception 'INVENTORY_REQUEST_CHANGED' using errcode='P0001'; end if; return v_movement_id; end if;
  if p_movement_date is null or p_movement_date>public.farm_today() or p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,6)
    or p_direction is null or p_direction not in(-1,1) or p_movement_type is null or p_movement_type not in('adjustment','wastage')
    or (p_movement_type='wastage' and p_direction<>-1) or length(coalesce(nullif(btrim(p_reason),''),''))<3 or char_length(coalesce(p_reason,''))>500
    or char_length(coalesce(p_note,''))>1000 or char_length(coalesce(p_batch_code,''))>100
    or (p_expiry_date is not null and (p_direction<0 or p_expiry_date<p_movement_date)) then
    raise exception 'INVENTORY_ADJUSTMENT_INVALID' using errcode='P0001'; end if;
  select * into v_item from public.inventory_items where id=p_item_id for update;
  if not found or not v_item.active then raise exception 'INVENTORY_ITEM_UNAVAILABLE' using errcode='P0001'; end if;
  v_delta:=p_direction*public.inventory_convert_quantity(p_quantity,p_unit,v_item.base_unit); v_seq:=nextval('public.inventory_movement_seq');
  select coalesce(sum(quantity_delta),0) into v_before from public.inventory_movements where item_id=p_item_id and (movement_date,movement_seq)<(p_movement_date,v_seq);
  v_after:=v_before+v_delta; if v_after<0 then raise exception 'INVENTORY_INSUFFICIENT_STOCK' using errcode='P0001'; end if;
  v_movement_id:=gen_random_uuid();
  insert into public.inventory_movements(id,movement_seq,item_id,movement_date,movement_type,quantity_delta,entered_quantity,entered_unit,stock_unit,recorded_stock_before,recorded_stock_after,batch_code,expiry_date,reason,note,actor_id,request_id,request_payload)
    values(v_movement_id,v_seq,p_item_id,p_movement_date,p_movement_type,v_delta,p_quantity,p_unit,v_item.base_unit,v_before,v_after,nullif(btrim(p_batch_code),''),p_expiry_date,btrim(p_reason),nullif(btrim(p_note),''),auth.uid(),p_request_id,v_payload);
  if exists(select 1 from (select sum(quantity_delta) over(order by movement_date,movement_seq) balance from public.inventory_movements where item_id=p_item_id) ledger where balance<0) then raise exception 'INVENTORY_INSUFFICIENT_STOCK' using errcode='P0001'; end if;
  return v_movement_id;
end $$;
revoke all on function private.record_inventory_adjustment_core(uuid,uuid,numeric,text,smallint,date,text,text,text,jsonb,text,date) from public,anon,authenticated;
create or replace function public.record_inventory_adjustment(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_direction smallint,
  p_movement_date date,p_movement_type text,p_reason text,p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
begin return private.record_inventory_adjustment_core(p_request_id,p_item_id,p_quantity,p_unit,p_direction,p_movement_date,p_movement_type,p_reason,p_note,null,null,null); end $$;
create function public.record_inventory_adjustment_with_lots(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_direction smallint,
  p_movement_date date,p_movement_type text,p_reason text,p_lot_allocations jsonb default null,
  p_batch_code text default null,p_expiry_date date default null,p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
begin return private.record_inventory_adjustment_core(p_request_id,p_item_id,p_quantity,p_unit,p_direction,p_movement_date,p_movement_type,p_reason,p_note,p_lot_allocations,p_batch_code,p_expiry_date); end $$;
revoke all on function public.record_inventory_adjustment_with_lots(uuid,uuid,numeric,text,smallint,date,text,text,jsonb,text,date,text) from public,anon,authenticated;
grant execute on function public.record_inventory_adjustment_with_lots(uuid,uuid,numeric,text,smallint,date,text,text,jsonb,text,date,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.record_inventory_adjustment_with_lots(uuid,uuid,numeric,text,smallint,date,text,text,jsonb,text,date,text) to anon; end if; end $$;

create function private.sync_inventory_alert_episodes() returns void
language plpgsql security definer set search_path = '' as $$
declare v_row record; v_state private.inventory_alert_episodes;
begin
  for v_row in
    with quantities as (
      select i.id item_id, i.active, i.minimum_stock,
        coalesce(sum(b.remaining_quantity),0)::numeric total,
        coalesce(sum(b.usable_quantity),0)::numeric usable,
        coalesce(sum(b.expired_quantity),0)::numeric expired,
        coalesce(sum(b.usable_quantity) filter(where b.alert_status='expiring_soon'),0)::numeric expiring
      from public.inventory_items i
      left join public.inventory_lot_balances(i.id,public.farm_today()) b on true
      group by i.id,i.active,i.minimum_stock
    )
    select q.item_id,k.alert_kind,
      (q.active and case k.alert_kind when 'low_stock' then q.minimum_stock>0 and q.total>0 and q.usable<=q.minimum_stock
       when 'expiry_soon' then q.expiring>0 when 'expired_stock' then q.expired>0 else false end) is_active
    from quantities q cross join (values('low_stock'::text),('expiry_soon'::text),('expired_stock'::text)) k(alert_kind)
    order by q.item_id,k.alert_kind
  loop
    insert into private.inventory_alert_episodes(item_id,alert_kind,episode_number,active,started_at,closed_at)
      values(v_row.item_id,v_row.alert_kind,0,false,null,clock_timestamp()) on conflict do nothing;
    select * into v_state from private.inventory_alert_episodes where item_id=v_row.item_id and alert_kind=v_row.alert_kind for update;
    if v_row.is_active and not v_state.active then
      update private.inventory_alert_episodes set active=true,episode_number=episode_number+1,started_at=clock_timestamp(),closed_at=null
        where item_id=v_row.item_id and alert_kind=v_row.alert_kind;
    elsif not v_row.is_active and v_state.active then
      update private.inventory_alert_episodes set active=false,closed_at=clock_timestamp()
        where item_id=v_row.item_id and alert_kind=v_row.alert_kind;
    end if;
  end loop;
end $$;
revoke all on function private.sync_inventory_alert_episodes() from public,anon,authenticated;

create function public.inventory_alerts()
returns table(alert_id text,item_id uuid,item_name text,base_unit text,alert_kind text,severity text,
  total_stock numeric,usable_stock numeric,expired_stock numeric,minimum_stock numeric,
  nearest_expiry date,expiring_quantity numeric,is_read boolean,started_at timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
declare v_user uuid:=auth.uid();
begin
  if not (private.has_farm_permission('inventory.view') or private.demo_access_enabled()) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  perform private.sync_inventory_alert_episodes();
  return query
  with stocks as (
    select s.* from public.inventory_stock_on(public.farm_today()) s
  ), lot_sums as (
    select b.item_id,min(b.expiry_date) filter(where b.usable_quantity>0) nearest_expiry,
      coalesce(sum(b.expiring_quantity),0)::numeric expiring_quantity,
      coalesce(sum(b.expired_quantity),0)::numeric expired_stock
    from (
      select x.*, case when x.expiry_date is not null and x.expiry_date>=public.farm_today()
        and x.expiry_date<=public.farm_today()+(select inventory_expiry_warning_days from public.settings where id=1)
        then x.usable_quantity else 0 end expiring_quantity
      from public.inventory_lot_balances(null,public.farm_today()) x
    ) b group by b.item_id
  )
  select case e.alert_kind when 'low_stock' then 'stock:low:' else case e.alert_kind when 'expiry_soon' then 'stock:expiry:' else 'stock:expired:' end end
      ||e.item_id::text||':'||e.episode_number::text,
    e.item_id,i.name,i.base_unit,e.alert_kind,
    case when e.alert_kind='expired_stock' or (e.alert_kind='low_stock' and s.usable_stock<=0) then 'urgent' else 'warning' end,
    s.current_stock,s.usable_stock,s.expired_stock,s.minimum_stock,ls.nearest_expiry,ls.expiring_quantity,
    exists(select 1 from private.inventory_alert_seen seen where seen.user_id=v_user and seen.alert_id=
      (case e.alert_kind when 'low_stock' then 'stock:low:' else case e.alert_kind when 'expiry_soon' then 'stock:expiry:' else 'stock:expired:' end end)||e.item_id::text||':'||e.episode_number::text),e.started_at
  from private.inventory_alert_episodes e join public.inventory_items i on i.id=e.item_id
  join stocks s on s.item_id=e.item_id left join lot_sums ls on ls.item_id=e.item_id
  where e.active and i.active
  order by case e.alert_kind when 'expired_stock' then 0 when 'low_stock' then 1 else 2 end,i.name;
end $$;
revoke all on function public.inventory_alerts() from public,anon,authenticated;
grant execute on function public.inventory_alerts() to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_alerts() to anon; end if; end $$;

create function public.mark_inventory_alerts_seen(p_alert_ids text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare v_user uuid:=auth.uid(); v_inserted integer;
begin
  if v_user is null or not private.has_farm_permission('inventory.view') then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_alert_ids is null or cardinality(p_alert_ids)>50 or exists(select 1 from unnest(p_alert_ids) id where id is null or char_length(id)>200) then
    raise exception 'INVENTORY_ALERT_ACK_INVALID' using errcode='P0001'; end if;
  delete from private.inventory_alert_seen where seen_at < clock_timestamp()-interval '180 days';
  insert into private.inventory_alert_seen(user_id,alert_id)
  select v_user,requested.alert_id from (select distinct unnest(p_alert_ids) alert_id) requested
  where exists(select 1 from private.inventory_alert_episodes e where e.active and requested.alert_id=
    (case e.alert_kind when 'low_stock' then 'stock:low:' else case e.alert_kind when 'expiry_soon' then 'stock:expiry:' else 'stock:expired:' end end)||e.item_id::text||':'||e.episode_number::text)
  on conflict(user_id,alert_id) do nothing;
  get diagnostics v_inserted = row_count;
  delete from private.inventory_alert_seen s using (
    select user_id,alert_id,row_number() over(partition by user_id order by seen_at desc,alert_id) rank
    from private.inventory_alert_seen where user_id=v_user
  ) old where old.user_id=s.user_id and old.alert_id=s.alert_id and old.rank>50;
  return v_inserted;
end $$;
revoke all on function public.mark_inventory_alerts_seen(text[]) from public,anon,authenticated;
grant execute on function public.mark_inventory_alerts_seen(text[]) to authenticated;

-- Preserve the original stock columns and append lot-aware balances.
drop function public.inventory_stock_on(date);
create function public.inventory_stock_on(p_as_of date)
returns table (
  item_id uuid,item_name text,category_id uuid,category_name text,base_unit text,item_type text,
  minimum_stock numeric,active boolean,current_stock numeric,low_stock boolean,out_of_stock boolean,
  last_movement_date date,revision integer,usable_stock numeric,expired_stock numeric,
  nearest_expiry_date date,expiring_soon_stock numeric,usable_out_of_stock boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare v_warning integer;
begin
  if not (private.has_farm_permission('inventory.view') or private.demo_access_enabled()) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_as_of is null or p_as_of>public.farm_today() then raise exception 'INVENTORY_DATE_INVALID' using errcode='P0001'; end if;
  select inventory_expiry_warning_days into v_warning from public.settings where id=1;
  return query
  select i.id,i.name,i.category_id,c.name,i.base_unit,i.item_type,i.minimum_stock,i.active,
    coalesce(m.total_stock,0)::numeric,
    i.minimum_stock>0 and coalesce(m.total_stock,0)>0 and coalesce(lot.usable,0)<=i.minimum_stock,
    coalesce(m.total_stock,0)=0,
    m.last_movement_date,i.revision,coalesce(lot.usable,0)::numeric,coalesce(lot.expired,0)::numeric,
    lot.nearest_expiry,coalesce(lot.expiring,0)::numeric,coalesce(lot.usable,0)<=0
  from public.inventory_items i join public.inventory_categories c on c.id=i.category_id
  left join lateral (select sum(x.quantity_delta)::numeric total_stock,max(x.movement_date) last_movement_date from public.inventory_movements x where x.item_id=i.id and x.movement_date<=p_as_of) m on true
  left join lateral (
    select coalesce(sum(b.usable_quantity),0)::numeric usable,coalesce(sum(b.expired_quantity),0)::numeric expired,
      min(b.expiry_date) filter(where b.usable_quantity>0) nearest_expiry,
      coalesce(sum(b.usable_quantity) filter(where b.expiry_date is not null and b.expiry_date>=p_as_of and b.expiry_date<=p_as_of+v_warning),0)::numeric expiring
    from public.inventory_lot_balances(i.id,p_as_of) b
  ) lot on true
  order by i.active desc,i.name,i.id;
end $$;
revoke all on function public.inventory_stock_on(date) from public,anon,authenticated;
grant execute on function public.inventory_stock_on(date) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_stock_on(date) to anon; end if; end $$;

create function public.inventory_report_lots(
  p_from date,p_to date,p_item_id uuid default null,p_category_id uuid default null,
  p_search text default null,p_expiry_state text default 'all',p_limit integer default 50,p_offset integer default 0
) returns table(lot_id uuid,item_id uuid,item_name text,category_id uuid,category_name text,base_unit text,
  received_date date,batch_code text,expiry_date date,is_legacy boolean,received_quantity numeric,
  remaining_quantity numeric,usable_quantity numeric,expired_quantity numeric,minimum_stock numeric,
  alert_status text,matched_count bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_search text:=nullif(btrim(p_search),'');
begin
  if not (private.has_farm_permission('inventory.view') or private.demo_access_enabled()) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_from is null or p_to is null or p_from>p_to or p_to>public.farm_today() or p_to-p_from>3660
     or char_length(coalesce(v_search,''))>100 or p_expiry_state not in('all','expired','soon','usable','purana')
     or p_limit not between 1 and 200 or p_offset not between 0 and 100000 then
    raise exception 'INVENTORY_REPORT_PERIOD_INVALID' using errcode='P0001'; end if;
  return query
  with filtered as (
    select b.* from public.inventory_lot_balances(null,p_to) b
    where (p_item_id is null or b.item_id=p_item_id) and (p_category_id is null or b.category_id=p_category_id)
      and (v_search is null or position(lower(v_search) in lower(concat_ws(' ',b.item_name,b.category_name,b.batch_code)))>0)
      and (p_expiry_state='all' or (p_expiry_state='expired' and b.alert_status='expired')
       or (p_expiry_state='soon' and b.alert_status='expiring_soon')
       or (p_expiry_state='usable' and b.usable_quantity>0 and b.alert_status not in('expiring_soon','purana'))
       or (p_expiry_state='purana' and b.is_legacy))
  )
  select f.lot_id,f.item_id,f.item_name,f.category_id,f.category_name,f.base_unit,f.received_date,f.batch_code,f.expiry_date,f.is_legacy,
    f.received_quantity,f.remaining_quantity,f.usable_quantity,f.expired_quantity,f.minimum_stock,f.alert_status,count(*) over()
  from filtered f order by f.item_name,(f.expiry_date is null),f.expiry_date,f.received_date,f.lot_id
  limit p_limit offset p_offset;
end $$;
revoke all on function public.inventory_report_lots(date,date,uuid,uuid,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.inventory_report_lots(date,date,uuid,uuid,text,text,integer,integer) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_report_lots(date,date,uuid,uuid,text,text,integer,integer) to anon; end if; end $$;

-- Keep feed corrections linked to the exact lots that the superseded entry used.
create or replace function public.correct_animal_feed_once(
  p_request_id uuid,p_feed_entry_id uuid,p_item_id uuid,p_quantity numeric,
  p_unit text,p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_old public.animal_feed_entries; v_old_item public.inventory_items; v_animal public.animals;
  v_payload jsonb; v_saved jsonb; v_entry_id uuid; v_restore_request uuid; v_restore_payload jsonb;
  v_restore_movement uuid; v_usage_request uuid; v_usage_movement uuid; v_stock_quantity numeric(14,6);
  v_stock_unit text; v_seq bigint; v_before numeric(14,6); v_delta numeric(14,6); v_today date:=public.farm_today();
  v_note text:=nullif(btrim(p_note),''); v_restore_allocations jsonb;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then raise exception 'ANIMAL_FEED_NOT_ALLOWED' using errcode='42501'; end if;
  if p_request_id is null then raise exception 'ANIMAL_FEED_REQUEST_REQUIRED' using errcode='P0001'; end if;
  perform pg_advisory_xact_lock(hashtext(p_request_id::text));
  v_payload:=jsonb_build_object('operation','correct','feed_entry_id',p_feed_entry_id,'item_id',p_item_id,'quantity',p_quantity,'unit',p_unit,'note',v_note);
  select id,request_payload into v_entry_id,v_saved from public.animal_feed_entries where request_id=p_request_id for update;
  if v_entry_id is not null then if v_saved<>v_payload then raise exception 'ANIMAL_FEED_REQUEST_CHANGED' using errcode='P0001'; end if; return v_entry_id; end if;
  if p_feed_entry_id is null or p_item_id is null or p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,6)
    or p_unit is null or p_unit not in('kg','g','litre','ml','bag','bori','piece','bottle','ton') or char_length(coalesce(p_note,''))>1000 then
    raise exception 'ANIMAL_FEED_INVALID' using errcode='P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('animal-feed-entry:'||p_feed_entry_id::text));
  select * into v_old from public.animal_feed_entries where id=p_feed_entry_id for update;
  if not found or exists(select 1 from public.animal_feed_entries where supersedes_id=p_feed_entry_id) then raise exception 'ANIMAL_FEED_STALE' using errcode='P0001'; end if;
  select * into v_animal from public.animals where id=v_old.animal_id;
  if not exists(select 1 from public.inventory_items i join public.inventory_categories c on c.id=i.category_id where i.id=p_item_id and i.active and i.item_type='consumable' and c.active and lower(btrim(c.name))='animal feed & fodder') then raise exception 'ANIMAL_FEED_ITEM_UNAVAILABLE' using errcode='P0001'; end if;
  select i.base_unit into v_stock_unit from public.inventory_items i where i.id=p_item_id;
  v_stock_quantity:=public.inventory_convert_quantity(p_quantity,p_unit,v_stock_unit);
  perform i.id from public.inventory_items i where i.id in(v_old.inventory_item_id,p_item_id) order by i.id for update;
  select * into v_old_item from public.inventory_items where id=v_old.inventory_item_id;
  select coalesce(jsonb_agg(jsonb_build_object('lot_id',a.lot_id,'quantity',-a.quantity_delta) order by a.lot_id),'[]'::jsonb)
    into v_restore_allocations from public.inventory_lot_allocations a where a.movement_id=v_old.stock_movement_id and a.quantity_delta<0;
  if jsonb_array_length(v_restore_allocations)=0 then raise exception 'INVENTORY_FEED_LOT_RESTORE_FAILED' using errcode='P0001'; end if;
  v_restore_request:=(substr(md5(p_request_id::text||':restore'),1,8)||'-'||substr(md5(p_request_id::text||':restore'),9,4)||'-'||substr(md5(p_request_id::text||':restore'),13,4)||'-'||substr(md5(p_request_id::text||':restore'),17,4)||'-'||substr(md5(p_request_id::text||':restore'),21,12))::uuid;
  v_usage_request:=(substr(md5(p_request_id::text||':usage'),1,8)||'-'||substr(md5(p_request_id::text||':usage'),9,4)||'-'||substr(md5(p_request_id::text||':usage'),13,4)||'-'||substr(md5(p_request_id::text||':usage'),17,4)||'-'||substr(md5(p_request_id::text||':usage'),21,12))::uuid;
  v_restore_payload:=jsonb_build_object('operation','adjustment','item_id',v_old.inventory_item_id,'quantity',v_old.quantity,'unit',v_old.unit,
    'direction',1,'date',v_today,'movement_type','adjustment','reason','Animal feed correction',
    'note','Restore superseded feed entry '||v_old.id,'lot_restore_allocations',v_restore_allocations);
  v_delta:=public.inventory_convert_quantity(v_old.quantity,v_old.unit,v_old_item.base_unit);
  v_seq:=nextval('public.inventory_movement_seq');
  select coalesce(sum(quantity_delta),0) into v_before from public.inventory_movements where item_id=v_old.inventory_item_id and (movement_date,movement_seq)<(v_today,v_seq);
  v_restore_movement:=gen_random_uuid();
  insert into public.inventory_movements(id,movement_seq,item_id,movement_date,movement_type,quantity_delta,entered_quantity,entered_unit,stock_unit,recorded_stock_before,recorded_stock_after,reason,note,actor_id,request_id,request_payload)
    values(v_restore_movement,v_seq,v_old.inventory_item_id,v_today,'adjustment',v_delta,v_old.quantity,v_old.unit,v_old_item.base_unit,v_before,v_before+v_delta,'Animal feed correction','Restore superseded feed entry '||v_old.id,auth.uid(),v_restore_request,v_restore_payload);
  if exists(select 1 from (select sum(quantity_delta) over(order by movement_date,movement_seq) balance from public.inventory_movements where item_id=v_old.inventory_item_id) ledger where balance<0) then raise exception 'INVENTORY_INSUFFICIENT_STOCK' using errcode='P0001'; end if;
  v_usage_movement:=public.record_inventory_usage(v_usage_request,p_item_id,p_quantity,p_unit,v_today,'Corrected animal feed for '||v_animal.tag,null,'Correction to feed entry '||v_old.id);
  insert into public.animal_feed_entries(animal_id,inventory_item_id,feed_date,quantity,unit,stock_quantity,stock_unit,note,stock_movement_id,request_id,request_payload,supersedes_id)
    values(v_old.animal_id,p_item_id,v_old.feed_date,p_quantity,p_unit,v_stock_quantity,v_stock_unit,v_note,v_usage_movement,p_request_id,v_payload,v_old.id)
    returning id into v_entry_id;
  return v_entry_id;
end $$;

-- Existing callers remain valid; the upgraded adjustment/usage wrappers above
-- and the new lot/report endpoints keep old RPC arities unambiguous.
