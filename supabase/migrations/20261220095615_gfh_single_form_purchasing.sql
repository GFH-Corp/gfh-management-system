-- Reuse the existing order, receipt and audit rules in a single transaction.
create function gfh_private.admin_record_purchase(
  p_request_id uuid, p_id uuid, p_data jsonb, p_received boolean, p_lots jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := gfh_private.admin_catalog_actor();
  result jsonb;
  lot jsonb;
  item public.purchase_order_items%rowtype;
  lines jsonb := '[]';
  seen uuid[] := '{}';
begin
  if actor is null then raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501'; end if;
  perform gfh_private.catalog_keys(p_data,array['supplier_id','supplier_reference','expected_delivery_date','notes','items']);
  if p_received is null or jsonb_typeof(p_data->'items') is distinct from 'array'
     or jsonb_typeof(p_lots) is distinct from 'array' or octet_length(p_lots::text)>20000 then
    raise exception 'GFH_INVALID_PURCHASE_ITEMS' using errcode='22023';
  end if;
  if jsonb_array_length(p_data->'items') not between 1 and 50
     or jsonb_array_length(p_lots) <> (case when p_received then jsonb_array_length(p_data->'items') else 0 end) then
    raise exception 'GFH_INVALID_RECEIPT_ITEMS' using errcode='22023';
  end if;

  -- A retry after a network failure must never post the same stock twice.
  result := gfh_private.admin_begin_request(actor,p_request_id,jsonb_build_object(
    'kind','record_purchase','id',p_id,'data',p_data,'received',p_received,'lots',p_lots));
  if result is not null then return result || jsonb_build_object('replayed',true); end if;

  if p_received then
    -- Take receipt locks in the same order before the draft takes shared locks.
    perform v.id from public.product_variants v
    where v.id in (
      select s.variant_id from public.selling_units s
      join jsonb_array_elements(p_data->'items') j on s.id=gfh_private.catalog_uuid(j,'selling_unit_id')
    ) order by v.id for update of v;
  end if;

  result := gfh_private.save_purchase_core(actor,gen_random_uuid(),p_id,0,p_data);
  result := gfh_private.advance_purchase_core(
    actor,gen_random_uuid(),p_id,(result#>>'{purchase,order,row_version}')::bigint,'mark_ordered',null);

  if p_received then
    -- Match by case ID, independently of the order of the submitted lots.
    -- Quantity always comes from the saved order. Split deliveries use the regular receipt flow.
    for lot in select value from jsonb_array_elements(p_lots) loop
      perform gfh_private.catalog_keys(lot,array['selling_unit_id','batch_number','expiration_date']);
      select * into item from public.purchase_order_items i
      where i.purchase_order_id=p_id and i.selling_unit_id=gfh_private.catalog_uuid(lot,'selling_unit_id');
      if not found or item.id=any(seen) then
        raise exception 'GFH_INVALID_RECEIPT_ITEMS' using errcode='22023';
      end if;
      seen := array_append(seen,item.id);
      lines := lines || jsonb_build_array(jsonb_build_object(
        'purchase_order_item_id',item.id,'quantity',item.quantity,
        'batch_number',lot->'batch_number','expiration_date',lot->'expiration_date'));
    end loop;
    result := gfh_private.receive_purchase_core(
      actor,gen_random_uuid(),p_id,(result#>>'{purchase,order,row_version}')::bigint,
      jsonb_build_object('supplier_delivery_reference',null,'notes',null,'lines',lines));
    if result#>>'{purchase,order,status}' is distinct from 'received' then
      raise exception 'GFH_INVALID_RECEIPT_ITEMS' using errcode='22023';
    end if;
  end if;

  return gfh_private.admin_finish_request(actor,p_request_id,jsonb_build_object(
    'id',p_id,'status',result#>>'{purchase,order,status}',
    'number',result#>>'{purchase,order,purchase_order_number}'));
end;
$$;

-- Use the last accepted delivery for the same supplier and case size.
create function gfh_private.admin_supplier_case_costs(p_supplier_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if gfh_private.admin_catalog_actor() is null then
    raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501';
  end if;
  return (
    select coalesce(jsonb_object_agg(last_cost.selling_unit_id::text,last_cost.unit_cost),'{}'::jsonb)
    from (
      select distinct on (i.selling_unit_id) i.selling_unit_id,ri.unit_cost
      from public.purchase_orders po
      join public.purchase_order_items i on i.purchase_order_id=po.id
      join public.selling_units su on su.id=i.selling_unit_id and su.pieces_per_unit=i.pieces_per_unit
      join public.purchase_receipt_items ri on ri.purchase_order_item_id=i.id
      join public.purchase_receipts r on r.id=ri.receipt_id
      where po.supplier_id=p_supplier_id and i.unit_name='case'
      order by i.selling_unit_id,r.received_at desc nulls last,r.id desc
    ) last_cost
  );
end;
$$;

create function public.admin_record_purchase(
  p_request_id uuid, p_id uuid, p_data jsonb, p_received boolean, p_lots jsonb
) returns jsonb language sql security invoker set search_path = ''
as $$ select gfh_private.admin_record_purchase(p_request_id,p_id,p_data,p_received,p_lots); $$;

create function public.admin_supplier_case_costs(p_supplier_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select gfh_private.admin_supplier_case_costs(p_supplier_id); $$;

revoke all on function gfh_private.admin_record_purchase(uuid,uuid,jsonb,boolean,jsonb) from public, anon, authenticated;
grant execute on function gfh_private.admin_record_purchase(uuid,uuid,jsonb,boolean,jsonb) to authenticated;
revoke all on function gfh_private.admin_supplier_case_costs(uuid) from public, anon, authenticated;
grant execute on function gfh_private.admin_supplier_case_costs(uuid) to authenticated;
revoke all on function public.admin_record_purchase(uuid,uuid,jsonb,boolean,jsonb) from public, anon, authenticated;
grant execute on function public.admin_record_purchase(uuid,uuid,jsonb,boolean,jsonb) to authenticated;
revoke all on function public.admin_supplier_case_costs(uuid) from public, anon, authenticated;
grant execute on function public.admin_supplier_case_costs(uuid) to authenticated;
notify pgrst, 'reload schema';
