-- Allow the owner to explain variances when posting a reviewed count.
create or replace function public.submit_inventory_count(p_count_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_count public.inventory_counts;
begin
  if not private.inventory_count_can_edit(p_count_id) then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  select * into v_count from public.inventory_counts where id=p_count_id for update;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
  if v_count.status='review' then return true; end if;
  if v_count.status<>'counting' then raise exception 'INVENTORY_COUNT_NOT_COUNTING' using errcode='P0001'; end if;
  if v_count.count_date is distinct from public.farm_today() then raise exception 'INVENTORY_COUNT_DATE_INVALID' using errcode='P0001'; end if;
  if exists(select 1 from public.month_locks ml where ml.month=date_trunc('month',v_count.count_date)::date) then raise exception 'MONTH_LOCKED' using errcode='P0001'; end if;
  if exists(select 1 from public.inventory_count_lines where count_id=p_count_id and superseded_at is null and counted_qty is null) then
    raise exception 'INVENTORY_COUNT_COUNTS_MISSING' using errcode='P0001';
  end if;
  if exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.superseded_at is null and private.inventory_count_line_stale(l.id))
    or exists(select 1 from public.inventory_items i where i.active and
      (v_count.scope='all' or (v_count.scope='category' and i.category_id=v_count.scope_category_id) or (v_count.scope='items' and i.id=any(v_count.scope_item_ids)))
      and not exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.item_id=i.id and l.superseded_at is null)) then
    raise exception 'INVENTORY_COUNT_STALE' using errcode='P0001';
  end if;
  update public.inventory_counts set status='review',submitted_at=clock_timestamp(),version=version+1 where id=p_count_id;
  insert into public.inventory_count_line_events(count_id,event_type,after_state,actor_id)
    values(p_count_id,'submitted',jsonb_build_object('status','review'),auth.uid());
  return true;
end $$;
revoke all on function public.submit_inventory_count(uuid) from public,anon,authenticated;
grant execute on function public.submit_inventory_count(uuid) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.submit_inventory_count(uuid) to anon; end if; end $$;

