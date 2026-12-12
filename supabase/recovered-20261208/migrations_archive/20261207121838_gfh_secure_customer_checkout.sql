-- GFH Corp: secure wholesale checkout, cash payment methods only.
-- Hosted migration name: gfh_secure_customer_checkout.
-- All amounts come from catalog records; the client supplies price expectations only.
-- Lock order for future stock writers: selling units -> variants -> parents ->
-- batches ordered by (variant_id, expiration_date NULLS LAST, received_at, id).

alter table public.orders add column delivery_address_snapshot jsonb;
comment on column public.orders.delivery_address_snapshot is
  'Immutable delivery recipient/address snapshot captured at checkout; null for pickup.';

create table gfh_private.checkout_requests (
  customer_id uuid not null references public.profiles(id),
  request_id uuid not null,
  request_payload jsonb not null check (jsonb_typeof(request_payload) = 'object'),
  order_id uuid unique references public.orders(id),
  created_at timestamptz not null default now(),
  primary key (customer_id, request_id)
);
alter table gfh_private.checkout_requests enable row level security;
revoke all on table gfh_private.checkout_requests from public, anon, authenticated;

create index stock_batches_checkout_order_idx on public.stock_batches
  (variant_id, expiration_date, received_at, id);

create function gfh_private.checkout_customer_id()
returns uuid language plpgsql volatile security definer set search_path = ''
as $function$
declare v_uid uuid := auth.uid();
begin
  if pg_catalog.current_setting('role', true) is distinct from 'authenticated' or v_uid is null then
    raise exception 'GFH_AUTH_REQUIRED' using errcode = '42501';
  end if;
  perform 1 from auth.users u join public.user_roles r on r.user_id = u.id
  where u.id = v_uid and r.role = 'customer'
    and u.email_confirmed_at is not null and nullif(btrim(u.email), '') is not null
    and not u.is_anonymous and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= pg_catalog.now())
  for share of u, r;
  if not found then
    raise exception 'GFH_CUSTOMER_REQUIRED' using errcode = '42501';
  end if;
  return v_uid;
end;
$function$;

create function gfh_private.normalize_checkout_address(p_address jsonb)
returns jsonb language plpgsql immutable security invoker set search_path = ''
as $function$
declare v_result jsonb := '{}'::jsonb; v_key text; v_value text; v_limit integer;
begin
  if p_address is null or jsonb_typeof(p_address) <> 'object'
    or pg_catalog.octet_length(p_address::text) > 12000
    or (p_address - array['recipient_name','phone','province','city','barangay','street','zip_code','landmark']) <> '{}'::jsonb then
    raise exception 'GFH_INVALID_ADDRESS' using errcode = '22023';
  end if;
  foreach v_key in array array['recipient_name','phone','province','city','barangay','street','zip_code','landmark'] loop
    if v_key = 'landmark' and (not (p_address ? v_key) or p_address->v_key = 'null'::jsonb) then
      v_result := v_result || jsonb_build_object(v_key, null);
      continue;
    end if;
    if jsonb_typeof(p_address->v_key) is distinct from 'string' then
      raise exception 'GFH_INVALID_ADDRESS' using errcode = '22023', detail = v_key;
    end if;
    v_value := btrim(p_address->>v_key);
    v_limit := case v_key when 'street' then 500 when 'landmark' then 300 when 'zip_code' then 20 when 'phone' then 13 else 150 end;
    if (v_key <> 'landmark' and v_value = '') or length(v_value) > v_limit
      or v_value ~ '[[:cntrl:]]' then
      raise exception 'GFH_INVALID_ADDRESS' using errcode = '22023', detail = v_key;
    end if;
    if v_key = 'phone' and v_value !~ '^\+639[0-9]{9}$' then
      raise exception 'GFH_INVALID_ADDRESS' using errcode = '22023', detail = 'phone';
    end if;
    v_result := v_result || jsonb_build_object(v_key, nullif(v_value, ''));
  end loop;
  return v_result;
end;
$function$;

