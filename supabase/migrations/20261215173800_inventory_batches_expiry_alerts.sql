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
  source_movement_id uuid unique references public.inventory_movements(id) on delete restrict,
  batch_code text,
  received_date date not null,
  expiry_date date,
  actor_id uuid references auth.users(id) on delete set null,
  relabel_request_id uuid unique,
  relabel_payload jsonb,
  relabel_reason text,
  created_at timestamptz not null default clock_timestamp(),
  constraint inventory_lots_code_length check (batch_code is null or char_length(btrim(batch_code)) between 1 and 100),
  constraint inventory_lots_expiry_after_receipt check (expiry_date is null or expiry_date >= received_date),
  constraint inventory_lots_relabel_audit check (
    (relabel_request_id is null and relabel_payload is null and relabel_reason is null)
    or (relabel_request_id is not null and relabel_payload is not null and char_length(btrim(relabel_reason)) between 3 and 500)
  )
);
create index inventory_lots_item_expiry_idx
  on public.inventory_lots(item_id, expiry_date, received_date, id);
create index inventory_lots_item_received_idx
  on public.inventory_lots(item_id, received_date, id);
create index inventory_lots_batch_code_idx
  on public.inventory_lots(lower(batch_code)) where batch_code is not null;
create index inventory_lots_expiry_idx
  on public.inventory_lots(expiry_date, item_id) where expiry_date is not null;

create table public.inventory_lot_allocations (
  id uuid primary key default gen_random_uuid(),
  movement_id uuid references public.inventory_movements(id) on delete restrict,
  lot_id uuid not null references public.inventory_lots(id) on delete restrict,
  allocation_date date not null,
  event_seq bigint not null default nextval('public.inventory_movement_seq'),
  quantity_delta numeric(14,6) not null check (quantity_delta <> 0),
  kind text not null check (kind in ('movement','relabel')),
  actor_id uuid references auth.users(id) on delete set null,
  reason text,
  request_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  unique (movement_id, lot_id),
  constraint inventory_lot_allocation_kind_shape check (
    (kind = 'movement' and movement_id is not null and request_id is null)
    or (kind = 'relabel' and movement_id is null and request_id is not null and char_length(btrim(reason)) between 3 and 500)
  )
);
create index inventory_lot_allocations_lot_date_idx on public.inventory_lot_allocations(lot_id, allocation_date, event_seq);
create index inventory_lot_allocations_movement_idx on public.inventory_lot_allocations(movement_id) where movement_id is not null;
create unique index inventory_lot_allocations_relabel_request_idx on public.inventory_lot_allocations(request_id) where kind = 'relabel';

alter table public.inventory_lots enable row level security;
alter table public.inventory_lot_allocations enable row level security;
revoke all on public.inventory_lots, public.inventory_lot_allocations from public, anon, authenticated;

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

create trigger subscription_write_guard before insert on public.inventory_lots
  for each row execute function private.guard_subscription_write();
create trigger subscription_write_guard before insert on public.inventory_lot_allocations
  for each row execute function private.guard_subscription_write();
create trigger inventory_lot_allocations_month_lock before insert on public.inventory_lot_allocations
  for each row execute function public.trg_month_lock('allocation_date');

create table private.inventory_alert_episodes (
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  alert_kind text not null check (alert_kind in ('low_stock', 'out_of_stock', 'expiry_soon', 'expired_stock')),
  episode_number bigint not null default 0 check (episode_number >= 0),
  active boolean not null default false,
  started_at timestamptz,
  closed_at timestamptz,
  primary key (item_id, alert_kind),
  check ((active and started_at is not null and closed_at is null) or (not active and closed_at is not null or not active and started_at is null))
);
create table private.user_alert_seen (
  user_id uuid not null references auth.users(id) on delete cascade,
  alert_id text not null check (char_length(alert_id) between 1 and 200),
  seen_at timestamptz not null default clock_timestamp(),
  primary key (user_id, alert_id)
);
create index user_alert_seen_prune_idx on private.user_alert_seen(user_id, seen_at desc);
revoke all on private.inventory_alert_episodes, private.user_alert_seen from public, anon, authenticated;
alter table private.inventory_alert_episodes enable row level security;
alter table private.user_alert_seen enable row level security;
grant usage on schema private to authenticated;
grant select on private.inventory_alert_episodes, private.user_alert_seen to authenticated;
create policy inventory_alert_episodes_owner_read on private.inventory_alert_episodes
  for select to authenticated using ((select private.has_farm_permission('inventory.view')));
create policy user_alert_seen_owner_read on private.user_alert_seen
  for select to authenticated using (user_id = (select auth.uid()));
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant select on private.inventory_alert_episodes to anon;
    create policy inventory_alert_episodes_demo_read on private.inventory_alert_episodes
      for select to anon using ((select private.demo_access_enabled()));
  end if;
end $$;

-- Extend the existing read policies only to workers who already have the
-- inventory.view permission. The table data stays behind its original RLS.
create policy inventory_categories_inventory_read on public.inventory_categories
  for select to authenticated using ((select private.has_farm_permission('inventory.view')));
create policy inventory_items_inventory_read on public.inventory_items
  for select to authenticated using ((select private.has_farm_permission('inventory.view')));
create policy inventory_movements_inventory_read on public.inventory_movements
  for select to authenticated using ((select private.has_farm_permission('inventory.view')));
grant select on public.inventory_categories, public.inventory_items, public.inventory_movements to authenticated;
create policy inventory_lots_inventory_read on public.inventory_lots
  for select to authenticated using ((select private.has_farm_permission('inventory.view')));
create policy inventory_lot_allocations_inventory_read on public.inventory_lot_allocations
  for select to authenticated using ((select private.has_farm_permission('inventory.view')));
grant select on public.inventory_lots, public.inventory_lot_allocations to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant select on public.inventory_lots, public.inventory_lot_allocations to anon;
    create policy inventory_lots_demo_read on public.inventory_lots
      for select to anon using ((select private.demo_access_enabled()));
    create policy inventory_lot_allocations_demo_read on public.inventory_lot_allocations
      for select to anon using ((select private.demo_access_enabled()));
  end if;
end $$;

create function public.inventory_expiry_state(p_expiry date, p_as_of date, p_warning_days integer)
returns text language sql immutable security invoker set search_path = '' as $$
  select case
    when p_expiry is null then 'no_expiry'
    when p_expiry < p_as_of then 'expired'
    when p_expiry <= p_as_of + p_warning_days then 'expiring'
    else 'ok'
  end
$$;
revoke all on function public.inventory_expiry_state(date,date,integer) from public, anon, authenticated;
grant execute on function public.inventory_expiry_state(date,date,integer) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_expiry_state(date,date,integer) to anon; end if; end $$;

create function private.inventory_lot_balance_at(p_lot_id uuid, p_as_of date, p_before_seq bigint default null)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(events.delta), 0)::numeric
  from (
    select a.quantity_delta as delta
    from public.inventory_lot_allocations a
    where a.lot_id = p_lot_id and a.allocation_date <= p_as_of
      and (p_before_seq is null or a.allocation_date < p_as_of or a.event_seq < p_before_seq)
  ) events
$$;
revoke all on function private.inventory_lot_balance_at(uuid, date, bigint) from public, anon, authenticated;

