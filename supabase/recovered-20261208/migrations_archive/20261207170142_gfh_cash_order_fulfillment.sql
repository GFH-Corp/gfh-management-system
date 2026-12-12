
-- Extend the existing workflow without changing Phase 6.2 public contracts.
alter table gfh_private.order_workflow_events
 drop constraint order_workflow_events_action_check,
 add constraint order_workflow_events_action_check check(action in (
 'quote_delivery','accept_delivery_quote','confirm_pickup','start_preparing','ready_for_pickup','cancel',
 'dispatch_delivery','complete_pickup','complete_delivery','record_delivery_failure','retry_delivery','return_delivery')),
 add constraint order_workflow_events_id_order_key unique(id,order_id);
alter table public.order_stock_allocations
 drop constraint order_stock_allocations_allocation_status_check,
 add constraint order_stock_allocations_allocation_status_check
 check(allocation_status in ('reserved','fulfilled','released','dispatched','returned'));
alter table public.stock_movements
 drop constraint stock_movements_movement_type_check,
 add constraint stock_movements_movement_type_check
 check(movement_type in ('receipt','sale','return','adjustment','expired','damaged','reservation','release','dispatch')),
 add column order_id uuid,
 add column workflow_event_id uuid,
 add constraint stock_movements_workflow_event_pair_check check((order_id is null)=(workflow_event_id is null)),
 add constraint stock_movements_workflow_event_fkey foreign key(workflow_event_id,order_id) references gfh_private.order_workflow_events(id,order_id);
create index stock_movements_workflow_event_idx on public.stock_movements(workflow_event_id,order_id) where workflow_event_id is not null;
create unique index payments_one_confirmed_order_cash_idx on public.payments(order_id)
 where order_id is not null and payment_status='confirmed' and payment_method in ('cash_on_pickup','cash_on_delivery');

