create table gfh_private.order_workflow_events (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.orders(id),
 version integer not null check(version>0),
 actor_id uuid not null,
 actor_role text not null check(actor_role in ('admin','customer')),
 request_id uuid not null,
 action text not null check(action in ('quote_delivery','accept_delivery_quote','confirm_pickup','start_preparing','ready_for_pickup','cancel')),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 from_status text not null,
 to_status text not null,
 quote_expires_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 unique(order_id,version),
 unique(order_id,actor_id,request_id),
 check((action='quote_delivery')=(quote_expires_at is not null))
);
alter table gfh_private.order_workflow_events enable row level security;
revoke all on table gfh_private.order_workflow_events from public,anon,authenticated,service_role;

create function gfh_private.order_workflow_actor()
returns text language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_role text; v_session text:=auth.jwt()->>'session_id';
begin
 if pg_catalog.current_setting('role',true) is distinct from 'authenticated' or v_uid is null then
   raise exception 'GFH_AUTH_REQUIRED' using errcode='42501';
 end if;
 select r.role into v_role from auth.users u join public.user_roles r on r.user_id=u.id
 where u.id=v_uid and r.role in ('admin','customer') and u.email_confirmed_at is not null
 and nullif(btrim(u.email),'') is not null and not u.is_anonymous and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now()) for share of u,r;
 if not found then raise exception 'GFH_WORKFLOW_ACCESS_DENIED' using errcode='42501'; end if;
 if v_session is null or v_session !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 perform 1 from auth.sessions s where s.id=v_session::uuid and s.user_id=v_uid
 and (s.not_after is null or s.not_after>clock_timestamp()) for key share of s;
 if not found then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 return v_role;
end; $$;

create function gfh_private.order_workflow_snapshot(p_order_id uuid,p_role text)
returns jsonb language plpgsql set search_path='' as $$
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
 select exists(select 1 from public.payments where order_id=o.id) or exists(select 1 from public.sales where order_id=o.id) into v_payment_review;
 select payload->>'reason' into v_reason from gfh_private.order_workflow_events where order_id=o.id and action='cancel' order by version desc limit 1;
 if not v_payment_review then
  if p_role='admin' then
   if o.status in ('pending_confirmation','confirmed','preparing','ready_for_pickup') then v_actions:=array_append(v_actions,'cancel'); end if;
   if not v_expired then
    if o.status='pending_confirmation' then
     if o.fulfillment_method='pickup' then v_actions:=array_append(v_actions,'confirm_pickup');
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
end; $$;

create function gfh_private.get_order_workflow(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_role text:=gfh_private.order_workflow_actor(); v_id uuid;
begin
 select id into v_id from public.orders where id=p_order_id and (v_role='admin' or customer_id=auth.uid()) for share;
 if not found then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='42501'; end if;
 return gfh_private.order_workflow_snapshot(v_id,v_role);
end; $$;

create function gfh_private.advance_order_workflow(p_order_id uuid,p_request_id uuid,p_expected_version integer,p_action text,
 p_delivery_fee numeric default null,p_quote_id uuid default null,p_reason text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_role text:=gfh_private.order_workflow_actor();
 o public.orders%rowtype; e gfh_private.order_workflow_events%rowtype; q gfh_private.order_workflow_events%rowtype;
 v_payload jsonb; v_version integer; v_next_status text; v_fee numeric; v_reason text:=nullif(btrim(p_reason),'');
 v_expiry timestamptz; v_event_id uuid:=gen_random_uuid(); b record; v_batch_reserved bigint; v_total_reserved bigint;
begin
 if p_order_id is null or p_request_id is null or p_expected_version is null or p_expected_version<0
 or p_action is null or p_action not in ('quote_delivery','accept_delivery_quote','confirm_pickup','start_preparing','ready_for_pickup','cancel') then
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
 elsif p_action='confirm_pickup' then
  if o.fulfillment_method<>'pickup' or o.status<>'pending_confirmation' then raise exception 'GFH_INVALID_ORDER_TRANSITION' using errcode='22023'; end if;
  v_next_status:='confirmed';
 elsif p_action='start_preparing' then
  if o.status<>'confirmed' or o.delivery_fee is null then raise exception 'GFH_INVALID_ORDER_TRANSITION' using errcode='22023'; end if;
  if o.fulfillment_method='delivery' and not exists(select 1 from gfh_private.order_workflow_events where order_id=o.id and action='accept_delivery_quote') then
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
end; $$;

create function public.get_order_workflow(p_order_id uuid)
returns jsonb language sql security invoker set search_path='' as $$ select gfh_private.get_order_workflow(p_order_id); $$;
create function public.advance_order_workflow(p_order_id uuid,p_request_id uuid,p_expected_version integer,p_action text,
 p_delivery_fee numeric default null,p_quote_id uuid default null,p_reason text default null)
returns jsonb language sql security invoker set search_path='' as $$ select gfh_private.advance_order_workflow(p_order_id,p_request_id,p_expected_version,p_action,p_delivery_fee,p_quote_id,p_reason); $$;
revoke all on function gfh_private.order_workflow_actor(),gfh_private.order_workflow_snapshot(uuid,text),gfh_private.get_order_workflow(uuid),
 gfh_private.advance_order_workflow(uuid,uuid,integer,text,numeric,uuid,text),public.get_order_workflow(uuid),
 public.advance_order_workflow(uuid,uuid,integer,text,numeric,uuid,text) from public,anon,authenticated,service_role;
grant execute on function gfh_private.get_order_workflow(uuid),gfh_private.advance_order_workflow(uuid,uuid,integer,text,numeric,uuid,text),
 public.get_order_workflow(uuid),public.advance_order_workflow(uuid,uuid,integer,text,numeric,uuid,text) to authenticated;
notify pgrst,'reload schema';