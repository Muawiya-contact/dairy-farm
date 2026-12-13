-- The original CNIC path expressions escaped the extension separator twice.
-- Storage accepted JPG/PNG files, but the later private-record write rejected
-- their valid paths.  Keep the same UUID-only format as the uploader.
alter table public.staff_private
  drop constraint if exists staff_private_front_path_check,
  drop constraint if exists staff_private_back_path_check;

alter table public.staff_private
  add constraint staff_private_front_path_check check (
    cnic_front_path is null or (
      split_part(cnic_front_path, '/', 1) = staff_id::text
      and split_part(cnic_front_path, '/', 2) ~* '^front-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|png)$'
    )
  ),
  add constraint staff_private_back_path_check check (
    cnic_back_path is null or (
      split_part(cnic_back_path, '/', 1) = staff_id::text
      and split_part(cnic_back_path, '/', 2) ~* '^back-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|png)$'
    )
  );