-- Validate the accepted historical quotation, never current catalogue pricing.
create function gfh_private.order_delivery_quote_valid(p_order_id uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(
  select 1 from public.orders o
  join lateral (select e.id,e.payload from gfh_private.order_workflow_events e where e.order_id=o.id and e.action='quote_delivery' order by e.version desc limit 1) q on true
  where o.id=p_order_id and o.fulfillment_method='delivery' and o.delivery_fee is not null
  and o.delivery_fee=(q.payload->>'delivery_fee')::numeric
  and exists(select 1 from gfh_private.order_workflow_events a where a.order_id=o.id and a.action='accept_delivery_quote' and a.actor_role='customer' and a.actor_id=o.customer_id and a.payload->>'quote_id'=q.id::text)
 );
$$;

-- A completed cash sale must have exactly one matching sale and confirmed cash receipt.
create function gfh_private.order_financial_review_required(p_order_id uuid)
returns boolean language plpgsql stable set search_path='' as $$
declare o public.orders%rowtype; s public.sales%rowtype;
begin
 select * into strict o from public.orders where id=p_order_id;
 if o.status not in ('completed','delivered') then
  return exists(select 1 from public.payments where order_id=o.id) or exists(select 1 from public.sales where order_id=o.id);
 end if;
 select * into s from public.sales where order_id=o.id;
 if not found or s.sales_channel<>'online' or s.processed_by is null
 or s.subtotal is distinct from o.subtotal or s.delivery_fee is distinct from o.delivery_fee
 or s.total is distinct from o.total or o.total is null then return true; end if;
 if (select count(*) from public.payments where order_id=o.id)<>1
 or not exists(select 1 from public.payments where order_id=o.id and payment_status='confirmed'
 and payment_method=o.payment_method and amount=o.total and confirmed_at is not null) then return true; end if;
 if (select count(*) from public.sale_items where sale_id=s.id)<>(select count(*) from public.order_items where order_id=o.id)
 or not exists(select 1 from public.order_items where order_id=o.id)
 or exists(select 1 from public.order_items i where i.order_id=o.id and not exists(
  select 1 from public.sale_items si where si.sale_id=s.id and si.order_item_id=i.id
  and row(si.variant_id,si.selling_unit_id,si.product_name,si.brand_name,si.variant_name,si.size_label,si.unit_name,si.pieces_per_unit,si.quantity,si.unit_price)
  is not distinct from row(i.variant_id,i.selling_unit_id,i.product_name,i.brand_name,i.variant_name,i.size_label,i.unit_name,i.pieces_per_unit,i.quantity,i.unit_price))) then return true; end if;
 return false;
end; $$;

-- Preserve Phase 6.2 response shape. Completed matching payments are normal,
-- and returned deliveries display the cancellation reason.
do $patch$
declare d text; d2 text;
begin
 select pg_get_functiondef('gfh_private.order_workflow_snapshot(uuid,text)'::regprocedure) into d;
 d2:=replace(d,
 'select exists(select 1 from public.payments where order_id=o.id) or exists(select 1 from public.sales where order_id=o.id) into v_payment_review;',
 'v_payment_review:=gfh_private.order_financial_review_required(o.id);');
 if d2=d then raise exception 'GFH_EXPECTED_WORKFLOW_DEFINITION_NOT_FOUND'; end if;
 d:=d2;
 d2:=replace(d,
 'where order_id=o.id and action=''cancel'' order by version desc limit 1;',
 'where order_id=o.id and action in (''cancel'',''return_delivery'') order by version desc limit 1;');
 if d2=d then raise exception 'GFH_EXPECTED_CANCELLATION_DEFINITION_NOT_FOUND'; end if;
 execute d2;
end $patch$;

-- Check complete original allocations and batch reservation reconciliation.
create function gfh_private.order_allocations_valid(p_order_id uuid,p_state text)
returns boolean language sql set search_path='' as $$
 select exists(select 1 from public.order_items where order_id=p_order_id)
 and exists(select 1 from public.orders o where o.id=p_order_id and o.subtotal=(select coalesce(sum(i.line_total),0) from public.order_items i where i.order_id=o.id))
 and not exists(
   select 1 from public.order_items i where i.order_id=p_order_id and
   (i.total_pieces<>coalesce((select sum(a.quantity_pieces) from public.order_stock_allocations a where a.order_item_id=i.id and a.allocation_status=p_state),0)
    or exists(select 1 from public.order_stock_allocations a where a.order_item_id=i.id and a.allocation_status<>p_state))
 )
 and not exists(
  select 1 from public.stock_batches b where exists(
   select 1 from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id where i.order_id=p_order_id and a.batch_id=b.id)
  and b.quantity_reserved<>coalesce((select sum(a.quantity_pieces) from public.order_stock_allocations a where a.batch_id=b.id and a.allocation_status='reserved'),0)
 );
$$;

create function gfh_private.order_fulfillment_snapshot(p_order_id uuid,p_role text)
returns jsonb language plpgsql set search_path='' as $$
declare o public.orders%rowtype; v_workflow jsonb; v_actions text[]:=array[]::text[];
 v_last_action text; v_dispatch_at timestamptz; v_return_at timestamptz; v_failure jsonb;
 v_transit bigint; v_transit_expired boolean; v_review boolean:=false; v_financial boolean;
 v_state text; v_expected text; v_sale jsonb; v_payments jsonb; v_valid_quote boolean:=false;
begin
 select * into strict o from public.orders where id=p_order_id;
 v_workflow:=gfh_private.order_workflow_snapshot(o.id,p_role);
 v_financial:=(v_workflow->>'payment_review_required')::boolean;
 select action into v_last_action from gfh_private.order_workflow_events where order_id=o.id
 and action in ('dispatch_delivery','complete_delivery','record_delivery_failure','retry_delivery','return_delivery') order by version desc limit 1;
 select min(created_at) into v_dispatch_at from gfh_private.order_workflow_events where order_id=o.id and action='dispatch_delivery';
 select max(created_at) into v_return_at from gfh_private.order_workflow_events where order_id=o.id and action='return_delivery';
 select jsonb_build_object('at',created_at,'reason',case when p_role='admin' then payload->>'reason' else null end)
 into v_failure from gfh_private.order_workflow_events where order_id=o.id and action='record_delivery_failure' order by version desc limit 1;
 select coalesce(sum(a.quantity_pieces),0),coalesce(bool_or(b.expiration_date<=(clock_timestamp() at time zone 'Asia/Manila')::date),false)
 into v_transit,v_transit_expired
 from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id join public.stock_batches b on b.id=a.batch_id
 where i.order_id=o.id and a.allocation_status='dispatched';
 v_state:=case
  when o.fulfillment_method='pickup' then 'not_applicable'
  when o.status='out_for_delivery' and v_dispatch_at is not null and v_last_action='record_delivery_failure' then 'attempt_failed'
  when o.status='out_for_delivery' and v_dispatch_at is not null and v_last_action in ('dispatch_delivery','retry_delivery') then 'in_transit'
  when o.status='delivered' and v_last_action='complete_delivery' then 'delivered'
  when o.status='cancelled' and v_last_action='return_delivery' then 'returned'
  when o.status not in ('out_for_delivery','delivered') and v_last_action is null then 'not_dispatched'
  else 'review_required' end;
 v_expected:=case when o.status in ('completed','delivered') then 'fulfilled'
 when o.status='cancelled' and v_state='returned' then 'returned'
 when o.status='cancelled' then 'released'
 when o.status='out_for_delivery' then 'dispatched'
 else 'reserved' end;
 v_review:=v_state='review_required' or not gfh_private.order_allocations_valid(o.id,v_expected);
 if o.fulfillment_method='delivery' and o.status in ('confirmed','preparing','out_for_delivery','delivered') then
  v_valid_quote:=gfh_private.order_delivery_quote_valid(o.id);
  if not v_valid_quote then v_review:=true; end if;
 end if;
 if p_role='admin' and not v_review and not v_financial and o.total is not null and o.total>0 then
  if o.fulfillment_method='pickup' and o.status='ready_for_pickup' and o.payment_method='cash_on_pickup'
  and not (v_workflow->>'reservation_expired')::boolean then
   v_actions:=array_append(v_actions,'complete_pickup');
  elsif o.fulfillment_method='delivery' and o.payment_method='cash_on_delivery' then
   if o.status='preparing' and not (v_workflow->>'reservation_expired')::boolean then
    v_actions:=array_append(v_actions,'dispatch_delivery');
   elsif o.status='out_for_delivery' and v_state='in_transit' then
    v_actions:=array_append(v_actions,'record_delivery_failure');
    if not v_transit_expired then v_actions:=array_append(v_actions,'complete_delivery'); end if;
   elsif o.status='out_for_delivery' and v_state='attempt_failed' then
    v_actions:=array_append(v_actions,'return_delivery');
    if not v_transit_expired then v_actions:=array_append(v_actions,'retry_delivery'); end if;
   end if;
  end if;
 end if;
 select jsonb_build_object('id',s.id,'sale_number',s.sale_number,'subtotal',s.subtotal,'delivery_fee',s.delivery_fee,'total',s.total,'sales_channel',s.sales_channel,'created_at',s.created_at)
 into v_sale from public.sales s where s.order_id=o.id;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'payment_method',p.payment_method,'amount',p.amount,'payment_status',p.payment_status,'reference_number',p.reference_number,'confirmed_at',p.confirmed_at,'created_at',p.created_at) order by p.created_at,p.id),'[]'::jsonb)
 into v_payments from public.payments p where p.order_id=o.id;
 return jsonb_build_object('order_id',o.id,'version',(v_workflow->>'version')::int,'status',o.status,
 'fulfillment_method',o.fulfillment_method,'payment_method',o.payment_method,'subtotal',o.subtotal,'delivery_fee',o.delivery_fee,'total',o.total,
 'updated_at',o.updated_at,'delivery_state',v_state,'dispatched_at',v_dispatch_at,'returned_at',v_return_at,
 'last_delivery_failure',v_failure,'in_transit_pieces',v_transit,'transit_expired',v_transit_expired,
 'reservation_expired',(v_workflow->>'reservation_expired')::boolean,'inventory_review_required',v_review,
 'payment_review_required',v_financial,'sale',v_sale,'payments',v_payments,'allowed_actions',to_jsonb(v_actions));
