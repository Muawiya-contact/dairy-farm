-- Durable worker identity and printable-document audit trail.
-- This migration is intentionally safe to apply once per environment.

create sequence if not exists public.staff_staff_no_seq minvalue 1 start with 1;
grant usage, select on sequence public.staff_staff_no_seq to authenticated;

alter table public.staff
  add column if not exists staff_no bigint,
  add column if not exists duties text,
  add column if not exists emergency_contact text;

alter table public.settings add column if not exists farm_address text not null default '';
alter table public.settings drop constraint if exists settings_farm_address_length_check;
alter table public.settings add constraint settings_farm_address_length_check check (length(farm_address) <= 200);

with numbered as (
  select id, row_number() over (order by joined_on, created_at, id) as staff_no
  from public.staff where staff_no is null
)
update public.staff s set staff_no = numbered.staff_no
from numbered where numbered.id = s.id;

select setval('public.staff_staff_no_seq', coalesce((select max(staff_no) from public.staff), 0) + 1, false);

alter table public.staff
  alter column staff_no set default nextval('public.staff_staff_no_seq'),
  alter column staff_no set not null;

alter table public.staff drop constraint if exists staff_staff_no_key;
alter table public.staff add constraint staff_staff_no_key unique (staff_no);
alter table public.staff drop constraint if exists staff_duties_length_check;
alter table public.staff add constraint staff_duties_length_check check (duties is null or length(btrim(duties)) between 1 and 300);
alter table public.staff drop constraint if exists staff_emergency_contact_length_check;
alter table public.staff add constraint staff_emergency_contact_length_check check (emergency_contact is null or length(btrim(emergency_contact)) between 1 and 120);

create table if not exists public.staff_employment_periods (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  started_on date not null,
  ended_on date,
  created_at timestamptz not null default now(),
  constraint staff_employment_period_dates check (ended_on is null or ended_on >= started_on)
);
create unique index if not exists staff_employment_one_open_period
  on public.staff_employment_periods (staff_id) where ended_on is null;
alter table public.staff_employment_periods enable row level security;
revoke all on public.staff_employment_periods from public, anon;
grant select, insert, update on public.staff_employment_periods to authenticated;
drop policy if exists staff_employment_periods_owner_only on public.staff_employment_periods;
create policy staff_employment_periods_owner_only on public.staff_employment_periods for all to authenticated
  using ((select private.is_true_owner())) with check ((select private.is_true_owner()));
drop trigger if exists subscription_write_guard on public.staff_employment_periods;
create trigger subscription_write_guard before insert or update or delete on public.staff_employment_periods
  for each row execute function private.guard_subscription_write();

insert into public.staff_employment_periods (staff_id, started_on, ended_on)
select id, joined_on, retired_on from public.staff s
where not exists (select 1 from public.staff_employment_periods p where p.staff_id = s.id);

create or replace function private.sync_staff_employment_period() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.active and not new.active then
    update public.staff_employment_periods set ended_on = new.retired_on
      where staff_id = new.id and ended_on is null;
  elsif not old.active and new.active then
    insert into public.staff_employment_periods (staff_id, started_on)
      values (new.id, public.farm_today());
  end if;
  return new;
end $$;
revoke all on function private.sync_staff_employment_period() from public, anon, authenticated;
drop trigger if exists staff_employment_period_sync on public.staff;
create trigger staff_employment_period_sync after update of active on public.staff
  for each row execute function private.sync_staff_employment_period();

create table if not exists public.worker_document_issues (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references public.staff(id) on delete set null,
  doc_type text not null check (doc_type in ('profile', 'letter', 'card')),
  ref_no text not null unique,
  issued_on date not null default public.farm_today(),
  issued_by uuid not null,
  note text,
  request_id uuid not null unique,
  created_at timestamptz not null default now(),
  constraint worker_document_note_length check (note is null or length(btrim(note)) between 1 and 300),
  constraint worker_document_note_type check (note is null or doc_type = 'letter')
);
alter table public.worker_document_issues enable row level security;
revoke all on public.worker_document_issues from public, anon;
grant select, insert on public.worker_document_issues to authenticated;
drop trigger if exists subscription_write_guard on public.worker_document_issues;
create trigger subscription_write_guard before insert or update or delete on public.worker_document_issues
  for each row execute function private.guard_subscription_write();
drop policy if exists worker_document_issues_owner_only on public.worker_document_issues;
create policy worker_document_issues_owner_only on public.worker_document_issues for all to authenticated
  using ((select private.is_true_owner())) with check ((select private.is_true_owner()));

create or replace function public.issue_worker_document(
  p_staff_id uuid, p_doc_type text, p_note text default null, p_request_id uuid default gen_random_uuid()
) returns table (ref_no text, issued_on date, note text)
language plpgsql security definer set search_path = '' as $$
declare v_no bigint; v_day date := public.farm_today(); v_suffix text; v_serial integer; v_ref text; v_note text;
begin
  if not private.is_true_owner() then raise exception 'WORKER_DOCUMENT_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_doc_type not in ('profile', 'letter', 'card') then raise exception 'WORKER_DOCUMENT_TYPE_INVALID'; end if;
  if length(coalesce(btrim(p_note), '')) > 300 then raise exception 'WORKER_DOCUMENT_NOTE_TOO_LONG'; end if;
  select staff_no into v_no from public.staff where id = p_staff_id;
  if v_no is null then raise exception 'WORKER_NOT_FOUND'; end if;
  if p_doc_type = 'card' and exists (select 1 from public.staff where id = p_staff_id and not active) then
    raise exception 'WORKER_CARD_RETIRED';
  end if;
  select i.ref_no, i.issued_on, i.note into v_ref, v_day, v_note from public.worker_document_issues i where i.request_id = p_request_id;
  if found then return query select v_ref, v_day, v_note; return; end if;
  v_day := public.farm_today();
  perform pg_advisory_xact_lock(hashtext(p_staff_id::text || p_doc_type || v_day::text));
  select i.ref_no, i.issued_on, i.note into v_ref, v_day, v_note from public.worker_document_issues i where i.request_id = p_request_id;
  if found then return query select v_ref, v_day, v_note; return; end if;
  v_day := public.farm_today();
  select count(*) + 1 into v_serial from public.worker_document_issues i
    where i.staff_id = p_staff_id and i.doc_type = p_doc_type and i.issued_on = v_day;
  v_suffix := case p_doc_type when 'profile' then 'EMP' when 'letter' then 'LTR' else 'CARD' end;
  v_ref := format('W-%s-%s-%s-%s', lpad(v_no::text, 4, '0'), v_suffix, to_char(v_day, 'YYYYMMDD'), lpad(v_serial::text, 2, '0'));
  insert into public.worker_document_issues (staff_id, doc_type, ref_no, issued_on, issued_by, note, request_id)
    values (p_staff_id, p_doc_type, v_ref, v_day, auth.uid(), nullif(btrim(p_note), ''), p_request_id);
  return query select v_ref, v_day, nullif(btrim(p_note), '');
end $$;
revoke all on function public.issue_worker_document(uuid, text, text, uuid) from public, anon;
grant execute on function public.issue_worker_document(uuid, text, text, uuid) to authenticated;