create function private.inventory_lot_ledger_valid(p_item_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with event_deltas as (
    select m.movement_date event_date, m.movement_seq event_seq, sum(m.quantity_delta)::numeric movement_delta, 0::numeric allocation_delta
    from public.inventory_movements m where m.item_id=p_item_id group by m.movement_date,m.movement_seq
    union all
    select a.allocation_date,a.event_seq,0::numeric,sum(a.quantity_delta)::numeric
    from public.inventory_lot_allocations a join public.inventory_lots l on l.id=a.lot_id
    where l.item_id=p_item_id group by a.allocation_date,a.event_seq
  ), events as (
    select event_date,event_seq,sum(movement_delta)::numeric movement_delta,sum(allocation_delta)::numeric allocation_delta
    from event_deltas group by event_date,event_seq
  ), balances as (
    select sum(movement_delta) over(order by event_date,event_seq rows between unbounded preceding and current row) item_balance,
      sum(allocation_delta) over(order by event_date,event_seq rows between unbounded preceding and current row) allocated_balance
    from events
  ), lot_balances as (
    select sum(a.quantity_delta) over(partition by a.lot_id order by a.allocation_date,a.event_seq rows between unbounded preceding and current row) balance
    from public.inventory_lot_allocations a join public.inventory_lots l on l.id=a.lot_id where l.item_id=p_item_id
  )
  select not exists(select 1 from balances where item_balance-allocated_balance < 0)
    and not exists(select 1 from lot_balances where balance < 0)
$$;
revoke all on function private.inventory_lot_ledger_valid(uuid) from public,anon,authenticated;

create function private.allocate_inventory_movement_lots(
  p_movement public.inventory_movements,
  p_allow_expired boolean default false,
  p_validate_ledger boolean default true
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_remaining numeric(14,6);
  v_take numeric(14,6);
  v_total numeric(14,6);
  v_rows integer;
  v_distinct integer;
  v_before_total numeric(14,6);
  v_before_allocated numeric(14,6);
  v_purana numeric(14,6);
  v_expired numeric(14,6);
  v_lot record;
  v_choice record;
  v_selected jsonb := p_movement.request_payload -> 'lot_allocations';
  v_restore jsonb := p_movement.request_payload -> 'lot_restore_allocations';
begin
  if v_selected is null and nullif(p_movement.request_payload ->> 'lot_id','') is not null then
    v_selected:=jsonb_build_array(jsonb_build_object('lot_id',p_movement.request_payload ->> 'lot_id','quantity',abs(p_movement.quantity_delta)));
  end if;
  if p_movement.quantity_delta > 0 then
    if v_restore is not null and jsonb_typeof(v_restore) = 'array' then
      select coalesce(sum((part ->> 'quantity')::numeric),0)::numeric(14,6) into v_total from jsonb_array_elements(v_restore) part;
      select count(*)::integer,count(distinct part ->> 'lot_id')::integer into v_rows,v_distinct from jsonb_array_elements(v_restore) part;
      if v_total > p_movement.quantity_delta or v_rows<>v_distinct then raise exception 'INVENTORY_FEED_LOT_RESTORE_FAILED' using errcode='P0001'; end if;
      for v_choice in select (part ->> 'lot_id')::uuid lot_id,(part ->> 'quantity')::numeric(14,6) quantity
        from jsonb_array_elements(v_restore) part order by (part ->> 'lot_id') loop
        if v_choice.quantity is null or v_choice.quantity<=0 or not exists(select 1 from public.inventory_lots l where l.id=v_choice.lot_id and l.item_id=p_movement.item_id and l.received_date<=p_movement.movement_date) then
          raise exception 'INVENTORY_FEED_LOT_RESTORE_FAILED' using errcode='P0001';
        end if;
        perform 1 from public.inventory_lots l where l.id=v_choice.lot_id and l.item_id=p_movement.item_id for update;
        insert into public.inventory_lot_allocations(movement_id,lot_id,allocation_date,event_seq,quantity_delta,kind,actor_id)
          values(p_movement.id,v_choice.lot_id,p_movement.movement_date,p_movement.movement_seq,v_choice.quantity,'movement',p_movement.actor_id);
      end loop;
    elsif v_selected is not null then
      if jsonb_typeof(v_selected)<>'array' then raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001'; end if;
      select coalesce(sum((part ->> 'quantity')::numeric),0)::numeric(14,6),count(*)::int,count(distinct (part ->> 'lot_id'))::int
        into v_total,v_rows,v_distinct from jsonb_array_elements(v_selected) part;
      if v_total<>p_movement.quantity_delta or v_rows=0 or v_rows<>v_distinct
         or exists(select 1 from jsonb_array_elements(v_selected) part where nullif(part ->> 'lot_id','') is null or coalesce((part ->> 'purana')::boolean,false)) then
        raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001';
      end if;
      for v_choice in select (part ->> 'lot_id')::uuid lot_id,(part ->> 'quantity')::numeric(14,6) quantity
        from jsonb_array_elements(v_selected) part order by (part ->> 'lot_id') loop
        select l.* into v_lot from public.inventory_lots l where l.id=v_choice.lot_id and l.item_id=p_movement.item_id for update;
        if not found then raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001'; end if;
        if v_lot.received_date>p_movement.movement_date then raise exception 'INVENTORY_LOT_NOT_RECEIVED' using errcode='P0001'; end if;
        if v_choice.quantity is null or v_choice.quantity<=0 or (v_lot.expiry_date is not null and v_lot.expiry_date<p_movement.movement_date) then raise exception 'INVENTORY_LOT_EXPIRY_INVALID' using errcode='P0001'; end if;
        insert into public.inventory_lot_allocations(movement_id,lot_id,allocation_date,event_seq,quantity_delta,kind,actor_id)
          values(p_movement.id,v_lot.id,p_movement.movement_date,p_movement.movement_seq,v_choice.quantity,'movement',p_movement.actor_id);
      end loop;
    elsif p_movement.movement_type='purchase' or nullif(btrim(p_movement.batch_code),'') is not null or p_movement.expiry_date is not null then
      if p_movement.expiry_date is not null and p_movement.expiry_date<p_movement.movement_date then
        raise exception 'INVENTORY_LOT_EXPIRY_INVALID' using errcode='P0001';
      end if;
      insert into public.inventory_lots(item_id,source_movement_id,batch_code,received_date,expiry_date,actor_id)
        values(p_movement.item_id,p_movement.id,nullif(btrim(p_movement.batch_code),''),p_movement.movement_date,p_movement.expiry_date,p_movement.actor_id);
      insert into public.inventory_lot_allocations(movement_id,lot_id,allocation_date,event_seq,quantity_delta,kind,actor_id)
        select p_movement.id,id,p_movement.movement_date,p_movement.movement_seq,p_movement.quantity_delta,'movement',p_movement.actor_id
        from public.inventory_lots where source_movement_id=p_movement.id;
    elsif v_selected is not null then
      raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001';
    end if;
  elsif p_movement.quantity_delta < 0 then
    v_remaining:=-p_movement.quantity_delta;
    select coalesce(sum(m.quantity_delta),0)::numeric(14,6) into v_before_total from public.inventory_movements m
      where m.item_id=p_movement.item_id and (m.movement_date,m.movement_seq)<(p_movement.movement_date,p_movement.movement_seq);
    select coalesce(sum(private.inventory_lot_balance_at(l.id,p_movement.movement_date,p_movement.movement_seq)),0)::numeric(14,6)
      into v_before_allocated from public.inventory_lots l where l.item_id=p_movement.item_id;
    v_purana:=v_before_total-v_before_allocated;
    if v_selected is not null then
      if jsonb_typeof(v_selected)<>'array' then raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001'; end if;
      select coalesce(sum((part ->> 'quantity')::numeric),0)::numeric(14,6),count(*)::int,
        count(distinct coalesce(nullif(part ->> 'lot_id',''),'__purana__'))::int
        into v_total,v_rows,v_distinct from jsonb_array_elements(v_selected) part;
      if v_total<>v_remaining or v_rows=0 or v_rows<>v_distinct or exists(
        select 1 from jsonb_array_elements(v_selected) part
        where (nullif(part ->> 'lot_id','') is null and coalesce((part ->> 'purana')::boolean,false) is false)
          or (nullif(part ->> 'lot_id','') is not null and coalesce((part ->> 'purana')::boolean,false))
          or (part ->> 'quantity') is null or (part ->> 'quantity')::numeric<=0
      ) then raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001'; end if;
      for v_choice in
        select nullif(part ->> 'lot_id','')::uuid lot_id,coalesce((part ->> 'purana')::boolean,false) purana,
          (part ->> 'quantity')::numeric(14,6) quantity
        from jsonb_array_elements(v_selected) part
        order by (nullif(part ->> 'lot_id','') is null),nullif(part ->> 'lot_id','')
      loop
        if v_choice.purana then
          if v_choice.quantity>v_purana then raise exception 'INVENTORY_LOT_INSUFFICIENT' using errcode='P0001'; end if;
          v_purana:=v_purana-v_choice.quantity;
          continue;
        end if;
        select l.*,private.inventory_lot_balance_at(l.id,p_movement.movement_date,p_movement.movement_seq) balance
          into v_lot from public.inventory_lots l where l.id=v_choice.lot_id and l.item_id=p_movement.item_id for update;
        if not found then raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001'; end if;
        if v_lot.received_date>p_movement.movement_date then raise exception 'INVENTORY_LOT_NOT_RECEIVED' using errcode='P0001'; end if;
        if v_choice.quantity is null or v_choice.quantity<=0 or v_lot.balance<v_choice.quantity then raise exception 'INVENTORY_LOT_INSUFFICIENT' using errcode='P0001'; end if;
        if not p_allow_expired and v_lot.expiry_date is not null and v_lot.expiry_date<p_movement.movement_date then raise exception 'INVENTORY_LOT_EXPIRED' using errcode='P0001'; end if;
        insert into public.inventory_lot_allocations(movement_id,lot_id,allocation_date,event_seq,quantity_delta,kind,actor_id)
          values(p_movement.id,v_lot.id,p_movement.movement_date,p_movement.movement_seq,-v_choice.quantity,'movement',p_movement.actor_id);
        v_remaining:=v_remaining-v_choice.quantity;
      end loop;
      v_remaining:=0;
    end if;
    for v_lot in
      select l.id,l.expiry_date,l.received_date,private.inventory_lot_balance_at(l.id,p_movement.movement_date,p_movement.movement_seq) balance
      from public.inventory_lots l where l.item_id=p_movement.item_id and l.received_date<=p_movement.movement_date
        and private.inventory_lot_balance_at(l.id,p_movement.movement_date,p_movement.movement_seq)>0
        and (p_allow_expired or l.expiry_date is null or l.expiry_date>=p_movement.movement_date)
        and not exists(select 1 from public.inventory_lot_allocations a where a.movement_id=p_movement.id and a.lot_id=l.id)
      order by (l.expiry_date is null),l.expiry_date,l.received_date,l.id for update of l
    loop
      exit when v_remaining<=0;
      v_take:=least(v_remaining,v_lot.balance);
      insert into public.inventory_lot_allocations(movement_id,lot_id,allocation_date,event_seq,quantity_delta,kind,actor_id)
        values(p_movement.id,v_lot.id,p_movement.movement_date,p_movement.movement_seq,-v_take,'movement',p_movement.actor_id);
      v_remaining:=v_remaining-v_take;
    end loop;
    if v_remaining>0 then
      if v_purana<v_remaining then
        select coalesce(sum(private.inventory_lot_balance_at(l.id,p_movement.movement_date,p_movement.movement_seq)),0)::numeric(14,6)
          into v_expired from public.inventory_lots l where l.item_id=p_movement.item_id
            and l.expiry_date is not null and l.expiry_date<p_movement.movement_date;
        if not p_allow_expired and v_expired>0 then raise exception 'INVENTORY_LOT_EXPIRED' using errcode='P0001'; end if;
        raise exception 'INVENTORY_LOT_INSUFFICIENT' using errcode='P0001';
      end if;
    end if;
  else
    raise exception 'INVENTORY_LOT_MOVEMENT_INVALID' using errcode='P0001';
  end if;
  if p_validate_ledger and not private.inventory_lot_ledger_valid(p_movement.item_id) then
    raise exception 'INVENTORY_LOT_HISTORICAL_NEGATIVE' using errcode='P0001';
  end if;
end $$;
revoke all on function private.allocate_inventory_movement_lots(public.inventory_movements, boolean, boolean) from public, anon, authenticated;

create function private.inventory_lot_movement_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.allocate_inventory_movement_lots(new, new.movement_type = 'wastage');
  return new;
end $$;
revoke all on function private.inventory_lot_movement_after_insert() from public, anon, authenticated;

-- Backfill every historic receipt first, then allocate old issues chronologically.
insert into public.inventory_lots(item_id,source_movement_id,batch_code,received_date,expiry_date,actor_id)
select m.item_id,m.id,nullif(btrim(m.batch_code),''),m.movement_date,m.expiry_date,m.actor_id
from public.inventory_movements m where m.quantity_delta > 0 and
  (nullif(btrim(m.batch_code),'') is not null or m.expiry_date is not null);
insert into public.inventory_lot_allocations(movement_id,lot_id,allocation_date,event_seq,quantity_delta,kind,actor_id)
select m.id,l.id,m.movement_date,m.movement_seq,m.quantity_delta,'movement',m.actor_id
from public.inventory_movements m join public.inventory_lots l on l.source_movement_id = m.id
where m.quantity_delta > 0;
do $$ declare v_movement public.inventory_movements; v_item_id uuid; begin
  for v_movement in select * from public.inventory_movements where quantity_delta < 0 order by movement_date, movement_seq loop
    -- Later historical issues already affect the ledger but are not allocated
    -- yet. Validate the whole item ledger only after the backfill is complete.
    perform private.allocate_inventory_movement_lots(v_movement, true, false);
  end loop;
  for v_item_id in select distinct item_id from public.inventory_movements where quantity_delta < 0 loop
    if not private.inventory_lot_ledger_valid(v_item_id) then
      raise exception 'INVENTORY_LOT_HISTORICAL_NEGATIVE' using errcode='P0001';
    end if;
  end loop;
end $$;
create trigger inventory_movements_allocate_lots after insert on public.inventory_movements
  for each row execute function private.inventory_lot_movement_after_insert();

-- Private rebuildable projections keep current-day screens fast without
-- replacing the immutable movement/allocation ledger as the source of truth.
create table private.inventory_current_stock_projection (
  item_id uuid primary key references public.inventory_items(id) on delete cascade,
  total_stock numeric not null default 0,
  last_movement_date date,
  has_positive_movement boolean not null default false,
  purana_received numeric not null default 0,
  purana_used numeric not null default 0,
  purana_wasted numeric not null default 0
);
create table private.inventory_current_lot_projection (
  lot_id uuid primary key references public.inventory_lots(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  remaining_quantity numeric not null default 0,
  last_allocation_date date,
  received_quantity numeric not null default 0,
  used_quantity numeric not null default 0,
  wasted_quantity numeric not null default 0
);
alter table private.inventory_current_stock_projection enable row level security;
alter table private.inventory_current_lot_projection enable row level security;
revoke all on private.inventory_current_stock_projection,private.inventory_current_lot_projection from public,anon,authenticated;

with movement_allocations as (
  select a.movement_id,
    coalesce(sum(a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta>0),0)::numeric allocated_in,
    coalesce(sum(-a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta<0),0)::numeric allocated_out
  from public.inventory_lot_allocations a where a.movement_id is not null group by a.movement_id
), movement_splits as (
  select m.item_id,m.quantity_delta,m.movement_date,m.movement_type,
    coalesce(a.allocated_in,0)::numeric allocated_in,coalesce(a.allocated_out,0)::numeric allocated_out
  from public.inventory_movements m left join movement_allocations a on a.movement_id=m.id
), movement_totals as (
  select i.id item_id,coalesce(sum(m.quantity_delta),0)::numeric total_stock,max(m.movement_date) last_movement_date,
    coalesce(bool_or(m.quantity_delta>0),false) has_positive_movement,
    coalesce(sum(greatest(m.quantity_delta-m.allocated_in,0)) filter(where m.quantity_delta>0),0)::numeric purana_received,
    coalesce(sum(greatest(-m.quantity_delta-m.allocated_out,0)) filter(where m.quantity_delta<0 and m.movement_type='usage'),0)::numeric purana_used,
    coalesce(sum(greatest(-m.quantity_delta-m.allocated_out,0)) filter(where m.quantity_delta<0 and m.movement_type='wastage'),0)::numeric purana_wasted
  from public.inventory_items i left join movement_splits m on m.item_id=i.id group by i.id
)
insert into private.inventory_current_stock_projection(item_id,total_stock,last_movement_date,has_positive_movement,purana_received,purana_used,purana_wasted)
select item_id,total_stock,last_movement_date,has_positive_movement,purana_received,purana_used,purana_wasted from movement_totals;
insert into private.inventory_current_lot_projection(lot_id,item_id,remaining_quantity,last_allocation_date,received_quantity,used_quantity,wasted_quantity)
select l.id,l.item_id,coalesce(sum(a.quantity_delta),0)::numeric,max(a.allocation_date),
  coalesce(sum(a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta>0 and m.movement_type in('opening','purchase','adjustment')),0)::numeric,
  coalesce(sum(-a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta<0 and m.movement_type='usage'),0)::numeric,
  coalesce(sum(-a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta<0 and m.movement_type='wastage'),0)::numeric
from public.inventory_lots l left join public.inventory_lot_allocations a on a.lot_id=l.id
left join public.inventory_movements m on m.id=a.movement_id group by l.id,l.item_id;
create index inventory_current_lot_projection_latest_idx
  on private.inventory_current_lot_projection(last_allocation_date) where last_allocation_date is not null;

create function private.update_inventory_current_stock_projection() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_allocated_in numeric:=0; v_allocated_out numeric:=0;
begin
  select coalesce(sum(a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta>0),0),
    coalesce(sum(-a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta<0),0)
  into v_allocated_in,v_allocated_out
  from public.inventory_lot_allocations a where a.movement_id=new.id;
  insert into private.inventory_current_stock_projection(item_id,total_stock,last_movement_date,has_positive_movement,purana_received,purana_used,purana_wasted)
  values(new.item_id,new.quantity_delta,new.movement_date,new.quantity_delta>0,
    greatest(new.quantity_delta-v_allocated_in,0),
    case when new.movement_type='usage' then greatest(-new.quantity_delta-v_allocated_out,0) else 0 end,
    case when new.movement_type='wastage' then greatest(-new.quantity_delta-v_allocated_out,0) else 0 end)
  on conflict(item_id) do update set
    total_stock=private.inventory_current_stock_projection.total_stock+excluded.total_stock,
    last_movement_date=greatest(private.inventory_current_stock_projection.last_movement_date,excluded.last_movement_date),
    has_positive_movement=private.inventory_current_stock_projection.has_positive_movement or excluded.has_positive_movement,
    purana_received=private.inventory_current_stock_projection.purana_received+excluded.purana_received,
    purana_used=private.inventory_current_stock_projection.purana_used+excluded.purana_used,
    purana_wasted=private.inventory_current_stock_projection.purana_wasted+excluded.purana_wasted;
  return null;
end $$;
revoke all on function private.update_inventory_current_stock_projection() from public,anon,authenticated;
create trigger inventory_movements_update_current_stock_projection after insert on public.inventory_movements
  for each row execute function private.update_inventory_current_stock_projection();

create function private.update_inventory_current_lot_projection() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_item_id uuid; v_movement_type text; v_received numeric:=0; v_used numeric:=0; v_wasted numeric:=0;
begin
  select l.item_id into v_item_id from public.inventory_lots l where l.id=new.lot_id;
  if new.kind='movement' then
    select m.movement_type into v_movement_type from public.inventory_movements m where m.id=new.movement_id;
    if new.quantity_delta>0 and v_movement_type in('opening','purchase','adjustment') then v_received:=new.quantity_delta; end if;
    if new.quantity_delta<0 and v_movement_type='usage' then v_used:=-new.quantity_delta; end if;
    if new.quantity_delta<0 and v_movement_type='wastage' then v_wasted:=-new.quantity_delta; end if;
  end if;
  insert into private.inventory_current_lot_projection(lot_id,item_id,remaining_quantity,last_allocation_date,received_quantity,used_quantity,wasted_quantity)
  values(new.lot_id,v_item_id,new.quantity_delta,new.allocation_date,v_received,v_used,v_wasted)
  on conflict(lot_id) do update set
    remaining_quantity=private.inventory_current_lot_projection.remaining_quantity+excluded.remaining_quantity,
    last_allocation_date=greatest(private.inventory_current_lot_projection.last_allocation_date,excluded.last_allocation_date),
    received_quantity=private.inventory_current_lot_projection.received_quantity+excluded.received_quantity,
    used_quantity=private.inventory_current_lot_projection.used_quantity+excluded.used_quantity,
    wasted_quantity=private.inventory_current_lot_projection.wasted_quantity+excluded.wasted_quantity;
  return null;
end $$;
revoke all on function private.update_inventory_current_lot_projection() from public,anon,authenticated;
create trigger inventory_lot_allocations_update_current_projection after insert on public.inventory_lot_allocations
  for each row execute function private.update_inventory_current_lot_projection();

create function public.inventory_lot_balances(p_as_of date, p_item_id uuid default null)
returns table (
  lot_id uuid, item_id uuid, item_name text, category_id uuid, category_name text, base_unit text,
  received_date date, batch_code text, expiry_date date, is_legacy boolean,
  received_quantity numeric, remaining_quantity numeric, usable_quantity numeric, expired_quantity numeric,
  minimum_stock numeric, alert_status text
)
language plpgsql stable security invoker set search_path = '' as $$
declare v_day date := coalesce(p_as_of, public.farm_today()); v_warning integer;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.has_farm_permission('inventory.view') then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_day is null or v_day > public.farm_today() or v_day < public.farm_today()-3660 then raise exception 'INVENTORY_DATE_INVALID' using errcode = 'P0001'; end if;
  select inventory_expiry_warning_days into v_warning from public.settings where id = 1;
  return query
  with movement_balances as (
    select a.lot_id,sum(a.quantity_delta)::numeric remaining,
      coalesce(sum(a.quantity_delta) filter(where a.quantity_delta>0),0)::numeric received
    from public.inventory_lot_allocations a join public.inventory_lots l on l.id=a.lot_id
    where a.allocation_date<=v_day and (p_item_id is null or l.item_id=p_item_id) group by a.lot_id
  ), item_stock as (
    select m.item_id,sum(m.quantity_delta)::numeric stock from public.inventory_movements m
    where m.movement_date<=v_day and (p_item_id is null or m.item_id=p_item_id) group by m.item_id
  ), allocated_stock as (
    select l.item_id,sum(a.quantity_delta)::numeric allocated from public.inventory_lot_allocations a
    join public.inventory_lots l on l.id=a.lot_id where a.allocation_date<=v_day
      and (p_item_id is null or l.item_id=p_item_id) group by l.item_id
  ), lot_rows as (
    select l.id lot_id,l.item_id,l.received_date,l.batch_code,l.expiry_date,false is_legacy,
      coalesce(mb.received,0)::numeric received_quantity,coalesce(mb.remaining,0)::numeric remaining
    from public.inventory_lots l left join movement_balances mb on mb.lot_id=l.id
    where l.received_date<=v_day and (p_item_id is null or l.item_id=p_item_id)
  ), all_rows as (
    select r.lot_id,r.item_id,r.received_date,r.batch_code,r.expiry_date,r.is_legacy,r.received_quantity,r.remaining from lot_rows r
    union all
    select null::uuid,i.id,null::date,null::text,null::date,true,
      (coalesce(s.stock,0)-coalesce(a.allocated,0))::numeric,
      (coalesce(s.stock,0)-coalesce(a.allocated,0))::numeric
    from public.inventory_items i left join item_stock s on s.item_id=i.id left join allocated_stock a on a.item_id=i.id
    where (p_item_id is null or i.id=p_item_id) and coalesce(s.stock,0)-coalesce(a.allocated,0)>0
  )
  select l.lot_id,i.id,i.name,i.category_id,c.name,i.base_unit,l.received_date,l.batch_code,l.expiry_date,l.is_legacy,
    l.received_quantity,l.remaining,
    case when l.is_legacy or public.inventory_expiry_state(l.expiry_date,v_day,v_warning)<>'expired' then l.remaining else 0 end::numeric,
    case when not l.is_legacy and public.inventory_expiry_state(l.expiry_date,v_day,v_warning)='expired' then l.remaining else 0 end::numeric,
    i.minimum_stock,
    case when l.is_legacy then 'purana' else public.inventory_expiry_state(l.expiry_date,v_day,v_warning) end
  from all_rows l join public.inventory_items i on i.id=l.item_id join public.inventory_categories c on c.id=i.category_id
  where l.remaining>0
  order by i.active desc,i.name,l.is_legacy,(l.expiry_date is null),l.expiry_date,l.received_date,l.lot_id;
end $$;
revoke all on function public.inventory_lot_balances(date, uuid) from public, anon, authenticated;
grant execute on function public.inventory_lot_balances(date, uuid) to authenticated;
do $$ begin if (select enabled from private.demo_access where id = 1) then grant execute on function public.inventory_lot_balances(date, uuid) to anon; end if; end $$;

create function public.assign_legacy_stock_to_lot(
  p_request_id uuid, p_item_id uuid, p_quantity numeric, p_batch_code text, p_expiry_date date, p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_new_lot uuid; v_seq bigint; v_payload jsonb; v_saved jsonb;
  v_stock numeric(14,6); v_allocated numeric(14,6); v_purana numeric(14,6); v_received date;
begin
  if not (private.has_farm_permission('inventory.edit') or private.demo_access_enabled()) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_request_id is null then raise exception 'INVENTORY_REQUEST_REQUIRED' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext(p_request_id::text));
  v_payload := jsonb_build_object('operation','legacy.relabel','item_id',p_item_id,'quantity',p_quantity,
    'batch_code',nullif(btrim(p_batch_code),''),'expiry_date',p_expiry_date,
    'reason',nullif(btrim(p_reason),''),'date',public.farm_today());
  select id,relabel_payload into v_new_lot,v_saved from public.inventory_lots where relabel_request_id=p_request_id for update;
  if found then
    if v_saved<>v_payload then raise exception 'INVENTORY_REQUEST_CHANGED' using errcode='P0001'; end if;
    return v_new_lot;
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity <> round(p_quantity,6)
     or nullif(btrim(p_batch_code),'') is null or char_length(btrim(p_batch_code)) > 100
     or char_length(coalesce(nullif(btrim(p_reason),''),'')) < 3 or char_length(coalesce(p_reason,'')) > 500
     then
    raise exception 'INVENTORY_LOT_ASSIGNMENT_INVALID' using errcode = 'P0001';
  end if;
  perform 1 from public.inventory_items where id=p_item_id and active for update;
  if not found then raise exception 'INVENTORY_ITEM_UNAVAILABLE' using errcode='P0001'; end if;
  select coalesce(sum(quantity_delta),0)::numeric(14,6) into v_stock from public.inventory_movements
    where item_id=p_item_id and movement_date<=public.farm_today();
  select coalesce(sum(a.quantity_delta),0)::numeric(14,6) into v_allocated from public.inventory_lot_allocations a
    join public.inventory_lots l on l.id=a.lot_id where l.item_id=p_item_id and a.allocation_date<=public.farm_today();
  v_purana:=v_stock-v_allocated;
  if p_quantity>v_purana then raise exception 'INVENTORY_LOT_INSUFFICIENT' using errcode='P0001'; end if;
  select min(movement_date) into v_received from public.inventory_movements where item_id=p_item_id and quantity_delta>0;
  v_received:=coalesce(v_received,public.farm_today());
  if p_expiry_date is not null and p_expiry_date<v_received then raise exception 'INVENTORY_LOT_EXPIRY_INVALID' using errcode='P0001'; end if;
  v_seq:=nextval('public.inventory_movement_seq');
  insert into public.inventory_lots(item_id,source_movement_id,batch_code,received_date,expiry_date,actor_id,relabel_request_id,relabel_payload,relabel_reason)
    values(p_item_id,null,btrim(p_batch_code),v_received,p_expiry_date,auth.uid(),p_request_id,v_payload,btrim(p_reason)) returning id into v_new_lot;
  insert into public.inventory_lot_allocations(movement_id,lot_id,allocation_date,event_seq,quantity_delta,kind,actor_id,reason,request_id)
    values(null,v_new_lot,public.farm_today(),v_seq,p_quantity,'relabel',auth.uid(),btrim(p_reason),p_request_id);
  if not private.inventory_lot_ledger_valid(p_item_id) then raise exception 'INVENTORY_LOT_HISTORICAL_NEGATIVE' using errcode='P0001'; end if;
  return v_new_lot;
end $$;
revoke all on function public.assign_legacy_stock_to_lot(uuid,uuid,numeric,text,date,text) from public,anon,authenticated;
grant execute on function public.assign_legacy_stock_to_lot(uuid,uuid,numeric,text,date,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.assign_legacy_stock_to_lot(uuid,uuid,numeric,text,date,text) to anon; end if; end $$;

create table private.inventory_opening_lot_requests (
  request_id uuid primary key,
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  request_payload jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
revoke all on private.inventory_opening_lot_requests from public,anon,authenticated;

create function public.create_inventory_item_with_opening_lot(
  p_request_id uuid, p_name text, p_category_id uuid, p_base_unit text, p_item_type text,
  p_minimum_stock numeric, p_opening_quantity numeric default 0, p_opening_unit text default null,
  p_opening_date date default null, p_batch_code text default null, p_expiry_date date default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid; v_movement public.inventory_movements; v_payload jsonb;
  v_saved_payload jsonb; v_saved_item uuid; v_lot_id uuid;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_request_id is null then raise exception 'INVENTORY_REQUEST_REQUIRED' using errcode='P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('inventory-open:'||p_request_id::text));
  v_payload:=jsonb_build_object('name',p_name,'category_id',p_category_id,'base_unit',p_base_unit,'item_type',p_item_type,
    'minimum_stock',p_minimum_stock,'opening_quantity',p_opening_quantity,'opening_unit',p_opening_unit,
    'opening_date',p_opening_date,'batch_code',nullif(btrim(p_batch_code),''),'expiry_date',p_expiry_date);
  select item_id,request_payload into v_saved_item,v_saved_payload
    from private.inventory_opening_lot_requests where request_id=p_request_id for update;
  if found then
    if v_saved_payload<>v_payload then raise exception 'INVENTORY_REQUEST_CHANGED' using errcode='P0001'; end if;
    return v_saved_item;
  end if;
  if coalesce(p_opening_quantity,0) = 0 and (nullif(btrim(p_batch_code),'') is not null or p_expiry_date is not null) then
    raise exception 'INVENTORY_LOT_ASSIGNMENT_INVALID' using errcode='P0001';
  end if;
  if nullif(btrim(p_batch_code),'') is not null and char_length(btrim(p_batch_code))>100 then
    raise exception 'INVENTORY_LOT_ASSIGNMENT_INVALID' using errcode='P0001';
  end if;
  v_id := public.create_inventory_item_once(p_request_id,p_name,p_category_id,p_base_unit,p_item_type,
    p_minimum_stock,p_opening_quantity,p_opening_unit,p_opening_date);
  if p_opening_quantity > 0 and (nullif(btrim(p_batch_code),'') is not null or p_expiry_date is not null) then
    select * into v_movement from public.inventory_movements
      where request_id=p_request_id and movement_type='opening' for update;
    if not found then raise exception 'INVENTORY_OPENING_MOVEMENT_MISSING' using errcode='P0001'; end if;
    if p_expiry_date is not null and p_expiry_date<v_movement.movement_date then
      raise exception 'INVENTORY_LOT_EXPIRY_INVALID' using errcode='P0001';
    end if;
    insert into public.inventory_lots(item_id,source_movement_id,batch_code,received_date,expiry_date,actor_id)
      values(v_id,v_movement.id,nullif(btrim(p_batch_code),''),v_movement.movement_date,p_expiry_date,auth.uid()) returning id into v_lot_id;
    insert into public.inventory_lot_allocations(movement_id,lot_id,allocation_date,event_seq,quantity_delta,kind,actor_id)
      values(v_movement.id,v_lot_id,v_movement.movement_date,v_movement.movement_seq,v_movement.quantity_delta,'movement',auth.uid());
    if not private.inventory_lot_ledger_valid(v_id) then raise exception 'INVENTORY_LOT_HISTORICAL_NEGATIVE' using errcode='P0001'; end if;
  elsif p_expiry_date is not null then
    raise exception 'INVENTORY_LOT_ASSIGNMENT_INVALID' using errcode='P0001';
  end if;
  insert into private.inventory_opening_lot_requests(request_id,item_id,request_payload) values(p_request_id,v_id,v_payload);
  return v_id;
end $$;
revoke all on function public.create_inventory_item_with_opening_lot(uuid,text,uuid,text,text,numeric,numeric,text,date,text,date) from public,anon,authenticated;
grant execute on function public.create_inventory_item_with_opening_lot(uuid,text,uuid,text,text,numeric,numeric,text,date,text,date) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.create_inventory_item_with_opening_lot(uuid,text,uuid,text,text,numeric,numeric,text,date,text,date) to anon; end if; end $$;

create function private.record_inventory_usage_core(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_movement_date date,
  p_purpose text,p_staff_id uuid,p_note text,p_lot_id uuid,p_lot_allocations jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_item public.inventory_items; v_payload jsonb; v_saved jsonb; v_movement_id uuid; v_delta numeric(14,6); v_before numeric(14,6); v_after numeric(14,6); v_seq bigint;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_request_id is null then raise exception 'INVENTORY_REQUEST_REQUIRED' using errcode='P0001'; end if;
  perform pg_advisory_xact_lock(hashtext(p_request_id::text));
  v_payload := jsonb_build_object('operation','usage','item_id',p_item_id,'quantity',p_quantity,'unit',p_unit,
    'date',p_movement_date,'purpose',nullif(btrim(p_purpose),''),'staff_id',p_staff_id,'note',nullif(btrim(p_note),''));
  if p_lot_id is not null and p_lot_allocations is not null then raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001'; end if;
  if p_lot_id is not null then v_payload := v_payload || jsonb_build_object('lot_id',p_lot_id); end if;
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
revoke all on function private.record_inventory_usage_core(uuid,uuid,numeric,text,date,text,uuid,text,uuid,jsonb) from public,anon,authenticated;

drop function public.record_inventory_usage(uuid,uuid,numeric,text,date,text,uuid,text);
create function public.record_inventory_usage(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_movement_date date,
  p_purpose text,p_staff_id uuid default null,p_note text default null,p_lot_id uuid default null,p_lot_allocations jsonb default null
) returns uuid language plpgsql security definer set search_path = '' as $$
begin return private.record_inventory_usage_core(p_request_id,p_item_id,p_quantity,p_unit,p_movement_date,p_purpose,p_staff_id,p_note,p_lot_id,p_lot_allocations); end $$;
revoke all on function public.record_inventory_usage(uuid,uuid,numeric,text,date,text,uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.record_inventory_usage(uuid,uuid,numeric,text,date,text,uuid,text,uuid,jsonb) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.record_inventory_usage(uuid,uuid,numeric,text,date,text,uuid,text,uuid,jsonb) to anon; end if; end $$;
create function public.record_inventory_usage_with_lots(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_movement_date date,
  p_purpose text,p_lot_allocations jsonb,p_staff_id uuid default null,p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
begin return private.record_inventory_usage_core(p_request_id,p_item_id,p_quantity,p_unit,p_movement_date,p_purpose,p_staff_id,p_note,null,p_lot_allocations); end $$;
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
drop function public.record_inventory_adjustment(uuid,uuid,numeric,text,smallint,date,text,text,text);
create function public.record_inventory_adjustment(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_direction smallint,
  p_movement_date date,p_movement_type text,p_reason text,p_note text default null,
  p_lot_allocations jsonb default null,p_batch_code text default null,p_expiry_date date default null
) returns uuid language plpgsql security definer set search_path = '' as $$
begin return private.record_inventory_adjustment_core(p_request_id,p_item_id,p_quantity,p_unit,p_direction,p_movement_date,p_movement_type,p_reason,p_note,p_lot_allocations,p_batch_code,p_expiry_date); end $$;
revoke all on function public.record_inventory_adjustment(uuid,uuid,numeric,text,smallint,date,text,text,text,jsonb,text,date) from public,anon,authenticated;
grant execute on function public.record_inventory_adjustment(uuid,uuid,numeric,text,smallint,date,text,text,text,jsonb,text,date) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.record_inventory_adjustment(uuid,uuid,numeric,text,smallint,date,text,text,text,jsonb,text,date) to anon; end if; end $$;
create function public.record_inventory_adjustment_with_lots(
  p_request_id uuid,p_item_id uuid,p_quantity numeric,p_unit text,p_direction smallint,
  p_movement_date date,p_movement_type text,p_reason text,p_lot_allocations jsonb default null,
  p_batch_code text default null,p_expiry_date date default null,p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
begin return private.record_inventory_adjustment_core(p_request_id,p_item_id,p_quantity,p_unit,p_direction,p_movement_date,p_movement_type,p_reason,p_note,p_lot_allocations,p_batch_code,p_expiry_date); end $$;
revoke all on function public.record_inventory_adjustment_with_lots(uuid,uuid,numeric,text,smallint,date,text,text,jsonb,text,date,text) from public,anon,authenticated;
grant execute on function public.record_inventory_adjustment_with_lots(uuid,uuid,numeric,text,smallint,date,text,text,jsonb,text,date,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.record_inventory_adjustment_with_lots(uuid,uuid,numeric,text,smallint,date,text,text,jsonb,text,date,text) to anon; end if; end $$;

create function private.sync_inventory_alert_episodes(p_as_of date default null, p_item_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_day date:=coalesce(p_as_of,public.farm_today());
begin
  with lot_totals as (
    select b.item_id, sum(b.remaining_quantity)::numeric total,
      sum(b.usable_quantity)::numeric usable, sum(b.expired_quantity)::numeric expired,
      sum(b.usable_quantity) filter (where b.alert_status='expiring')::numeric expiring
    from public.inventory_lot_balances(v_day,p_item_id) b
    group by b.item_id
  ), alert_states as (
    select i.id item_id, kinds.alert_kind,
      (i.active and case kinds.alert_kind
        when 'low_stock' then i.minimum_stock > 0 and coalesce(t.usable,0) > 0 and coalesce(t.usable,0) <= i.minimum_stock
        when 'out_of_stock' then coalesce(t.total,0) = 0 and exists(
          select 1 from public.inventory_movements m where m.item_id=i.id and m.quantity_delta>0)
        when 'expiry_soon' then coalesce(t.expiring,0) > 0
        when 'expired_stock' then coalesce(t.expired,0) > 0
        else false end) is_active
    from public.inventory_items i
    cross join (values ('low_stock'::text), ('out_of_stock'::text), ('expiry_soon'::text), ('expired_stock'::text)) kinds(alert_kind)
    left join lot_totals t on t.item_id=i.id
    where p_item_id is null or i.id=p_item_id
  )
  insert into private.inventory_alert_episodes(item_id,alert_kind,episode_number,active,started_at,closed_at)
    select a.item_id,a.alert_kind,case when a.is_active then 1 else 0 end,a.is_active,
      case when a.is_active then clock_timestamp() else null end,
      case when a.is_active then null else clock_timestamp() end
    from alert_states a
  on conflict (item_id,alert_kind) do update set
    episode_number=private.inventory_alert_episodes.episode_number+
      case when not private.inventory_alert_episodes.active and excluded.active then 1 else 0 end,
    started_at=case when not private.inventory_alert_episodes.active and excluded.active
      then clock_timestamp() else private.inventory_alert_episodes.started_at end,
    closed_at=case when private.inventory_alert_episodes.active and not excluded.active
      then clock_timestamp() when excluded.active then null else private.inventory_alert_episodes.closed_at end,
    active=excluded.active;
end $$;
revoke all on function private.sync_inventory_alert_episodes(date,uuid) from public,anon,authenticated;

create function private.inventory_alert_sync_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name='inventory_movements' then
    perform private.sync_inventory_alert_episodes(public.farm_today(),new.item_id);
  else
    perform private.sync_inventory_alert_episodes(public.farm_today(),new.id);
  end if;
  return null;
end $$;
revoke all on function private.inventory_alert_sync_trigger() from public,anon,authenticated;
create trigger zz_inventory_alerts_after_movement after insert on public.inventory_movements
  for each row execute function private.inventory_alert_sync_trigger();
create trigger zz_inventory_alerts_after_item_change after update of minimum_stock,active on public.inventory_items
  for each row execute function private.inventory_alert_sync_trigger();
select private.sync_inventory_alert_episodes(public.farm_today());

drop function if exists public.inventory_alerts();
create function public.inventory_alerts(p_date date default null)
returns table(alert_id text,item_id uuid,item_name text,base_unit text,alert_kind text,severity text,
  total_stock numeric,usable_stock numeric,expired_stock numeric,minimum_stock numeric,
  nearest_expiry date,nearest_expiry_lot text,nearest_state text,expiring_quantity numeric,
  expired_lots integer,expiring_lots integer,is_read boolean,started_at timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
declare v_user uuid:=auth.uid(); v_day date:=coalesce(p_date,public.farm_today());
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  elsif not private.has_farm_permission('inventory.view') then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if v_day is null or v_day<>public.farm_today() then raise exception 'INVENTORY_DATE_INVALID' using errcode='P0001'; end if;
  return query
  with stocks as materialized (select s.* from public.inventory_stock_on(v_day,null) s),
  active_states as (
    select s.item_id,'low_stock'::text alert_kind,s.active and s.low_stock is true active from stocks s
    union all select s.item_id,'out_of_stock',s.active and s.out_of_stock is true and coalesce((
      select p.has_positive_movement from private.inventory_current_stock_projection p where p.item_id=s.item_id),false) from stocks s
    union all select s.item_id,'expiry_soon',s.active and s.expiring_lots>0 from stocks s
    union all select s.item_id,'expired_stock',s.active and s.expired_lots>0 from stocks s
  ), saved_episodes as (
    insert into private.inventory_alert_episodes as episode_row (item_id,alert_kind,episode_number,active,started_at,closed_at)
      select a.item_id,a.alert_kind,case when a.active then 1 else 0 end,a.active,
        case when a.active then clock_timestamp() else null end,
        case when a.active then null else clock_timestamp() end
      from active_states a
      where a.active or exists(select 1 from private.inventory_alert_episodes prior where prior.item_id=a.item_id and prior.alert_kind=a.alert_kind)
    on conflict on constraint inventory_alert_episodes_pkey do update set
      episode_number=episode_row.episode_number+
        case when not episode_row.active and excluded.active then 1 else 0 end,
      started_at=case when not episode_row.active and excluded.active
        then clock_timestamp() else episode_row.started_at end,
      closed_at=case when episode_row.active and not excluded.active
        then clock_timestamp() when excluded.active then null else episode_row.closed_at end,
      active=excluded.active
    where episode_row.active is distinct from excluded.active
    returning episode_row.item_id,episode_row.alert_kind,episode_row.episode_number,episode_row.active,episode_row.started_at
  ), episodes as (
    select e.item_id,e.alert_kind,e.episode_number,e.active,e.started_at from saved_episodes e
    union all
    select e.item_id,e.alert_kind,e.episode_number,e.active,e.started_at
    from private.inventory_alert_episodes e where e.active
      and not exists(select 1 from saved_episodes changed where changed.item_id=e.item_id and changed.alert_kind=e.alert_kind)
  )
  select (case e.alert_kind when 'low_stock' then 'stock:low:' when 'out_of_stock' then 'stock:empty:' when 'expiry_soon' then 'stock:expiry:' else 'stock:expired:' end)
      ||e.item_id::text||':'||e.episode_number::text,
    e.item_id,i.name,i.base_unit,e.alert_kind,
    case when e.alert_kind in ('expired_stock','out_of_stock') then 'urgent' else 'warning' end,
    s.current_stock,s.usable_stock,s.expired_stock,s.minimum_stock,s.nearest_expiry,s.nearest_expiry_lot,s.nearest_state,
    coalesce(s.expiring_soon_stock,0),s.expired_lots,s.expiring_lots,
    exists(select 1 from private.user_alert_seen seen where seen.user_id=v_user and seen.alert_id=
      (case e.alert_kind when 'low_stock' then 'stock:low:' when 'out_of_stock' then 'stock:empty:' when 'expiry_soon' then 'stock:expiry:' else 'stock:expired:' end)||e.item_id::text||':'||e.episode_number::text),e.started_at
  from active_states a join episodes e on e.item_id=a.item_id and e.alert_kind=a.alert_kind
  join public.inventory_items i on i.id=e.item_id join stocks s on s.item_id=e.item_id
  where a.active and e.episode_number>0 and i.active
  order by case e.alert_kind when 'expired_stock' then 0 when 'out_of_stock' then 1 when 'low_stock' then 2 else 3 end,i.name
  limit 50;
end $$;
revoke all on function public.inventory_alerts(date) from public,anon,authenticated;
grant execute on function public.inventory_alerts(date) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_alerts(date) to anon; end if; end $$;

create function public.mark_alerts_seen(p_ids text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare v_user uuid:=auth.uid(); v_inserted integer;
begin
  if v_user is null or not private.has_farm_permission('inventory.view') then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_ids is null or cardinality(p_ids)>50 or exists(select 1 from unnest(p_ids) id where id is null or char_length(id)>200) then
    raise exception 'INVENTORY_ALERT_ACK_INVALID' using errcode='P0001'; end if;
  delete from private.user_alert_seen where seen_at < clock_timestamp()-interval '180 days';
  insert into private.user_alert_seen(user_id,alert_id)
  select v_user,requested.alert_id from (select distinct unnest(p_ids) alert_id) requested
  where exists(select 1 from private.inventory_alert_episodes e where e.active and requested.alert_id=
    (case e.alert_kind when 'low_stock' then 'stock:low:' when 'out_of_stock' then 'stock:empty:' else case e.alert_kind when 'expiry_soon' then 'stock:expiry:' else 'stock:expired:' end end)||e.item_id::text||':'||e.episode_number::text)
  on conflict(user_id,alert_id) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted;
end $$;
revoke all on function public.mark_alerts_seen(text[]) from public,anon,authenticated;
grant execute on function public.mark_alerts_seen(text[]) to authenticated;

-- Preserve the original stock columns and append lot-aware balances.
create function private.inventory_stock_on_current(p_as_of date,p_item_id uuid default null)
returns table (
  item_id uuid,item_name text,category_id uuid,category_name text,base_unit text,item_type text,
  minimum_stock numeric,active boolean,current_stock numeric,low_stock boolean,out_of_stock boolean,
  last_movement_date date,revision integer,usable_stock numeric,expired_stock numeric,
  nearest_expiry date,nearest_expiry_lot text,nearest_state text,
  expiring_soon_stock numeric,expired_lots integer,expiring_lots integer,usable_out_of_stock boolean
)
language sql stable security definer set search_path = '' as $$
  with warning as (
    select coalesce(s.inventory_expiry_warning_days,30)::integer days from public.settings s where s.id=1
  ), movements as (
    select p.item_id,p.total_stock,p.last_movement_date
    from private.inventory_current_stock_projection p
    where p_item_id is null or p.item_id=p_item_id
  ), current_lots as materialized (
    select l.id lot_id,l.item_id,l.expiry_date,l.received_date,l.batch_code,
      coalesce(p.remaining_quantity,0)::numeric remaining
    from public.inventory_lots l
    left join private.inventory_current_lot_projection p on p.lot_id=l.id
    where l.received_date<=p_as_of and (p_item_id is null or l.item_id=p_item_id)
  ), lot_totals as (
    select l.item_id,coalesce(sum(l.remaining),0)::numeric allocated_lots,
      coalesce(sum(l.remaining) filter(where l.remaining>0 and (l.expiry_date is null or l.expiry_date>=p_as_of)),0)::numeric usable_lots,
      coalesce(sum(l.remaining) filter(where l.remaining>0 and l.expiry_date is not null and l.expiry_date<p_as_of),0)::numeric expired,
      coalesce(sum(l.remaining) filter(where l.remaining>0 and l.expiry_date is not null and l.expiry_date>=p_as_of and l.expiry_date<=p_as_of+(select days from warning)),0)::numeric expiring,
      count(*) filter(where l.remaining>0 and l.expiry_date is not null and l.expiry_date<p_as_of)::integer expired_lots,
      count(*) filter(where l.remaining>0 and l.expiry_date is not null and l.expiry_date>=p_as_of and l.expiry_date<=p_as_of+(select days from warning))::integer expiring_lots
    from current_lots l group by l.item_id
  ), nearest_lots as (
    select distinct on (l.item_id) l.item_id,l.expiry_date,
      coalesce(nullif(l.batch_code,''),'Purana stock') nearest_lot,
      case when l.expiry_date<p_as_of then 'expired'
        when l.expiry_date<=p_as_of+(select days from warning) then 'expiring' else 'ok' end nearest_state
    from current_lots l where l.remaining>0 and l.expiry_date is not null
    order by l.item_id,l.expiry_date,l.received_date,l.lot_id
  )
  select i.id,i.name,i.category_id,c.name,i.base_unit,i.item_type,i.minimum_stock,i.active,
    coalesce(m.total_stock,0)::numeric,
    i.minimum_stock>0 and
      (coalesce(t.usable_lots,0)+greatest(coalesce(m.total_stock,0)-coalesce(t.allocated_lots,0),0))>0 and
      (coalesce(t.usable_lots,0)+greatest(coalesce(m.total_stock,0)-coalesce(t.allocated_lots,0),0))<=i.minimum_stock,
    coalesce(m.total_stock,0)=0,m.last_movement_date,i.revision,
    (coalesce(t.usable_lots,0)+greatest(coalesce(m.total_stock,0)-coalesce(t.allocated_lots,0),0))::numeric,
    coalesce(t.expired,0)::numeric,n.expiry_date,n.nearest_lot,n.nearest_state,coalesce(t.expiring,0)::numeric,
    coalesce(t.expired_lots,0),coalesce(t.expiring_lots,0),
    coalesce(m.total_stock,0)>0 and coalesce(t.usable_lots,0)+greatest(coalesce(m.total_stock,0)-coalesce(t.allocated_lots,0),0)<=0
  from public.inventory_items i join public.inventory_categories c on c.id=i.category_id
  left join movements m on m.item_id=i.id left join lot_totals t on t.item_id=i.id
  left join nearest_lots n on n.item_id=i.id
  where p_item_id is null or i.id=p_item_id
  order by i.active desc,i.name,i.id
$$;
revoke all on function private.inventory_stock_on_current(date,uuid) from public,anon,authenticated;

drop function public.inventory_stock_on(date);
create function public.inventory_stock_on(p_as_of date,p_item_id uuid default null)
returns table (
  item_id uuid,item_name text,category_id uuid,category_name text,base_unit text,item_type text,
  minimum_stock numeric,active boolean,current_stock numeric,low_stock boolean,out_of_stock boolean,
  last_movement_date date,revision integer,usable_stock numeric,expired_stock numeric,
  nearest_expiry date,nearest_expiry_lot text,nearest_state text,
  expiring_soon_stock numeric,expired_lots integer,expiring_lots integer,usable_out_of_stock boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare v_warning integer; v_use_current_projection boolean;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  elsif not private.has_farm_permission('inventory.view') then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_as_of is null or p_as_of>public.farm_today() or p_as_of<public.farm_today()-3660 then raise exception 'INVENTORY_DATE_INVALID' using errcode='P0001'; end if;
  v_use_current_projection:=p_as_of=public.farm_today()
    and not exists(select 1 from private.inventory_current_stock_projection p where p.last_movement_date>p_as_of)
    and not exists(select 1 from private.inventory_current_lot_projection p where p.last_allocation_date>p_as_of);
  if v_use_current_projection then
    return query select * from private.inventory_stock_on_current(p_as_of,p_item_id);
    return;
  end if;
  select inventory_expiry_warning_days into v_warning from public.settings where id=1;
  return query
  with movement_totals as materialized (
    select m.item_id, sum(m.quantity_delta)::numeric total_stock, max(m.movement_date) last_movement_date
    from public.inventory_movements m where m.movement_date<=p_as_of and (p_item_id is null or m.item_id=p_item_id) group by m.item_id
  ), lot_balances as materialized (
    select l.id lot_id,l.item_id,l.expiry_date,
      coalesce(sum(a.quantity_delta) filter(where a.allocation_date<=p_as_of),0)::numeric remaining
    from public.inventory_lots l
    left join public.inventory_lot_allocations a on a.lot_id=l.id and a.allocation_date<=p_as_of
    where l.received_date<=p_as_of and (p_item_id is null or l.item_id=p_item_id)
    group by l.id,l.item_id,l.expiry_date
  ), lot_totals as (
    select b.item_id,
      coalesce(sum(b.remaining),0)::numeric allocated_lots,
      coalesce(sum(b.remaining) filter(where b.remaining>0 and (b.expiry_date is null or b.expiry_date>=p_as_of)),0)::numeric usable_lots,
      coalesce(sum(b.remaining) filter(where b.remaining>0 and b.expiry_date is not null and b.expiry_date<p_as_of),0)::numeric expired,
      min(b.expiry_date) filter(where b.remaining>0 and b.expiry_date is not null) nearest_expiry,
      (array_agg(coalesce(nullif(l.batch_code,''),'Purana stock') order by b.expiry_date,l.received_date,b.lot_id)
        filter(where b.remaining>0 and b.expiry_date is not null))[1] nearest_lot,
      (array_agg(public.inventory_expiry_state(b.expiry_date,p_as_of,v_warning)
        order by b.expiry_date,l.received_date,b.lot_id)
        filter(where b.remaining>0 and b.expiry_date is not null))[1] nearest_state,
      coalesce(sum(b.remaining) filter(where b.remaining>0 and b.expiry_date is not null and b.expiry_date>=p_as_of and b.expiry_date<=p_as_of+v_warning),0)::numeric expiring,
      count(*) filter(where b.remaining>0 and b.expiry_date is not null and b.expiry_date<p_as_of)::integer expired_lots,
      count(*) filter(where b.remaining>0 and b.expiry_date is not null and b.expiry_date>=p_as_of and b.expiry_date<=p_as_of+v_warning)::integer expiring_lots
    from lot_balances b join public.inventory_lots l on l.id=b.lot_id
    group by b.item_id
  )
  select i.id,i.name,i.category_id,c.name,i.base_unit,i.item_type,i.minimum_stock,i.active,
    coalesce(m.total_stock,0)::numeric,
    i.minimum_stock>0 and (coalesce(lot.usable_lots,0)+greatest(coalesce(m.total_stock,0)-coalesce(lot.allocated_lots,0),0))>0
      and (coalesce(lot.usable_lots,0)+greatest(coalesce(m.total_stock,0)-coalesce(lot.allocated_lots,0),0))<=i.minimum_stock,
    coalesce(m.total_stock,0)=0,
    m.last_movement_date,i.revision,
    (coalesce(lot.usable_lots,0)+greatest(coalesce(m.total_stock,0)-coalesce(lot.allocated_lots,0),0))::numeric,
    coalesce(lot.expired,0)::numeric,
    lot.nearest_expiry,lot.nearest_lot,lot.nearest_state,coalesce(lot.expiring,0)::numeric,
    coalesce(lot.expired_lots,0),coalesce(lot.expiring_lots,0),
    coalesce(m.total_stock,0)>0 and coalesce(lot.usable_lots,0)+greatest(coalesce(m.total_stock,0)-coalesce(lot.allocated_lots,0),0)<=0
  from public.inventory_items i join public.inventory_categories c on c.id=i.category_id
  left join movement_totals m on m.item_id=i.id left join lot_totals lot on lot.item_id=i.id
  where p_item_id is null or i.id=p_item_id
  order by i.active desc,i.name,i.id;
end $$;
revoke all on function public.inventory_stock_on(date,uuid) from public,anon,authenticated;
grant execute on function public.inventory_stock_on(date,uuid) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_stock_on(date,uuid) to anon; end if; end $$;

drop function if exists public.inventory_report_lots(date,date,uuid,uuid,text,text,integer,integer);
create function public.inventory_report_lots(
  p_from date,p_to date,p_item_id uuid default null,p_category_id uuid default null,
  p_search text default null,p_batch text default null,p_expiry_states text[] default null,
  p_limit integer default 50,p_offset integer default 0
) returns table(lot_id uuid,item_id uuid,item_name text,category_id uuid,category_name text,base_unit text,
  received_date date,batch_code text,expiry_date date,is_legacy boolean,received_quantity numeric,
  used_quantity numeric,wasted_quantity numeric,remaining_quantity numeric,usable_quantity numeric,
  expired_quantity numeric,minimum_stock numeric,alert_status text,matched_count bigint,remaining_by_unit jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare v_search text:=nullif(btrim(p_search),''); v_batch text:=nullif(btrim(p_batch),''); v_warning integer; v_use_current_projection boolean;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  elsif not private.has_farm_permission('inventory.view') then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_from is null or p_to is null or p_from>p_to or p_to>public.farm_today() or p_from<public.farm_today()-3660
     or char_length(coalesce(v_search,''))>100 or char_length(coalesce(v_batch,''))>100
     or (p_expiry_states is not null and exists(select 1 from unnest(p_expiry_states) s where s not in('expired','expiring','ok','no_expiry','purana')))
     or p_limit not between 1 and 200 or p_offset not between 0 and 100000 then
    raise exception 'INVENTORY_REPORT_PERIOD_INVALID' using errcode='P0001'; end if;
  select s.inventory_expiry_warning_days into v_warning from public.settings s where s.id=1;
  v_warning:=coalesce(v_warning,30);
  v_use_current_projection:=p_to=public.farm_today()
    and not exists(select 1 from private.inventory_current_stock_projection p where p.last_movement_date>p_to)
    and not exists(select 1 from private.inventory_current_lot_projection p where p.last_allocation_date>p_to);
  if v_use_current_projection then
    return query
    with current_lots as materialized (
      select l.id lot_id,l.item_id,l.received_date,l.batch_code,l.expiry_date,
        coalesce(p.received_quantity,0)::numeric received_quantity,
        coalesce(p.used_quantity,0)::numeric used_quantity,
        coalesce(p.wasted_quantity,0)::numeric wasted_quantity,
        coalesce(p.remaining_quantity,0)::numeric remaining_quantity
      from public.inventory_lots l left join private.inventory_current_lot_projection p on p.lot_id=l.id
      where l.received_date<=p_to and (p_item_id is null or l.item_id=p_item_id)
    ), allocated_stocks as (
      select l.item_id,coalesce(sum(l.remaining_quantity),0)::numeric total
      from current_lots l group by l.item_id
    ), real_rows as (
      select l.lot_id,i.id item_id,i.name item_name,i.category_id,c.name category_name,i.base_unit,
        l.received_date,l.batch_code,l.expiry_date,false is_legacy,
        l.received_quantity,l.used_quantity,l.wasted_quantity,l.remaining_quantity,
        case when l.expiry_date is null or l.expiry_date>=p_to then l.remaining_quantity else 0 end::numeric usable_quantity,
        case when l.expiry_date is not null and l.expiry_date<p_to then l.remaining_quantity else 0 end::numeric expired_quantity,
        i.minimum_stock,public.inventory_expiry_state(l.expiry_date,p_to,v_warning) alert_status
      from current_lots l join public.inventory_items i on i.id=l.item_id
      join public.inventory_categories c on c.id=i.category_id
    ), purana_rows as (
      select null::uuid lot_id,i.id item_id,i.name item_name,i.category_id,c.name category_name,i.base_unit,
        null::date received_date,null::text batch_code,null::date expiry_date,true is_legacy,
        coalesce(s.purana_received,0)::numeric received_quantity,coalesce(s.purana_used,0)::numeric used_quantity,
        coalesce(s.purana_wasted,0)::numeric wasted_quantity,
        greatest(coalesce(s.total_stock,0)-coalesce(a.total,0),0)::numeric remaining_quantity,
        greatest(coalesce(s.total_stock,0)-coalesce(a.total,0),0)::numeric usable_quantity,0::numeric expired_quantity,
        i.minimum_stock,'purana'::text alert_status
      from public.inventory_items i join public.inventory_categories c on c.id=i.category_id
      left join private.inventory_current_stock_projection s on s.item_id=i.id
      left join allocated_stocks a on a.item_id=i.id
      where (p_item_id is null or i.id=p_item_id) and (p_category_id is null or i.category_id=p_category_id)
        and (coalesce(s.total_stock,0)-coalesce(a.total,0)>0 or coalesce(s.purana_received,0)>0
          or coalesce(s.purana_used,0)>0 or coalesce(s.purana_wasted,0)>0)
    ), all_rows as (select * from real_rows union all select * from purana_rows), filtered as (
      select r.* from all_rows r
      where (p_category_id is null or r.category_id=p_category_id)
        and (v_search is null or position(lower(v_search) in lower(concat_ws(' ',r.item_name,r.category_name,r.batch_code)))>0)
        and (v_batch is null or position(lower(v_batch) in lower(coalesce(r.batch_code,case when r.is_legacy then 'Purana stock' else '' end)))>0)
        and (p_expiry_states is null or cardinality(p_expiry_states)=0 or r.alert_status=any(p_expiry_states))
    ), unit_totals as (
      select f.base_unit,count(*)::bigint row_count,coalesce(sum(f.remaining_quantity),0)::numeric total
      from filtered f group by f.base_unit
    ), totals as (
      select coalesce(sum(u.row_count),0)::bigint matched_count,
        coalesce(jsonb_object_agg(u.base_unit,u.total),'{}'::jsonb) remaining_by_unit from unit_totals u
    ), page as materialized (
      select f.* from filtered f
      order by f.item_name,(f.is_legacy),(f.expiry_date is null),f.expiry_date,f.received_date,f.lot_id
      limit p_limit offset p_offset
    )
    select f.lot_id,f.item_id,f.item_name,f.category_id,f.category_name,f.base_unit,f.received_date,f.batch_code,f.expiry_date,f.is_legacy,
      f.received_quantity,f.used_quantity,f.wasted_quantity,f.remaining_quantity,f.usable_quantity,f.expired_quantity,f.minimum_stock,f.alert_status,
      t.matched_count,t.remaining_by_unit
    from page f cross join totals t
    order by f.item_name,(f.is_legacy),(f.expiry_date is null),f.expiry_date,f.received_date,f.lot_id;
    return;
  end if;
  return query
  with allocation_history as materialized (
    select a.lot_id,a.movement_id,a.allocation_date,a.quantity_delta,a.kind,l.item_id,
      m.movement_type,m.movement_date
    from public.inventory_lot_allocations a join public.inventory_lots l on l.id=a.lot_id
    left join public.inventory_movements m on m.id=a.movement_id
    where p_item_id is null or l.item_id=p_item_id
  ), movement_allocations as (
    select h.movement_id,
      coalesce(sum(h.quantity_delta) filter(where h.quantity_delta>0 and h.kind='movement'),0)::numeric allocated_in,
      coalesce(sum(-h.quantity_delta) filter(where h.quantity_delta<0 and h.kind='movement'),0)::numeric allocated_out
    from allocation_history h where h.movement_id is not null and h.movement_date<=p_to
    group by h.movement_id
  ), movement_item_totals as (
    select m.item_id,coalesce(sum(m.quantity_delta),0)::numeric total,
      coalesce(sum(greatest(m.quantity_delta-coalesce(a.allocated_in,0),0)) filter(where m.quantity_delta>0),0)::numeric received,
      coalesce(sum(greatest(-m.quantity_delta-coalesce(a.allocated_out,0),0)) filter(where m.quantity_delta<0 and m.movement_type='usage'),0)::numeric used,
      coalesce(sum(greatest(-m.quantity_delta-coalesce(a.allocated_out,0),0)) filter(where m.quantity_delta<0 and m.movement_type='wastage'),0)::numeric wasted
    from public.inventory_movements m left join movement_allocations a on a.movement_id=m.id
    where m.movement_date<=p_to and (p_item_id is null or m.item_id=p_item_id)
    group by m.item_id
  ), period_lot_movements as (
    select h.lot_id,
      coalesce(sum(h.quantity_delta) filter(where h.quantity_delta>0 and h.movement_type in('opening','purchase','adjustment')),0)::numeric received,
      coalesce(sum(-h.quantity_delta) filter(where h.quantity_delta<0 and h.movement_type='usage'),0)::numeric used,
      coalesce(sum(-h.quantity_delta) filter(where h.quantity_delta<0 and h.movement_type='wastage'),0)::numeric wasted
    from allocation_history h
    where h.kind='movement' and h.movement_date<=p_to
    group by h.lot_id
  ), balances as (
    select h.lot_id,sum(h.quantity_delta) filter(where h.allocation_date<=p_to)::numeric remaining,
      min(h.allocation_date) filter(where h.quantity_delta>0 and h.allocation_date<=p_to) first_receipt
    from allocation_history h group by h.lot_id
  ), allocated_stocks as (
    select h.item_id,coalesce(sum(h.quantity_delta) filter(where h.allocation_date<=p_to),0)::numeric total
    from allocation_history h group by h.item_id
  ), real_rows as (
    select l.id lot_id,i.id item_id,i.name item_name,i.category_id,c.name category_name,i.base_unit,
      l.received_date,l.batch_code,l.expiry_date,false is_legacy,
      coalesce(pm.received,0)::numeric received_quantity,coalesce(pm.used,0)::numeric used_quantity,
      coalesce(pm.wasted,0)::numeric wasted_quantity,coalesce(b.remaining,0)::numeric remaining_quantity,
      case when l.expiry_date is null or l.expiry_date>=p_to then coalesce(b.remaining,0) else 0 end::numeric usable_quantity,
      case when l.expiry_date is not null and l.expiry_date<p_to then coalesce(b.remaining,0) else 0 end::numeric expired_quantity,
      i.minimum_stock,public.inventory_expiry_state(l.expiry_date,p_to,v_warning) alert_status
    from public.inventory_lots l join balances b on b.lot_id=l.id and b.first_receipt<=p_to
    join public.inventory_items i on i.id=l.item_id join public.inventory_categories c on c.id=i.category_id
    left join period_lot_movements pm on pm.lot_id=l.id
    where (p_item_id is null or i.id=p_item_id) and (p_category_id is null or i.category_id=p_category_id)
  ), purana_rows as (
    select null::uuid lot_id,i.id item_id,i.name item_name,i.category_id,c.name category_name,i.base_unit,
      null::date received_date,null::text batch_code,null::date expiry_date,true is_legacy,
      coalesce(s.received,0)::numeric received_quantity,coalesce(s.used,0)::numeric used_quantity,
      coalesce(s.wasted,0)::numeric wasted_quantity,
      greatest(coalesce(s.total,0)-coalesce(a.total,0),0)::numeric remaining_quantity,
      greatest(coalesce(s.total,0)-coalesce(a.total,0),0)::numeric usable_quantity,0::numeric expired_quantity,
      i.minimum_stock,'purana'::text alert_status
    from public.inventory_items i join public.inventory_categories c on c.id=i.category_id
    left join movement_item_totals s on s.item_id=i.id left join allocated_stocks a on a.item_id=i.id
    where (p_item_id is null or i.id=p_item_id) and (p_category_id is null or i.category_id=p_category_id)
      and (coalesce(s.total,0)-coalesce(a.total,0)>0 or coalesce(s.received,0)>0 or coalesce(s.used,0)>0 or coalesce(s.wasted,0)>0)
  ), all_rows as (select * from real_rows union all select * from purana_rows), filtered as (
    select r.* from all_rows r
    where (v_search is null or position(lower(v_search) in lower(concat_ws(' ',r.item_name,r.category_name,r.batch_code)))>0)
      and (v_batch is null or position(lower(v_batch) in lower(coalesce(r.batch_code,case when r.is_legacy then 'Purana stock' else '' end)))>0)
      and (p_expiry_states is null or cardinality(p_expiry_states)=0 or r.alert_status=any(p_expiry_states))
  ), unit_totals as (
    select f.base_unit,count(*)::bigint row_count,coalesce(sum(f.remaining_quantity),0)::numeric total
    from filtered f group by f.base_unit
  ), totals as (
    select coalesce(sum(u.row_count),0)::bigint matched_count,
      coalesce(jsonb_object_agg(u.base_unit,u.total),'{}'::jsonb) remaining_by_unit from unit_totals u
  ), page as materialized (
    select f.* from filtered f
    order by f.item_name,(f.is_legacy),(f.expiry_date is null),f.expiry_date,f.received_date,f.lot_id
    limit p_limit offset p_offset
  )
  select f.lot_id,f.item_id,f.item_name,f.category_id,f.category_name,f.base_unit,f.received_date,f.batch_code,f.expiry_date,f.is_legacy,
    f.received_quantity,f.used_quantity,f.wasted_quantity,f.remaining_quantity,f.usable_quantity,f.expired_quantity,f.minimum_stock,f.alert_status,
    t.matched_count,t.remaining_by_unit
  from page f cross join totals t
  order by f.item_name,(f.is_legacy),(f.expiry_date is null),f.expiry_date,f.received_date,f.lot_id;
end $$;
revoke all on function public.inventory_report_lots(date,date,uuid,uuid,text,text,text[],integer,integer) from public,anon,authenticated;
grant execute on function public.inventory_report_lots(date,date,uuid,uuid,text,text,text[],integer,integer) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_report_lots(date,date,uuid,uuid,text,text,text[],integer,integer) to anon; end if; end $$;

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
