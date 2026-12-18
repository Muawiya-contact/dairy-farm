-- Traceable, atomic animal imports. The browser never writes animal rows
-- directly; imports and their undo history are managed by these RPCs.
create table public.animal_import_runs (
  id uuid primary key default gen_random_uuid(),
  import_no bigint generated always as identity unique,
  request_id uuid not null unique,
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  file_name text not null check (length(file_name) between 1 and 200),
  row_count integer not null check (row_count between 1 and 5000),
  imported_count integer not null check (imported_count between 1 and 5000),
  skipped_count integer not null check (skipped_count between 0 and 5000),
  actor_id uuid references auth.users(id) on delete set null,
  actor_name text not null check (length(btrim(actor_name)) between 1 and 120),
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by uuid references auth.users(id) on delete set null,
  undo_reason text,
  constraint animal_import_counts_check check (row_count = imported_count + skipped_count),
  constraint animal_import_undo_check check (
    (undone_at is null and undone_by is null and undo_reason is null)
    or (undone_at is not null and undone_by is not null and undo_reason is not null)
  )
);

alter table public.animals
  add column import_run_id uuid references public.animal_import_runs(id) on delete set null;
create index animals_import_run_idx on public.animals(import_run_id) where import_run_id is not null;
create index animals_import_tag_key_idx
  on public.animals ((lower(regexp_replace(btrim(normalize(tag, NFKC)), '\s+', ' ', 'g'))));
create index animal_import_runs_created_idx on public.animal_import_runs(created_at desc);

alter table public.animal_import_runs enable row level security;
create policy animal_import_runs_owner_read on public.animal_import_runs
  for select to authenticated using ((select private.is_app_owner()));
revoke all on public.animal_import_runs from public, anon, authenticated;
grant select on public.animal_import_runs to authenticated;

create trigger subscription_write_guard before insert or update or delete on public.animal_import_runs
  for each row execute function private.guard_subscription_write();

