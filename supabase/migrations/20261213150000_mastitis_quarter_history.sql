-- Owner-only Mastitis case history. Shared health events remain generic so
-- workers can see an operational entry without seeing the diagnosis.
alter table public.settings
  add column mastitis_repeat_window_days integer not null default 30
    check (mastitis_repeat_window_days between 7 and 120);

alter table public.health_events
  add column is_mastitis_case boolean not null default false;

create table public.mastitis_cases (
  id uuid primary key default gen_random_uuid(),
  animal_id uuid not null references public.animals(id) on delete restrict,
  health_event_id uuid not null unique references public.health_events(id) on delete restrict,
  case_date date not null,
  scope text not null check (scope in ('quarters','whole_udder','unknown')),
  private_details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(private_details) = 'object'),
  owner_notes text check (owner_notes is null or length(owner_notes) <= 1000),
  version integer not null default 1 check (version > 0),
  voided_at timestamptz,
  void_reason text,
  voided_by uuid references auth.users(id) on delete set null,
  request_id uuid not null unique,
  request_payload jsonb not null check (jsonb_typeof(request_payload) = 'object'),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  constraint mastitis_case_void_reason check (
    (voided_at is null and void_reason is null and voided_by is null)
    or (voided_at is not null and void_reason is not null
      and length(trim(void_reason)) between 3 and 500)
  )
);

create table public.mastitis_case_quarters (
  case_id uuid not null references public.mastitis_cases(id) on delete restrict,
  quarter text not null check (quarter in ('AB','AD','PB','PD')),
  cmt text check (cmt is null or cmt in ('N','T','1','2','3')),
  condition text not null check (condition in ('clinical','subclinical')),
  primary key (case_id, quarter)
);

create table private.mastitis_case_revisions (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.mastitis_cases(id) on delete restrict,
  version integer not null check (version > 1),
  before_row jsonb not null,
  after_row jsonb not null,
  reason text not null check (length(trim(reason)) between 3 and 500),
  actor uuid references auth.users(id) on delete set null default auth.uid(),
  at timestamptz not null default now(),
  unique (case_id, version)
);
create index mastitis_case_animal_date_idx
  on public.mastitis_cases(animal_id, case_date desc, created_at desc, id desc) where voided_at is null;
create index mastitis_case_date_idx on public.mastitis_cases(case_date desc);
create index mastitis_quarter_idx on public.mastitis_case_quarters(quarter, case_id);
create index mastitis_revision_case_idx on private.mastitis_case_revisions(case_id, version desc);

