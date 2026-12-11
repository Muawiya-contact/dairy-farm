-- Workers phase 1: enrich the existing staff register without changing salary history.
alter table public.staff
  add column if not exists email text,
  add column if not exists joined_on date default public.farm_today(),
  add column if not exists retired_on date,
  add column if not exists photo_path text;

update public.staff set role = 'Mulazim' where nullif(btrim(coalesce(role, '')), '') is null;
update public.staff set joined_on = created_at::date where joined_on is null;
update public.staff set retired_on = created_at::date where active = false and retired_on is null;

alter table public.staff
  alter column joined_on set not null,
  alter column role drop not null,
  alter column role set default 'Mulazim';

alter table public.staff
  add constraint staff_role_trimmed_check check (role is null or length(btrim(role)) between 1 and 30),
  add constraint staff_joined_not_future check (joined_on <= public.farm_today()),
  add constraint staff_retirement_state_check check ((active and retired_on is null) or (not active and retired_on is not null)),
  add constraint staff_photo_path_check check (photo_path is null or (
    split_part(photo_path, '/', 1) = id::text
    and array_length(string_to_array(photo_path, '/'), 1) = 2
    and split_part(photo_path, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.(jpg|png)$'
  ));

create table public.staff_private (
  staff_id uuid primary key references public.staff(id) on delete restrict,
  cnic text unique,
  cnic_front_path text,
  cnic_back_path text,
  updated_at timestamptz not null default now(),
  constraint staff_private_cnic_check check (cnic is null or cnic ~ '^\\d{5}-\\d{7}-\\d$'),
  constraint staff_private_front_path_check check (cnic_front_path is null or (
    split_part(cnic_front_path, '/', 1) = staff_id::text
    and split_part(cnic_front_path, '/', 2) ~* '^front-[0-9a-f-]+\\.(jpg|png)$'
  )),
  constraint staff_private_back_path_check check (cnic_back_path is null or (
    split_part(cnic_back_path, '/', 1) = staff_id::text
    and split_part(cnic_back_path, '/', 2) ~* '^back-[0-9a-f-]+\\.(jpg|png)$'
  ))
);

create or replace function private.is_true_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select user_id = (select auth.uid()) from private.app_owner), false)
$$;
revoke all on function private.is_true_owner() from public, anon, authenticated;
grant execute on function private.is_true_owner() to authenticated;

create or replace function public.can_manage_staff_private() returns boolean
language sql stable security definer set search_path = '' as $$ select private.is_true_owner() $$;
revoke all on function public.can_manage_staff_private() from public;
grant execute on function public.can_manage_staff_private() to authenticated;

alter table public.staff_private enable row level security;
create policy staff_private_owner_only on public.staff_private for all to authenticated
  using ((select private.is_true_owner())) with check ((select private.is_true_owner()));
revoke all on public.staff_private from public, anon;
grant select, insert, update on public.staff_private to authenticated;
create trigger staff_private_touch before update on public.staff_private for each row execute function public.trg_touch();
create trigger subscription_write_guard before insert or update or delete on public.staff_private for each row execute function private.guard_subscription_write();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('staff-photos', 'staff-photos', false, 5242880, array['image/jpeg', 'image/png']),
  ('staff-id-cards', 'staff-id-cards', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create function private.can_access_staff_photo(p_staff_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_app_owner() or (private.demo_access_enabled() and exists (
    select 1 from public.staff s where s.id::text = p_staff_id
  ))
$$;
revoke all on function private.can_access_staff_photo(text) from public;
grant execute on function private.can_access_staff_photo(text) to authenticated, anon;

create policy staff_photos_read on storage.objects for select to authenticated, anon using (bucket_id = 'staff-photos' and private.can_access_staff_photo(split_part(name, '/', 1)));
create policy staff_photos_add on storage.objects for insert to authenticated, anon with check (bucket_id = 'staff-photos' and private.can_access_staff_photo(split_part(name, '/', 1)));
create policy staff_photos_change on storage.objects for update to authenticated, anon using (bucket_id = 'staff-photos' and private.can_access_staff_photo(split_part(name, '/', 1))) with check (bucket_id = 'staff-photos' and private.can_access_staff_photo(split_part(name, '/', 1)));
create policy staff_photos_remove on storage.objects for delete to authenticated, anon using (bucket_id = 'staff-photos' and private.can_access_staff_photo(split_part(name, '/', 1)));

create policy staff_id_cards_owner_read on storage.objects for select to authenticated using (bucket_id = 'staff-id-cards' and private.is_true_owner());
create policy staff_id_cards_owner_add on storage.objects for insert to authenticated with check (bucket_id = 'staff-id-cards' and private.is_true_owner());
create policy staff_id_cards_owner_change on storage.objects for update to authenticated using (bucket_id = 'staff-id-cards' and private.is_true_owner()) with check (bucket_id = 'staff-id-cards' and private.is_true_owner());
create policy staff_id_cards_owner_remove on storage.objects for delete to authenticated using (bucket_id = 'staff-id-cards' and private.is_true_owner());