create function public.import_animals(
  p_request_id uuid,
  p_payload_hash text,
  p_file_name text,
  p_rows jsonb,
  p_skipped_count integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_demo boolean := private.demo_access_enabled();
  v_existing public.animal_import_runs%rowtype;
  v_run_id uuid;
  v_import_no bigint;
  v_run_created_at timestamptz;
  v_row jsonb;
  v_count integer;
  v_unique_tags integer;
  v_index integer := 0;
  v_tag text;
  v_tag_key text;
  v_mother_tag text;
  v_mother_key text;
  v_mother_id uuid;
  v_mother_sex text;
  v_mother_birth date;
  v_graph_state smallint;
  v_path text[];
  v_arrival date;
  v_birth date;
  v_purchase date;
  v_purchase_price numeric;
  v_estimated integer;
  v_id uuid;
  v_ids jsonb := '{}'::jsonb;
  v_existing_tags jsonb := '{}'::jsonb;
  v_payload_animals jsonb := '{}'::jsonb;
  v_existing_mothers jsonb := '{}'::jsonb;
  v_mother jsonb;
  v_blocked text;
  v_expiry date;
  v_allowed text[] := array[
    'tag','name','species','breed','sex','category','milking_status','source',
    'arrival_date','birth_date','estimated_age_months_at_arrival','purchase_date',
    'purchase_price','seller_name','purchase_location','mother_tag','sire','notes'
  ];
begin
  if not (private.is_app_owner() or v_demo or private.has_farm_permission('animals.create')) then
    raise exception 'ANIMAL_IMPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_request_id is null or p_payload_hash is null or p_payload_hash !~ '^[0-9a-f]{64}$'
     or p_file_name is null or length(p_file_name) not between 1 and 200
     or p_file_name ~ '[[:cntrl:]]' or p_skipped_count is null or p_skipped_count < 0 then
    raise exception 'ANIMAL_IMPORT_REQUEST_INVALID' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'ANIMAL_IMPORT_ROWS_REQUIRED' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_rows);
  if v_count < 1 or v_count > 5000 or p_skipped_count + v_count > 5000 then
    raise exception 'ANIMAL_IMPORT_ROW_LIMIT' using errcode = '22023';
  end if;
  select expires_on into v_expiry from private.farm_subscription where singleton = true;
  if v_expiry is not null and public.farm_today() > v_expiry then
    raise exception 'SUBSCRIPTION_EXPIRED' using errcode = 'P0001';
  end if;
  if v_actor is null then
    v_actor_name := 'Demo user';
  elsif private.is_app_owner() then
    select left(nullif(btrim(owner_name),''),120) into v_actor_name from public.settings where id = 1;
    v_actor_name := coalesce(v_actor_name,'Maalik');
  else
    select left(nullif(btrim(tm.name),''),120) into v_actor_name
      from private.team_members tm where tm.auth_user_id = v_actor and tm.is_active;
    v_actor_name := coalesce(v_actor_name,'Authorized user');
  end if;

  -- Serialize idempotency checks before tag locks so an uncertain network
  -- retry returns the committed import instead of inserting a second run.
  perform pg_advisory_xact_lock(hashtextextended('animal-import-request:' || p_request_id::text, 0));
  select * into v_existing from public.animal_import_runs where request_id = p_request_id for update;
  if found then
    if v_existing.actor_id is distinct from v_actor or v_existing.payload_hash <> p_payload_hash then
      raise exception 'ANIMAL_IMPORT_REQUEST_CHANGED' using errcode = 'P0001';
    end if;
    return jsonb_build_object(
      'run_id', v_existing.id, 'import_no', v_existing.import_no,
      'row_count', v_existing.row_count, 'imported_count', v_existing.imported_count,
      'skipped_count', v_existing.skipped_count, 'created_at', v_existing.created_at,
      'already_imported', true
    );
  end if;

  select coalesce(jsonb_object_agg(
      lower(regexp_replace(btrim(normalize(coalesce(r.value ->> 'tag', ''), NFKC)), '\s+', ' ', 'g')),
      jsonb_build_object('sex',r.value ->> 'sex','birth_date',r.value ->> 'birth_date')
    ), '{}'::jsonb)
    into v_payload_animals from jsonb_array_elements(p_rows) as r(value);
  select count(*) into v_unique_tags from jsonb_object_keys(v_payload_animals);
  if v_payload_animals ? '' then raise exception 'ANIMAL_IMPORT_VALIDATION_FAILED:tag'; end if;
  if v_unique_tags <> v_count then
    raise exception 'ANIMAL_IMPORT_TAG_DUPLICATE' using errcode = '23505';
  end if;

  -- One transaction lock serializes imports while avoiding thousands of
  -- per-tag lock calls. The active-tag query below uses a fresh statement
  -- snapshot after a concurrent importer releases this lock.
  perform pg_advisory_xact_lock(hashtextextended('animal-import-active-herd', 0));

  -- Compare the incoming set with the active herd in one bounded join instead
  -- of rescanning the herd separately for every imported animal.
  with incoming_tags as materialized (
    select key as tag_key from jsonb_object_keys(v_payload_animals) as incoming(key)
  ), active_tags as materialized (
    select distinct lower(regexp_replace(btrim(normalize(a.tag, NFKC)), '\s+', ' ', 'g')) as tag_key
    from public.animals a where a.life_status = 'active'
  )
  select coalesce(jsonb_object_agg(a.tag_key, true), '{}'::jsonb)
    into v_existing_tags from active_tags a join incoming_tags i using (tag_key);

  with requested_mothers as materialized (
    select distinct lower(regexp_replace(btrim(normalize(r.value ->> 'mother_tag', NFKC)), '\s+', ' ', 'g')) as tag_key
    from jsonb_array_elements(p_rows) as r(value)
    where nullif(r.value ->> 'mother_tag','') is not null
  ), candidates as materialized (
    select m.tag_key,a.id,a.sex,a.birth_date,a.life_status,a.created_at
    from public.animals a join requested_mothers m
      on lower(regexp_replace(btrim(normalize(a.tag, NFKC)), '\s+', ' ', 'g')) = m.tag_key
  ), chosen as (
    select distinct on (c.tag_key) c.tag_key,c.id,c.sex,c.birth_date
    from candidates c order by c.tag_key,(c.life_status='active') desc,c.created_at desc
  )
  select coalesce(jsonb_object_agg(c.tag_key,jsonb_build_object('id',c.id,'sex',c.sex,'birth_date',c.birth_date)), '{}'::jsonb)
    into v_existing_mothers from chosen c;

  -- Validate every row before writing anything. This also rejects unknown keys
  -- and JSON type surprises sent by a modified browser client.
  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_index := v_index + 1;
    if jsonb_typeof(v_row) is distinct from 'object' then
      raise exception using message = 'ANIMAL_IMPORT_ROW_INVALID', detail = jsonb_build_object('row',v_index,'reason','object_required')::text, errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_each(v_row) as field(key,value)
      where (field.key in ('purchase_price','estimated_age_months_at_arrival') and jsonb_typeof(field.value) not in ('number','null'))
         or (field.key not in ('purchase_price','estimated_age_months_at_arrival') and jsonb_typeof(field.value) not in ('string','null'))
    ) then
      raise exception using message = 'ANIMAL_IMPORT_ROW_INVALID', detail = jsonb_build_object('row',v_index,'reason','field_type')::text, errcode = '22023';
    end if;
    if exists (select 1 from jsonb_object_keys(v_row) as k(key) where not (k.key = any(v_allowed)))
       or nullif(v_row ->> 'tag', '') is null
       or nullif(v_row ->> 'species', '') is null
       or nullif(v_row ->> 'species', '') not in ('cow','buffalo')
       or nullif(v_row ->> 'sex', '') is null
       or nullif(v_row ->> 'sex', '') not in ('female','male')
       or nullif(v_row ->> 'category', '') is null
       or nullif(v_row ->> 'category', '') not in ('cow','heifer','calf','bull')
       or nullif(v_row ->> 'source', '') is null
       or nullif(v_row ->> 'source', '') not in ('born','purchased','gift','transfer','other')
       or nullif(v_row ->> 'milking_status', '') is null
       or (v_row ->> 'category' = 'bull' and v_row ->> 'sex' <> 'male')
       or (v_row ->> 'category' in ('cow','heifer') and v_row ->> 'sex' <> 'female')
       or (v_row ->> 'sex' = 'male' and v_row ->> 'milking_status' <> 'none')
       or v_row ->> 'milking_status' not in ('milking','dry','none')
       or coalesce(v_row ->> 'tag','') <> regexp_replace(btrim(normalize(coalesce(v_row ->> 'tag',''), NFKC)), '\s+', ' ', 'g')
       or length(coalesce(v_row ->> 'tag','')) > 30
       or length(coalesce(v_row ->> 'name','')) > 80
       or length(coalesce(v_row ->> 'breed','')) > 60
       or length(coalesce(v_row ->> 'notes','')) > 1000
       or length(coalesce(v_row ->> 'seller_name','')) > 120
       or length(coalesce(v_row ->> 'purchase_location','')) > 160
       or length(coalesce(v_row ->> 'sire','')) > 120
       or (nullif(v_row ->> 'purchase_price','') is not null and v_row ->> 'source' <> 'purchased')
       or (nullif(v_row ->> 'purchase_date','') is not null and v_row ->> 'source' <> 'purchased')
       or (v_row ->> 'source' <> 'purchased' and (nullif(v_row ->> 'seller_name','') is not null or nullif(v_row ->> 'purchase_location','') is not null))
       or (nullif(v_row ->> 'purchase_price','') is not null and
          (jsonb_typeof(v_row -> 'purchase_price') <> 'number' or (v_row ->> 'purchase_price')::numeric < 0 or
           (v_row ->> 'purchase_price')::numeric > 9999999999.99 or (v_row ->> 'purchase_price')::numeric <> round((v_row ->> 'purchase_price')::numeric,2)))
       or (nullif(v_row ->> 'estimated_age_months_at_arrival','') is not null and
          ((v_row ->> 'estimated_age_months_at_arrival') !~ '^\d+$' or (v_row ->> 'estimated_age_months_at_arrival')::integer > 600))
       or (nullif(v_row ->> 'birth_date','') is not null and (v_row ->> 'birth_date') !~ '^\d{4}-\d{2}-\d{2}$')
       or (nullif(v_row ->> 'arrival_date','') is null or (v_row ->> 'arrival_date') !~ '^\d{4}-\d{2}-\d{2}$')
       or (nullif(v_row ->> 'purchase_date','') is not null and (v_row ->> 'purchase_date') !~ '^\d{4}-\d{2}-\d{2}$')
       or (nullif(v_row ->> 'birth_date','') is not null and nullif(v_row ->> 'estimated_age_months_at_arrival','') is not null) then
      raise exception using message = 'ANIMAL_IMPORT_ROW_INVALID', detail = jsonb_build_object('row',v_index,'reason','profile')::text, errcode = '22023';
    end if;
    begin
      v_arrival := (v_row ->> 'arrival_date')::date;
      v_birth := nullif(v_row ->> 'birth_date','')::date;
      v_purchase := nullif(v_row ->> 'purchase_date','')::date;
      v_estimated := nullif(v_row ->> 'estimated_age_months_at_arrival','')::integer;
      v_purchase_price := nullif(v_row ->> 'purchase_price','')::numeric;
    exception when others then
      raise exception using message = 'ANIMAL_IMPORT_ROW_INVALID', detail = jsonb_build_object('row',v_index,'reason','date_or_number')::text, errcode = '22023';
    end;
    if v_arrival > public.farm_today() or (v_birth is not null and (v_birth > public.farm_today() or v_birth > v_arrival))
       or (v_purchase is not null and (v_purchase > public.farm_today() or (v_birth is not null and v_purchase < v_birth)))
       or (v_row ->> 'source' = 'born' and (v_birth is null or v_birth <> v_arrival)) then
      raise exception using message = 'ANIMAL_IMPORT_ROW_INVALID', detail = jsonb_build_object('row',v_index,'reason','date_range')::text, errcode = '22023';
    end if;
    v_tag := regexp_replace(btrim(normalize(v_row ->> 'tag', NFKC)), '\s+', ' ', 'g');
    v_tag_key := lower(v_tag);
    if v_existing_tags ? v_tag_key then
      raise exception using message = 'ANIMAL_IMPORT_TAG_EXISTS', detail = jsonb_build_object('row',v_index,'tag',v_tag)::text, errcode = '23505';
    end if;
    if nullif(v_row ->> 'mother_tag','') is not null then
      v_mother_tag := regexp_replace(btrim(normalize(v_row ->> 'mother_tag', NFKC)), '\s+', ' ', 'g');
      v_mother_key := lower(v_mother_tag);
      if v_mother_key = v_tag_key then
        raise exception using message = 'ANIMAL_IMPORT_ROW_INVALID', detail = jsonb_build_object('row',v_index,'reason','mother_self')::text, errcode = '22023';
      end if;
      if v_payload_animals ? v_mother_key then
        v_mother := v_payload_animals -> v_mother_key;
        v_mother_sex := v_mother ->> 'sex';
        v_mother_birth := null;
        if v_mother ->> 'birth_date' ~ '^\d{4}-\d{2}-\d{2}$' then
          begin v_mother_birth := (v_mother ->> 'birth_date')::date; exception when others then v_mother_birth := null; end;
        end if;
        if v_mother_sex is distinct from 'female' or (v_birth is not null and v_mother_birth is not null and v_mother_birth >= v_birth) then
          raise exception using message = 'ANIMAL_IMPORT_ROW_INVALID', detail = jsonb_build_object('row',v_index,'reason','mother_invalid')::text, errcode = '22023';
        end if;
      else
        v_mother := v_existing_mothers -> v_mother_key;
        v_mother_id := nullif(v_mother ->> 'id','')::uuid;
        v_mother_sex := v_mother ->> 'sex';
        v_mother_birth := nullif(v_mother ->> 'birth_date','')::date;
        if v_mother_id is null or v_mother_sex is distinct from 'female' or (v_birth is not null and v_mother_birth is not null and v_mother_birth >= v_birth) then
          raise exception using message = 'ANIMAL_IMPORT_ROW_INVALID', detail = jsonb_build_object('row',v_index,'reason','mother_missing_or_invalid')::text, errcode = '22023';
        end if;
      end if;
    end if;
  end loop;

  -- A modified client must not be able to create a circular mother graph.
  -- Walk each in-file mother chain once using a transaction-local indexed graph.
  if exists (
    select 1
      from jsonb_array_elements(p_rows) as child(value)
     where nullif(child.value ->> 'mother_tag','') is not null
       and exists (
         select 1 from jsonb_array_elements(p_rows) as parent(value)
          where lower(regexp_replace(btrim(normalize(parent.value ->> 'tag', NFKC)), '\s+', ' ', 'g')) =
                lower(regexp_replace(btrim(normalize(child.value ->> 'mother_tag', NFKC)), '\s+', ' ', 'g'))
       )
  ) then
    create temporary table pg_temp.animal_import_mother_edges (
      tag_key text primary key,
      mother_key text not null,
      row_no integer not null,
      walk_state smallint not null default 0
    ) on commit drop;
    insert into pg_temp.animal_import_mother_edges(tag_key,mother_key,row_no)
    select lower(regexp_replace(btrim(normalize(child.value ->> 'tag', NFKC)), '\s+', ' ', 'g')),
      lower(regexp_replace(btrim(normalize(child.value ->> 'mother_tag', NFKC)), '\s+', ' ', 'g')),
      child.ordinality::integer
    from jsonb_array_elements(p_rows) with ordinality as child(value,ordinality)
    where nullif(child.value ->> 'mother_tag','') is not null
      and exists (
        select 1 from jsonb_array_elements(p_rows) as parent(value)
         where lower(regexp_replace(btrim(normalize(parent.value ->> 'tag', NFKC)), '\s+', ' ', 'g')) =
               lower(regexp_replace(btrim(normalize(child.value ->> 'mother_tag', NFKC)), '\s+', ' ', 'g'))
      );

    for v_tag_key in select tag_key from pg_temp.animal_import_mother_edges order by tag_key loop
      v_mother_key := v_tag_key;
      v_path := array[]::text[];
      loop
        select walk_state,mother_key,row_no into v_graph_state,v_mother_tag,v_index
          from pg_temp.animal_import_mother_edges where tag_key=v_mother_key;
        if not found or v_graph_state = 2 then exit; end if;
        if v_graph_state = 1 then
          raise exception using message = 'ANIMAL_IMPORT_ROW_INVALID',
            detail = jsonb_build_object('row',v_index,'reason','mother_cycle')::text, errcode = '22023';
        end if;
        update pg_temp.animal_import_mother_edges set walk_state=1 where tag_key=v_mother_key;
        v_path := array_append(v_path,v_mother_key);
        v_mother_key := v_mother_tag;
      end loop;
      update pg_temp.animal_import_mother_edges set walk_state=2 where tag_key=any(v_path);
    end loop;
  end if;

  -- A second set-based check catches a concurrent non-import writer while all
  -- per-tag import locks are still held.
  with incoming as materialized (
    select r.ordinality::integer as row_no, r.value ->> 'tag' as tag,
      lower(regexp_replace(btrim(normalize(r.value ->> 'tag', NFKC)), '\s+', ' ', 'g')) as tag_key
    from jsonb_array_elements(p_rows) with ordinality as r(value,ordinality)
  ), active as materialized (
    select lower(regexp_replace(btrim(normalize(a.tag, NFKC)), '\s+', ' ', 'g')) as tag_key
    from public.animals a where a.life_status = 'active'
  )
  select i.row_no, i.tag into v_index, v_tag from incoming i join active a using (tag_key) limit 1;
  if found then
    raise exception using message = 'ANIMAL_IMPORT_TAG_EXISTS', detail = jsonb_build_object('row',v_index,'tag',v_tag)::text, errcode = '23505';
  end if;

  insert into public.animal_import_runs(request_id,payload_hash,file_name,row_count,imported_count,skipped_count,actor_id,actor_name)
  values (p_request_id,p_payload_hash,p_file_name,v_count + p_skipped_count,v_count,p_skipped_count,v_actor,v_actor_name)
  returning id, import_no into v_run_id, v_import_no;

  insert into public.animals(
    tag,name,species,breed,sex,category,birth_date,sire,source,purchase_date,purchase_price,
    milking_status,arrival_date,estimated_age_months_at_arrival,seller_name,purchase_location,
    notes,import_run_id
  )
  select regexp_replace(btrim(normalize(r.value ->> 'tag', NFKC)), '\s+', ' ', 'g'),
    nullif(r.value ->> 'name',''),r.value ->> 'species',nullif(r.value ->> 'breed',''),r.value ->> 'sex',r.value ->> 'category',
    nullif(r.value ->> 'birth_date','')::date,nullif(r.value ->> 'sire',''),r.value ->> 'source',
    nullif(r.value ->> 'purchase_date','')::date,nullif(r.value ->> 'purchase_price','')::numeric,
    r.value ->> 'milking_status',(r.value ->> 'arrival_date')::date,
    nullif(r.value ->> 'estimated_age_months_at_arrival','')::integer,nullif(r.value ->> 'seller_name',''),
    nullif(r.value ->> 'purchase_location',''),nullif(r.value ->> 'notes',''),v_run_id
  from jsonb_array_elements(p_rows) as r(value);

  select coalesce(jsonb_object_agg(lower(regexp_replace(btrim(normalize(a.tag, NFKC)), '\s+', ' ', 'g')), a.id), '{}'::jsonb)
    into v_ids from public.animals a where a.import_run_id = v_run_id;

  update public.animals a
     set mother_id = coalesce(
       (v_ids ->> lower(regexp_replace(btrim(normalize(r.value ->> 'mother_tag', NFKC)), '\s+', ' ', 'g')))::uuid,
       nullif(v_existing_mothers -> lower(regexp_replace(btrim(normalize(r.value ->> 'mother_tag', NFKC)), '\s+', ' ', 'g')) ->> 'id','')::uuid
     )
    from jsonb_array_elements(p_rows) as r(value)
   where a.import_run_id = v_run_id
     and nullif(r.value ->> 'mother_tag','') is not null
     and lower(regexp_replace(btrim(normalize(a.tag, NFKC)), '\s+', ' ', 'g')) =
         lower(regexp_replace(btrim(normalize(r.value ->> 'tag', NFKC)), '\s+', ' ', 'g'));

  -- The mother_id link write above is part of this import, not a later edit.
  -- Start the audit/undo window after the complete batch has been prepared.
  update public.animal_import_runs set created_at = clock_timestamp()
   where id = v_run_id returning created_at into v_run_created_at;

  return jsonb_build_object(
    'run_id',v_run_id,'import_no',v_import_no,'row_count',v_count + p_skipped_count,
    'imported_count',v_count,'skipped_count',p_skipped_count,'created_at',v_run_created_at,'already_imported',false
  );
