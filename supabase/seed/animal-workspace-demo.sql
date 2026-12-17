with slots as (
        select n, 'ANIMAL-DEMO-' || case when n % 2 = 0 then 'C' else 'B' end
          || lpad(n::text, 3, '0') as tag,
          case when n <= 2 then 'breeder' when n <= 5 then 'pregnant' when n <= 37 then 'dry'
            when n <= 48 then 'milking' when n <= 51 then 'pre_milk' when n <= 67 then 'calf' else 'other' end as status
        from generate_series(1,68) n
      ), added as (
        insert into public.animals(tag, species, sex, category, herd_status, milking_status, source, birth_date, arrival_date, is_demo)
        select s.tag, case when n % 2 = 0 then 'cow' else 'buffalo' end,
          case when n in (1,2,68) or (status = 'calf' and n % 3 = 0) then 'male' else 'female' end,
          case when status = 'calf' then 'calf' when n in (1,2,68) then 'bull' else 'cow' end,
          status, case when status in ('dry','milking') then status else 'none' end, 'born',
          public.farm_today() - make_interval(months => case when status = 'calf' then 8 + n % 9 else 30 + n % 68 end),
          public.farm_today() - make_interval(months => case when status = 'calf' then 8 + n % 9 else 30 + n % 68 end), true
        from slots s where not exists (select from public.animals a where a.tag = s.tag and a.is_demo)
        returning id, tag
      )
      insert into public.animal_weight_records(animal_id, weight_date, weight_kg)
      select a.id, public.farm_today() - make_interval(months => reading),
        case when s.status = 'calf' then 145 else 335 end + s.n % 29 * 5 - reading * (3 + s.n % 8)
      from added a join slots s on s.tag = a.tag
      cross join lateral generate_series(0, 3 + s.n % 3) reading
      where s.n % 10 <> 0;
