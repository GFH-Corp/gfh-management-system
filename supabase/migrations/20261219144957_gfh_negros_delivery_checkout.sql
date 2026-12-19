-- Guard the specific live function versions this migration extends.
do $check$
begin
  if not exists (select 1 from pg_proc where pronamespace='gfh_private'::regnamespace and proname='advance_order_workflow' and md5(prosrc)='a977308af73b876c36821d685e0d6fa0') then raise exception 'Review changes to advance_order_workflow before applying'; end if;
  if not exists (select 1 from pg_proc where pronamespace='gfh_private'::regnamespace and proname='order_delivery_quote_valid' and md5(prosrc)='9adf50750153cdf0d5919640a34b12fd') then raise exception 'Review changes to order_delivery_quote_valid before applying'; end if;
  if not exists (select 1 from pg_proc where pronamespace='gfh_private'::regnamespace and proname='order_workflow_snapshot' and md5(prosrc)='a17f10c4bca1a83acbd9de2f2ed69d5e') then raise exception 'Review changes to order_workflow_snapshot before applying'; end if;
  if not exists (select 1 from pg_proc where pronamespace='gfh_private'::regnamespace and proname='place_customer_order' and md5(prosrc)='c26e1d8a82e6081c67d4abd228e81609') then raise exception 'Review changes to place_customer_order before applying'; end if;
end; $check$;

alter table gfh_private.order_workflow_events drop constraint order_workflow_events_action_check,
 add constraint order_workflow_events_action_check check(action in
 ('quote_delivery','accept_delivery_quote','confirm_pickup','confirm_delivery','start_preparing',
  'ready_for_pickup','cancel','dispatch_delivery','complete_pickup','complete_delivery',
  'record_delivery_failure','retry_delivery','return_delivery'));