end
$$;
revoke all on function public.import_animals(uuid,text,text,jsonb,integer) from public, anon, authenticated;
grant execute on function public.import_animals(uuid,text,text,jsonb,integer) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.import_animals(uuid,text,text,jsonb,integer) to anon;
  end if;
end $$;

create function public.undo_animal_import(p_run_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_run public.animal_import_runs%rowtype;
  v_blocked text;
  v_deleted integer;
begin
  if not private.is_app_owner() then
    raise exception 'ANIMAL_IMPORT_UNDO_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_run_id is null or length(btrim(coalesce(p_reason,''))) not between 3 and 300 then
    raise exception 'ANIMAL_IMPORT_UNDO_REASON_REQUIRED' using errcode = '22023';
  end if;
  select * into v_run from public.animal_import_runs where id = p_run_id for update;
  if not found then raise exception 'ANIMAL_IMPORT_RUN_NOT_FOUND' using errcode = 'P0001'; end if;
  if v_run.undone_at is not null then raise exception 'ANIMAL_IMPORT_ALREADY_UNDONE' using errcode = 'P0001'; end if;
  if now() > v_run.created_at + interval '24 hours' then raise exception 'ANIMAL_IMPORT_UNDO_EXPIRED' using errcode = 'P0001'; end if;

  -- Hold imported animals while checking for links so a concurrent foreign-key
  -- write cannot slip between the safety check and the delete.
  perform a.id from public.animals a where a.import_run_id = v_run.id order by a.id for update;

  select string_agg(a.tag || ': ' || array_to_string(array_remove(array[
      case when a.life_status <> 'active' then 'farm se nikalne ka record' end,
      case when a.updated_at > v_run.created_at then 'profile import ke baad badli' end,
      case when a.photo_path is not null then 'tasveer lagi hui hai' end,
      case when exists (select 1 from public.animal_milk m where m.animal_id = a.id) then 'doodh ka record' end,
      case when exists (select 1 from public.health_events h where h.animal_id = a.id) then 'sehat ka record' end,
      case when exists (select 1 from public.mastitis_cases m where m.animal_id = a.id) then 'mastitis ka record' end,
      case when exists (select 1 from public.inseminations i where i.animal_id = a.id) or
                exists (select 1 from public.calvings c where c.animal_id = a.id) then 'nasl kashi ka record' end,
      case when exists (select 1 from public.animal_feed_entries f where f.animal_id = a.id) then 'charay ka record' end,
      case when exists (select 1 from public.animal_weight_records w where w.animal_id = a.id) then 'wazan ka record' end,
      case when exists (select 1 from public.animal_care_tasks t where t.animal_id = a.id) then 'dekhbhal ka record' end,
      case when exists (select 1 from public.other_income i where i.animal_id = a.id) then 'sale ya aamdani ka record' end,
      case when exists (select 1 from public.calving_offspring o where o.animal_id = a.id) then 'calving offspring ka record' end,
      case when exists (select 1 from public.historical_records h where h.animal_id = a.id) then 'historical record ka link' end,
      case when exists (select 1 from public.animals child where child.mother_id = a.id and child.import_run_id is distinct from v_run.id) then 'bahar ke bachhay ka link' end
    ],null), ', '), '; ' order by a.tag)
    into v_blocked
    from public.animals a
   where a.import_run_id = v_run.id and (
      a.life_status <> 'active' or a.updated_at > v_run.created_at or a.photo_path is not null or
      exists (select 1 from public.animal_milk m where m.animal_id = a.id) or
      exists (select 1 from public.health_events h where h.animal_id = a.id) or
      exists (select 1 from public.mastitis_cases m where m.animal_id = a.id) or
      exists (select 1 from public.inseminations i where i.animal_id = a.id) or
      exists (select 1 from public.calvings c where c.animal_id = a.id) or
      exists (select 1 from public.animal_feed_entries f where f.animal_id = a.id) or
      exists (select 1 from public.animal_weight_records w where w.animal_id = a.id) or
      exists (select 1 from public.animal_care_tasks t where t.animal_id = a.id) or
      exists (select 1 from public.other_income i where i.animal_id = a.id) or
      exists (select 1 from public.calving_offspring o where o.animal_id = a.id) or
      exists (select 1 from public.historical_records h where h.animal_id = a.id) or
      exists (select 1 from public.animals child where child.mother_id = a.id and child.import_run_id is distinct from v_run.id)
   );
  if v_blocked is not null then
    raise exception using message = 'ANIMAL_IMPORT_UNDO_BLOCKED', detail = left(v_blocked,3000), errcode = 'P0001';
  end if;

  delete from public.animals where import_run_id = v_run.id;
  get diagnostics v_deleted = row_count;
  update public.animal_import_runs set undone_at = now(), undone_by = auth.uid(), undo_reason = btrim(p_reason)
   where id = v_run.id;
  return jsonb_build_object('run_id',v_run.id,'deleted_count',v_deleted,'undone_at',now());
end
$$;
revoke all on function public.undo_animal_import(uuid,text) from public, anon, authenticated;
grant execute on function public.undo_animal_import(uuid,text) to authenticated;
