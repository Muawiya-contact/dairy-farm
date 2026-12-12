-- A held, active milking animal must be represented on every shift inside its
-- withdrawal window, including backdated entries and corrections. A zero
-- value is an explicit record that the animal produced no milk on that shift.
create or replace function public.save_milk_entry_with_dispositions(
  p_date date, p_shift text, p_total numeric, p_mode text,
  p_animals jsonb, p_deliveries jsonb, p_dispositions jsonb,
  p_expected_updated_at timestamptz, p_notes text
) returns timestamptz language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_shift_id uuid;
  v_updated_at timestamptz;
  v_count integer;
  v_has_withdrawal boolean;
  v_held numeric := 0;
begin
  if jsonb_typeof(p_dispositions) is distinct from 'array' then
    raise exception 'MILK_DISPOSITION_INVALID' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_dispositions) d
      where jsonb_typeof(d) <> 'object' or d->>'disposition_type' is null or d->>'category' is null or d->>'litres' is null) then
    raise exception 'MILK_DISPOSITION_INVALID' using errcode = 'P0001';
  end if;
  select count(*) into v_count from jsonb_to_recordset(p_dispositions) as d(disposition_type text, category text, litres numeric, recipient text, note text)
  where litres is null or litres <= 0 or litres > 5000 or litres <> round(litres,2)
    or (disposition_type = 'free' and category not in ('employee','friend','guest','charity','other'))
    or (disposition_type = 'internal' and category not in ('owner_home','farm_use'))
    or (disposition_type = 'wastage' and category not in ('spillage','spoiled','other'))
    or disposition_type not in ('free','internal','wastage')
    or (disposition_type = 'wastage' and char_length(trim(coalesce(note,''))) not between 3 and 500)
    or (disposition_type = 'free' and
      coalesce(char_length(trim(recipient)),0) < 3 and coalesce(char_length(trim(note)),0) < 3)
    or (recipient is not null and char_length(trim(recipient)) > 200)
    or (note is not null and char_length(trim(note)) > 500);
  if v_count > 0 then raise exception 'MILK_DISPOSITION_INVALID' using errcode = 'P0001'; end if;
  select exists (select 1 from public.milk_withdrawal_periods w
    where w.voided_at is null and w.starts_on <= p_date and w.until_date >= p_date)
    into v_has_withdrawal;
  if v_has_withdrawal then
    if p_mode = 'total' then
      v_held := p_total;
    else
      if exists (
        select 1 from public.milk_withdrawal_animals(p_date) w
        join public.animals a on a.id=w.animal_id
        where a.life_status='active' and a.milking_status='milking'
          and not exists (select 1 from jsonb_to_recordset(p_animals) as x(animal_id uuid, litres numeric) where x.animal_id=w.animal_id)
      ) then
        raise exception 'MILK_WITHDRAWAL_ANIMAL_ENTRY_REQUIRED' using errcode = 'P0001';
      end if;
      select coalesce(sum(x.litres),0) into v_held
      from jsonb_to_recordset(p_animals) as x(animal_id uuid, litres numeric)
      where exists (select 1 from public.milk_withdrawal_periods w
        where w.animal_id=x.animal_id and w.voided_at is null
          and w.starts_on <= p_date and w.until_date >= p_date);
    end if;
  end if;
  v_updated_at := public.save_milk_entry_checked(p_date,p_shift,p_total,p_mode,p_animals,p_deliveries,p_expected_updated_at,p_notes);
  select id into v_shift_id from public.milk_shifts where milk_date=p_date and shift=p_shift;
  delete from public.milk_dispositions where shift_id=v_shift_id;
  insert into public.milk_dispositions(milk_date,shift_id,disposition_type,category,litres,recipient,note)
    select p_date,v_shift_id,d.disposition_type,d.category,d.litres,
      nullif(trim(d.recipient),''),nullif(trim(d.note),'')
    from jsonb_to_recordset(p_dispositions) as d(disposition_type text,category text,litres numeric,recipient text,note text);
  if v_held > 0 then
    insert into public.milk_dispositions(milk_date,shift_id,disposition_type,category,litres,note)
      values(p_date,v_shift_id,'withheld','treatment_withdrawal',v_held,
        'Treatment withdrawal milk held; sale resumes after ' ||
          to_char((select max(until_date) from public.milk_withdrawal_periods w
            where w.voided_at is null and w.starts_on <= p_date and w.until_date >= p_date),'YYYY-MM-DD'));
  end if;
  select updated_at into v_updated_at from public.milk_shifts where id=v_shift_id;
  return v_updated_at;
end $$;
