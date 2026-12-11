-- Restored verbatim from staging's applied migration record 20261211010000_animal_workspace.
-- This source was absent from the repository; keep it to reproduce the staging schema on fresh databases.

alter table public.animals add column photo_thumb_path text
  check (photo_thumb_path is null or (
    photo_path is not null
    and photo_thumb_path = id::text || '/thumb/' || split_part(photo_path, '/', 2)
  ));

insert into storage.buckets(id, name, public)
values ('animal-photo-input', 'animal-photo-input', false);

create policy animal_photo_input_owner on storage.objects for all to authenticated
  using (bucket_id = 'animal-photo-input' and (select private.is_app_owner()))
  with check (bucket_id = 'animal-photo-input' and (select private.is_app_owner()));

do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    create policy animal_photo_input_demo on storage.objects for all to anon
      using (bucket_id = 'animal-photo-input' and private.can_access_animal_photo(split_part(name, '/', 1)))
      with check (bucket_id = 'animal-photo-input' and private.can_access_animal_photo(split_part(name, '/', 1)));
  end if;
end $$;

alter table public.animals add column is_demo boolean not null default false;

alter table public.animals add column herd_status text
  check (herd_status in ('breeder','pregnant','dry','milking','pre_milk','calf','other'));

create function public.animal_workspace(
  p_search text, p_sort text, p_tab text, p_status text, p_species text,
  p_sexes text[], p_min_age int, p_max_age int, p_page int, p_weights boolean
) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with herd as materialized (
    select a.id, a.tag, a.name, a.species, a.sex, a.photo_path, a.photo_thumb_path,
      coalesce(a.herd_status, case when a.category = 'calf' then 'calf'
        when s.breeding_status = 'pregnant' then 'pregnant'
        when a.category = 'bull' then 'breeder'
        when a.milking_status in ('milking','dry') then a.milking_status
        else 'other' end) as status,
      (extract(year from age(public.farm_today(), a.birth_date)) * 12
        + extract(month from age(public.farm_today(), a.birth_date)))::int as age_months
    from public.animals a left join public.animal_status s on s.id = a.id
    where a.life_status = 'active'
  ), filtered as materialized (
    select h.*, w.history,
      (w.history->0->>'weight_kg')::numeric as weight,
      (w.history->0->>'weight_kg')::numeric - (w.history->1->>'weight_kg')::numeric as change
    from herd h cross join lateral (
      select jsonb_agg(to_jsonb(r) order by r.weight_date desc, r.created_at desc, r.id desc) as history
      from (
        select id, weight_date, weight_kg, created_at from public.animal_weight_records
        where animal_id = h.id order by weight_date desc, created_at desc, id desc
        limit case when p_weights then 12 else 1 end
      ) r
    ) w
    where strpos(lower(h.tag), lower(p_search)) > 0
      and (p_tab = '' or h.status = p_tab)
      and (p_status = '' or h.status = p_status)
      and (p_species = '' or h.species = p_species)
      and (cardinality(p_sexes) = 0 or h.sex = any(p_sexes))
      and (p_min_age is null or h.age_months >= p_min_age)
      and (p_max_age is null or h.age_months <= p_max_age)
      and (not p_weights or w.history is not null)
  ), numbered as (
    select f.*, row_number() over (order by
      case when p_sort = 'age' then age_months end desc nulls last,
      case when p_sort = 'weight' then weight end desc nulls last, lower(tag), id) as position
    from filtered f
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(n) - 'position' order by n.position)
      from numbered n where n.position between (greatest(p_page,1)::bigint - 1) * 12 + 1
        and greatest(p_page,1)::bigint * 12), '[]'),
    'total', (select count(*) from filtered),
    'herdSize', (select count(*) from herd),
    'types', (select coalesce(jsonb_object_agg(species, count), '{}')
      from (select species, count(*) from herd group by species) counts),
    'statuses', (select coalesce(jsonb_object_agg(status, count), '{}')
      from (select status, count(*) from herd group by status) counts),
    'average', (select avg(weight) from filtered),
    'gained', (select coalesce(sum(change),0) from filtered),
    'lost', (select count(*) from filtered where change < 0))
$$;

create function public.create_herd_animal(
  p_tag text, p_sex text, p_species text, p_status text, p_birth date, p_weight numeric
) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare new_id uuid;
begin
  if p_tag is null or length(trim(p_tag)) not between 1 and 60 then
    raise exception 'HERD_TAG_REQUIRED';
  end if;
  if exists (select from public.animals where lower(trim(tag)) = lower(trim(p_tag))) then
    raise exception 'HERD_DUPLICATE_TAG' using errcode = '23505';
  end if;
  if p_weight is not null and p_weight not between 20 and 1500 then
    raise exception 'HERD_WEIGHT_RANGE';
  end if;
  insert into public.animals (tag, sex, species, herd_status, category, milking_status, birth_date, source, arrival_date)
  values (trim(p_tag), p_sex, p_species, p_status,
    case when p_status = 'calf' then 'calf' when p_sex = 'male' then 'bull' else 'cow' end,
    case when p_sex = 'female' and p_status in ('milking','dry') then p_status else 'none' end,
    p_birth, 'other', public.farm_today())
  returning id into new_id;
  if p_weight is not null then
    insert into public.animal_weight_records (animal_id, weight_date, weight_kg)
    values (new_id, public.farm_today(), p_weight);
  end if;
  return new_id;
end $$;

revoke all on function public.animal_workspace(text,text,text,text,text,text[],int,int,int,boolean) from public, anon;

revoke all on function public.create_herd_animal(text,text,text,text,date,numeric) from public, anon;

grant execute on function public.animal_workspace(text,text,text,text,text,text[],int,int,int,boolean) to authenticated;

grant execute on function public.create_herd_animal(text,text,text,text,date,numeric) to authenticated;

do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.animal_workspace(text,text,text,text,text,text[],int,int,int,boolean) to anon;
    grant execute on function public.create_herd_animal(text,text,text,text,date,numeric) to anon;
  end if;
end $$;