CREATE OR REPLACE FUNCTION gfh_private.order_delivery_quote_valid(p_order_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 -- A rate accepted at checkout is frozen in the original request.
 select exists(
  select 1 from public.orders o join gfh_private.checkout_requests cr
   on cr.order_id=o.id and cr.customer_id=o.customer_id
  where o.id=p_order_id and o.fulfillment_method='delivery' and o.delivery_fee is not null
    and cr.request_payload->>'area_code' is not null
    and cr.request_payload->'delivery_address'=o.delivery_address_snapshot
    and cr.request_payload->'expected_delivery_fee'=to_jsonb(o.delivery_fee)
 ) or exists(
  select 1 from public.orders o
  join lateral (select e.id,e.payload from gfh_private.order_workflow_events e where e.order_id=o.id and e.action='quote_delivery' order by e.version desc limit 1) q on true
  where o.id=p_order_id and o.fulfillment_method='delivery' and o.delivery_fee is not null
  and o.delivery_fee=(q.payload->>'delivery_fee')::numeric
  and exists(select 1 from gfh_private.order_workflow_events a where a.order_id=o.id and a.action='accept_delivery_quote' and a.actor_role='customer' and a.actor_id=o.customer_id and a.payload->>'quote_id'=q.id::text)
 );
$function$;

CREATE OR REPLACE FUNCTION gfh_private.order_workflow_snapshot(p_order_id uuid, p_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare o public.orders%rowtype; q gfh_private.order_workflow_events%rowtype; v_version integer;
 v_accepted boolean:=false; v_quote jsonb; v_actions text[]:=array[]::text[];
 v_expired boolean; v_payment_review boolean; v_reason text; v_quote_state text;
begin
 select * into strict o from public.orders where id=p_order_id;
 select coalesce(max(version),0) into v_version from gfh_private.order_workflow_events where order_id=o.id;
 select * into q from gfh_private.order_workflow_events where order_id=o.id and action='quote_delivery' order by version desc limit 1;
 if q.id is not null then
   select exists(select 1 from gfh_private.order_workflow_events e where e.order_id=o.id and e.action='accept_delivery_quote' and e.payload->>'quote_id'=q.id::text) into v_accepted;
   v_quote_state:=case when o.status='cancelled' then 'closed' when v_accepted then 'accepted'
   when o.status<>'pending_confirmation' then 'closed' when q.quote_expires_at<=clock_timestamp() then 'expired' else 'awaiting_acceptance' end;
   v_quote:=jsonb_build_object('id',q.id,'fee',(q.payload->>'delivery_fee')::numeric,
    'quoted_total',o.subtotal+(q.payload->>'delivery_fee')::numeric,'quoted_at',q.created_at,
    'expires_at',q.quote_expires_at,'state',v_quote_state);
 end if;
 select exists(select 1 from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id
 join public.stock_batches b on b.id=a.batch_id where i.order_id=o.id and a.allocation_status='reserved'
 and b.expiration_date<=(clock_timestamp() at time zone 'Asia/Manila')::date) into v_expired;
 v_payment_review:=gfh_private.order_financial_review_required(o.id);
 select payload->>'reason' into v_reason from gfh_private.order_workflow_events where order_id=o.id and action in ('cancel','return_delivery') order by version desc limit 1;
 if not v_payment_review then
  if p_role='admin' then
   if o.status in ('pending_confirmation','confirmed','preparing','ready_for_pickup') then v_actions:=array_append(v_actions,'cancel'); end if;
   if not v_expired then
    if o.status='pending_confirmation' then
     if o.fulfillment_method='pickup' then v_actions:=array_append(v_actions,'confirm_pickup');
     elsif o.delivery_fee is not null then v_actions:=array_append(v_actions,'confirm_delivery');
     else v_actions:=array_append(v_actions,'quote_delivery'); end if;
    elsif o.status='confirmed' then v_actions:=array_append(v_actions,'start_preparing');
    elsif o.status='preparing' and o.fulfillment_method='pickup' then v_actions:=array_append(v_actions,'ready_for_pickup'); end if;
   end if;
  elsif p_role='customer' and o.status='pending_confirmation' then
   v_actions:=array_append(v_actions,'cancel');
   if o.fulfillment_method='delivery' and v_quote_state='awaiting_acceptance' and not v_expired then
    v_actions:=array_append(v_actions,'accept_delivery_quote');
   end if;
  end if;
 end if;
 return jsonb_build_object('order_id',o.id,'version',v_version,'status',o.status,'fulfillment_method',o.fulfillment_method,
 'subtotal',o.subtotal,'delivery_fee',o.delivery_fee,'total',o.total,'updated_at',o.updated_at,
 'quote',v_quote,'cancellation_reason',v_reason,'reservation_expired',v_expired,'payment_review_required',v_payment_review,
 'allowed_actions',to_jsonb(v_actions));
end; $function$;

CREATE OR REPLACE FUNCTION gfh_private.advance_order_workflow(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_delivery_fee numeric DEFAULT NULL::numeric, p_quote_id uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid:=auth.uid(); v_role text:=gfh_private.order_workflow_actor();
 o public.orders%rowtype; e gfh_private.order_workflow_events%rowtype; q gfh_private.order_workflow_events%rowtype;
 v_payload jsonb; v_version integer; v_next_status text; v_fee numeric; v_reason text:=nullif(btrim(p_reason),'');
 v_expiry timestamptz; v_event_id uuid:=gen_random_uuid(); b record; v_batch_reserved bigint; v_total_reserved bigint;
begin
 if p_order_id is null or p_request_id is null or p_expected_version is null or p_expected_version<0
 or p_action is null or p_action not in ('quote_delivery','accept_delivery_quote','confirm_pickup','confirm_delivery','start_preparing','ready_for_pickup','cancel') then
  raise exception 'GFH_INVALID_WORKFLOW_REQUEST' using errcode='22023'; end if;
 if (p_action='quote_delivery') is distinct from (p_delivery_fee is not null) or
 (p_action='accept_delivery_quote') is distinct from (p_quote_id is not null) or
 (p_action='cancel') is distinct from (v_reason is not null)
 or (p_reason is not null and p_action<>'cancel') then
  raise exception 'GFH_INVALID_WORKFLOW_REQUEST' using errcode='22023'; end if;
 if p_delivery_fee is not null and (p_delivery_fee::text in ('NaN','Infinity','-Infinity') or p_delivery_fee<0
 or p_delivery_fee>9999999999.99 or p_delivery_fee<>round(p_delivery_fee,2)) then
  raise exception 'GFH_INVALID_DELIVERY_FEE' using errcode='22023'; end if;
 if v_reason is not null and (length(v_reason)>500 or v_reason ~ '[[:cntrl:]]') then
  raise exception 'GFH_INVALID_CANCELLATION_REASON' using errcode='22023'; end if;
 if (v_role='admin' and p_action='accept_delivery_quote') or
 (v_role='customer' and p_action not in ('accept_delivery_quote','cancel')) then
  raise exception 'GFH_WORKFLOW_ACCESS_DENIED' using errcode='42501'; end if;
 select * into o from public.orders where id=p_order_id and (v_role='admin' or customer_id=v_uid) for update;
 if not found then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='42501'; end if;
 v_payload:=jsonb_build_object('action',p_action,'expected_version',p_expected_version,'delivery_fee',p_delivery_fee,'quote_id',p_quote_id,'reason',v_reason);
 select * into e from gfh_private.order_workflow_events where order_id=o.id and actor_id=v_uid and request_id=p_request_id;
 if found then
  if e.payload is distinct from v_payload or e.actor_role<>v_role then raise exception 'GFH_WORKFLOW_REQUEST_CONFLICT' using errcode='22023'; end if;
  return jsonb_build_object('replayed',true,'event_id',e.id,'applied_version',e.version,'action',e.action,'workflow',gfh_private.order_workflow_snapshot(o.id,v_role));
 end if;
 select coalesce(max(version),0) into v_version from gfh_private.order_workflow_events where order_id=o.id;
 if p_expected_version<>v_version then raise exception 'GFH_WORKFLOW_CHANGED' using errcode='P0001'; end if;
 if exists(select 1 from public.payments where order_id=o.id) or exists(select 1 from public.sales where order_id=o.id) then
  raise exception 'GFH_PAYMENT_REVIEW_REQUIRED' using errcode='P0001'; end if;
 v_next_status:=o.status; v_fee:=o.delivery_fee;
 if p_action='quote_delivery' then
  if o.fulfillment_method<>'delivery' or o.status<>'pending_confirmation' or o.delivery_fee is not null then raise exception 'GFH_INVALID_ORDER_TRANSITION' using errcode='22023'; end if;
  if o.subtotal+p_delivery_fee>9999999999.99 then raise exception 'GFH_INVALID_DELIVERY_FEE' using errcode='22023'; end if;
  v_expiry:=clock_timestamp()+interval '48 hours';
 elsif p_action='accept_delivery_quote' then
  if o.fulfillment_method<>'delivery' or o.status<>'pending_confirmation' or o.delivery_fee is not null then raise exception 'GFH_INVALID_ORDER_TRANSITION' using errcode='22023'; end if;
  select * into q from gfh_private.order_workflow_events where order_id=o.id and action='quote_delivery' order by version desc limit 1;
  if not found or q.id<>p_quote_id then raise exception 'GFH_QUOTE_CHANGED' using errcode='P0001'; end if;
  if q.quote_expires_at<=clock_timestamp() then raise exception 'GFH_QUOTE_EXPIRED' using errcode='P0001'; end if;
  v_fee:=(q.payload->>'delivery_fee')::numeric; v_next_status:='confirmed';
 elsif p_action='confirm_delivery' then
  if o.fulfillment_method<>'delivery' or o.status<>'pending_confirmation' or o.delivery_fee is null
     or not gfh_private.order_delivery_quote_valid(o.id) then
    raise exception 'GFH_INVALID_ORDER_TRANSITION' using errcode='22023';
  end if;
  v_next_status:='confirmed';
 elsif p_action='confirm_pickup' then
  if o.fulfillment_method<>'pickup' or o.status<>'pending_confirmation' then raise exception 'GFH_INVALID_ORDER_TRANSITION' using errcode='22023'; end if;
  v_next_status:='confirmed';
 elsif p_action='start_preparing' then
  if o.status<>'confirmed' or o.delivery_fee is null then raise exception 'GFH_INVALID_ORDER_TRANSITION' using errcode='22023'; end if;
  if o.fulfillment_method='delivery' and not gfh_private.order_delivery_quote_valid(o.id) then
    raise exception 'GFH_QUOTE_REQUIRED' using errcode='P0001';
  end if;
  v_next_status:='preparing';
 elsif p_action='ready_for_pickup' then
  if o.status<>'preparing' or o.fulfillment_method<>'pickup' then raise exception 'GFH_INVALID_ORDER_TRANSITION' using errcode='22023'; end if;
  v_next_status:='ready_for_pickup';
 elsif p_action='cancel' then
  if (v_role='customer' and o.status<>'pending_confirmation') or
   (v_role='admin' and o.status not in ('pending_confirmation','confirmed','preparing','ready_for_pickup')) then
   raise exception 'GFH_INVALID_ORDER_TRANSITION' using errcode='22023';
  end if;
  v_next_status:='cancelled';
 end if;
 -- Keep the same batch lock ordering as checkout.
 perform 1 from public.stock_batches sb where exists(
  select 1 from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id
  where i.order_id=o.id and a.batch_id=sb.id)
 order by sb.variant_id,sb.expiration_date nulls last,sb.received_at,sb.id for update of sb;
 if not exists(select 1 from public.order_items where order_id=o.id) or
 exists(select 1 from public.order_items i where i.order_id=o.id and
  (i.total_pieces<>coalesce((select sum(a.quantity_pieces) from public.order_stock_allocations a where a.order_item_id=i.id and a.allocation_status='reserved'),0)
  or exists(select 1 from public.order_stock_allocations a where a.order_item_id=i.id and a.allocation_status<>'reserved')))
 or o.subtotal<>(select coalesce(sum(line_total),0) from public.order_items where order_id=o.id) then
  raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001';
 end if;
 for b in select sb.id,sb.quantity_reserved,sb.expiration_date from public.stock_batches sb where exists(
  select 1 from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id where i.order_id=o.id and a.batch_id=sb.id)
 order by sb.variant_id,sb.expiration_date nulls last,sb.received_at,sb.id loop
  select coalesce(sum(a.quantity_pieces),0) into v_total_reserved from public.order_stock_allocations a where a.batch_id=b.id and a.allocation_status='reserved';
  if b.quantity_reserved<>v_total_reserved then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
  if p_action<>'cancel' and b.expiration_date<=(clock_timestamp() at time zone 'Asia/Manila')::date then raise exception 'GFH_RESERVED_STOCK_EXPIRED' using errcode='P0001'; end if;
  if p_action='cancel' then
   select sum(a.quantity_pieces) into v_batch_reserved from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id
    where i.order_id=o.id and a.batch_id=b.id and a.allocation_status='reserved';
   if v_batch_reserved is null or v_batch_reserved<=0 or b.quantity_reserved<v_batch_reserved then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
   update public.stock_batches set quantity_reserved=quantity_reserved-v_batch_reserved::integer where id=b.id;
   update public.order_stock_allocations a set allocation_status='released' from public.order_items i
    where i.id=a.order_item_id and i.order_id=o.id and a.batch_id=b.id and a.allocation_status='reserved';
   insert into public.stock_movements(batch_id,movement_type,quantity_change,reserved_change,remarks,performed_by)
   values(b.id,'release',0,-v_batch_reserved::integer,'Order '||o.id::text||': '||v_reason,v_uid);
  end if;
 end loop;
 -- Re-check quote deadline after waiting for locks.
 if p_action='accept_delivery_quote' and q.quote_expires_at<=clock_timestamp() then raise exception 'GFH_QUOTE_EXPIRED' using errcode='P0001'; end if;
 if p_action='quote_delivery' then v_expiry:=clock_timestamp()+interval '48 hours'; end if;
 update public.orders set status=v_next_status,delivery_fee=v_fee,updated_at=clock_timestamp() where id=o.id;
 if v_next_status<>o.status then
  insert into public.order_status_history(order_id,status,created_at) values(o.id,v_next_status,clock_timestamp());
 end if;
 insert into gfh_private.order_workflow_events(id,order_id,version,actor_id,actor_role,request_id,action,payload,from_status,to_status,quote_expires_at)
 values(v_event_id,o.id,v_version+1,v_uid,v_role,p_request_id,p_action,v_payload,o.status,v_next_status,v_expiry);
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details)
 values(v_uid,'order_'||p_action,'order',o.id,'Order workflow: '||p_action,
 jsonb_build_object('actor_role',v_role,'version',v_version+1,'event_id',v_event_id,'request_id',p_request_id,'from_status',o.status,'to_status',v_next_status,'delivery_fee',v_fee,'quote_id',p_quote_id,'quoted_fee',p_delivery_fee,'reason',v_reason));
 return jsonb_build_object('replayed',false,'event_id',v_event_id,'applied_version',v_version+1,'action',p_action,'workflow',gfh_private.order_workflow_snapshot(o.id,v_role));
end; $function$;

CREATE OR REPLACE FUNCTION gfh_private.place_customer_order(p_request_id uuid, p_items jsonb, p_fulfillment_method text, p_payment_method text, p_delivery_address jsonb DEFAULT NULL::jsonb, p_notes text DEFAULT NULL::text, p_address_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid;
  v_fulfillment text := lower(btrim(p_fulfillment_method));
  v_payment text := lower(btrim(p_payment_method));
  v_notes text := nullif(btrim(p_notes), '');
  v_normalized_items jsonb := '[]'::jsonb;
  v_item jsonb; v_unit_id uuid; v_quantity bigint; v_expected_price numeric;
  v_request jsonb; v_stored_request jsonb; v_existing_order uuid;
  v_address jsonb; v_address_text text;
  v_profile public.profiles%rowtype;
  v_email text;
  v_subtotal numeric := 0;
  v_area text; v_expected_fee jsonb; v_fee numeric:=0;
  v_order_id uuid; v_order_item_id uuid;
  v_lines jsonb; v_line record; v_variant record; v_batch record;
  v_available bigint; v_remaining bigint; v_take integer;
  v_today date := (pg_catalog.now() at time zone 'Asia/Manila')::date;
begin
  v_uid := gfh_private.checkout_customer_id();
  if p_request_id is null then
    raise exception 'GFH_INVALID_REQUEST_ID' using errcode = '22023';
  end if;
  if v_fulfillment is null or v_fulfillment not in ('pickup','delivery') then
    raise exception 'GFH_INVALID_FULFILLMENT' using errcode = '22023';
  end if;
  if v_payment is null or not (
    (v_fulfillment='pickup' and v_payment='cash_on_pickup') or
    (v_fulfillment='delivery' and v_payment='cash_on_delivery')
  ) then
    raise exception 'GFH_INVALID_PAYMENT_METHOD' using errcode = '22023';
  end if;
  if length(coalesce(v_notes,'')) > 1000 then
    raise exception 'GFH_INVALID_NOTES' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'GFH_INVALID_ITEMS' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 100
    or pg_catalog.octet_length(p_items::text) > 64000 then
    raise exception 'GFH_INVALID_ITEMS' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object'
      or (v_item - array['selling_unit_id','quantity','expected_unit_price']) <> '{}'::jsonb
      or jsonb_typeof(v_item->'selling_unit_id') is distinct from 'string'
      or (v_item->>'selling_unit_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(v_item->'quantity') is distinct from 'number'
      or (v_item->>'quantity') !~ '^[0-9]{1,10}$'
      or coalesce(jsonb_typeof(v_item->'expected_unit_price'),'null') not in ('string','number')
      or (v_item->>'expected_unit_price') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
      raise exception 'GFH_INVALID_ITEMS' using errcode = '22023';
    end if;
    v_unit_id := (v_item->>'selling_unit_id')::uuid;
    v_quantity := (v_item->>'quantity')::bigint;
    v_expected_price := (v_item->>'expected_unit_price')::numeric;
    if v_quantity < 1 or v_quantity > 2147483647 or v_expected_price <= 0 or v_expected_price > 9999999999.99 then
      raise exception 'GFH_INVALID_ITEMS' using errcode = '22023';
    end if;
    if exists(select 1 from jsonb_array_elements(v_normalized_items) j where (j->>'selling_unit_id')::uuid = v_unit_id) then
      raise exception 'GFH_DUPLICATE_SELLING_UNIT' using errcode = '22023';
    end if;
    v_normalized_items := v_normalized_items || jsonb_build_array(jsonb_build_object(
      'selling_unit_id',v_unit_id,'quantity',v_quantity,'expected_unit_price',v_expected_price));
  end loop;
  select jsonb_agg(j order by j->>'selling_unit_id') into v_normalized_items from jsonb_array_elements(v_normalized_items) j;

  if v_fulfillment = 'pickup' then
    if p_address_id is not null or (p_delivery_address is not null and p_delivery_address <> 'null'::jsonb) then
      raise exception 'GFH_PICKUP_ADDRESS_NOT_ALLOWED' using errcode = '22023';
    end if;
  else
    if p_address_id is not null then
      if p_delivery_address is not null and p_delivery_address <> 'null'::jsonb then
        raise exception 'GFH_CHOOSE_ONE_ADDRESS_SOURCE' using errcode = '22023';
      end if;
    else
      v_area := p_delivery_address->>'area_code';
      v_expected_fee := p_delivery_address->'expected_delivery_fee';
      v_address := gfh_private.normalize_checkout_address(p_delivery_address - array['area_code','expected_delivery_fee']);
    end if;
  end if;
  v_request := jsonb_build_object('version',1,'items',v_normalized_items,
    'fulfillment_method',v_fulfillment,'payment_method',v_payment,
    'address_id',p_address_id,'delivery_address',v_address,'notes',v_notes);

  -- Preserve exact retries of old requests, including previously quoted orders.
  if v_area is not null or v_expected_fee is not null then
    v_request := v_request || jsonb_build_object('area_code',v_area,'expected_delivery_fee',v_expected_fee);
  end if;

  -- The unique key serializes identical requests. The following SELECT uses a
  -- new READ COMMITTED snapshot after any wait for a concurrent INSERT.
  insert into gfh_private.checkout_requests(customer_id,request_id,request_payload)
    values(v_uid,p_request_id,v_request) on conflict(customer_id,request_id) do nothing;
  select request_payload,order_id into v_stored_request,v_existing_order
    from gfh_private.checkout_requests where customer_id=v_uid and request_id=p_request_id for update;
  if v_stored_request is distinct from v_request then
    raise exception 'GFH_IDEMPOTENCY_CONFLICT' using errcode = '22023';
  end if;
  if v_existing_order is not null then
    return gfh_private.customer_order_result(v_existing_order,v_uid,true);
  end if;

  select * into v_profile from public.profiles where id=v_uid for share;
  if not found or btrim(v_profile.first_name)='' or btrim(v_profile.last_name)=''
    or v_profile.phone is null or v_profile.phone !~ '^\+639[0-9]{9}$' then
    raise exception 'GFH_PROFILE_INCOMPLETE' using errcode = '22023';
  end if;
  select email into v_email from auth.users where id=v_uid;
  if v_fulfillment='delivery' and p_address_id is not null then
    select jsonb_build_object('recipient_name',a.recipient_name,'phone',a.phone,
      'province',a.province,'city',a.city,'barangay',a.barangay,'street',a.street,
      'zip_code',a.zip_code,'landmark',a.landmark)
      into v_address from public.addresses a where a.id=p_address_id and a.user_id=v_uid for share;
    if not found then
      raise exception 'GFH_ADDRESS_NOT_FOUND' using errcode = '42501';
    end if;
    v_address := gfh_private.normalize_checkout_address(v_address);
  end if;
  if v_fulfillment='delivery' then
    -- Checkout sends its frozen address snapshot even for a saved address.
    -- An old client without an agreed amount must reload before ordering.
    if v_area is null or jsonb_typeof(v_expected_fee) is distinct from 'number' then
      raise exception 'GFH_RATE_REQUIRED' using errcode='22023';
    end if;
    select r.fee into v_fee from gfh_private.delivery_rates r
      where r.area_code=v_area and r.enabled and v_address->>'province'='Negros Occidental'
      and r.city=v_address->>'city' and r.barangay=v_address->>'barangay' for share;
    if not found then raise exception 'GFH_AREA_UNAVAILABLE' using errcode='22023'; end if;
    if to_jsonb(v_fee) is distinct from v_expected_fee then
      raise exception 'GFH_RATE_CHANGED' using errcode='22023';
    end if;
    v_address_text := concat_ws(E'\n',
      concat_ws(' | ',v_address->>'recipient_name',v_address->>'phone'),
      concat_ws(', ',v_address->>'street',v_address->>'barangay'),
      concat_ws(', ',v_address->>'city',v_address->>'province',v_address->>'zip_code'),
      case when v_address->>'landmark' is not null then 'Landmark: '||(v_address->>'landmark') end);
  end if;

  -- Shared catalog locks keep mappings, prices, and active flags stable.
  perform s.id from public.selling_units s join jsonb_array_elements(v_normalized_items) j
    on s.id=(j->>'selling_unit_id')::uuid order by s.id for share of s;
  perform v.id from public.product_variants v
    where v.id in (select s.variant_id from public.selling_units s join jsonb_array_elements(v_normalized_items) j on s.id=(j->>'selling_unit_id')::uuid)
    order by v.id for update of v;
  perform p.id from public.products p where p.id in (select v.product_id from public.product_variants v join public.selling_units s on s.variant_id=v.id
    join jsonb_array_elements(v_normalized_items) j on s.id=(j->>'selling_unit_id')::uuid)
    order by p.id for share of p;
  perform c.id from public.categories c where c.id in (select p.category_id from public.products p join public.product_variants v on v.product_id=p.id
    join public.selling_units s on s.variant_id=v.id join jsonb_array_elements(v_normalized_items) j on s.id=(j->>'selling_unit_id')::uuid)
    order by c.id for share of c;
  perform b.id from public.brands b where b.id in (select p.brand_id from public.products p join public.product_variants v on v.product_id=p.id
    join public.selling_units s on s.variant_id=v.id join jsonb_array_elements(v_normalized_items) j on s.id=(j->>'selling_unit_id')::uuid)
    order by b.id for share of b;

  select jsonb_agg(jsonb_build_object('selling_unit_id',s.id,'variant_id',v.id,
    'product_name',p.name,'brand_name',br.name,'variant_name',v.variant_name,'size_label',v.size_label,
    'unit_name',s.unit_name,'pieces_per_unit',s.pieces_per_unit,'quantity',(j->>'quantity')::integer,
    'unit_price',s.price,'expected_unit_price',(j->>'expected_unit_price')::numeric) order by v.id,s.id)
    into v_lines
  from jsonb_array_elements(v_normalized_items) j join public.selling_units s on s.id=(j->>'selling_unit_id')::uuid
    join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id
    join public.categories c on c.id=p.category_id join public.brands br on br.id=p.brand_id
  where s.is_active and s.is_online_enabled and s.unit_name = 'case' and s.pieces_per_unit>1
    and v.is_active and p.is_active and c.is_active and br.is_active;
  if v_lines is null or jsonb_array_length(v_lines) <> jsonb_array_length(v_normalized_items) then
    raise exception 'GFH_ITEM_UNAVAILABLE' using errcode = '22023';
  end if;
  for v_line in select * from jsonb_to_recordset(v_lines) as l(selling_unit_id uuid,unit_price numeric,expected_unit_price numeric,quantity integer) loop
    if v_line.unit_price <> v_line.expected_unit_price then
      raise exception 'GFH_PRICE_CHANGED' using errcode = '22023', detail = v_line.selling_unit_id::text;
    end if;
    v_subtotal := v_subtotal + v_line.unit_price*v_line.quantity;
    if v_subtotal + v_fee > 9999999999.99 then
      raise exception 'GFH_ORDER_AMOUNT_TOO_LARGE' using errcode = '22023';
    end if;
  end loop;

  -- Lock every relevant batch before checking combined demand by variant.
  for v_variant in select l.variant_id,sum(l.quantity::bigint*l.pieces_per_unit) as required
    from jsonb_to_recordset(v_lines) as l(variant_id uuid,quantity integer,pieces_per_unit integer)
    group by l.variant_id order by l.variant_id loop
    -- Lock expired batches too: an operator cannot change their expiry and make
    -- an unlocked batch eligible between validation and allocation statements.
    perform b.id from public.stock_batches b where b.variant_id=v_variant.variant_id
      order by b.expiration_date nulls last,b.received_at,b.id for update of b;
    select coalesce(sum(b.quantity_on_hand-b.quantity_reserved),0)::bigint into v_available
      from public.stock_batches b where b.variant_id=v_variant.variant_id and (b.expiration_date is null or b.expiration_date>v_today);
    if v_variant.required > v_available then
      raise exception 'GFH_INSUFFICIENT_STOCK' using errcode = 'P0001', detail = v_variant.variant_id::text;
    end if;
  end loop;

  insert into public.orders(customer_id,customer_name,email,phone,fulfillment_method,delivery_address,
    delivery_address_snapshot,payment_method,status,subtotal,delivery_fee,notes)
  values(v_uid,concat_ws(' ',btrim(v_profile.first_name),btrim(v_profile.last_name)),v_email,v_profile.phone,
    v_fulfillment,v_address_text,v_address,v_payment,'pending_confirmation',v_subtotal,
    v_fee,v_notes)
  returning id into v_order_id;

  for v_line in select * from jsonb_to_recordset(v_lines) as l(selling_unit_id uuid,variant_id uuid,
    product_name text,brand_name text,variant_name text,size_label text,unit_name text,
    pieces_per_unit integer,quantity integer,unit_price numeric) order by l.variant_id,l.selling_unit_id loop
    insert into public.order_items(order_id,variant_id,selling_unit_id,product_name,brand_name,variant_name,size_label,
      unit_name,pieces_per_unit,quantity,unit_price)
      values(v_order_id,v_line.variant_id,v_line.selling_unit_id,v_line.product_name,v_line.brand_name,v_line.variant_name,
        v_line.size_label,v_line.unit_name,v_line.pieces_per_unit,v_line.quantity,v_line.unit_price)
      returning id into v_order_item_id;
    v_remaining := v_line.quantity::bigint*v_line.pieces_per_unit;
    for v_batch in select b.id,b.quantity_on_hand-b.quantity_reserved as available from public.stock_batches b
      where b.variant_id=v_line.variant_id and (b.expiration_date is null or b.expiration_date>v_today)
        and b.quantity_on_hand>b.quantity_reserved
      order by b.expiration_date nulls last,b.received_at,b.id loop
      exit when v_remaining=0;
      v_take := least(v_remaining,v_batch.available)::integer;
      update public.stock_batches set quantity_reserved=quantity_reserved+v_take where id=v_batch.id
        and quantity_on_hand-quantity_reserved>=v_take;
      if not found then raise exception 'GFH_INVENTORY_CONFLICT' using errcode='40001'; end if;
      insert into public.order_stock_allocations(order_item_id,batch_id,variant_id,quantity_pieces)
        values(v_order_item_id,v_batch.id,v_line.variant_id,v_take);
      insert into public.stock_movements(batch_id,movement_type,quantity_change,reserved_change,remarks,performed_by)
        values(v_batch.id,'reservation',0,v_take,'Order reservation: '||v_order_id::text,v_uid);
      v_remaining := v_remaining-v_take;
    end loop;
    if v_remaining <> 0 then raise exception 'GFH_INVENTORY_CONFLICT' using errcode='40001'; end if;
  end loop;
  insert into public.order_status_history(order_id,status) values(v_order_id,'pending_confirmation');
  update gfh_private.checkout_requests set order_id=v_order_id where customer_id=v_uid and request_id=p_request_id;
  return gfh_private.customer_order_result(v_order_id,v_uid,false);
end;
$function$;
