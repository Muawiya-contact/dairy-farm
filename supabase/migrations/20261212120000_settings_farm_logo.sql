-- Keep the farm's compact, optimized logo with its existing protected settings
-- row so Settings, backups, receipts and PDFs all use the same saved image.
alter table public.settings
  add column farm_logo_data text,
  add constraint settings_farm_logo_data_valid check (
    farm_logo_data is null or (
      length(farm_logo_data) <= 400000
      and farm_logo_data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$'
    )
  );