create function gfh_private.customer_order_result(p_order_id uuid, p_customer_id uuid, p_replayed boolean)
returns jsonb language sql stable security invoker set search_path = ''
as $function$
  select jsonb_build_object(
    'order', to_jsonb(o),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.id)
                      from public.order_items i where i.order_id = o.id), '[]'::jsonb),
    'status_history', coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at,h.id)
                               from public.order_status_history h where h.order_id=o.id), '[]'::jsonb),
    'replayed', p_replayed)
  from public.orders o where o.id=p_order_id and o.customer_id=p_customer_id;
$function$;

create function gfh_private.place_customer_order(
  p_request_id uuid,
  p_items jsonb,
  p_fulfillment_method text,
  p_payment_method text,
  p_delivery_address jsonb default null,
  p_notes text default null,
  p_address_id uuid default null
)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $function$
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
      v_address := gfh_private.normalize_checkout_address(p_delivery_address);
    end if;
  end if;
  v_request := jsonb_build_object('version',1,'items',v_normalized_items,
    'fulfillment_method',v_fulfillment,'payment_method',v_payment,
    'address_id',p_address_id,'delivery_address',v_address,'notes',v_notes);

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
  where s.is_active and s.is_online_enabled and s.unit_name in ('pack','box','case') and s.pieces_per_unit>1
    and v.is_active and p.is_active and c.is_active and br.is_active;
  if v_lines is null or jsonb_array_length(v_lines) <> jsonb_array_length(v_normalized_items) then
    raise exception 'GFH_ITEM_UNAVAILABLE' using errcode = '22023';
  end if;
  for v_line in select * from jsonb_to_recordset(v_lines) as l(selling_unit_id uuid,unit_price numeric,expected_unit_price numeric,quantity integer) loop
    if v_line.unit_price <> v_line.expected_unit_price then
      raise exception 'GFH_PRICE_CHANGED' using errcode = '22023', detail = v_line.selling_unit_id::text;
    end if;
    v_subtotal := v_subtotal + v_line.unit_price*v_line.quantity;
    if v_subtotal > 9999999999.99 then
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
    case when v_fulfillment='pickup' then 0::numeric else null end,v_notes)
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

create function public.place_customer_order(
  p_request_id uuid,p_items jsonb,p_fulfillment_method text,p_payment_method text,
  p_delivery_address jsonb default null,p_notes text default null,p_address_id uuid default null
)
returns jsonb language sql volatile security invoker set search_path = ''
as $function$
  select gfh_private.place_customer_order(p_request_id,p_items,p_fulfillment_method,p_payment_method,p_delivery_address,p_notes,p_address_id);
$function$;

