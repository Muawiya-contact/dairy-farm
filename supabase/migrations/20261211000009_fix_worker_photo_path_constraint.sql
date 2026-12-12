-- The original expression escaped the extension separator twice, so valid
-- UUID-based worker photo paths were rejected after storage upload.
alter table public.staff drop constraint if exists staff_photo_path_check;

alter table public.staff add constraint staff_photo_path_check check (
  photo_path is null or (
    split_part(photo_path, '/', 1) = id::text
    and array_length(string_to_array(photo_path, '/'), 1) = 2
    and split_part(photo_path, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png)$'
  )
);
