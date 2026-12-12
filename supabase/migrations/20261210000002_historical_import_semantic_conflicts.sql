-- A caller-provided digest is not proof that a repeated source ID has unchanged data.
-- Compare the persisted canonical fields before treating a retry as already imported.
create or replace function public.import_historical_records(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
  v_distinct integer;
  v_inserted integer;
  v_demo boolean;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'IMPORT_ROWS_REQUIRED' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_rows);
  if v_count < 1 or v_count > 5000 then
    raise exception 'IMPORT_ROW_LIMIT' using errcode = '22023';
  end if;

  select count(distinct (r.kind, coalesce(r.customer_id::text, ''), coalesce(r.animal_id::text, ''), r.source_cell))
    into v_distinct
    from jsonb_to_recordset(p_rows) as r(
      source_key text, kind text, record_date date, source_label text, canonical_label text,
      customer_id uuid, animal_id uuid, source_workbook text, source_sheet text, source_cell text,
      source_file_sha256 text, row_sha256 text, litres numeric, charged_rs numeric,
      paid_rs numeric, remaining_rs numeric, details jsonb
    );
  if v_distinct <> v_count then
    raise exception 'IMPORT_DUPLICATE_SOURCE_ID' using errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_rows) as r(
      source_key text, kind text, record_date date, source_label text, canonical_label text,
      customer_id uuid, animal_id uuid, source_workbook text, source_sheet text, source_cell text,
      source_file_sha256 text, row_sha256 text, litres numeric, charged_rs numeric,
      paid_rs numeric, remaining_rs numeric, details jsonb
    )
    where r.kind not in ('customer_entry', 'animal_event')
       or r.record_date is null or r.record_date > public.farm_today()
       or r.source_key !~ '^[0-9a-f]{64}$'
       or r.source_file_sha256 !~ '^[0-9a-f]{64}$'
       or r.row_sha256 !~ '^[0-9a-f]{64}$'
       or coalesce(r.source_label, '') = ''
       or coalesce(r.canonical_label, '') <> r.source_label
       or coalesce(r.source_workbook, '') = '' or length(r.source_workbook) > 200
       or r.source_workbook ~ '[/\\]' or r.source_workbook ~ '[[:cntrl:]]'
       or coalesce(r.source_sheet, '') = '' or length(r.source_sheet) > 120
       or coalesce(r.source_cell, '') = '' or length(r.source_cell) > 100
       or jsonb_typeof(r.details) is distinct from 'object'
       or coalesce(r.details ->> 'template_import', '') <> 'v1'
       or coalesce(r.details ->> 'source_id', '') !~ '^[a-z0-9][a-z0-9._:-]{0,79}$'
       or r.source_cell <> 'row:' || (r.details ->> 'source_id')
       or (r.litres is not null and (r.litres < 0 or r.litres > 9999999999.99))
       or (r.charged_rs is not null and (r.charged_rs < 0 or r.charged_rs > 999999999999.99))
       or (r.paid_rs is not null and (r.paid_rs < 0 or r.paid_rs > 999999999999.99))
       or (r.remaining_rs is not null and abs(r.remaining_rs) > 999999999999.99)
       or (r.litres is not null and r.litres <> trunc(r.litres, 2))
       or (r.charged_rs is not null and r.charged_rs <> trunc(r.charged_rs, 2))
       or (r.paid_rs is not null and r.paid_rs <> trunc(r.paid_rs, 2))
       or (r.remaining_rs is not null and r.remaining_rs <> trunc(r.remaining_rs, 2))
       or (r.kind = 'customer_entry' and (r.customer_id is null or r.animal_id is not null
           or coalesce(r.details ->> 'entry_type', '') not in ('delivery', 'payment', 'discount', 'refund', 'opening_balance', 'adjustment', 'other')
           or coalesce(r.details ->> 'description', '') = '' or length(r.details ->> 'description') > 500
           or r.litres is null and r.charged_rs is null and r.paid_rs is null and r.remaining_rs is null
           or exists (select 1 from jsonb_object_keys(r.details) as k(key)
                       where k.key not in ('template_import', 'source_id', 'entry_type', 'description'))
           or not exists (select 1 from public.customers c where c.id = r.customer_id and c.name = r.source_label)))
       or (r.kind = 'animal_event' and (r.animal_id is null or r.customer_id is not null
           or coalesce(r.details ->> 'event_type', '') = '' or length(r.details ->> 'event_type') > 80
           or coalesce(r.details ->> 'description', '') = '' or length(r.details ->> 'description') > 500
           or r.litres is not null or r.charged_rs is not null or r.paid_rs is not null or r.remaining_rs is not null
           or exists (select 1 from jsonb_object_keys(r.details) as k(key)
                       where k.key not in ('template_import', 'source_id', 'event_type', 'description'))
           or not exists (select 1 from public.animals a where a.id = r.animal_id and a.tag = r.source_label)))
  ) then
    raise exception 'IMPORT_VALIDATION_FAILED' using errcode = '22023';
  end if;

  if exists (
    select 1
      from jsonb_to_recordset(p_rows) as r(
        source_key text, kind text, record_date date, source_label text, canonical_label text,
        customer_id uuid, animal_id uuid, source_workbook text, source_sheet text, source_cell text,
        source_file_sha256 text, row_sha256 text, litres numeric, charged_rs numeric,
        paid_rs numeric, remaining_rs numeric, details jsonb
      )
      join public.historical_records h
        on h.kind = r.kind and h.customer_id is not distinct from r.customer_id
       and h.animal_id is not distinct from r.animal_id and h.source_cell = r.source_cell
       and h.details ->> 'template_import' = 'v1'
     where h.source_key is distinct from r.source_key
        or h.row_sha256 is distinct from r.row_sha256
        or h.record_date is distinct from r.record_date
        or h.source_label is distinct from r.source_label
        or h.canonical_label is distinct from r.canonical_label
        or h.litres is distinct from r.litres
        or h.charged_rs is distinct from r.charged_rs
        or h.paid_rs is distinct from r.paid_rs
        or h.remaining_rs is distinct from r.remaining_rs
        or (h.details - 'demo') is distinct from r.details
  ) then
    raise exception 'IMPORT_SOURCE_CONFLICT' using errcode = '23505';
  end if;

  v_demo := private.demo_access_enabled();
  insert into public.historical_records (
    source_key, kind, record_date, source_label, canonical_label, customer_id, animal_id,
    source_workbook, source_sheet, source_cell, source_file_sha256, row_sha256,
    litres, charged_rs, paid_rs, remaining_rs, details, flags
  )
  select r.source_key, r.kind, r.record_date, r.source_label, r.canonical_label,
         r.customer_id, r.animal_id, r.source_workbook, r.source_sheet, r.source_cell,
         r.source_file_sha256, r.row_sha256, r.litres, r.charged_rs, r.paid_rs,
         r.remaining_rs,
         case when v_demo then r.details || '{"demo":true}'::jsonb else r.details - 'demo' end,
         '{}'::text[]
    from jsonb_to_recordset(p_rows) as r(
      source_key text, kind text, record_date date, source_label text, canonical_label text,
      customer_id uuid, animal_id uuid, source_workbook text, source_sheet text, source_cell text,
      source_file_sha256 text, row_sha256 text, litres numeric, charged_rs numeric,
      paid_rs numeric, remaining_rs numeric, details jsonb
    )
  on conflict do nothing;
  get diagnostics v_inserted = row_count;

  if exists (
    select 1 from jsonb_to_recordset(p_rows) as r(
      source_key text, kind text, record_date date, source_label text, canonical_label text,
      customer_id uuid, animal_id uuid, source_workbook text, source_sheet text, source_cell text,
      source_file_sha256 text, row_sha256 text, litres numeric, charged_rs numeric,
      paid_rs numeric, remaining_rs numeric, details jsonb
    )
    where not exists (
      select 1 from public.historical_records h
       where h.source_key = r.source_key and h.kind = r.kind
         and h.customer_id is not distinct from r.customer_id
         and h.animal_id is not distinct from r.animal_id
         and h.source_cell = r.source_cell
         and h.row_sha256 = r.row_sha256
         and h.record_date is not distinct from r.record_date
         and h.source_label is not distinct from r.source_label
         and h.canonical_label is not distinct from r.canonical_label
         and h.litres is not distinct from r.litres
         and h.charged_rs is not distinct from r.charged_rs
         and h.paid_rs is not distinct from r.paid_rs
         and h.remaining_rs is not distinct from r.remaining_rs
         and (h.details - 'demo') = r.details
    )
  ) then
    raise exception 'IMPORT_SOURCE_CONFLICT' using errcode = '23505';
  end if;

  return jsonb_build_object('received', v_count, 'imported', v_inserted, 'already_present', v_count - v_inserted);
end;
$$;

revoke all on function public.import_historical_records(jsonb) from public, anon, authenticated;
grant execute on function public.import_historical_records(jsonb) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.import_historical_records(jsonb) to anon;
  end if;
end $$;