create or replace function public.post_inventory_count(p_request_id uuid,p_count_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_count public.inventory_counts; v_line public.inventory_count_lines; v_movement uuid; v_ids uuid[]; v_adjustments integer:=0; v_wastage integer:=0; v_result jsonb; v_payload jsonb;
begin
  if auth.uid() is null then
    if not private.demo_access_enabled() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  elsif not private.is_app_owner() then raise exception 'INVENTORY_NOT_ALLOWED' using errcode='42501'; end if;
  if p_request_id is null or char_length(btrim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'INVENTORY_COUNT_POST_INVALID' using errcode='P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('inventory-count-post:'||p_count_id::text));
  select * into v_count from public.inventory_counts where id=p_count_id for update;
  if not found then raise exception 'INVENTORY_COUNT_NOT_FOUND' using errcode='P0001'; end if;
  v_payload:=jsonb_build_object('count_id',p_count_id,'reason',btrim(p_reason));
  if v_count.status='posted' then
    if v_count.post_request_id=p_request_id and v_count.post_request_payload=v_payload then
      return (select jsonb_build_object('count_id',v_count.id,'count_no',v_count.count_no,'line_count',count(*),
        'adjustment_count',coalesce(sum(cardinality(l.posted_movement_ids)),0),'wastage_count',count(*) filter(where l.mark_wastage),'money_effect',false)
        from public.inventory_count_lines l where l.count_id=v_count.id and l.superseded_at is null);
    end if;
    raise exception 'INVENTORY_COUNT_ALREADY_POSTED' using errcode='P0001';
  end if;
  if v_count.status<>'review' then raise exception 'INVENTORY_COUNT_NOT_REVIEW' using errcode='P0001'; end if;
  if v_count.count_date is distinct from public.farm_today() then raise exception 'INVENTORY_COUNT_DATE_INVALID' using errcode='P0001'; end if;
  if exists(select 1 from public.month_locks ml where ml.month=date_trunc('month',v_count.count_date)::date) then raise exception 'MONTH_LOCKED' using errcode='P0001'; end if;
  lock table public.inventory_items in share mode;
  perform i.id from public.inventory_items i where i.active order by i.id for update;
  if exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.superseded_at is null and l.counted_qty is null) then
    raise exception 'INVENTORY_COUNT_COUNTS_MISSING' using errcode='P0001'; end if;
  if exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.superseded_at is null and private.inventory_count_line_stale(l.id))
    or exists(select 1 from public.inventory_items i where i.active and
      (v_count.scope='all' or (v_count.scope='category' and i.category_id=v_count.scope_category_id) or (v_count.scope='items' and i.id=any(v_count.scope_item_ids)))
      and not exists(select 1 from public.inventory_count_lines l where l.count_id=p_count_id and l.item_id=i.id and l.superseded_at is null)) then
    raise exception 'INVENTORY_COUNT_STALE' using errcode='P0001'; end if;
  for v_line in select l.* from public.inventory_count_lines l where l.count_id=p_count_id and l.superseded_at is null order by l.item_id,l.line_key for update loop
    v_ids:='{}';
    if v_line.counted_qty<>v_line.expected_qty then
      v_movement:=private.record_inventory_count_movement(
        (substr(md5(p_count_id::text||':'||v_line.id::text||':adjustment'),1,8)||'-'||substr(md5(p_count_id::text||':'||v_line.id::text||':adjustment'),9,4)||'-4'||substr(md5(p_count_id::text||':'||v_line.id::text||':adjustment'),14,3)||'-a'||substr(md5(p_count_id::text||':'||v_line.id::text||':adjustment'),18,3)||'-'||substr(md5(p_count_id::text||':'||v_line.id::text||':adjustment'),21,12))::uuid,
        p_count_id,
        v_line.item_id,abs(v_line.counted_qty-v_line.expected_qty),(case when v_line.counted_qty>v_line.expected_qty then 1 else -1 end)::smallint,
        v_count.count_date,'adjustment','Ginti SC-'||lpad(v_count.count_no::text,4,'0')||': '||
          case when char_length(btrim(coalesce(v_line.note,'')))>=3 then btrim(v_line.note) else btrim(p_reason) end,
        v_line.note,v_line.lot_id,v_line.is_legacy,case when v_line.is_found then v_line.found_batch_code end,
        case when v_line.is_found then v_line.found_expiry_date end,
        v_line.lot_id is not null and exists(select 1 from public.inventory_lots lot where lot.id=v_line.lot_id and lot.expiry_date<v_count.count_date));
      v_ids:=array_append(v_ids,v_movement); v_adjustments:=v_adjustments+1;
    end if;
    if v_line.mark_wastage and v_line.counted_qty>0 then
      v_movement:=private.record_inventory_count_movement(
        (substr(md5(p_count_id::text||':'||v_line.id::text||':wastage'),1,8)||'-'||substr(md5(p_count_id::text||':'||v_line.id::text||':wastage'),9,4)||'-4'||substr(md5(p_count_id::text||':'||v_line.id::text||':wastage'),14,3)||'-a'||substr(md5(p_count_id::text||':'||v_line.id::text||':wastage'),18,3)||'-'||substr(md5(p_count_id::text||':'||v_line.id::text||':wastage'),21,12))::uuid,
        p_count_id,
        v_line.item_id,v_line.counted_qty,(-1)::smallint,v_count.count_date,'wastage','Ginti SC-'||lpad(v_count.count_no::text,4,'0')||': expired stock',
        v_line.note,v_line.lot_id,false,null::text,null::date,true);
      v_ids:=array_append(v_ids,v_movement); v_wastage:=v_wastage+1;
    end if;
    update public.inventory_count_lines set posted_movement_ids=v_ids where id=v_line.id;
  end loop;
  v_result:=jsonb_build_object('count_id',p_count_id,'count_no',v_count.count_no,
    'line_count',(select count(*) from public.inventory_count_lines where count_id=p_count_id and superseded_at is null),
    'adjustment_count',v_adjustments,'wastage_count',v_wastage,'money_effect',false);
  update public.inventory_counts set status='posted',posted_at=clock_timestamp(),posted_by=auth.uid(),post_reason=btrim(p_reason),
    post_request_id=p_request_id,post_request_payload=v_payload,version=version+1 where id=p_count_id;
  insert into public.inventory_count_line_events(count_id,event_type,after_state,reason,actor_id)
    values(p_count_id,'posted',v_result,btrim(p_reason),auth.uid());
  return v_result;
end $$;
revoke all on function public.post_inventory_count(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.post_inventory_count(uuid,uuid,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.post_inventory_count(uuid,uuid,text) to anon; end if; end $$;