create function private.valid_mastitis_details(p_details jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare v_date text; v_key text;
begin
  if p_details is null or jsonb_typeof(p_details) is distinct from 'object'
     or octet_length(p_details::text) > 12000
     or length(coalesce(p_details->>'symptoms','')) > 1000
     or length(coalesce(p_details->>'diagnosis','')) > 300
     or length(coalesce(p_details->>'current_condition','')) > 300
     or length(coalesce(p_details->>'medicine_type','')) > 120
     or length(coalesce(p_details->>'dosage','')) > 120
     or length(coalesce(p_details->>'route','')) > 120
     or length(coalesce(p_details->>'medicine','')) > 180
     or length(coalesce(p_details->>'vet','')) > 180
     or length(coalesce(p_details->>'notes','')) > 1000
     or (p_details ? 'severity' and p_details->>'severity' is not null
       and p_details->>'severity' not in ('mild','moderate','severe')) then
    return false;
  end if;
  for v_key in select key from jsonb_each(p_details) as fields(key,value)
    where key not in ('symptoms','diagnosis','severity','current_condition','medicine_type','dosage','route',
      'treatment_start_date','treatment_end_date','medicine','vet','notes')
      or (value <> 'null'::jsonb and jsonb_typeof(value) is distinct from 'string') loop
    return false;
  end loop;
  foreach v_date in array array[p_details->>'treatment_start_date', p_details->>'treatment_end_date'] loop
    if v_date is not null then
      if v_date !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
      perform v_date::date;
    end if;
  end loop;
  if p_details->>'treatment_start_date' is not null
     and p_details->>'treatment_end_date' is not null
     and (p_details->>'treatment_end_date')::date < (p_details->>'treatment_start_date')::date then
    return false;
  end if;
  return true;
exception when others then
  return false;
end $$;
revoke all on function private.valid_mastitis_details(jsonb) from public, anon, authenticated;

create function private.valid_mastitis_quarters(p_scope text, p_quarters jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare v_count integer; v_distinct integer;
begin
  if p_quarters is null or jsonb_typeof(p_quarters) is distinct from 'array'
     or p_scope is null or p_scope not in ('quarters','whole_udder','unknown') then return false; end if;
  v_count := jsonb_array_length(p_quarters);
  if v_count > 4 or (p_scope='quarters' and v_count=0)
     or (p_scope in ('whole_udder','unknown') and v_count<>0) then return false; end if;
  if exists (select 1 from jsonb_array_elements(p_quarters) q
    where jsonb_typeof(q) <> 'object'
      or jsonb_typeof(q->'quarter') is distinct from 'string'
      or coalesce(q->>'quarter','') not in ('AB','AD','PB','PD')
      or (q ? 'cmt' and jsonb_typeof(q->'cmt') not in ('string','null'))
      or (q ? 'cmt' and q->'cmt' <> 'null'::jsonb and coalesce(q->>'cmt','') not in ('N','T','1','2','3'))
      or jsonb_typeof(q->'condition') is distinct from 'string'
      or coalesce(q->>'condition','') not in ('clinical','subclinical')
      or exists (select 1 from jsonb_object_keys(q) as keys(key)
        where keys.key not in ('quarter','cmt','condition'))) then return false; end if;
  select count(distinct q->>'quarter') into v_distinct from jsonb_array_elements(p_quarters) q;
  return v_count=v_distinct;
exception when others then
  return false;
end
$$;
revoke all on function private.valid_mastitis_quarters(text,jsonb) from public, anon, authenticated;

create function private.guard_mastitis_month() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_case_id uuid; v_date date;
begin
  if tg_table_name = 'mastitis_cases' then
    v_date := case when tg_op = 'DELETE' then old.case_date else new.case_date end;
  else
    v_case_id := case when tg_op = 'DELETE' then old.case_id else new.case_id end;
    select case_date into v_date from public.mastitis_cases where id = v_case_id;
  end if;
  if v_date is not null and exists (
    select 1 from public.month_locks ml
    where ml.month = date_trunc('month',v_date)::date
  ) then
    raise exception 'MONTH_LOCKED' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function private.guard_mastitis_month() from public, anon, authenticated;

create trigger mastitis_case_month_guard before insert or update or delete on public.mastitis_cases
  for each row execute function private.guard_mastitis_month();
create trigger mastitis_quarter_month_guard before insert or update or delete on public.mastitis_case_quarters
  for each row execute function private.guard_mastitis_month();
create trigger subscription_write_guard before insert or update or delete on public.mastitis_cases
  for each row execute function private.guard_subscription_write();
create trigger subscription_write_guard before insert or update or delete on public.mastitis_case_quarters
  for each row execute function private.guard_subscription_write();
create trigger subscription_write_guard before insert or update or delete on private.mastitis_case_revisions
  for each row execute function private.guard_subscription_write();

alter table public.mastitis_cases enable row level security;
alter table public.mastitis_case_quarters enable row level security;
alter table private.mastitis_case_revisions enable row level security;
revoke all on public.mastitis_cases, public.mastitis_case_quarters from public, anon, authenticated;
grant select on public.mastitis_cases, public.mastitis_case_quarters to authenticated;
create policy owner_read on public.mastitis_cases for select to authenticated
  using ((select private.can_access_veterinary_details()));
create policy owner_read on public.mastitis_case_quarters for select to authenticated
  using ((select private.can_access_veterinary_details()));
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant select on public.mastitis_cases,public.mastitis_case_quarters to anon;
    create policy demo_read on public.mastitis_cases for select to anon
      using ((select private.can_access_veterinary_details()));
    create policy demo_read on public.mastitis_case_quarters for select to anon
      using ((select private.can_access_veterinary_details()));
  end if;
end $$;
revoke all on private.mastitis_case_revisions from public, anon, authenticated;

create function public.record_mastitis_case(
  p_request_id uuid, p_animal_id uuid, p_case_date date, p_scope text,
  p_quarters jsonb, p_details jsonb, p_cost numeric, p_category_id uuid,
  p_account_id uuid, p_withdrawal_starts_on date, p_withdrawal_until date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_payload jsonb;
  v_existing public.mastitis_cases%rowtype;
  v_animal public.animals%rowtype;
  v_event_id uuid;
  v_case_id uuid;
begin
  if not private.can_access_veterinary_details() then
    raise exception 'MASTITIS_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_request_id is null or p_animal_id is null or p_case_date is null
     or not private.valid_mastitis_quarters(p_scope,coalesce(p_quarters,'[]'::jsonb))
     or not private.valid_mastitis_details(coalesce(p_details,'{}'::jsonb))
     or p_cost is null or p_cost::text in ('NaN','Infinity','-Infinity') or p_cost < 0
     or (p_cost > 0 and (p_category_id is null or p_account_id is null))
     or (p_withdrawal_until is null) <> (p_withdrawal_starts_on is null) then
    raise exception 'MASTITIS_INVALID' using errcode = 'P0001';
  end if;
  v_payload := jsonb_build_object(
    'animal_id',p_animal_id,'case_date',p_case_date,'scope',p_scope,
    'quarters',coalesce(p_quarters,'[]'::jsonb),'details',coalesce(p_details,'{}'::jsonb),
    'cost',p_cost,'category_id',p_category_id,'account_id',p_account_id,
    'withdrawal_starts_on',p_withdrawal_starts_on,'withdrawal_until',p_withdrawal_until
  );
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
  select * into v_existing from public.mastitis_cases where request_id=p_request_id for update;
  if v_existing.id is not null then
    if v_existing.request_payload <> v_payload then
      raise exception 'MASTITIS_REQUEST_CHANGED' using errcode = 'P0001';
    end if;
    return v_existing.id;
  end if;
  select * into v_animal from public.animals where id=p_animal_id for update;
  if v_animal.id is null or p_case_date > public.farm_today()
     or (coalesce(v_animal.arrival_date,v_animal.purchase_date,v_animal.birth_date) is not null
       and p_case_date < coalesce(v_animal.arrival_date,v_animal.purchase_date,v_animal.birth_date))
     or (v_animal.exit_date is not null and p_case_date > v_animal.exit_date) then
    raise exception 'MASTITIS_DATE_INVALID' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.month_locks ml where ml.month=date_trunc('month',p_case_date)::date) then
    raise exception 'MONTH_LOCKED' using errcode = 'P0001';
  end if;

  v_event_id := public.record_treatment_withdrawal_event(
    p_animal_id,p_case_date,'treatment','Health record',p_cost,null,
    p_category_id,p_account_id,null,null,
    'Private details are in the owner-only Mastitis tab.',
    null,null,null,null,null,null,null,null,null,
    p_withdrawal_starts_on,p_withdrawal_until
  );
  update public.health_events set is_mastitis_case=true where id=v_event_id;
  insert into public.mastitis_cases(animal_id,health_event_id,case_date,scope,private_details,owner_notes,request_id,request_payload)
  values(p_animal_id,v_event_id,p_case_date,p_scope,coalesce(p_details,'{}'::jsonb)-'notes',nullif(trim(p_details->>'notes'),''),p_request_id,v_payload)
  returning id into v_case_id;
  insert into public.mastitis_case_quarters(case_id,quarter,cmt,condition)
    select v_case_id,q.quarter,q.cmt,q.condition
    from jsonb_to_recordset(coalesce(p_quarters,'[]'::jsonb)) as q(quarter text,cmt text,condition text);
  return v_case_id;
end $$;

create function public.correct_mastitis_case(
  p_case_id uuid, p_expected_version integer, p_reason text,
  p_scope text, p_quarters jsonb, p_details jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_case public.mastitis_cases%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_next integer;
begin
  if not private.can_access_veterinary_details() then raise exception 'MASTITIS_NOT_ALLOWED' using errcode='42501'; end if;
  if p_expected_version is null or p_reason is null or length(trim(p_reason)) not between 3 and 500 then
    raise exception 'MASTITIS_CORRECTION_REASON' using errcode='P0001';
  end if;
  if not private.valid_mastitis_quarters(p_scope,coalesce(p_quarters,'[]'::jsonb))
     or not private.valid_mastitis_details(coalesce(p_details,'{}'::jsonb)) then
    raise exception 'MASTITIS_INVALID' using errcode='P0001';
  end if;
  select * into v_case from public.mastitis_cases where id=p_case_id for update;
  if v_case.id is null or v_case.voided_at is not null then raise exception 'MASTITIS_CASE_NOT_FOUND' using errcode='P0001'; end if;
  if v_case.version <> p_expected_version then raise exception 'MASTITIS_STALE' using errcode='P0001'; end if;
  if exists (select 1 from public.month_locks ml where ml.month=date_trunc('month',v_case.case_date)::date) then
    raise exception 'MONTH_LOCKED' using errcode='P0001';
  end if;
  v_before := to_jsonb(v_case) || jsonb_build_object(
    'quarters',(select coalesce(jsonb_agg(to_jsonb(q) order by q.quarter),'[]'::jsonb) from public.mastitis_case_quarters q where q.case_id=v_case.id)
  );
  v_next := v_case.version+1;
  update public.mastitis_cases set scope=p_scope, private_details=coalesce(p_details,'{}'::jsonb)-'notes',
    owner_notes=nullif(trim(p_details->>'notes'),''), version=v_next, updated_by=auth.uid(), updated_at=clock_timestamp()
  where id=v_case.id;
  delete from public.mastitis_case_quarters where case_id=v_case.id;
  insert into public.mastitis_case_quarters(case_id,quarter,cmt,condition)
    select v_case.id,q.quarter,q.cmt,q.condition
    from jsonb_to_recordset(coalesce(p_quarters,'[]'::jsonb)) as q(quarter text,cmt text,condition text);
  select to_jsonb(c) || jsonb_build_object(
    'quarters',(select coalesce(jsonb_agg(to_jsonb(q) order by q.quarter),'[]'::jsonb) from public.mastitis_case_quarters q where q.case_id=c.id)
  ) into v_after from public.mastitis_cases c where c.id=v_case.id;
  insert into private.mastitis_case_revisions(case_id,version,before_row,after_row,reason,actor)
    values(v_case.id,v_next,v_before,v_after,trim(p_reason),auth.uid());
  return v_next;
end $$;

create function public.void_mastitis_case(
  p_case_id uuid, p_expected_version integer, p_reason text, p_void_hold boolean default false
) returns integer language plpgsql security definer set search_path = '' as $$
declare v_case public.mastitis_cases%rowtype; v_before jsonb; v_after jsonb; v_period record; v_next integer;
begin
  if not private.can_access_veterinary_details() then raise exception 'MASTITIS_NOT_ALLOWED' using errcode='42501'; end if;
  if p_expected_version is null or p_reason is null or length(trim(p_reason)) not between 3 and 500 then
    raise exception 'MASTITIS_CORRECTION_REASON' using errcode='P0001';
  end if;
  if p_void_hold is null then raise exception 'MASTITIS_INVALID' using errcode='P0001'; end if;
  select * into v_case from public.mastitis_cases where id=p_case_id for update;
  if v_case.id is null then raise exception 'MASTITIS_CASE_NOT_FOUND' using errcode='P0001'; end if;
  if v_case.version <> p_expected_version then raise exception 'MASTITIS_STALE' using errcode='P0001'; end if;
  if v_case.voided_at is not null then return v_case.version; end if;
  if exists (select 1 from public.month_locks ml where ml.month=date_trunc('month',v_case.case_date)::date) then
    raise exception 'MONTH_LOCKED' using errcode='P0001';
  end if;
  v_before := to_jsonb(v_case) || jsonb_build_object(
    'quarters',(select coalesce(jsonb_agg(to_jsonb(q) order by q.quarter),'[]'::jsonb) from public.mastitis_case_quarters q where q.case_id=v_case.id)
  );
  v_next := v_case.version+1;
  update public.mastitis_cases set voided_at=clock_timestamp(), void_reason=trim(p_reason),
    voided_by=auth.uid(), version=v_next, updated_by=auth.uid(), updated_at=clock_timestamp()
  where id=v_case.id;
  if p_void_hold then
    select w.id,w.version into v_period from public.milk_withdrawal_periods w
      where w.health_event_id=v_case.health_event_id and w.voided_at is null for update;
    if v_period.id is not null then
      perform public.correct_milk_withdrawal(v_period.id,v_period.version,null,null,true,trim(p_reason));
    end if;
  end if;
  select to_jsonb(c) || jsonb_build_object(
    'quarters',(select coalesce(jsonb_agg(to_jsonb(q) order by q.quarter),'[]'::jsonb) from public.mastitis_case_quarters q where q.case_id=c.id)
  ) into v_after from public.mastitis_cases c where c.id=v_case.id;
  insert into private.mastitis_case_revisions(case_id,version,before_row,after_row,reason,actor)
    values(v_case.id,v_next,v_before,v_after,trim(p_reason),auth.uid());
  return v_next;
end $$;

create function public.mastitis_quarter_summary(p_animal_id uuid,p_as_of date)
returns table(quarter text,cases_in_window bigint,last_cmt text,last_case_date date)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_access_veterinary_details() then raise exception 'MASTITIS_NOT_ALLOWED' using errcode='42501'; end if;
  if p_animal_id is null or p_as_of is null or p_as_of > public.farm_today() then raise exception 'MASTITIS_DATE_INVALID'; end if;
  return query
  with quarters(q) as (values ('AB'::text),('AD'::text),('PB'::text),('PD'::text)),
  setting as (select mastitis_repeat_window_days days from public.settings where id=1)
  select q.q,
    (select count(*) from public.mastitis_cases c join public.mastitis_case_quarters cq on cq.case_id=c.id
      where c.animal_id=p_animal_id and c.voided_at is null and cq.quarter=q.q
        and c.case_date between p_as_of-(select days from setting) and p_as_of),
    last_row.cmt,last_row.case_date
  from quarters q
  left join lateral (
    select cq.cmt,c.case_date from public.mastitis_cases c
    join public.mastitis_case_quarters cq on cq.case_id=c.id
    where c.animal_id=p_animal_id and c.voided_at is null and cq.quarter=q.q
      and c.case_date<=p_as_of
    order by c.case_date desc,c.created_at desc,c.id desc limit 1
  ) last_row on true
  order by q.q;
end $$;

create function public.mastitis_repeat_alerts(p_as_of date)
returns table(alert_id text,animal_id uuid,tag text,name text,latest_case_id uuid,previous_case_id uuid,
  latest_date date,previous_date date,same_quarter boolean,repeated_quarters text[],days_between integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_access_veterinary_details() then raise exception 'MASTITIS_NOT_ALLOWED' using errcode='42501'; end if;
  if p_as_of is null or p_as_of > public.farm_today() then raise exception 'MASTITIS_DATE_INVALID'; end if;
  return query
  with setting as materialized (
    select mastitis_repeat_window_days days from public.settings where id=1
  ), latest as materialized (
    select distinct on (c.animal_id) c.id,c.animal_id,c.case_date,c.created_at
    from public.mastitis_cases c join public.animals a on a.id=c.animal_id
    where c.voided_at is null and a.life_status='active' and c.case_date<=p_as_of
    order by c.animal_id,c.case_date desc,c.created_at desc,c.id desc
  ), latest_in_window as materialized (
    select l.* from latest l where l.case_date>=p_as_of-(select days from setting)
  ), previous as materialized (
    select l.animal_id,l.id latest_id,l.case_date latest_date,p.id previous_id,p.case_date previous_date
    from latest_in_window l
    join lateral (
      select c.id,c.case_date,c.created_at
      from public.mastitis_cases c
      where c.animal_id=l.animal_id and c.voided_at is null
        and (c.case_date,c.created_at,c.id)<(l.case_date,l.created_at,l.id)
      order by c.case_date desc,c.created_at desc,c.id desc
      limit 1
    ) p on p.case_date>=l.case_date-(select days from setting)
  )
  select 'mastitis:repeat:'||a.id::text||':'||p.latest_id::text,a.id,a.tag,a.name,p.latest_id,p.previous_id,
    p.latest_date,p.previous_date,coalesce(cardinality(overlap.qs)>0,false),coalesce(overlap.qs,'{}'::text[]),p.latest_date-p.previous_date
  from previous p join public.animals a on a.id=p.animal_id
  left join lateral (
    select array_agg(distinct newest.quarter order by newest.quarter) qs
    from public.mastitis_case_quarters newest
    where newest.case_id=p.latest_id and exists (
      select 1 from public.mastitis_cases older_case
      join public.mastitis_case_quarters older on older.case_id=older_case.id and older.quarter=newest.quarter
      where older_case.animal_id=p.animal_id and older_case.id<>p.latest_id
        and older_case.voided_at is null
        and older_case.case_date between p.latest_date-(select days from setting) and p.latest_date
    )
  ) overlap on true
  order by p.latest_date desc,a.tag;
end $$;

create table private.mastitis_repeat_alert_seen (
  alert_id text not null,
  actor_id uuid references auth.users(id) on delete cascade,
  client_id uuid,
  seen_at timestamptz not null default now(),
  check ((actor_id is not null and client_id is null) or (actor_id is null and client_id is not null))
);
create unique index mastitis_repeat_seen_actor_idx on private.mastitis_repeat_alert_seen(actor_id,alert_id) where actor_id is not null;
create unique index mastitis_repeat_seen_client_idx on private.mastitis_repeat_alert_seen(client_id,alert_id) where client_id is not null;
alter table private.mastitis_repeat_alert_seen enable row level security;
revoke all on private.mastitis_repeat_alert_seen from public, anon, authenticated;

create function public.mastitis_repeat_top_alerts(p_as_of date,p_client_id uuid)
returns table(alert_id text,animal_id uuid,tag text,name text,latest_case_id uuid,previous_case_id uuid,
  latest_date date,previous_date date,same_quarter boolean,repeated_quarters text[],days_between integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_access_veterinary_details() then raise exception 'MASTITIS_NOT_ALLOWED' using errcode='42501'; end if;
  if auth.uid() is null and p_client_id is null then raise exception 'MASTITIS_CLIENT_REQUIRED' using errcode='22023'; end if;
  return query select a.* from public.mastitis_repeat_alerts(p_as_of) a
  where not exists (select 1 from private.mastitis_repeat_alert_seen s where s.alert_id=a.alert_id
    and ((auth.uid() is not null and s.actor_id=auth.uid()) or (auth.uid() is null and s.client_id=p_client_id)))
  order by a.latest_date desc,a.tag;
end $$;

create function public.mark_mastitis_repeat_alert_seen(p_alert_id text,p_client_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_access_veterinary_details() then raise exception 'MASTITIS_NOT_ALLOWED' using errcode='42501'; end if;
  if p_alert_id is null or length(p_alert_id)>180 or (auth.uid() is null and p_client_id is null) then
    raise exception 'MASTITIS_ALERT_INVALID' using errcode='22023';
  end if;
  insert into private.mastitis_repeat_alert_seen(alert_id,actor_id,client_id)
  values(p_alert_id,auth.uid(),case when auth.uid() is null then p_client_id else null end)
  on conflict do nothing;
end $$;

create function public.mastitis_case_history(
  p_animal_id uuid,p_page integer,p_page_size integer,p_newest_first boolean,p_include_voided boolean
) returns table(page_rows jsonb,total_rows bigint,window_case_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_access_veterinary_details() then raise exception 'MASTITIS_NOT_ALLOWED' using errcode='42501'; end if;
  if p_animal_id is null then raise exception 'MASTITIS_ANIMAL_REQUIRED' using errcode='22023'; end if;
  if p_page is null or p_page<0 or p_page>200000 or p_page_size is null or p_page_size<1 or p_page_size>100
     or p_newest_first is null or p_include_voided is null then raise exception 'MASTITIS_INVALID' using errcode='22023'; end if;
  return query
  with case_rows as (
    select (to_jsonb(c)-'request_payload') || jsonb_build_object(
      'quarters',(select coalesce(jsonb_agg(to_jsonb(q) order by q.quarter),'[]'::jsonb)
        from public.mastitis_case_quarters q where q.case_id=c.id),
      'withdrawal',(select to_jsonb(w) from public.milk_withdrawal_periods w where w.health_event_id=c.health_event_id),
      'health_event',(select jsonb_build_object('id',h.id,'cost',h.cost,'expense_id',h.expense_id,'title',h.title)
        from public.health_events h where h.id=c.health_event_id),
      'revisions',(select coalesce(jsonb_agg(to_jsonb(r) order by r.version desc),'[]'::jsonb)
        from private.mastitis_case_revisions r where r.case_id=c.id)
    ) row_data,c.case_date,c.created_at,c.id case_id
    from public.mastitis_cases c where c.animal_id=p_animal_id and (p_include_voided or c.voided_at is null)
  ), totals as (
    select count(*) total_rows,
      (select count(*) from public.mastitis_cases recent
        where recent.animal_id=p_animal_id and recent.voided_at is null
          and recent.case_date between public.farm_today()-(select mastitis_repeat_window_days from public.settings where id=1)
            and public.farm_today()) window_case_count
    from case_rows
  ), page_data as (
    select coalesce(jsonb_agg(row_data order by
      case when p_newest_first then case_date end desc,
      case when not p_newest_first then case_date end asc,
      case when p_newest_first then created_at end desc,
      case when not p_newest_first then created_at end asc,
      case when p_newest_first then case_id end desc,
      case when not p_newest_first then case_id end asc),'[]'::jsonb) rows
    from (select * from case_rows order by
      case when p_newest_first then case_date end desc,
      case when not p_newest_first then case_date end asc,
      case when p_newest_first then created_at end desc,
      case when not p_newest_first then created_at end asc,
      case when p_newest_first then case_id end desc,
      case when not p_newest_first then case_id end asc
      offset p_page*p_page_size limit p_page_size) page
  ) select page_data.rows,totals.total_rows,totals.window_case_count from page_data cross join totals;
end $$;

create function public.animal_health_report(
  p_from date,p_to date,p_animal_id uuid,p_species text,p_search text,
  p_mastitis_only boolean,p_quarter text,p_include_voided boolean,p_page integer,p_page_size integer
) returns table(page_rows jsonb,total_rows bigint,total_cases bigint,total_quarter_rows bigint,animals_with_repeat bigint,total_cost numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_can_view_private boolean := private.can_access_veterinary_details();
begin
  if not v_can_view_private then raise exception 'REPORT_NOT_ALLOWED' using errcode='42501'; end if;
  if p_from is null or p_to is null or p_from>p_to or p_to>public.farm_today()
     or p_to-p_from>3660 or p_page is null or p_page<0 or p_page>100000
     or p_page_size is null or p_page_size<1 or p_page_size>500
     or p_species is null or p_species not in ('all','cow','buffalo')
     or length(coalesce(p_search,''))>200
     or p_mastitis_only is null or p_include_voided is null
     or (p_quarter is not null and p_quarter not in ('AB','AD','PB','PD')) then
    raise exception 'REPORT_PERIOD_INVALID' using errcode='22023';
  end if;
  return query
  with normal_rows as (
    select h.id source_id,h.id::text row_id,h.event_date report_date,a.tag,a.id animal_id,
      null::uuid case_id,null::text quarter,false is_quarter_row,h.id::text cost_key,h.cost::numeric cost_value
    from public.health_events h join public.animals a on a.id=h.animal_id
    where not p_mastitis_only and not h.is_mastitis_case and h.event_date between p_from and p_to
      and (p_animal_id is null or a.id=p_animal_id) and (p_species='all' or a.species=p_species)
      and p_quarter is null
      and (coalesce(p_search,'')='' or position(lower(p_search) in lower(concat_ws(' ',a.tag,a.name,h.title,h.kind,h.medicine,h.vet,h.notes,
        case when v_can_view_private then (select concat_ws(' ',d.symptoms,d.diagnosis,d.current_condition)
          from public.health_event_details d where d.health_event_id=h.id) end)))>0)
  ), mastitis_rows as (
    select c.id source_id,(c.id::text||':'||coalesce(q.quarter,'—')) row_id,c.case_date report_date,a.tag,a.id animal_id,
      c.id case_id,q.quarter,q.quarter is not null is_quarter_row,c.id::text cost_key,h.cost::numeric cost_value
    from public.mastitis_cases c join public.animals a on a.id=c.animal_id
    join public.health_events h on h.id=c.health_event_id
    left join public.mastitis_case_quarters q on q.case_id=c.id
    where v_can_view_private and c.case_date between p_from and p_to and (p_include_voided or c.voided_at is null)
      and (p_animal_id is null or a.id=p_animal_id) and (p_species='all' or a.species=p_species)
      and (p_quarter is null or q.quarter=p_quarter)
      and (coalesce(p_search,'')='' or position(lower(p_search) in lower(concat_ws(' ',a.tag,a.name,c.id::text,c.owner_notes,c.private_details->>'diagnosis',q.quarter,q.cmt)))>0)
  ), all_rows as (
    select * from normal_rows union all select * from mastitis_rows
  ), totals as (
    select count(*) total_rows,count(distinct case_id) total_cases,
      count(*) filter (where is_quarter_row) total_quarter_rows from all_rows
  ), page_data as (
    select coalesce(jsonb_agg(
      case when page.case_id is null then jsonb_build_object(
        'row_id',h.id,'animal_id',a.id,'case_id',null,'report_date',h.event_date,'tag',a.tag,'animal_name',coalesce(a.name,''),
        'species',a.species,'event_type',h.kind,'title',h.title,'quarter',null,'cmt',null,'condition',null,'scope',null,
        'cost',h.cost,'expense_id',h.expense_id,'medicine',h.medicine,'vet',h.vet,'next_due_date',h.next_due_date,
        'symptoms',d.symptoms,'diagnosis',d.diagnosis,'severity',d.severity,'current_condition',d.current_condition,
        'medicine_type',d.medicine_type,'dosage',d.dosage,'route',d.route,'treatment_start_date',d.treatment_start_date,
        'treatment_end_date',d.treatment_end_date,'notes',h.notes,'voided',false,'version',null
      ) else jsonb_build_object(
        'row_id',c.id::text||':'||coalesce(q.quarter,'—'),'animal_id',a.id,'case_id',c.id,'report_date',c.case_date,
        'tag',a.tag,'animal_name',coalesce(a.name,''),'species',a.species,'event_type','mastitis',
        'title','Mastitis case — detail Mastitis tab mein','quarter',q.quarter,'cmt',q.cmt,'condition',q.condition,'scope',c.scope,
        'cost',mh.cost,'expense_id',mh.expense_id,'medicine',c.private_details->>'medicine','vet',c.private_details->>'vet',
        'next_due_date',mh.next_due_date,'symptoms',c.private_details->>'symptoms','diagnosis',c.private_details->>'diagnosis',
        'severity',c.private_details->>'severity','current_condition',c.private_details->>'current_condition',
        'medicine_type',c.private_details->>'medicine_type','dosage',c.private_details->>'dosage','route',c.private_details->>'route',
        'treatment_start_date',c.private_details->>'treatment_start_date','treatment_end_date',c.private_details->>'treatment_end_date',
        'notes',c.owner_notes,'voided',c.voided_at is not null,'version',c.version
      ) end order by page.report_date desc,page.tag,page.case_id nulls last,page.quarter nulls first,page.row_id), '[]'::jsonb) rows
    from (select * from all_rows
      order by report_date desc,tag,case_id nulls last,quarter nulls first,row_id
      offset p_page*p_page_size limit p_page_size) page
    join public.animals a on a.id=page.animal_id
    left join public.health_events h on page.case_id is null and h.id=page.source_id
    left join public.health_event_details d on d.health_event_id=h.id
    left join public.mastitis_cases c on c.id=page.case_id
    left join public.health_events mh on mh.id=c.health_event_id
    left join public.mastitis_case_quarters q on q.case_id=c.id and q.quarter=page.quarter
  ), eligible_repeat_cases as (
    select distinct animal_id,case_id
    from all_rows where case_id is not null
  ), repeat_alerts as materialized (
    select r.animal_id,r.latest_case_id,r.previous_case_id
    from public.mastitis_repeat_alerts(p_to) r
    join public.animals a on a.id=r.animal_id
    where r.latest_date between p_from and p_to
      and (p_animal_id is null or r.animal_id=p_animal_id)
      and (p_species='all' or a.species=p_species)
  ), repeat_totals as (
    select count(*) total from (
      select r.animal_id from repeat_alerts r
      join eligible_repeat_cases eligible on eligible.animal_id=r.animal_id and eligible.case_id=r.latest_case_id
      union
      select r.animal_id from repeat_alerts r
      join eligible_repeat_cases eligible on eligible.animal_id=r.animal_id and eligible.case_id=r.previous_case_id
    ) matching_animals
  )
  select page_data.rows,totals.total_rows,totals.total_cases,totals.total_quarter_rows,
    repeat_totals.total,
    (select coalesce(sum(cost_value),0) from (select distinct on(cost_key) cost_key,cost_value from all_rows order by cost_key) unique_costs)
  from page_data cross join totals cross join repeat_totals;
end $$;

revoke all on function public.record_mastitis_case(uuid,uuid,date,text,jsonb,jsonb,numeric,uuid,uuid,date,date) from public,anon,authenticated;
revoke all on function public.correct_mastitis_case(uuid,integer,text,text,jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.void_mastitis_case(uuid,integer,text,boolean) from public,anon,authenticated;
revoke all on function public.mastitis_quarter_summary(uuid,date) from public,anon,authenticated;
revoke all on function public.mastitis_repeat_alerts(date) from public,anon,authenticated;
revoke all on function public.mastitis_repeat_top_alerts(date,uuid) from public,anon,authenticated;
revoke all on function public.mark_mastitis_repeat_alert_seen(text,uuid) from public,anon,authenticated;
revoke all on function public.mastitis_case_history(uuid,integer,integer,boolean,boolean) from public,anon,authenticated;
revoke all on function public.animal_health_report(date,date,uuid,text,text,boolean,text,boolean,integer,integer) from public,anon,authenticated;
grant execute on function public.record_mastitis_case(uuid,uuid,date,text,jsonb,jsonb,numeric,uuid,uuid,date,date) to authenticated;
grant execute on function public.correct_mastitis_case(uuid,integer,text,text,jsonb,jsonb) to authenticated;
grant execute on function public.void_mastitis_case(uuid,integer,text,boolean) to authenticated;
grant execute on function public.mastitis_quarter_summary(uuid,date) to authenticated;
grant execute on function public.mastitis_repeat_alerts(date) to authenticated;
grant execute on function public.mastitis_repeat_top_alerts(date,uuid) to authenticated;
grant execute on function public.mark_mastitis_repeat_alert_seen(text,uuid) to authenticated;
grant execute on function public.mastitis_case_history(uuid,integer,integer,boolean,boolean) to authenticated;
grant execute on function public.animal_health_report(date,date,uuid,text,text,boolean,text,boolean,integer,integer) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant execute on function public.record_mastitis_case(uuid,uuid,date,text,jsonb,jsonb,numeric,uuid,uuid,date,date) to anon;
    grant execute on function public.correct_mastitis_case(uuid,integer,text,text,jsonb,jsonb) to anon;
    grant execute on function public.void_mastitis_case(uuid,integer,text,boolean) to anon;
    grant execute on function public.mastitis_quarter_summary(uuid,date) to anon;
    grant execute on function public.mastitis_repeat_alerts(date) to anon;
    grant execute on function public.mastitis_repeat_top_alerts(date,uuid) to anon;
    grant execute on function public.mark_mastitis_repeat_alert_seen(text,uuid) to anon;
    grant execute on function public.mastitis_case_history(uuid,integer,integer,boolean,boolean) to anon;
    grant execute on function public.animal_health_report(date,date,uuid,text,text,boolean,text,boolean,integer,integer) to anon;
  end if;
end $$;
