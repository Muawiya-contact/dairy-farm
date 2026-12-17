-- Store both biological parents on the child animal. Existing mother links
-- remain the canonical source for calves recorded through the calving flow.
alter table public.animals
  add column father_id uuid references public.animals(id) on delete set null,
  add column mother_relation_note text,
  add column father_relation_note text;

alter table public.animals
  add constraint animals_not_own_father check (father_id is null or father_id <> id),
  add constraint animals_family_notes_length check (
    (mother_relation_note is null or length(trim(mother_relation_note)) <= 1000)
    and (father_relation_note is null or length(trim(father_relation_note)) <= 1000)
  );

create index animals_father_id_idx on public.animals (father_id) where father_id is not null;

create function public.guard_animal_family_relations() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_parent_id uuid;
  v_role text;
  v_parent_sex text;
  v_parent_birth_date date;
  v_cycle boolean;
begin
  -- Serialize graph edits so two concurrent valid-looking edits cannot form a cycle.
  perform pg_advisory_xact_lock(1768711425, 1);

  if new.mother_id = new.id or new.father_id = new.id then
    raise exception 'ANIMAL_FAMILY_SELF_PARENT';
  end if;

  if tg_op = 'UPDATE' and old.mother_id is not null and new.mother_id is not null
     and new.mother_id is distinct from old.mother_id then
    raise exception 'ANIMAL_FAMILY_PARENT_ALREADY_SET';
  end if;
  if tg_op = 'UPDATE' and old.father_id is not null and new.father_id is not null
     and new.father_id is distinct from old.father_id then
    raise exception 'ANIMAL_FAMILY_PARENT_ALREADY_SET';
  end if;

  if new.mother_id is null then new.mother_relation_note := null; end if;
  if new.father_id is null then new.father_relation_note := null; end if;

  for v_parent_id, v_role in
    select new.mother_id, 'mother'::text where new.mother_id is not null
    union all
    select new.father_id, 'father'::text where new.father_id is not null
  loop
    if v_parent_id = new.id then raise exception 'ANIMAL_FAMILY_SELF_PARENT'; end if;

    select sex, birth_date into v_parent_sex, v_parent_birth_date from public.animals where id = v_parent_id;
    if not found then raise exception 'ANIMAL_FAMILY_PARENT_NOT_FOUND'; end if;
    if (v_role = 'mother' and v_parent_sex <> 'female')
       or (v_role = 'father' and v_parent_sex <> 'male') then
      raise exception 'ANIMAL_FAMILY_PARENT_ROLE_INVALID';
    end if;
    if new.birth_date is not null and v_parent_birth_date is not null and new.birth_date <= v_parent_birth_date then
      raise exception 'ANIMAL_FAMILY_CHILD_NOT_YOUNGER';
    end if;

    with recursive ancestors(id) as (
      select v_parent_id
      union
      select next_parent.id
      from ancestors
      join public.animals ancestor on ancestor.id = ancestors.id
      cross join lateral (values (ancestor.mother_id), (ancestor.father_id)) as next_parent(id)
      where next_parent.id is not null
    )
    select exists(select 1 from ancestors where id = new.id) into v_cycle;
    if v_cycle then raise exception 'ANIMAL_FAMILY_CYCLE'; end if;
  end loop;

  return new;
end $$;

create trigger guard_animal_family_relations_insert
  before insert on public.animals
  for each row execute function public.guard_animal_family_relations();

create trigger guard_animal_family_relations_update
  before update of mother_id, father_id on public.animals
  for each row execute function public.guard_animal_family_relations();

revoke all on function public.guard_animal_family_relations() from public, anon, authenticated;