end; $$;

create function gfh_private.get_order_fulfillment(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_role text:=gfh_private.order_workflow_actor(); v_id uuid;
begin
 select id into v_id from public.orders where id=p_order_id and (v_role='admin' or customer_id=auth.uid()) for share;
 if not found then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='42501'; end if;
 return gfh_private.order_fulfillment_snapshot(v_id,v_role);
end; $$;

create function gfh_private.advance_order_fulfillment(p_order_id uuid,p_request_id uuid,p_expected_version integer,p_action text,
 p_cash_received numeric default null,p_reason text default null,p_return_verified boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_role text:=gfh_private.order_workflow_actor();
 o public.orders%rowtype; e gfh_private.order_workflow_events%rowtype; v_payload jsonb;
 v_version integer; v_next text; v_expected text; v_reason text:=nullif(btrim(p_reason),'');
 v_event_id uuid:=gen_random_uuid(); v_at timestamptz; v_today date;
 v_fulfillment jsonb; v_move text; v_alloc_state text; b record; v_pieces bigint;
 v_sale_id uuid; v_sale_number text; v_payment_id uuid; v_is_completion boolean; v_is_reason boolean;
begin
 if v_role<>'admin' then raise exception 'GFH_WORKFLOW_ACCESS_DENIED' using errcode='42501'; end if;
 if p_order_id is null or p_request_id is null or p_expected_version is null or p_expected_version<0 or p_return_verified is null
 or p_action is null or p_action not in ('dispatch_delivery','complete_pickup','complete_delivery','record_delivery_failure','retry_delivery','return_delivery')
 then raise exception 'GFH_INVALID_FULFILLMENT_REQUEST' using errcode='22023'; end if;
 v_is_completion:=p_action in ('complete_pickup','complete_delivery');
 v_is_reason:=p_action in ('record_delivery_failure','return_delivery');
 if v_is_completion is distinct from (p_cash_received is not null) or v_is_reason is distinct from (v_reason is not null)
 or (p_reason is not null and not v_is_reason) or (p_action='return_delivery') is distinct from p_return_verified
 then raise exception 'GFH_INVALID_FULFILLMENT_REQUEST' using errcode='22023'; end if;
 if p_cash_received is not null and (p_cash_received::text in ('NaN','Infinity','-Infinity') or p_cash_received<=0
 or p_cash_received>9999999999.99 or p_cash_received<>round(p_cash_received,2)) then raise exception 'GFH_INVALID_CASH_AMOUNT' using errcode='22023'; end if;
 if v_reason is not null and (length(v_reason)>500 or v_reason ~ '[[:cntrl:]]') then raise exception 'GFH_INVALID_FULFILLMENT_REASON' using errcode='22023'; end if;
 select * into o from public.orders where id=p_order_id for update;
 if not found then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='42501'; end if;
 v_payload:=jsonb_build_object('action',p_action,'expected_version',p_expected_version,'cash_received',p_cash_received,'reason',v_reason,'return_verified',p_return_verified);
 select * into e from gfh_private.order_workflow_events where order_id=o.id and actor_id=v_uid and request_id=p_request_id;
 if found then
  if e.payload is distinct from v_payload or e.actor_role<>v_role then raise exception 'GFH_WORKFLOW_REQUEST_CONFLICT' using errcode='22023'; end if;
  return jsonb_build_object('replayed',true,'event_id',e.id,'applied_version',e.version,'action',e.action,'fulfillment',gfh_private.order_fulfillment_snapshot(o.id,v_role));
 end if;
 select coalesce(max(version),0) into v_version from gfh_private.order_workflow_events where order_id=o.id;
 if p_expected_version<>v_version then raise exception 'GFH_WORKFLOW_CHANGED' using errcode='P0001'; end if;
 if gfh_private.order_financial_review_required(o.id) then raise exception 'GFH_PAYMENT_REVIEW_REQUIRED' using errcode='P0001'; end if;
 -- Lock batches in the same deterministic order used by checkout and cancellation.
 perform 1 from public.stock_batches sb where exists(
  select 1 from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id
  where i.order_id=o.id and a.batch_id=sb.id)
 order by sb.variant_id,sb.expiration_date nulls last,sb.received_at,sb.id for update of sb;
 v_fulfillment:=gfh_private.order_fulfillment_snapshot(o.id,v_role);
 if (v_fulfillment->>'inventory_review_required')::boolean then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
 if p_action in ('dispatch_delivery','complete_pickup') and (v_fulfillment->>'reservation_expired')::boolean then
  raise exception 'GFH_RESERVED_STOCK_EXPIRED' using errcode='P0001'; end if;
 if p_action in ('complete_delivery','retry_delivery') and (v_fulfillment->>'transit_expired')::boolean then
  raise exception 'GFH_TRANSIT_STOCK_EXPIRED' using errcode='P0001'; end if;
 if not (v_fulfillment->'allowed_actions' ? p_action) then raise exception 'GFH_INVALID_ORDER_TRANSITION' using errcode='22023'; end if;
 if v_is_completion and p_cash_received is distinct from o.total then raise exception 'GFH_CASH_AMOUNT_MISMATCH' using errcode='22023'; end if;
 v_expected:=case when p_action in ('dispatch_delivery','complete_pickup') then 'reserved' else 'dispatched' end;
 if not gfh_private.order_allocations_valid(o.id,v_expected) then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
 v_at:=clock_timestamp(); v_today:=(v_at at time zone 'Asia/Manila')::date;
 if p_action in ('dispatch_delivery','complete_pickup','complete_delivery','retry_delivery') and exists(
  select 1 from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id join public.stock_batches sb on sb.id=a.batch_id
  where i.order_id=o.id and sb.expiration_date<=v_today
 ) then
  if v_expected='reserved' then raise exception 'GFH_RESERVED_STOCK_EXPIRED' using errcode='P0001';
  else raise exception 'GFH_TRANSIT_STOCK_EXPIRED' using errcode='P0001'; end if;
 end if;
 v_next:=case p_action when 'dispatch_delivery' then 'out_for_delivery' when 'complete_pickup' then 'completed'
  when 'complete_delivery' then 'delivered' when 'return_delivery' then 'cancelled' else o.status end;
 v_move:=case p_action when 'dispatch_delivery' then 'dispatch' when 'complete_pickup' then 'sale' when 'return_delivery' then 'return' else null end;
 v_alloc_state:=case p_action when 'dispatch_delivery' then 'dispatched' when 'complete_pickup' then 'fulfilled'
 when 'complete_delivery' then 'fulfilled' when 'return_delivery' then 'returned' else null end;
 insert into gfh_private.order_workflow_events(id,order_id,version,actor_id,actor_role,request_id,action,payload,from_status,to_status,created_at)
 values(v_event_id,o.id,v_version+1,v_uid,'admin',p_request_id,p_action,v_payload,o.status,v_next,v_at);
 if v_move is not null then
  for b in select sb.id,sb.quantity_on_hand,sb.quantity_reserved from public.stock_batches sb where exists(
   select 1 from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id where i.order_id=o.id and a.batch_id=sb.id)
  order by sb.variant_id,sb.expiration_date nulls last,sb.received_at,sb.id loop
   select sum(a.quantity_pieces) into v_pieces from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id
   where i.order_id=o.id and a.batch_id=b.id and a.allocation_status=v_expected;
   if v_pieces is null or v_pieces<=0 or v_pieces>2147483647 then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
   if v_move='return' then
    if b.quantity_on_hand::bigint+v_pieces>2147483647 then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
    update public.stock_batches set quantity_on_hand=quantity_on_hand+v_pieces::int where id=b.id;
    insert into public.stock_movements(batch_id,movement_type,quantity_change,reserved_change,remarks,performed_by,created_at,order_id,workflow_event_id)
    values(b.id,'return',v_pieces::int,0,'Verified full physical delivery return: '||o.order_number,v_uid,v_at,o.id,v_event_id);
   else
    if b.quantity_reserved<v_pieces or b.quantity_on_hand<v_pieces then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
    update public.stock_batches set quantity_on_hand=quantity_on_hand-v_pieces::int,quantity_reserved=quantity_reserved-v_pieces::int where id=b.id;
    insert into public.stock_movements(batch_id,movement_type,quantity_change,reserved_change,remarks,performed_by,created_at,order_id,workflow_event_id)
    values(b.id,v_move,-v_pieces::int,-v_pieces::int,'Order '||o.order_number,v_uid,v_at,o.id,v_event_id);
   end if;
  end loop;
 end if;
 if v_alloc_state is not null then
  update public.order_stock_allocations a set allocation_status=v_alloc_state from public.order_items i
  where i.id=a.order_item_id and i.order_id=o.id and a.allocation_status=v_expected;
 end if;
 if v_is_completion then
  insert into public.sales(order_id,sales_channel,customer_name,processed_by,subtotal,delivery_fee,created_at)
  values(o.id,'online',o.customer_name,v_uid,o.subtotal,o.delivery_fee,v_at) returning id,sale_number into v_sale_id,v_sale_number;
  insert into public.sale_items(sale_id,order_item_id,variant_id,selling_unit_id,product_name,brand_name,variant_name,size_label,unit_name,pieces_per_unit,quantity,unit_price,created_at)
  select v_sale_id,i.id,i.variant_id,i.selling_unit_id,i.product_name,i.brand_name,i.variant_name,i.size_label,i.unit_name,i.pieces_per_unit,i.quantity,i.unit_price,v_at
  from public.order_items i where i.order_id=o.id;
  insert into public.payments(order_id,payment_method,amount,payment_status,reference_number,confirmed_at,created_at)
  values(o.id,o.payment_method,o.total,'confirmed','CASH-'||upper(gen_random_uuid()::text),v_at,v_at) returning id into v_payment_id;
 end if;
 update public.orders set status=v_next,updated_at=v_at where id=o.id;
 if v_next<>o.status then insert into public.order_status_history(order_id,status,created_at) values(o.id,v_next,v_at); end if;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details,created_at)
 values(v_uid,'order_'||p_action,'order',o.id,'Order fulfillment: '||p_action,
 jsonb_build_object('version',v_version+1,'event_id',v_event_id,'request_id',p_request_id,'from_status',o.status,'to_status',v_next,
 'sale_id',v_sale_id,'sale_number',v_sale_number,'payment_id',v_payment_id,'cash_received',p_cash_received,'reason',v_reason,'return_verified',p_return_verified),v_at);
 if v_alloc_state is not null and not gfh_private.order_allocations_valid(o.id,v_alloc_state) then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
 if v_is_completion and gfh_private.order_financial_review_required(o.id) then raise exception 'GFH_PAYMENT_REVIEW_REQUIRED' using errcode='P0001'; end if;
 return jsonb_build_object('replayed',false,'event_id',v_event_id,'applied_version',v_version+1,'action',p_action,'fulfillment',gfh_private.order_fulfillment_snapshot(o.id,v_role));
end; $$;

create function gfh_private.admin_fulfillment_overview()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_role text:=gfh_private.order_workflow_actor(); v_result jsonb;
begin
 if v_role<>'admin' then raise exception 'GFH_WORKFLOW_ACCESS_DENIED' using errcode='42501'; end if;
 select jsonb_build_object(
 'as_of',clock_timestamp(),'timezone','Asia/Manila',
 'in_transit_pieces',(select coalesce(sum(quantity_pieces),0) from public.order_stock_allocations where allocation_status='dispatched'),
 'expired_in_transit_pieces',(select coalesce(sum(a.quantity_pieces),0) from public.order_stock_allocations a join public.stock_batches b on b.id=a.batch_id where a.allocation_status='dispatched' and b.expiration_date<=(clock_timestamp() at time zone 'Asia/Manila')::date),
 'out_for_delivery_orders',(select count(*) from public.orders where status='out_for_delivery'),
 'failed_delivery_orders',(select count(*) from public.orders o where o.status='out_for_delivery' and (select e.action from gfh_private.order_workflow_events e where e.order_id=o.id and e.action in ('dispatch_delivery','record_delivery_failure','retry_delivery','complete_delivery','return_delivery') order by e.version desc limit 1)='record_delivery_failure')
 ) into v_result;
 return v_result;
end; $$;

create function public.get_order_fulfillment(p_order_id uuid)
returns jsonb language sql security invoker set search_path='' as $$ select gfh_private.get_order_fulfillment(p_order_id); $$;
create function public.advance_order_fulfillment(p_order_id uuid,p_request_id uuid,p_expected_version integer,p_action text,p_cash_received numeric default null,p_reason text default null,p_return_verified boolean default false)
returns jsonb language sql security invoker set search_path='' as $$ select gfh_private.advance_order_fulfillment(p_order_id,p_request_id,p_expected_version,p_action,p_cash_received,p_reason,p_return_verified); $$;
create function public.admin_fulfillment_overview()
returns jsonb language sql security invoker set search_path='' as $$ select gfh_private.admin_fulfillment_overview(); $$;
revoke all on function gfh_private.order_delivery_quote_valid(uuid),gfh_private.order_financial_review_required(uuid),
gfh_private.order_allocations_valid(uuid,text),gfh_private.order_fulfillment_snapshot(uuid,text),
gfh_private.get_order_fulfillment(uuid),gfh_private.advance_order_fulfillment(uuid,uuid,integer,text,numeric,text,boolean),
gfh_private.admin_fulfillment_overview(),public.get_order_fulfillment(uuid),public.advance_order_fulfillment(uuid,uuid,integer,text,numeric,text,boolean),
public.admin_fulfillment_overview() from public,anon,authenticated,service_role;
grant execute on function gfh_private.get_order_fulfillment(uuid),gfh_private.advance_order_fulfillment(uuid,uuid,integer,text,numeric,text,boolean),gfh_private.admin_fulfillment_overview(),
public.get_order_fulfillment(uuid),public.advance_order_fulfillment(uuid,uuid,integer,text,numeric,text,boolean),public.admin_fulfillment_overview() to authenticated;
notify pgrst,'reload schema';
