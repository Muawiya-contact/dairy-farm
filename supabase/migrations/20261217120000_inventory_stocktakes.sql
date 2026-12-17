-- Physical inventory counts are immutable snapshots. Only posting writes
-- inventory movements; no count operation creates a financial transaction.
create sequence public.staff_worker_no_seq start with 1;
revoke all on sequence public.staff_worker_no_seq from public, anon, authenticated;
grant usage on sequence public.staff_worker_no_seq to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant usage on sequence public.staff_worker_no_seq to anon; end if; end $$;
alter table public.staff add column worker_no text;
with numbered_staff as materialized (
  select id,nextval('public.staff_worker_no_seq') number from public.staff order by created_at,id
)
update public.staff s set worker_no='W-'||lpad(n.number::text,4,'0') from numbered_staff n where n.id=s.id;
alter table public.staff alter column worker_no set default ('W-'||lpad(nextval('public.staff_worker_no_seq')::text,4,'0'));
alter table public.staff alter column worker_no set not null;
create unique index staff_worker_no_uq on public.staff(worker_no);

create sequence public.inventory_count_number_seq start with 1;
revoke all on sequence public.inventory_count_number_seq from public, anon, authenticated;

create table public.inventory_counts (
  id uuid primary key default gen_random_uuid(),
  count_no bigint not null unique default nextval('public.inventory_count_number_seq'),
  count_date date not null,
  scope text not null check (scope in ('all', 'category', 'items')),
  scope_category_id uuid references public.inventory_categories(id) on delete restrict,
  scope_item_ids uuid[] not null default '{}',
  blind boolean not null default true,
  status text not null default 'counting' check (status in ('counting','review','posted','cancelled')),
  note text check (note is null or char_length(note) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default clock_timestamp(),
  submitted_at timestamptz,
  posted_at timestamptz,
  posted_by uuid references auth.users(id) on delete set null,
  post_reason text check (post_reason is null or char_length(post_reason) <= 500),
  post_request_id uuid unique,
  post_request_payload jsonb,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  version integer not null default 1 check (version > 0),
  request_id uuid not null unique,
  request_payload jsonb not null,
  constraint inventory_counts_scope_shape check (
    (scope = 'all' and scope_category_id is null and cardinality(scope_item_ids) = 0)
    or (scope = 'category' and scope_category_id is not null and cardinality(scope_item_ids) = 0)
    or (scope = 'items' and scope_category_id is null and cardinality(scope_item_ids) > 0)
  ),
  constraint inventory_counts_state_shape check (
    (status = 'counting' and submitted_at is null and posted_at is null and post_request_id is null and cancelled_at is null)
    or (status = 'review' and submitted_at is not null and posted_at is null and post_request_id is null and cancelled_at is null)
    or (status = 'posted' and submitted_at is not null and posted_at is not null and posted_by is not null and post_request_id is not null and post_request_payload is not null and cancelled_at is null)
    or (status = 'cancelled' and posted_at is null and post_request_id is null and cancelled_at is not null and cancel_reason is not null)
  )
);
create unique index inventory_counts_one_open_idx on public.inventory_counts ((true)) where status in ('counting','review');
create index inventory_counts_status_date_idx on public.inventory_counts(status, count_date desc, id desc);
create index inventory_counts_date_idx on public.inventory_counts(count_date desc, count_no desc);

-- Preserve a direct, permission-checked path from a stock movement back to its
-- posted count, so item history can open the exact count report.
alter table public.inventory_movements add column inventory_count_id uuid
  references public.inventory_counts(id) on delete restrict;
create index inventory_movements_count_idx on public.inventory_movements(inventory_count_id)
  where inventory_count_id is not null;
drop function public.inventory_item_history(uuid,date,date);
create function public.inventory_item_history(p_item_id uuid,p_from date,p_to date)
returns table (
  movement_id uuid,movement_seq bigint,item_id uuid,movement_date date,movement_type text,
  quantity_delta numeric,entered_quantity numeric,entered_unit text,stock_unit text,
  recorded_stock_before numeric,recorded_stock_after numeric,running_balance_after numeric,
  unit_rate numeric,total_amount numeric,account_id uuid,account_name text,expense_id uuid,
  staff_id uuid,staff_name text,supplier text,reference text,batch_code text,expiry_date date,
  purpose text,reason text,note text,actor_id uuid,inventory_count_id uuid
)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_item_id is null or p_from is null or p_to is null or p_from>p_to
    or p_to>public.farm_today() or p_to-p_from>3660 then
    raise exception 'INVENTORY_HISTORY_PERIOD_INVALID' using errcode='P0001';
  end if;
  if not exists(select 1 from public.inventory_items where id=p_item_id) then
    raise exception 'INVENTORY_ITEM_NOT_FOUND' using errcode='P0001';
  end if;
  return query
  with ordered as (
    select m.*,sum(m.quantity_delta) over(order by m.movement_date,m.movement_seq) running_balance
    from public.inventory_movements m where m.item_id=p_item_id and m.movement_date<=p_to
  )
  select o.id,o.movement_seq,o.item_id,o.movement_date,o.movement_type,o.quantity_delta,
    o.entered_quantity,o.entered_unit,o.stock_unit,o.recorded_stock_before,o.recorded_stock_after,
    o.running_balance,o.unit_rate,o.total_amount,o.account_id,a.name,o.expense_id,o.staff_id,s.name,
    o.supplier,o.reference,o.batch_code,o.expiry_date,o.purpose,o.reason,o.note,o.actor_id,o.inventory_count_id
  from ordered o left join public.accounts a on a.id=o.account_id left join public.staff s on s.id=o.staff_id
  where o.movement_date between p_from and p_to order by o.movement_date,o.movement_seq;
end $$;
revoke all on function public.inventory_item_history(uuid,date,date) from public,anon,authenticated;
grant execute on function public.inventory_item_history(uuid,date,date) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then
  grant execute on function public.inventory_item_history(uuid,date,date) to anon;
end if; end $$;

create table public.inventory_count_lines (
  id uuid primary key default gen_random_uuid(),
  count_id uuid not null references public.inventory_counts(id) on delete restrict,
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  lot_id uuid references public.inventory_lots(id) on delete restrict,
  line_key text not null,
  is_legacy boolean not null default false,
  is_found boolean not null default false,
  found_batch_code text,
  found_expiry_date date,
  base_unit text not null check (base_unit in ('kg','g','litre','ml','bag','bori','piece','bottle','ton')),
  expected_qty numeric(14,6) not null check (expected_qty >= 0),
  expected_seq bigint not null default 0 check (expected_seq >= 0),
  counted_qty numeric(14,6) check (counted_qty is null or (counted_qty >= 0 and counted_qty = round(counted_qty,6))),
  entered_qty numeric(14,6) check (entered_qty is null or (entered_qty >= 0 and entered_qty = round(entered_qty,6))),
  entered_unit text check (entered_unit is null or entered_unit in ('kg','g','litre','ml','bag','bori','piece','bottle','ton')),
  note text check (note is null or char_length(note) <= 500),
  mark_wastage boolean not null default false,
  counted_by uuid references auth.users(id) on delete set null,
  counted_at timestamptz,
  version integer not null default 1 check (version > 0),
  posted_movement_ids uuid[] not null default '{}',
  superseded_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  constraint inventory_count_line_shape check (
    (is_found and lot_id is null and not is_legacy and found_batch_code is not null)
    or (not is_found and found_batch_code is null and found_expiry_date is null and (
      (is_legacy and lot_id is null)
      or (not is_legacy and lot_id is not null)
      or (not is_legacy and lot_id is null and expected_qty=0 and line_key like '%:untracked')
    ))
  ),
  constraint inventory_count_line_entry_shape check (
    (counted_qty is null and entered_qty is null and entered_unit is null and counted_at is null)
    or (counted_qty is not null and entered_qty is not null and entered_unit is not null and counted_at is not null)
  )
);
create unique index inventory_count_lines_lot_uq on public.inventory_count_lines(count_id,item_id,lot_id)
  where lot_id is not null and not is_found;
create unique index inventory_count_lines_legacy_uq on public.inventory_count_lines(count_id,item_id)
  where lot_id is null and is_legacy and not is_found;
create unique index inventory_count_lines_untracked_uq on public.inventory_count_lines(count_id,item_id)
  where lot_id is null and not is_legacy and not is_found;
create index inventory_count_lines_count_item_idx on public.inventory_count_lines(count_id,item_id) where superseded_at is null;
create index inventory_count_lines_item_lot_idx on public.inventory_count_lines(item_id,lot_id);
create index inventory_count_lines_stale_idx on public.inventory_count_lines(count_id,expected_seq) where superseded_at is null;

create table public.inventory_count_counters (
  count_id uuid not null references public.inventory_counts(id) on delete restrict,
  staff_id uuid not null references public.staff(id) on delete restrict,
  primary key (count_id,staff_id)
);
create index inventory_count_counters_staff_idx on public.inventory_count_counters(staff_id,count_id);

create table public.inventory_count_line_events (
  id uuid primary key default gen_random_uuid(),
  count_id uuid not null references public.inventory_counts(id) on delete restrict,
  line_id uuid references public.inventory_count_lines(id) on delete restrict,
  event_type text not null check (event_type in ('started','saved','recounted','found_line','submitted','reopened','posted','cancelled')),
  before_state jsonb,
  after_state jsonb,
  reason text,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index inventory_count_line_events_count_idx on public.inventory_count_line_events(count_id,created_at,id);
alter table public.inventory_counts enable row level security;
alter table public.inventory_count_lines enable row level security;
alter table public.inventory_count_counters enable row level security;
alter table public.inventory_count_line_events enable row level security;
revoke all on public.inventory_counts, public.inventory_count_lines, public.inventory_count_counters,
  public.inventory_count_line_events from public, anon, authenticated;

create trigger inventory_counts_subscription_guard before insert or update or delete on public.inventory_counts
  for each row execute function private.guard_subscription_write();
create trigger inventory_counts_month_lock before insert or update or delete on public.inventory_counts
  for each row execute function public.trg_month_lock('count_date');
create trigger inventory_count_lines_subscription_guard before insert or update or delete on public.inventory_count_lines
  for each row execute function private.guard_subscription_write();
create trigger inventory_count_counters_subscription_guard before insert or update or delete on public.inventory_count_counters
  for each row execute function private.guard_subscription_write();
create trigger inventory_count_events_subscription_guard before insert or update or delete on public.inventory_count_line_events
  for each row execute function private.guard_subscription_write();

-- Keep the existing stock projection contract and append the latest posted
-- physical count date for each item. Historical stock dates only see counts
-- posted on or before the requested date.
drop function public.inventory_stock_on(date,uuid);
drop function private.inventory_stock_on_current(date,uuid);

create function private.inventory_stock_on_current(p_as_of date,p_item_id uuid default null)
returns table (
  item_id uuid,item_name text,category_id uuid,category_name text,base_unit text,item_type text,
  minimum_stock numeric,active boolean,current_stock numeric,low_stock boolean,out_of_stock boolean,
  last_movement_date date,revision integer,usable_stock numeric,expired_stock numeric,
  nearest_expiry date,nearest_expiry_lot text,nearest_state text,
  expiring_soon_stock numeric,expired_lots integer,expiring_lots integer,usable_out_of_stock boolean,
  last_count_date date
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
  ), count_dates as (
    select l.item_id,max(c.count_date) last_count_date
    from public.inventory_count_lines l join public.inventory_counts c on c.id=l.count_id
    where c.status='posted' and c.count_date<=p_as_of and l.superseded_at is null
      and (p_item_id is null or l.item_id=p_item_id)
    group by l.item_id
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
    coalesce(m.total_stock,0)>0 and coalesce(t.usable_lots,0)+greatest(coalesce(m.total_stock,0)-coalesce(t.allocated_lots,0),0)<=0,
    d.last_count_date
  from public.inventory_items i join public.inventory_categories c on c.id=i.category_id
  left join movements m on m.item_id=i.id left join lot_totals t on t.item_id=i.id
  left join nearest_lots n on n.item_id=i.id left join count_dates d on d.item_id=i.id
  where p_item_id is null or i.id=p_item_id
  order by i.active desc,i.name,i.id
$$;
revoke all on function private.inventory_stock_on_current(date,uuid) from public,anon,authenticated;

create function public.inventory_stock_on(p_as_of date,p_item_id uuid default null)
returns table (
  item_id uuid,item_name text,category_id uuid,category_name text,base_unit text,item_type text,
  minimum_stock numeric,active boolean,current_stock numeric,low_stock boolean,out_of_stock boolean,
  last_movement_date date,revision integer,usable_stock numeric,expired_stock numeric,
  nearest_expiry date,nearest_expiry_lot text,nearest_state text,
  expiring_soon_stock numeric,expired_lots integer,expiring_lots integer,usable_out_of_stock boolean,
  last_count_date date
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
  ), count_dates as (
    select l.item_id,max(c.count_date) last_count_date
    from public.inventory_count_lines l join public.inventory_counts c on c.id=l.count_id
    where c.status='posted' and c.count_date<=p_as_of and l.superseded_at is null
      and (p_item_id is null or l.item_id=p_item_id)
    group by l.item_id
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
    coalesce(m.total_stock,0)>0 and coalesce(lot.usable_lots,0)+greatest(coalesce(m.total_stock,0)-coalesce(lot.allocated_lots,0),0)<=0,
    d.last_count_date
  from public.inventory_items i join public.inventory_categories c on c.id=i.category_id
  left join movement_totals m on m.item_id=i.id left join lot_totals lot on lot.item_id=i.id
  left join count_dates d on d.item_id=i.id
  where p_item_id is null or i.id=p_item_id
  order by i.active desc,i.name,i.id;
end $$;
revoke all on function public.inventory_stock_on(date,uuid) from public,anon,authenticated;
grant execute on function public.inventory_stock_on(date,uuid) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_stock_on(date,uuid) to anon; end if; end $$;

create function private.inventory_count_can_edit(p_count_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then private.demo_access_enabled()
    when private.is_app_owner() then true
    when not private.has_farm_permission('inventory.view') or not private.has_farm_permission('inventory.edit') then false
    else exists (
      select 1 from public.inventory_count_counters c
      join private.team_members tm on tm.staff_id=c.staff_id
      where c.count_id=p_count_id and tm.auth_user_id=auth.uid() and tm.is_active
    )
  end
$$;
revoke all on function private.inventory_count_can_edit(uuid) from public, anon, authenticated;

create function private.inventory_count_can_view(p_count_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then private.demo_access_enabled()
    when private.is_app_owner() then true
    when not private.has_farm_permission('inventory.view') then false
    else exists (
      select 1 from public.inventory_counts c
      where c.id=p_count_id and (c.created_by=auth.uid() or exists (
        select 1 from public.inventory_count_counters cc
        join private.team_members tm on tm.staff_id=cc.staff_id
        where cc.count_id=c.id and tm.auth_user_id=auth.uid() and tm.is_active
      ))
    )
  end
$$;
revoke all on function private.inventory_count_can_view(uuid) from public, anon, authenticated;

create function private.inventory_count_line_stale(p_line_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.inventory_count_lines l
    join public.inventory_counts c on c.id=l.count_id
    where l.id=p_line_id and l.superseded_at is null and (
      exists (select 1 from public.inventory_movements m
        where m.item_id=l.item_id and m.movement_date<=c.count_date and m.movement_seq>l.expected_seq)
      or exists (select 1 from public.inventory_lot_allocations a
        join public.inventory_lots lot on lot.id=a.lot_id
        where lot.item_id=l.item_id and (l.lot_id is null or a.lot_id=l.lot_id)
          and a.allocation_date<=c.count_date and a.event_seq>l.expected_seq)
    )
  )
$$;
revoke all on function private.inventory_count_line_stale(uuid) from public, anon, authenticated;

create function public.inventory_counts_list(p_limit integer default 20,p_offset integer default 0)
returns table (
  id uuid,count_no bigint,count_date date,scope text,scope_category_id uuid,blind boolean,status text,
  note text,started_at timestamptz,submitted_at timestamptz,posted_at timestamptz,
  line_count bigint,counted_count bigint,variance_count bigint,stale_count bigint,
  adjustment_count bigint,wastage_count bigint,counters jsonb,matched_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  elsif not private.has_farm_permission('inventory.view') then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset<0 then
    raise exception 'INVENTORY_COUNT_PAGE_INVALID' using errcode='P0001';
  end if;
  return query
  with visible as materialized (
    select c.*,count(*) over() matched_count
    from public.inventory_counts c
    where auth.uid() is null or private.is_app_owner() or c.created_by=auth.uid() or exists (
      select 1 from public.inventory_count_counters cc join private.team_members tm on tm.staff_id=cc.staff_id
      where cc.count_id=c.id and tm.auth_user_id=auth.uid() and tm.is_active)
    order by (c.status in ('counting','review')) desc,c.count_date desc,c.count_no desc
    limit p_limit offset p_offset
  ), line_summary as (
    select l.count_id,count(*) filter(where l.superseded_at is null) line_count,
      count(l.counted_qty) filter(where l.superseded_at is null) counted_count,
      count(*) filter(where l.superseded_at is null and l.counted_qty is not null and l.counted_qty<>l.expected_qty) variance_count,
      count(*) filter(where l.superseded_at is null and private.inventory_count_line_stale(l.id)) stale_count,
      coalesce(sum(cardinality(l.posted_movement_ids)) filter(where l.superseded_at is null),0)::bigint adjustment_count,
      count(*) filter(where l.superseded_at is null and l.mark_wastage) wastage_count
    from public.inventory_count_lines l join visible v on v.id=l.count_id group by l.count_id
  ), counter_names as (
    select cc.count_id,jsonb_agg(jsonb_build_object('staff_id',s.id,'name',s.name,'worker_no',s.worker_no) order by s.name,s.id) counters
    from public.inventory_count_counters cc join public.staff s on s.id=cc.staff_id join visible v on v.id=cc.count_id
    group by cc.count_id
  )
  select v.id,v.count_no,v.count_date,v.scope,v.scope_category_id,v.blind,v.status,v.note,v.started_at,
    v.submitted_at,v.posted_at,coalesce(ls.line_count,0),coalesce(ls.counted_count,0),
    case when v.blind and auth.uid() is not null and not private.is_app_owner() then null else coalesce(ls.variance_count,0) end,
    coalesce(ls.stale_count,0),coalesce(ls.adjustment_count,0),coalesce(ls.wastage_count,0),coalesce(cn.counters,'[]'::jsonb),v.matched_count
  from visible v left join line_summary ls on ls.count_id=v.id left join counter_names cn on cn.count_id=v.id
  order by (v.status in ('counting','review')) desc,v.count_date desc,v.count_no desc;
end $$;
revoke all on function public.inventory_counts_list(integer,integer) from public,anon,authenticated;
grant execute on function public.inventory_counts_list(integer,integer) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_counts_list(integer,integer) to anon; end if; end $$;

create function public.inventory_count_sheet(
  p_count_id uuid,p_filter text default 'all',p_search text default null,p_limit integer default 50,p_offset integer default 0
)
returns table (
  line_id uuid,item_id uuid,item_name text,category_id uuid,category_name text,lot_id uuid,batch_code text,
  expiry_date date,is_legacy boolean,is_found boolean,found_batch_code text,found_expiry_date date,base_unit text,
  expected_qty numeric,counted_qty numeric,entered_qty numeric,entered_unit text,variance numeric,note text,mark_wastage boolean,version integer,
  counted_by uuid,counted_at timestamptz,is_stale boolean,matched_count bigint,total_count bigint,
  counted_count bigint,stale_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
declare v_blind boolean; v_owner boolean;
begin
  if not private.inventory_count_can_view(p_count_id) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_filter not in ('all','uncounted','variance','stale','recount','review') or p_limit is null or p_limit not between 1 and 500
    or p_offset is null or p_offset<0 or char_length(coalesce(p_search,''))>100 then
    raise exception 'INVENTORY_COUNT_PAGE_INVALID' using errcode='P0001';
  end if;
  select c.blind into v_blind from public.inventory_counts c where c.id=p_count_id;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
  v_owner:=auth.uid() is null or private.is_app_owner();
  if v_blind and not v_owner and p_filter in ('variance','review') then
    raise exception 'INVENTORY_COUNT_VARIANCE_HIDDEN' using errcode='P0001';
  end if;
  return query
  with all_lines as materialized (
    select l.*,i.name item_name,i.category_id,cat.name category_name,lot.batch_code,lot.expiry_date,
      private.inventory_count_line_stale(l.id) stale
    from public.inventory_count_lines l join public.inventory_items i on i.id=l.item_id
    join public.inventory_categories cat on cat.id=i.category_id left join public.inventory_lots lot on lot.id=l.lot_id
    where l.count_id=p_count_id and l.superseded_at is null
  ), filtered as materialized (
    select * from all_lines l where
      (nullif(btrim(p_search),'') is null or l.item_name ilike '%'||btrim(p_search)||'%' or coalesce(l.batch_code,l.found_batch_code,'') ilike '%'||btrim(p_search)||'%')
      and (p_filter='all' or (p_filter='uncounted' and l.counted_qty is null)
        or (p_filter='variance' and l.counted_qty is not null and l.counted_qty<>l.expected_qty)
        or (p_filter='review' and ((l.counted_qty is not null and l.counted_qty<>l.expected_qty) or l.mark_wastage))
        or (p_filter in ('stale','recount') and l.stale))
  ), totals as (
    select (select count(*) from filtered)::bigint matched_count,
      (select count(*) from all_lines)::bigint total_count,
      (select count(*) from all_lines l where l.counted_qty is not null)::bigint counted_count,
      (select count(*) from all_lines where stale)::bigint stale_count
  )
  select f.id,f.item_id,f.item_name,f.category_id,f.category_name,f.lot_id,f.batch_code,f.expiry_date,
    f.is_legacy,f.is_found,f.found_batch_code,f.found_expiry_date,f.base_unit,
    case when v_blind and not v_owner then null else f.expected_qty end,
    f.counted_qty,f.entered_qty,f.entered_unit,case when v_blind and not v_owner then null else f.counted_qty-f.expected_qty end,
    f.note,f.mark_wastage,f.version,f.counted_by,f.counted_at,f.stale,t.matched_count,t.total_count,t.counted_count,t.stale_count
  from filtered f cross join totals t
  order by f.item_name,f.item_id,f.is_legacy,f.batch_code nulls last,f.found_batch_code nulls last,f.id
  limit p_limit offset p_offset;
end $$;
revoke all on function public.inventory_count_sheet(uuid,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.inventory_count_sheet(uuid,text,text,integer,integer) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_count_sheet(uuid,text,text,integer,integer) to anon; end if; end $$;

create function public.inventory_count_summary(p_count_id uuid)
returns table (
  id uuid,count_no bigint,count_date date,scope text,scope_category_id uuid,blind boolean,status text,note text,
  post_reason text,started_at timestamptz,submitted_at timestamptz,posted_at timestamptz,created_by uuid,posted_by uuid,
  line_count bigint,counted_count bigint,variance_count bigint,stale_count bigint,adjustment_count bigint,wastage_count bigint,counters jsonb
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.inventory_count_can_view(p_count_id) then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501';
  end if;
  return query
  select c.id,c.count_no,c.count_date,c.scope,c.scope_category_id,c.blind,c.status,c.note,c.post_reason,
    c.started_at,c.submitted_at,c.posted_at,c.created_by,c.posted_by,
    count(l.id) filter(where l.superseded_at is null),count(l.counted_qty) filter(where l.superseded_at is null),
    case when c.blind and auth.uid() is not null and not private.is_app_owner() then null::bigint
      else count(l.id) filter(where l.superseded_at is null and l.counted_qty is not null and l.counted_qty<>l.expected_qty) end,
    count(l.id) filter(where l.superseded_at is null and private.inventory_count_line_stale(l.id)),
    coalesce(sum(cardinality(l.posted_movement_ids)) filter(where l.superseded_at is null),0)::bigint,
    count(l.id) filter(where l.superseded_at is null and l.mark_wastage),
    coalesce((select jsonb_agg(jsonb_build_object('staff_id',s.id,'name',s.name,'worker_no',s.worker_no) order by s.name,s.id)
      from public.inventory_count_counters cc join public.staff s on s.id=cc.staff_id where cc.count_id=c.id),'[]'::jsonb)
  from public.inventory_counts c left join public.inventory_count_lines l on l.count_id=c.id
  where c.id=p_count_id group by c.id;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
end $$;
revoke all on function public.inventory_count_summary(uuid) from public,anon,authenticated;
grant execute on function public.inventory_count_summary(uuid) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.inventory_count_summary(uuid) to anon; end if; end $$;

create function public.start_inventory_count(
  p_request_id uuid,p_count_date date,p_scope text default 'all',p_category_id uuid default null,
  p_item_ids uuid[] default '{}',p_blind boolean default true,p_counter_ids uuid[] default '{}',p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_saved jsonb; v_payload jsonb; v_line_count bigint;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  elsif not private.has_farm_permission('inventory.view') or not private.has_farm_permission('inventory.edit') then
    raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501';
  end if;
  if p_request_id is null then raise exception 'INVENTORY_REQUEST_REQUIRED' using errcode='P0001'; end if;
  if p_count_date is distinct from public.farm_today() or p_scope not in ('all','category','items')
    or char_length(coalesce(p_note,''))>500 or coalesce(array_length(p_counter_ids,1),0)>100 then
    raise exception 'INVENTORY_COUNT_START_INVALID' using errcode='P0001';
  end if;
  if (p_scope='all' and (p_category_id is not null or cardinality(coalesce(p_item_ids,'{}'))<>0))
    or (p_scope='category' and (p_category_id is null or cardinality(coalesce(p_item_ids,'{}'))<>0))
    or (p_scope='items' and (p_category_id is not null or cardinality(coalesce(p_item_ids,'{}'))=0)) then
    raise exception 'INVENTORY_COUNT_SCOPE_INVALID' using errcode='P0001';
  end if;
  if p_scope='category' and not exists(select 1 from public.inventory_categories c where c.id=p_category_id and c.active) then
    raise exception 'INVENTORY_COUNT_SCOPE_INVALID' using errcode='P0001';
  end if;
  if p_scope='items' and (select count(distinct x) from unnest(p_item_ids) x)<>cardinality(p_item_ids) then
    raise exception 'INVENTORY_COUNT_SCOPE_INVALID' using errcode='P0001';
  end if;
  if p_scope='items' and exists(select 1 from unnest(p_item_ids) x left join public.inventory_items i on i.id=x
    where i.id is null or not i.active) then raise exception 'INVENTORY_COUNT_SCOPE_INVALID' using errcode='P0001'; end if;
  if cardinality(coalesce(p_counter_ids,'{}'))<>cardinality(array(select distinct x from unnest(coalesce(p_counter_ids,'{}')) x))
    or exists(select 1 from unnest(coalesce(p_counter_ids,'{}')) x left join public.staff s on s.id=x where s.id is null or not s.active) then
    raise exception 'INVENTORY_COUNT_COUNTER_INVALID' using errcode='P0001';
  end if;
  v_payload:=jsonb_build_object('date',p_count_date,'scope',p_scope,'category_id',p_category_id,'item_ids',to_jsonb(coalesce(p_item_ids,'{}')),
    'blind',coalesce(p_blind,true),'counter_ids',to_jsonb(coalesce(p_counter_ids,'{}')),'note',nullif(btrim(p_note),''));
  perform pg_advisory_xact_lock(hashtext('inventory-count-start:'||p_request_id::text));
  select id,request_payload into v_id,v_saved from public.inventory_counts where request_id=p_request_id for update;
  if v_id is not null then
    if v_saved<>v_payload then raise exception 'INVENTORY_REQUEST_CHANGED' using errcode='P0001'; end if;
    return v_id;
  end if;
  if exists(select 1 from public.month_locks ml where ml.month=date_trunc('month',p_count_date)::date) then
    raise exception 'MONTH_LOCKED' using errcode='P0001';
  end if;
  if exists(select 1 from public.inventory_counts where status in ('counting','review')) then
    raise exception 'INVENTORY_COUNT_ALREADY_OPEN' using errcode='P0001';
  end if;
  lock table public.inventory_items in share mode;
  perform i.id from public.inventory_items i where i.active order by i.id for update;
  insert into public.inventory_counts(request_id,request_payload,count_date,scope,scope_category_id,scope_item_ids,blind,note,created_by)
    values(p_request_id,v_payload,p_count_date,p_scope,p_category_id,coalesce(p_item_ids,'{}'),coalesce(p_blind,true),nullif(btrim(p_note),''),auth.uid())
    returning id into v_id;
  insert into public.inventory_count_counters(count_id,staff_id)
    select v_id,x from unnest(coalesce(p_counter_ids,'{}')) x;
  with scoped as materialized (
    select i.id item_id,i.base_unit from public.inventory_items i
    where i.active and (p_scope='all' or (p_scope='category' and i.category_id=p_category_id)
      or (p_scope='items' and i.id=any(p_item_ids)))
  ), balances as materialized (
    select b.* from public.inventory_lot_balances(p_count_date,null) b join scoped s on s.item_id=b.item_id
  ), sequences as materialized (
    select s.item_id,greatest(coalesce((select max(m.movement_seq) from public.inventory_movements m where m.item_id=s.item_id and m.movement_date<=p_count_date),0),
      coalesce((select max(a.event_seq) from public.inventory_lot_allocations a join public.inventory_lots lot on lot.id=a.lot_id where lot.item_id=s.item_id and a.allocation_date<=p_count_date),0))::bigint expected_seq
    from scoped s
  ), snapshot_lines as (
    select b.item_id,b.lot_id,
      b.item_id::text||':'||case when b.is_legacy then 'legacy' else b.lot_id::text end line_key,
      b.is_legacy,b.base_unit,b.remaining_quantity expected_qty,sq.expected_seq
    from balances b join sequences sq on sq.item_id=b.item_id where b.remaining_quantity>0
    union all
    select s.item_id,null::uuid,s.item_id::text||':untracked',false,s.base_unit,0,sq.expected_seq
    from scoped s join sequences sq on sq.item_id=s.item_id
    where not exists(select 1 from balances b where b.item_id=s.item_id and b.remaining_quantity>0)
  )
  insert into public.inventory_count_lines(count_id,item_id,lot_id,line_key,is_legacy,base_unit,expected_qty,expected_seq)
    select v_id,item_id,lot_id,line_key,is_legacy,base_unit,expected_qty,expected_seq from snapshot_lines;
  select count(*) into v_line_count from public.inventory_count_lines where count_id=v_id and superseded_at is null;
  if v_line_count=0 then raise exception 'INVENTORY_COUNT_NO_ITEMS' using errcode='P0001'; end if;
  insert into public.inventory_count_line_events(count_id,event_type,after_state,reason,actor_id)
    values(v_id,'started',jsonb_build_object('line_count',v_line_count,'scope',p_scope,'blind',coalesce(p_blind,true)),nullif(btrim(p_note),''),auth.uid());
  return v_id;
exception when unique_violation then
  if exists(select 1 from public.inventory_counts where status in ('counting','review')) then
    raise exception 'INVENTORY_COUNT_ALREADY_OPEN' using errcode='P0001';
  end if;
  raise;
end $$;
revoke all on function public.start_inventory_count(uuid,date,text,uuid,uuid[],boolean,uuid[],text) from public,anon,authenticated;
grant execute on function public.start_inventory_count(uuid,date,text,uuid,uuid[],boolean,uuid[],text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.start_inventory_count(uuid,date,text,uuid,uuid[],boolean,uuid[],text) to anon; end if; end $$;

create function public.save_inventory_count_line(
  p_line_id uuid,p_expected_version integer,p_qty numeric,p_unit text,p_note text default null,p_mark_wastage boolean default false
) returns integer language plpgsql security definer set search_path = '' as $$
declare v_line public.inventory_count_lines; v_count public.inventory_counts; v_count_id uuid; v_qty numeric(14,6); v_before jsonb; v_after jsonb;
begin
  select count_id into v_count_id from public.inventory_count_lines where id=p_line_id and superseded_at is null;
  if not found then raise exception 'INVENTORY_COUNT_LINE_NOT_FOUND' using errcode='P0001'; end if;
  if not private.inventory_count_can_edit(v_count_id) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  -- Always lock the parent count before a line; posting takes locks in this order.
  select * into v_count from public.inventory_counts where id=v_count_id for update;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
  if v_count.status<>'counting' then raise exception 'INVENTORY_COUNT_NOT_COUNTING' using errcode='P0001'; end if;
  if v_count.count_date is distinct from public.farm_today() then raise exception 'INVENTORY_COUNT_DATE_INVALID' using errcode='P0001'; end if;
  if exists(select 1 from public.month_locks ml where ml.month=date_trunc('month',v_count.count_date)::date) then raise exception 'MONTH_LOCKED' using errcode='P0001'; end if;
  select * into v_line from public.inventory_count_lines where id=p_line_id and count_id=v_count.id and superseded_at is null for update;
  if not found then raise exception 'INVENTORY_COUNT_LINE_NOT_FOUND' using errcode='P0001'; end if;
  if p_expected_version is null or char_length(coalesce(p_note,''))>500 or (p_qty is not null and (p_qty<0 or p_qty>99999999.999999 or p_qty<>round(p_qty,6))) then
    raise exception 'INVENTORY_COUNT_LINE_INVALID' using errcode='P0001';
  end if;
  if p_qty is not null then
    if p_unit is null then raise exception 'INVENTORY_UNIT_INVALID' using errcode='P0001'; end if;
    v_qty:=case when p_qty=0 then 0 else public.inventory_convert_quantity(p_qty,p_unit,v_line.base_unit) end;
  elsif p_unit is not null then raise exception 'INVENTORY_UNIT_INVALID' using errcode='P0001';
  end if;
  if v_line.version<>p_expected_version then
    if v_line.counted_qty is not distinct from v_qty and v_line.entered_qty is not distinct from p_qty
      and v_line.entered_unit is not distinct from p_unit and v_line.note is not distinct from nullif(btrim(p_note),'')
      and v_line.mark_wastage=coalesce(p_mark_wastage,false) then return v_line.version; end if;
    raise exception 'INVENTORY_COUNT_LINE_STALE_VERSION' using errcode='P0001';
  end if;
  if private.inventory_count_line_stale(p_line_id) then raise exception 'INVENTORY_COUNT_LINE_STALE' using errcode='P0001'; end if;
  if coalesce(p_mark_wastage,false) and (v_qty is null or v_line.lot_id is null or not exists(
    select 1 from public.inventory_lots l where l.id=v_line.lot_id and l.expiry_date is not null and l.expiry_date<v_count.count_date)) then
    raise exception 'INVENTORY_COUNT_WASTAGE_INVALID' using errcode='P0001';
  end if;
  v_before:=to_jsonb(v_line);
  update public.inventory_count_lines set counted_qty=v_qty,entered_qty=p_qty,entered_unit=p_unit,
    note=nullif(btrim(p_note),''),mark_wastage=coalesce(p_mark_wastage,false),counted_by=auth.uid(),
    counted_at=case when p_qty is null then null else clock_timestamp() end,version=version+1
  where id=p_line_id returning * into v_line;
  v_after:=to_jsonb(v_line);
  insert into public.inventory_count_line_events(count_id,line_id,event_type,before_state,after_state,reason,actor_id)
    values(v_line.count_id,v_line.id,'saved',v_before,v_after,nullif(btrim(p_note),''),auth.uid());
  return v_line.version;
end $$;
revoke all on function public.save_inventory_count_line(uuid,integer,numeric,text,text,boolean) from public,anon,authenticated;
grant execute on function public.save_inventory_count_line(uuid,integer,numeric,text,text,boolean) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.save_inventory_count_line(uuid,integer,numeric,text,text,boolean) to anon; end if; end $$;

create function public.add_found_lot_line(
  p_count_id uuid,p_item_id uuid,p_batch_code text,p_expiry_date date,p_unit text,p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_count public.inventory_counts; v_item public.inventory_items; v_id uuid; v_seq bigint;
begin
  if not private.inventory_count_can_edit(p_count_id) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  select * into v_count from public.inventory_counts where id=p_count_id for update;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
  if v_count.status<>'counting' or p_batch_code is null or char_length(btrim(p_batch_code)) not between 1 and 100
    or char_length(coalesce(p_note,''))>500 or (p_expiry_date is not null and p_expiry_date<v_count.count_date) then
    raise exception 'INVENTORY_COUNT_FOUND_LINE_INVALID' using errcode='P0001';
  end if;
  if not ((v_count.scope='all') or (v_count.scope='category' and exists(select 1 from public.inventory_items i where i.id=p_item_id and i.category_id=v_count.scope_category_id))
    or (v_count.scope='items' and p_item_id=any(v_count.scope_item_ids))) then raise exception 'INVENTORY_COUNT_FOUND_LINE_INVALID' using errcode='P0001'; end if;
  select * into v_item from public.inventory_items where id=p_item_id and active;
  if not found then raise exception 'INVENTORY_ITEM_UNAVAILABLE' using errcode='P0001'; end if;
  if p_unit is distinct from v_item.base_unit then raise exception 'INVENTORY_UNIT_INVALID' using errcode='P0001'; end if;
  if exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.item_id=p_item_id and l.is_found
    and lower(btrim(l.found_batch_code))=lower(btrim(p_batch_code)) and l.found_expiry_date is not distinct from p_expiry_date and l.superseded_at is null) then
    raise exception 'INVENTORY_COUNT_FOUND_DUPLICATE' using errcode='P0001';
  end if;
  select greatest(coalesce((select max(m.movement_seq) from public.inventory_movements m where m.item_id=p_item_id and m.movement_date<=v_count.count_date),0),
    coalesce((select max(a.event_seq) from public.inventory_lot_allocations a join public.inventory_lots l on l.id=a.lot_id where l.item_id=p_item_id and a.allocation_date<=v_count.count_date),0)) into v_seq;
  insert into public.inventory_count_lines(count_id,item_id,line_key,is_found,found_batch_code,found_expiry_date,base_unit,expected_qty,expected_seq,note)
    values(p_count_id,p_item_id,'found:'||gen_random_uuid()::text,true,btrim(p_batch_code),p_expiry_date,v_item.base_unit,0,v_seq,nullif(btrim(p_note),''))
    returning id into v_id;
  insert into public.inventory_count_line_events(count_id,line_id,event_type,after_state,reason,actor_id)
    select p_count_id,v_id,'found_line',to_jsonb(l),l.note,auth.uid() from public.inventory_count_lines l where l.id=v_id;
  return v_id;
end $$;
revoke all on function public.add_found_lot_line(uuid,uuid,text,date,text,text) from public,anon,authenticated;
grant execute on function public.add_found_lot_line(uuid,uuid,text,date,text,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.add_found_lot_line(uuid,uuid,text,date,text,text) to anon; end if; end $$;

-- Blind counters cannot see the expected quantity. Let the owner add the
-- required variance explanation during review without changing the count.
create function public.save_inventory_count_review_note(p_line_id uuid,p_expected_version integer,p_note text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_line public.inventory_count_lines; v_count public.inventory_counts; v_count_id uuid;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  elsif not private.is_app_owner() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_note is null or char_length(btrim(p_note)) not between 3 and 500 then
    raise exception 'INVENTORY_COUNT_REASON_REQUIRED' using errcode='P0001';
  end if;
  select count_id into v_count_id from public.inventory_count_lines where id=p_line_id and superseded_at is null;
  if not found then raise exception 'INVENTORY_COUNT_LINE_NOT_FOUND' using errcode='P0001'; end if;
  select * into v_count from public.inventory_counts where id=v_count_id for update;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
  if v_count.status<>'review' then raise exception 'INVENTORY_COUNT_NOT_REVIEW' using errcode='P0001'; end if;
  select * into v_line from public.inventory_count_lines where id=p_line_id and count_id=v_count.id and superseded_at is null for update;
  if not found then raise exception 'INVENTORY_COUNT_LINE_NOT_FOUND' using errcode='P0001'; end if;
  if v_line.version<>p_expected_version then raise exception 'INVENTORY_COUNT_LINE_STALE_VERSION' using errcode='P0001'; end if;
  if v_line.counted_qty is null or v_line.counted_qty=v_line.expected_qty then
    raise exception 'INVENTORY_COUNT_REASON_NOT_NEEDED' using errcode='P0001';
  end if;
  update public.inventory_count_lines set note=btrim(p_note),version=version+1 where id=p_line_id returning * into v_line;
  insert into public.inventory_count_line_events(count_id,line_id,event_type,before_state,after_state,reason,actor_id)
    values(v_line.count_id,v_line.id,'saved',jsonb_build_object('note','review pending'),to_jsonb(v_line),btrim(p_note),auth.uid());
  return v_line.version;
end $$;
revoke all on function public.save_inventory_count_review_note(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.save_inventory_count_review_note(uuid,integer,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.save_inventory_count_review_note(uuid,integer,text) to anon; end if; end $$;

create function public.recount_inventory_count_line(p_line_id uuid,p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_line public.inventory_count_lines; v_count public.inventory_counts; v_count_id uuid; v_qty numeric(14,6); v_seq bigint; v_before jsonb;
begin
  if char_length(btrim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'INVENTORY_COUNT_RECOUNT_REASON' using errcode='P0001'; end if;
  select count_id into v_count_id from public.inventory_count_lines where id=p_line_id and superseded_at is null;
  if not found then raise exception 'INVENTORY_COUNT_LINE_NOT_FOUND' using errcode='P0001'; end if;
  if not private.inventory_count_can_edit(v_count_id) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  select * into v_count from public.inventory_counts where id=v_count_id for update;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
  if v_count.status not in ('counting','review') then raise exception 'INVENTORY_COUNT_NOT_COUNTING' using errcode='P0001'; end if;
  select * into v_line from public.inventory_count_lines where id=p_line_id and count_id=v_count.id and superseded_at is null for update;
  if not found then raise exception 'INVENTORY_COUNT_LINE_NOT_FOUND' using errcode='P0001'; end if;
  if v_count.status='review' then
    update public.inventory_counts set status='counting',submitted_at=null,version=version+1 where id=v_count.id;
    insert into public.inventory_count_line_events(count_id,event_type,reason,actor_id)
      values(v_count.id,'reopened','Ginti mein stock badla; dobara ginne ke liye kholi',auth.uid());
  end if;
  select greatest(coalesce((select max(m.movement_seq) from public.inventory_movements m where m.item_id=v_line.item_id and m.movement_date<=v_count.count_date),0),
    coalesce((select max(a.event_seq) from public.inventory_lot_allocations a join public.inventory_lots l on l.id=a.lot_id where l.item_id=v_line.item_id and a.allocation_date<=v_count.count_date),0)) into v_seq;
  if v_line.is_found then v_qty:=0;
  elsif v_line.lot_id is not null then
    select coalesce(sum(a.quantity_delta),0)::numeric(14,6) into v_qty from public.inventory_lot_allocations a
      where a.lot_id=v_line.lot_id and a.allocation_date<=v_count.count_date;
  elsif v_line.is_legacy then
    select greatest(coalesce((select sum(m.quantity_delta) from public.inventory_movements m where m.item_id=v_line.item_id and m.movement_date<=v_count.count_date),0)
      -coalesce((select sum(a.quantity_delta) from public.inventory_lot_allocations a join public.inventory_lots l on l.id=a.lot_id where l.item_id=v_line.item_id and a.allocation_date<=v_count.count_date),0),0)::numeric(14,6) into v_qty;
  else v_qty:=0;
  end if;
  v_before:=to_jsonb(v_line);
  update public.inventory_count_lines set expected_qty=v_qty,expected_seq=v_seq,counted_qty=null,entered_qty=null,entered_unit=null,
    note=null,mark_wastage=false,counted_by=null,counted_at=null,version=version+1 where id=p_line_id returning * into v_line;
  -- A formerly empty item may have received stock while the count was open.
  -- Add the newly received lot lines; keep the old empty row as an audit trail.
  if v_line.lot_id is null and not v_line.is_legacy and not v_line.is_found then
    if exists(select 1 from public.inventory_lot_balances(v_count.count_date,v_line.item_id) b where b.remaining_quantity>0) then
      update public.inventory_count_lines set superseded_at=clock_timestamp() where id=p_line_id;
      insert into public.inventory_count_lines(count_id,item_id,lot_id,line_key,is_legacy,base_unit,expected_qty,expected_seq)
        select v_count.id,b.item_id,b.lot_id,b.item_id::text||':'||case when b.is_legacy then 'legacy' else b.lot_id::text end,
          b.is_legacy,b.base_unit,b.remaining_quantity,v_seq
        from public.inventory_lot_balances(v_count.count_date,v_line.item_id) b
        where b.remaining_quantity>0 and not exists(select 1 from public.inventory_count_lines old
          where old.count_id=v_count.id and old.item_id=b.item_id and old.lot_id is not distinct from b.lot_id and old.is_legacy=b.is_legacy and not old.is_found);
    end if;
  else
    insert into public.inventory_count_lines(count_id,item_id,lot_id,line_key,is_legacy,base_unit,expected_qty,expected_seq)
      select v_count.id,b.item_id,b.lot_id,b.item_id::text||':'||case when b.is_legacy then 'legacy' else b.lot_id::text end,
        b.is_legacy,b.base_unit,b.remaining_quantity,v_seq
      from public.inventory_lot_balances(v_count.count_date,v_line.item_id) b
      where b.remaining_quantity>0 and not exists(select 1 from public.inventory_count_lines old
        where old.count_id=v_count.id and old.item_id=b.item_id and old.lot_id is not distinct from b.lot_id and old.is_legacy=b.is_legacy and not old.is_found);
  end if;
  insert into public.inventory_count_line_events(count_id,line_id,event_type,before_state,after_state,reason,actor_id)
    values(v_count.id,p_line_id,'recounted',v_before,to_jsonb(v_line),btrim(p_reason),auth.uid());
  return v_line.version;
end $$;
revoke all on function public.recount_inventory_count_line(uuid,text) from public,anon,authenticated;
grant execute on function public.recount_inventory_count_line(uuid,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.recount_inventory_count_line(uuid,text) to anon; end if; end $$;

create function public.submit_inventory_count(p_count_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_count public.inventory_counts;
begin
  if not private.inventory_count_can_edit(p_count_id) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  select * into v_count from public.inventory_counts where id=p_count_id for update;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
  if v_count.status='review' then return true; end if;
  if v_count.status<>'counting' then raise exception 'INVENTORY_COUNT_NOT_COUNTING' using errcode='P0001'; end if;
  if v_count.count_date is distinct from public.farm_today() then raise exception 'INVENTORY_COUNT_DATE_INVALID' using errcode='P0001'; end if;
  if exists(select 1 from public.month_locks ml where ml.month=date_trunc('month',v_count.count_date)::date) then raise exception 'MONTH_LOCKED' using errcode='P0001'; end if;
  if exists(select 1 from public.inventory_count_lines where count_id=p_count_id and superseded_at is null and counted_qty is null) then
    raise exception 'INVENTORY_COUNT_COUNTS_MISSING' using errcode='P0001';
  end if;
  if exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.superseded_at is null and private.inventory_count_line_stale(l.id))
    or exists(select 1 from public.inventory_items i where i.active and
      (v_count.scope='all' or (v_count.scope='category' and i.category_id=v_count.scope_category_id) or (v_count.scope='items' and i.id=any(v_count.scope_item_ids)))
      and not exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.item_id=i.id and l.superseded_at is null)) then
    raise exception 'INVENTORY_COUNT_STALE' using errcode='P0001';
  end if;
  if not v_count.blind and exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.superseded_at is null
    and l.counted_qty is not null and l.counted_qty<>l.expected_qty and char_length(btrim(coalesce(l.note,'')))<3) then
    raise exception 'INVENTORY_COUNT_REASON_REQUIRED' using errcode='P0001';
  end if;
  update public.inventory_counts set status='review',submitted_at=clock_timestamp(),version=version+1 where id=p_count_id;
  insert into public.inventory_count_line_events(count_id,event_type,after_state,actor_id)
    values(p_count_id,'submitted',jsonb_build_object('status','review'),auth.uid());
  return true;
end $$;
revoke all on function public.submit_inventory_count(uuid) from public,anon,authenticated;
grant execute on function public.submit_inventory_count(uuid) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.submit_inventory_count(uuid) to anon; end if; end $$;

-- Private append-only writer used only by the owner-only posting RPC.
create function private.record_inventory_count_movement(
  p_request_id uuid,p_count_id uuid,p_item_id uuid,p_quantity numeric,p_direction smallint,p_movement_date date,
  p_movement_type text,p_reason text,p_note text,p_lot_id uuid,p_purana boolean,
  p_batch_code text,p_expiry_date date,p_allow_expired boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_item public.inventory_items; v_payload jsonb; v_saved jsonb; v_id uuid; v_delta numeric(14,6); v_before numeric(14,6); v_seq bigint; v_expiry date;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if not exists(select 1 from public.inventory_counts c where c.id=p_count_id and c.status='review' and c.count_date=p_movement_date) then
    raise exception 'INVENTORY_COUNT_NOT_REVIEW' using errcode='P0001';
  end if;
  if p_request_id is null or p_quantity is null or p_quantity<=0 or p_quantity>99999999.999999 or p_quantity<>round(p_quantity,6)
    or p_direction not in (-1,1) or p_movement_type not in ('adjustment','wastage')
    or (p_movement_type='wastage' and p_direction<>-1) or char_length(btrim(coalesce(p_reason,''))) not between 3 and 500
    or char_length(coalesce(p_note,''))>1000 or char_length(coalesce(p_batch_code,''))>100
    or (p_expiry_date is not null and p_expiry_date<p_movement_date) then
    raise exception 'INVENTORY_ADJUSTMENT_INVALID' using errcode='P0001';
  end if;
  if p_lot_id is not null and p_purana then raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001'; end if;
  if p_lot_id is null and not p_purana and p_movement_type='wastage' then raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001'; end if;
  perform pg_advisory_xact_lock(hashtext(p_request_id::text));
  v_payload:=jsonb_build_object('operation','inventory_count','count_id',p_count_id,'item_id',p_item_id,'quantity',p_quantity,'direction',p_direction,
    'date',p_movement_date,'type',p_movement_type,'reason',p_reason,'note',p_note,'lot_id',p_lot_id,'purana',p_purana,
    'batch_code',p_batch_code,'expiry_date',p_expiry_date,'stocktake_allow_expired',p_allow_expired);
  if p_lot_id is not null and p_direction<0 then
    v_payload:=v_payload||jsonb_build_object('lot_allocations',jsonb_build_array(jsonb_build_object('lot_id',p_lot_id,'quantity',p_quantity)));
  elsif p_purana and p_direction<0 then
    v_payload:=v_payload||jsonb_build_object('lot_allocations',jsonb_build_array(jsonb_build_object('purana',true,'quantity',p_quantity)));
  elsif p_lot_id is not null and p_direction>0 then
    select l.expiry_date into v_expiry from public.inventory_lots l where l.id=p_lot_id and l.item_id=p_item_id;
    if not found then raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001'; end if;
    if v_expiry is null or v_expiry>=p_movement_date then
      v_payload:=v_payload||jsonb_build_object('lot_allocations',jsonb_build_array(jsonb_build_object('lot_id',p_lot_id,'quantity',p_quantity)));
    else
      v_payload:=v_payload||jsonb_build_object('stocktake_expired_lot_id',p_lot_id);
    end if;
  elsif p_direction>0 and (p_batch_code is not null or p_expiry_date is not null) then
    v_payload:=v_payload||jsonb_build_object('batch_code',p_batch_code,'expiry_date',p_expiry_date);
  end if;
  select id,request_payload into v_id,v_saved from public.inventory_movements where request_id=p_request_id for update;
  if v_id is not null then if v_saved<>v_payload then raise exception 'INVENTORY_REQUEST_CHANGED' using errcode='P0001'; end if; return v_id; end if;
  select * into v_item from public.inventory_items where id=p_item_id and active for update;
  if not found then raise exception 'INVENTORY_ITEM_UNAVAILABLE' using errcode='P0001'; end if;
  if p_lot_id is not null and not exists(select 1 from public.inventory_lots l where l.id=p_lot_id and l.item_id=p_item_id and l.received_date<=p_movement_date) then
    raise exception 'INVENTORY_LOT_SELECTION_INVALID' using errcode='P0001';
  end if;
  v_delta:=p_direction*public.inventory_convert_quantity(p_quantity,v_item.base_unit,v_item.base_unit);
  v_seq:=nextval('public.inventory_movement_seq');
  select coalesce(sum(m.quantity_delta),0)::numeric(14,6) into v_before from public.inventory_movements m
    where m.item_id=p_item_id and (m.movement_date,m.movement_seq)<(p_movement_date,v_seq);
  if v_before+v_delta<0 then raise exception 'INVENTORY_INSUFFICIENT_STOCK' using errcode='P0001'; end if;
  v_id:=gen_random_uuid();
  insert into public.inventory_movements(id,movement_seq,item_id,inventory_count_id,movement_date,movement_type,quantity_delta,entered_quantity,entered_unit,
    stock_unit,recorded_stock_before,recorded_stock_after,batch_code,expiry_date,reason,note,reference,actor_id,request_id,request_payload)
  values(v_id,v_seq,p_item_id,p_count_id,p_movement_date,p_movement_type,v_delta,p_quantity,v_item.base_unit,v_item.base_unit,v_before,v_before+v_delta,
    case when p_direction>0 then p_batch_code end,case when p_direction>0 then p_expiry_date end,p_reason,nullif(btrim(p_note),''),p_reason,auth.uid(),p_request_id,v_payload);
  if p_lot_id is not null and p_direction>0 and (select expiry_date from public.inventory_lots where id=p_lot_id)<p_movement_date then
    insert into public.inventory_lot_allocations(movement_id,lot_id,allocation_date,event_seq,quantity_delta,kind,actor_id)
      values(v_id,p_lot_id,p_movement_date,v_seq,p_quantity,'movement',auth.uid());
    if not private.inventory_lot_ledger_valid(p_item_id) then raise exception 'INVENTORY_LOT_HISTORICAL_NEGATIVE' using errcode='P0001'; end if;
  end if;
  return v_id;
end $$;
revoke all on function private.record_inventory_count_movement(uuid,uuid,uuid,numeric,smallint,date,text,text,text,uuid,boolean,text,date,boolean) from public,anon,authenticated;

-- Only a count-post movement can allocate an adjustment to an expired lot.
create or replace function private.inventory_lot_movement_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.allocate_inventory_movement_lots(new,
    new.movement_type='wastage' or coalesce((new.request_payload->>'stocktake_allow_expired')::boolean,false));
  return new;
end $$;
revoke all on function private.inventory_lot_movement_after_insert() from public,anon,authenticated;

create function public.post_inventory_count(p_request_id uuid,p_count_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_count public.inventory_counts; v_line public.inventory_count_lines; v_movement uuid; v_ids uuid[]; v_adjustments integer:=0; v_wastage integer:=0; v_result jsonb; v_payload jsonb;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  elsif not private.is_app_owner() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_request_id is null or char_length(btrim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'INVENTORY_COUNT_POST_INVALID' using errcode='P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('inventory-count-post:'||p_count_id::text));
  select * into v_count from public.inventory_counts where id=p_count_id for update;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
  v_payload:=jsonb_build_object('count_id',p_count_id,'reason',btrim(p_reason));
  if v_count.status='posted' then
    if v_count.post_request_id=p_request_id and v_count.post_request_payload=v_payload then
      return (select jsonb_build_object('count_id',v_count.id,'count_no',v_count.count_no,'line_count',count(*),
        'adjustment_count',coalesce(sum(cardinality(l.posted_movement_ids)),0),'wastage_count',count(*) filter(where l.mark_wastage),'money_effect',false)
        from public.inventory_count_lines l where l.count_id=v_count.id and l.superseded_at is null);
    end if;
    raise exception 'INVENTORY_COUNT_ALREADY_POSTED' using errcode='P0001';
  end if;
  if v_count.status<>'review' then raise exception 'INVENTORY_COUNT_NOT_REVIEW' using errcode='P0001'; end if;
  if v_count.count_date is distinct from public.farm_today() then raise exception 'INVENTORY_COUNT_DATE_INVALID' using errcode='P0001'; end if;
  if exists(select 1 from public.month_locks ml where ml.month=date_trunc('month',v_count.count_date)::date) then raise exception 'MONTH_LOCKED' using errcode='P0001'; end if;
  lock table public.inventory_items in share mode;
  perform i.id from public.inventory_items i where i.active order by i.id for update;
  if exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.superseded_at is null and l.counted_qty is null) then
    raise exception 'INVENTORY_COUNT_COUNTS_MISSING' using errcode='P0001'; end if;
  if exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.superseded_at is null and private.inventory_count_line_stale(l.id))
    or exists(select 1 from public.inventory_items i where i.active and
      (v_count.scope='all' or (v_count.scope='category' and i.category_id=v_count.scope_category_id) or (v_count.scope='items' and i.id=any(v_count.scope_item_ids)))
      and not exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.item_id=i.id and l.superseded_at is null)) then
    raise exception 'INVENTORY_COUNT_STALE' using errcode='P0001'; end if;
  if exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.superseded_at is null
    and l.counted_qty is not null and l.counted_qty<>l.expected_qty and char_length(btrim(coalesce(l.note,'')))<3) then
    raise exception 'INVENTORY_COUNT_REASON_REQUIRED' using errcode='P0001';
  end if;
  for v_line in select l.* from public.inventory_count_lines l where l.count_id=p_count_id and l.superseded_at is null order by l.item_id,l.line_key for update loop
    v_ids:='{}';
    if v_line.counted_qty<>v_line.expected_qty then
      v_movement:=private.record_inventory_count_movement(
        (substr(md5(p_count_id::text||':'||v_line.id::text||':adjustment'),1,8)||'-'||substr(md5(p_count_id::text||':'||v_line.id::text||':adjustment'),9,4)||'-4'||substr(md5(p_count_id::text||':'||v_line.id::text||':adjustment'),14,3)||'-a'||substr(md5(p_count_id::text||':'||v_line.id::text||':adjustment'),18,3)||'-'||substr(md5(p_count_id::text||':'||v_line.id::text||':adjustment'),21,12))::uuid,
        p_count_id,
        v_line.item_id,abs(v_line.counted_qty-v_line.expected_qty),(case when v_line.counted_qty>v_line.expected_qty then 1 else -1 end)::smallint,
        v_count.count_date,'adjustment','Ginti SC-'||lpad(v_count.count_no::text,4,'0')||': '||
          coalesce(nullif(btrim(v_line.note),''),btrim(p_reason)),
        v_line.note,v_line.lot_id,v_line.is_legacy,case when v_line.is_found then v_line.found_batch_code end,
        case when v_line.is_found then v_line.found_expiry_date end,
        v_line.lot_id is not null and exists(select 1 from public.inventory_lots lot where lot.id=v_line.lot_id and lot.expiry_date<v_count.count_date));
      v_ids:=array_append(v_ids,v_movement); v_adjustments:=v_adjustments+1;
    end if;
    if v_line.mark_wastage and v_line.counted_qty>0 then
      v_movement:=private.record_inventory_count_movement(
        (substr(md5(p_count_id::text||':'||v_line.id::text||':wastage'),1,8)||'-'||substr(md5(p_count_id::text||':'||v_line.id::text||':wastage'),9,4)||'-4'||substr(md5(p_count_id::text||':'||v_line.id::text||':wastage'),14,3)||'-a'||substr(md5(p_count_id::text||':'||v_line.id::text||':wastage'),18,3)||'-'||substr(md5(p_count_id::text||':'||v_line.id::text||':wastage'),21,12))::uuid,
        p_count_id,
        v_line.item_id,v_line.counted_qty,(-1)::smallint,v_count.count_date,'wastage','Ginti SC-'||lpad(v_count.count_no::text,4,'0')||': expired stock',
        v_line.note,v_line.lot_id,false,null::text,null::date,true);
      v_ids:=array_append(v_ids,v_movement); v_wastage:=v_wastage+1;
    end if;
    update public.inventory_count_lines set posted_movement_ids=v_ids where id=v_line.id;
  end loop;
  v_result:=jsonb_build_object('count_id',p_count_id,'count_no',v_count.count_no,
    'line_count',(select count(*) from public.inventory_count_lines where count_id=p_count_id and superseded_at is null),
    'adjustment_count',v_adjustments,'wastage_count',v_wastage,'money_effect',false);
  update public.inventory_counts set status='posted',posted_at=clock_timestamp(),posted_by=auth.uid(),post_reason=btrim(p_reason),
    post_request_id=p_request_id,post_request_payload=v_payload,version=version+1 where id=p_count_id;
  insert into public.inventory_count_line_events(count_id,event_type,after_state,reason,actor_id)
    values(p_count_id,'posted',v_result,btrim(p_reason),auth.uid());
  return v_result;
end $$;
revoke all on function public.post_inventory_count(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.post_inventory_count(uuid,uuid,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.post_inventory_count(uuid,uuid,text) to anon; end if; end $$;

create function public.cancel_inventory_count(p_count_id uuid,p_reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  elsif not private.is_app_owner() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if char_length(btrim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'INVENTORY_COUNT_CANCEL_REASON' using errcode='P0001'; end if;
  select status into v_status from public.inventory_counts where id=p_count_id for update;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
  if v_status='cancelled' then return true; end if;
  if v_status not in ('counting','review') then raise exception 'INVENTORY_COUNT_NOT_OPEN' using errcode='P0001'; end if;
  update public.inventory_counts set status='cancelled',cancelled_at=clock_timestamp(),cancelled_by=auth.uid(),cancel_reason=btrim(p_reason),version=version+1 where id=p_count_id;
  insert into public.inventory_count_line_events(count_id,event_type,reason,actor_id)
    values(p_count_id,'cancelled',btrim(p_reason),auth.uid());
  return true;
end $$;
revoke all on function public.cancel_inventory_count(uuid,text) from public,anon,authenticated;
grant execute on function public.cancel_inventory_count(uuid,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.cancel_inventory_count(uuid,text) to anon; end if; end $$;
