-- A language preference belongs to an authenticated person, not to shared farm data.
-- It deliberately has no foreign keys to business records and never affects them.
create table public.user_locale_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  locale text not null default 'roman-urdu' check (locale in ('english', 'roman-urdu')),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.user_locale_preferences enable row level security;
revoke all on public.user_locale_preferences from public, anon;
grant select, insert, update on public.user_locale_preferences to authenticated;

create policy user_locale_preferences_select_own
  on public.user_locale_preferences for select to authenticated
  using (user_id = auth.uid());

create policy user_locale_preferences_insert_own
  on public.user_locale_preferences for insert to authenticated
  with check (user_id = auth.uid());

create policy user_locale_preferences_update_own
  on public.user_locale_preferences for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create function public.touch_user_locale_preferences_updated_at() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end
$$;

create trigger user_locale_preferences_touch_updated_at
before update on public.user_locale_preferences
for each row execute function public.touch_user_locale_preferences_updated_at();

revoke all on function public.touch_user_locale_preferences_updated_at() from public, anon, authenticated;

-- Subscription expiry makes every mutable public table read-only. Preferences
-- are user-owned UI state, but they are still a write and must obey the same
-- database-level guard as all other public tables.
create trigger subscription_write_guard
before insert or update or delete on public.user_locale_preferences
for each row execute function private.guard_subscription_write();