create function gfh_private.get_customer_order(p_order_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $function$
declare v_uid uuid; v_result jsonb;
begin
  v_uid := gfh_private.checkout_customer_id();
  v_result := gfh_private.customer_order_result(p_order_id,v_uid,false);
  if v_result is null then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='42501'; end if;
  return v_result;
end;
$function$;

create function public.get_customer_order(p_order_id uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $function$ select gfh_private.get_customer_order(p_order_id); $function$;

create function gfh_private.get_customer_order_by_request(p_request_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $function$
declare v_uid uuid; v_order_id uuid;
begin
  v_uid := gfh_private.checkout_customer_id();
  select order_id into v_order_id from gfh_private.checkout_requests where customer_id=v_uid and request_id=p_request_id;
  if v_order_id is null then return jsonb_build_object('found',false); end if;
  return gfh_private.customer_order_result(v_order_id,v_uid,true)||jsonb_build_object('found',true);
end;
$function$;

create function public.get_customer_order_by_request(p_request_id uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $function$ select gfh_private.get_customer_order_by_request(p_request_id); $function$;

-- Trusted backend maintenance only. No customer cancellation permission is added.
create function gfh_private.cancel_pending_order(p_order_id uuid,p_reason text default 'Cancelled by authorized operator')
returns jsonb language plpgsql volatile security definer set search_path = ''
as $function$
declare v_order public.orders%rowtype; v_batch record; v_reserved bigint;
begin
  if p_reason is null or btrim(p_reason)='' or length(p_reason)>500 then
    raise exception 'GFH_INVALID_CANCELLATION_REASON' using errcode='22023';
  end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='22023'; end if;
  if v_order.status='cancelled' then return gfh_private.customer_order_result(v_order.id,v_order.customer_id,true); end if;
  if v_order.status<>'pending_confirmation' then raise exception 'GFH_ORDER_NOT_PENDING' using errcode='22023'; end if;
  for v_batch in select b.id from public.stock_batches b where exists(
    select 1 from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id
    where i.order_id=p_order_id and a.batch_id=b.id and a.allocation_status='reserved')
    order by b.variant_id,b.expiration_date nulls last,b.received_at,b.id for update of b loop
    select sum(a.quantity_pieces)::bigint into v_reserved from public.order_stock_allocations a
      join public.order_items i on i.id=a.order_item_id where i.order_id=p_order_id and a.batch_id=v_batch.id and a.allocation_status='reserved';
    update public.stock_batches set quantity_reserved=quantity_reserved-v_reserved::integer
      where id=v_batch.id and quantity_reserved>=v_reserved;
    if not found then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
    update public.order_stock_allocations a set allocation_status='released'
      from public.order_items i where i.id=a.order_item_id and i.order_id=p_order_id and a.batch_id=v_batch.id and a.allocation_status='reserved';
    insert into public.stock_movements(batch_id,movement_type,quantity_change,reserved_change,remarks)
      values(v_batch.id,'release',0,-v_reserved::integer,'Order '||p_order_id::text||': '||btrim(p_reason));
  end loop;
  update public.orders set status='cancelled',updated_at=pg_catalog.now() where id=p_order_id;
  insert into public.order_status_history(order_id,status) values(p_order_id,'cancelled');
  return gfh_private.customer_order_result(v_order.id,v_order.customer_id,false);
end;
$function$;

-- Revoke default function EXECUTE before granting the exact public entry points.
revoke all on function gfh_private.checkout_customer_id() from public,anon,authenticated;
revoke all on function gfh_private.normalize_checkout_address(jsonb) from public,anon,authenticated;
revoke all on function gfh_private.customer_order_result(uuid,uuid,boolean) from public,anon,authenticated;
revoke all on function gfh_private.place_customer_order(uuid,jsonb,text,text,jsonb,text,uuid) from public,anon,authenticated;
revoke all on function public.place_customer_order(uuid,jsonb,text,text,jsonb,text,uuid) from public,anon,authenticated;
revoke all on function gfh_private.get_customer_order(uuid) from public,anon,authenticated;
revoke all on function public.get_customer_order(uuid) from public,anon,authenticated;
revoke all on function gfh_private.get_customer_order_by_request(uuid) from public,anon,authenticated;
revoke all on function public.get_customer_order_by_request(uuid) from public,anon,authenticated;
revoke all on function gfh_private.cancel_pending_order(uuid,text) from public,anon,authenticated;

grant usage on schema gfh_private to authenticated;
grant execute on function gfh_private.place_customer_order(uuid,jsonb,text,text,jsonb,text,uuid) to authenticated;
grant execute on function public.place_customer_order(uuid,jsonb,text,text,jsonb,text,uuid) to authenticated;
grant execute on function gfh_private.get_customer_order(uuid) to authenticated;
grant execute on function public.get_customer_order(uuid) to authenticated;
grant execute on function gfh_private.get_customer_order_by_request(uuid) to authenticated;
grant execute on function public.get_customer_order_by_request(uuid) to authenticated;
grant usage on schema gfh_private to service_role;
grant execute on function gfh_private.cancel_pending_order(uuid,text) to service_role;

comment on function public.place_customer_order(uuid,jsonb,text,text,jsonb,text,uuid) is
  'Authenticated customer checkout: atomic stock reservation, database pricing, per-customer idempotency. Cash on pickup/delivery only.';
comment on function public.get_customer_order_by_request(uuid) is
  'Recover an uncertain checkout response. found=false is not proof that an in-flight transaction will not commit; retry the same request key and payload.';
comment on function gfh_private.cancel_pending_order(uuid,text) is
  'Trusted operator/service-role maintenance only: cancel a pending order and release its reservations once. Not a customer API.';

notify pgrst, 'reload schema';
