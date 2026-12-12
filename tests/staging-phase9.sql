-- Run as a single batch in the staging SQL connection. All QA principals,
-- sessions, receipts, reservations and workflow transitions roll back.
begin;
set local lock_timeout='5s';
do $test$
declare
  qa_admin uuid:=gen_random_uuid(); qa_staff uuid:=gen_random_uuid(); qa_customer uuid:=gen_random_uuid();
  admin_session uuid:=gen_random_uuid(); staff_session uuid:=gen_random_uuid(); customer_session uuid:=gen_random_uuid();
  active_case record; legacy_pack record; legacy_box record;
  request_id uuid:=gen_random_uuid(); po_id uuid:=gen_random_uuid(); supplier uuid;
  legacy_order uuid; action text; ver integer; tender numeric;
  lines jsonb; payload jsonb; response jsonb; replay jsonb; before_reserved bigint;
  delivery_order uuid; quote_id uuid; bad_quantity numeric;
  po_line uuid; qa_order uuid; received bigint; accepted integer;
begin
  if current_user<>'postgres' or not exists (
    select from public.product_variants where sku='STAGE-RACE-ONLINE-001' and id='c873e500-0d0b-4b91-b300-72005e50248d'
  ) or to_regclass('gfh_private.phase9_rpc_backup') is null then raise exception 'Expected Phase 9 staging'; end if;
  if exists(select from public.selling_units where unit_name<>'case' and (is_active or is_online_enabled)) then
    raise exception 'Non-case configuration is still enabled'; end if;
  select s.*,stock.pieces into strict active_case from public.selling_units s
    join public.product_variants v on v.id=s.variant_id and v.is_active
    join public.products p on p.id=v.product_id and p.is_active
    join public.categories c on c.id=p.category_id and c.is_active
    join public.brands b on b.id=p.brand_id and b.is_active
    cross join lateral(select sum(quantity_on_hand-quantity_reserved) pieces from public.stock_batches
      where variant_id=v.id and (expiration_date is null or expiration_date>(now() at time zone 'Asia/Manila')::date)) stock
    where s.is_active and s.is_online_enabled and s.unit_name='case' and stock.pieces>=2*s.pieces_per_unit
    order by s.id limit 1;
  select * into strict legacy_pack from public.selling_units where unit_name='pack' order by id limit 1;
  select i.*,po.row_version into strict legacy_box from public.purchase_order_items i join public.purchase_orders po on po.id=i.purchase_order_id
    where po.status in ('ordered','partially_received') and i.unit_name='box' and i.quantity>coalesce(
      (select sum(r.quantity) from public.purchase_receipt_items r where r.purchase_order_item_id=i.id),0) order by i.id limit 1;
  perform gfh_private.phase9_lock_purchase_units(array[legacy_box.selling_unit_id],legacy_box.purchase_order_id);
  select id into strict supplier from public.suppliers where is_active order by id limit 1;
  select o.id into strict legacy_order from public.orders o where o.status='pending_confirmation' and o.fulfillment_method='pickup'
    and exists(select from public.order_items i where i.order_id=o.id and i.unit_name='pack') order by o.id limit 1;
  select coalesce(sum(quantity_reserved),0) into before_reserved from public.stock_batches where variant_id=active_case.variant_id;
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    select id,id::text||'@phase9.example',now(),jsonb_build_object('first_name','Phase','last_name','Nine','phone','+639000000009')
    from unnest(array[qa_admin,qa_staff,qa_customer]) id;
  update public.user_roles set role='admin' where user_id=qa_admin;
  update public.user_roles set role='staff' where user_id=qa_staff;
  insert into gfh_private.staff_accounts(id,email,display_name,user_id,status,created_by,activated_at,access_since)
    values(gen_random_uuid(),qa_staff::text||'@phase9.example','Phase Nine',qa_staff,'active',qa_admin,now(),now());
  insert into auth.sessions(id,user_id,created_at) values(admin_session,qa_admin,clock_timestamp()),(staff_session,qa_staff,clock_timestamp()),(customer_session,qa_customer,clock_timestamp());

  -- A real catalog write must reject even a dormant non-case configuration.
  begin
    insert into public.selling_units(variant_id,unit_name,pieces_per_unit,price,is_active,is_online_enabled)
    values(active_case.variant_id,'box',2,1,false,false);
    raise exception 'Accepted new box';
  exception when sqlstate '22023' then if sqlerrm<>'GFH_INVALID_WHOLESALE_UNIT' then raise; end if; end;
  begin
    update public.selling_units set is_active=true where id=legacy_pack.id;
    raise exception 'Reactivated a pack';
  exception when sqlstate '22023' then if sqlerrm<>'GFH_INVALID_WHOLESALE_UNIT' then raise; end if; end;

  execute 'set local role anon';
  if exists(select from public.selling_units where unit_name<>'case') then raise exception 'Guest can see legacy units'; end if;
  execute 'reset role';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',qa_customer,'role','authenticated','session_id',customer_session)::text,true);
  lines:=jsonb_build_array(jsonb_build_object('selling_unit_id',legacy_pack.id,'quantity',1,'expected_unit_price',legacy_pack.price));
  begin
    perform public.place_customer_order(request_id,lines,'pickup','cash_on_pickup',null,null,null);
    raise exception 'Checkout accepted pack';
  exception when sqlstate '22023' then if sqlerrm<>'GFH_ITEM_UNAVAILABLE' then raise; end if; end;
  lines:=jsonb_build_array(jsonb_build_object('selling_unit_id',active_case.id,'quantity',1,'expected_unit_price',active_case.price));
  foreach bad_quantity in array array[0,-1,1.5] loop
    begin
      perform public.place_customer_order(gen_random_uuid(),jsonb_set(lines,'{0,quantity}',to_jsonb(bad_quantity)),
        'pickup','cash_on_pickup',null,null,null);
      raise exception 'Accepted invalid case quantity %',bad_quantity;
    exception when sqlstate '22023' then if sqlerrm<>'GFH_INVALID_ITEMS' then raise; end if; end;
  end loop;
  response:=public.place_customer_order(request_id,lines,'pickup','cash_on_pickup',null,null,null);
  qa_order:=(response#>>'{order,id}')::uuid;
  replay:=public.place_customer_order(request_id,lines,'pickup','cash_on_pickup',null,null,null);
  if qa_order is null or (replay#>>'{order,id}')::uuid is distinct from qa_order or (replay->>'replayed')::boolean is not true then
    raise exception 'Checkout replay mismatch'; end if;
  execute 'reset role';
  if (select sum(quantity_reserved) from public.stock_batches where variant_id=active_case.variant_id) is distinct from before_reserved+active_case.pieces_per_unit then
    raise exception 'Reservation was duplicated or case conversion failed'; end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',qa_staff,'role','authenticated','session_id',staff_session)::text,true);
  payload:=jsonb_build_object('customer_name',null,'cash_received',active_case.price+1,'items',lines);
  begin
    perform public.pos_complete_sale(gen_random_uuid(),jsonb_set(payload,'{cash_received}',to_jsonb(active_case.price-0.01)));
    raise exception 'Accepted insufficient cash';
  exception when sqlstate '22023' then if sqlerrm<>'GFH_INSUFFICIENT_CASH' then raise; end if; end;
  begin
    perform public.pos_complete_sale(gen_random_uuid(),jsonb_set(payload,'{items,0,selling_unit_id}',to_jsonb(legacy_pack.id)));
    raise exception 'Cashier sold pack';
  exception when sqlstate '22023' then if sqlerrm<>'GFH_ITEM_UNAVAILABLE' then raise; end if; end;
  begin
    perform public.pos_complete_sale(gen_random_uuid(),payload || jsonb_build_object(
      'cash_received',active_case.price*(active_case.pieces/active_case.pieces_per_unit),
      'items',jsonb_set(lines,'{0,quantity}',to_jsonb(active_case.pieces/active_case.pieces_per_unit))));
    raise exception 'Cashier sold reserved pieces';
  exception when sqlstate 'P0001' then if sqlerrm<>'GFH_INSUFFICIENT_STOCK' then raise; end if; end;
  request_id:=gen_random_uuid();
  response:=public.pos_complete_sale(request_id,payload);
  replay:=public.pos_complete_sale(request_id,payload);
  if (response#>>'{receipt,change_given}')::numeric is distinct from 1 or
     (response#>>'{receipt,items,0,unit_name}') is distinct from 'case' or
     (replay->>'replayed')::boolean is not true then raise exception 'Cashier receipt or replay mismatch'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',qa_admin,'role','authenticated','session_id',admin_session)::text,true);
  begin
    perform public.pos_complete_sale(gen_random_uuid(),payload);
    raise exception 'Administrator completed a sale';
  exception when insufficient_privilege then if sqlerrm<>'GFH_POS_ACCESS_DENIED' then raise; end if; end;
  -- New procurement: a legacy ID is rejected; a partial case receipt carries
  -- the supplier cost through to the batch independently of retail price.
  payload:=jsonb_build_object('supplier_id',supplier,'supplier_reference',null,'expected_delivery_date',null,'notes',null,
    'items',jsonb_build_array(jsonb_build_object('selling_unit_id',legacy_box.selling_unit_id,'quantity',2,'unit_cost',111.25)));
  begin
    perform public.admin_save_purchase(gen_random_uuid(),po_id,0,payload);
    raise exception 'New PO accepted a box';
  exception when sqlstate '22023' then if sqlerrm<>'GFH_PURCHASE_UNIT_UNAVAILABLE' then raise; end if; end;
  response:=public.admin_save_purchase(gen_random_uuid(),po_id,0,jsonb_set(payload,'{items,0,selling_unit_id}',to_jsonb(active_case.id)));
  ver:=(response#>>'{purchase,order,row_version}')::integer;
  response:=public.admin_advance_purchase(gen_random_uuid(),po_id,ver,'mark_ordered',null);
  po_line:=(response#>>'{purchase,items,0,id}')::uuid;
  ver:=(response#>>'{purchase,order,row_version}')::integer;
  payload:=jsonb_build_object('supplier_delivery_reference',null,'notes',null,'lines',jsonb_build_array(jsonb_build_object(
    'purchase_order_item_id',po_line,'quantity',1,'batch_number','PHASE9-TEST','expiration_date',current_date+90)));
  request_id:=gen_random_uuid();
  response:=public.admin_receive_purchase(request_id,po_id,ver,payload);
  replay:=public.admin_receive_purchase(request_id,po_id,ver,payload);
  if response#>>'{purchase,order,status}' is distinct from 'partially_received' or (replay->>'replayed')::boolean is not true then
    raise exception 'Partial receipt or replay failed'; end if;
  execute 'reset role';
  if not exists(select from public.stock_batches where purchase_order_item_id=po_line and quantity_on_hand=active_case.pieces_per_unit
      and purchase_pieces_per_unit=active_case.pieces_per_unit and purchase_unit_cost=111.25) then raise exception 'Case receipt cost or stock mismatch'; end if;
  select coalesce(sum(quantity),0) into received from public.purchase_receipt_items where purchase_order_item_id=legacy_box.id;
  accepted:=legacy_box.quantity-received;
  execute 'set local role authenticated';
  payload:=jsonb_set(jsonb_set(payload,'{lines,0,purchase_order_item_id}',to_jsonb(legacy_box.id)),'{lines,0,quantity}',to_jsonb(accepted));
  perform public.admin_receive_purchase(gen_random_uuid(),legacy_box.purchase_order_id,legacy_box.row_version,payload);
  execute 'reset role';
  if not exists(select from public.stock_batches where purchase_order_item_id=legacy_box.id and batch_number='PHASE9-TEST'
      and quantity_on_hand=accepted*legacy_box.pieces_per_unit and purchase_unit_cost=legacy_box.unit_cost) then
    raise exception 'Legacy box received with wrong packaging or cost'; end if;
  execute 'set local role authenticated';
  ver:=(public.get_order_workflow(legacy_order)->>'version')::integer;
  foreach action in array array['confirm_pickup','start_preparing','ready_for_pickup'] loop
    response:=public.advance_order_workflow(legacy_order,gen_random_uuid(),ver,action,null,null,null);
    ver:=(response->>'applied_version')::integer;
  end loop;
  execute 'reset role';
  select total into strict tender from public.orders where id=legacy_order;
  execute 'set local role authenticated';
  perform public.advance_order_fulfillment(legacy_order,gen_random_uuid(),ver,'complete_pickup',tender,null,false);
  execute 'reset role';
  if not exists(select from public.sales s join public.sale_items i on i.sale_id=s.id
    join public.order_items o on o.id=i.order_item_id where s.order_id=legacy_order and i.unit_name='pack'
    and i.quantity=o.quantity and i.unit_price=o.unit_price and i.pieces_per_unit=o.pieces_per_unit) then
    raise exception 'Legacy pickup completion lost its pack snapshot'; end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',qa_customer,'role','authenticated','session_id',customer_session)::text,true);
  response:=public.place_customer_order(gen_random_uuid(),lines,'delivery','cash_on_delivery',
    '{"recipient_name":"Phase Nine","phone":"+639000000009","province":"Metro Manila","city":"Manila","barangay":"Test","street":"QA address","zip_code":"1000","landmark":null}',null,null);
  delivery_order:=(response#>>'{order,id}')::uuid;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',qa_admin,'role','authenticated','session_id',admin_session)::text,true);
  ver:=(public.get_order_workflow(delivery_order)->>'version')::integer;
  response:=public.advance_order_workflow(delivery_order,gen_random_uuid(),ver,'quote_delivery',35.75,null,null);
  quote_id:=(response->>'event_id')::uuid;
  ver:=(response->>'applied_version')::integer;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',qa_customer,'role','authenticated','session_id',customer_session)::text,true);
  perform public.advance_order_workflow(delivery_order,gen_random_uuid(),ver,'accept_delivery_quote',null,quote_id,null);
  execute 'reset role';
  if not exists(select from public.orders where id=delivery_order and status='confirmed' and subtotal=active_case.price
    and delivery_fee=35.75 and total=subtotal+35.75) then raise exception 'Delivery quote totals mismatch'; end if;
end
$test$;
select 'phase9 staging RPC checks passed' as result;
rollback;
