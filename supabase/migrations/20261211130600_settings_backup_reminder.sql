-- The reminder records when the browser successfully starts a full JSON backup.
-- It is informational only and does not claim to be a verified restore point.
alter table public.settings
  add column last_backup_at timestamptz;

comment on column public.settings.last_backup_at is
  'Time the app last initiated a complete farm JSON backup download.';
