-- GFH Corp schema-only recovery candidate. Fresh Supabase project ONLY.
-- Apply as postgres, in one transaction, after review and isolated restore validation.
-- No business records or authentication users are copied.
-- Managed auth/storage schemas must already exist.
DO $guard$
BEGIN
 IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Run as postgres'; END IF;
 IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='gfh_private')
 OR to_regclass('public.profiles') IS NOT NULL
 OR to_regclass('public.products') IS NOT NULL
 THEN RAISE EXCEPTION 'Refusing to apply to an existing GFH installation'; END IF;
 IF to_regclass('auth.users') IS NULL OR to_regclass('auth.sessions') IS NULL
 OR to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL
 THEN RAISE EXCEPTION 'A fresh initialized Supabase database is required'; END IF;
END $guard$;
SET LOCAL search_path = pg_catalog;
SET LOCAL check_function_bodies = false;
CREATE SCHEMA gfh_private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA gfh_private FROM PUBLIC, anon, authenticated, service_role;


CREATE TABLE gfh_private.admin_mutation_requests (
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  payload jsonb NOT NULL,
  result jsonb,
  created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE gfh_private.checkout_requests (
  customer_id uuid NOT NULL,
  request_id uuid NOT NULL,
  request_payload jsonb NOT NULL,
  order_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE gfh_private.order_workflow_events (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  order_id uuid NOT NULL,
  version integer NOT NULL,
  actor_id uuid NOT NULL,
  actor_role text NOT NULL,
  request_id uuid NOT NULL,
  action text NOT NULL,
  payload jsonb NOT NULL,
  from_status text NOT NULL,
  to_status text NOT NULL,
  quote_expires_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE gfh_private.pos_cash_receipts (
  sale_id uuid NOT NULL,
  sales_channel text DEFAULT 'walk_in'::text NOT NULL,
  payment_id uuid NOT NULL,
  operator_name text NOT NULL,
  cash_received numeric(12,2) NOT NULL,
  change_given numeric(12,2) NOT NULL,
  created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE gfh_private.staff_accounts (
  id uuid NOT NULL,
  email text NOT NULL,
  display_name text NOT NULL,
  user_id uuid,
  status text DEFAULT 'invited'::text NOT NULL,
  row_version bigint DEFAULT 1 NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  activated_at timestamp with time zone,
  status_reason text,
  access_since timestamp with time zone
);

CREATE TABLE public.activity_logs (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  performed_by uuid,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  description text,
  details jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.addresses (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  label text DEFAULT 'Home'::text NOT NULL,
  recipient_name text NOT NULL,
  phone text NOT NULL,
  province text NOT NULL,
  city text NOT NULL,
  barangay text NOT NULL,
  street text NOT NULL,
  zip_code text NOT NULL,
  landmark text,
  is_default boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.brands (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  row_version bigint DEFAULT 1 NOT NULL
);

CREATE TABLE public.categories (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  sort_order integer DEFAULT 0 NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  row_version bigint DEFAULT 1 NOT NULL
);

CREATE TABLE public.order_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  order_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  selling_unit_id uuid NOT NULL,
  product_name text NOT NULL,
  brand_name text NOT NULL,
  variant_name text,
  size_label text,
  unit_name text NOT NULL,
  pieces_per_unit integer NOT NULL,
  quantity integer NOT NULL,
  unit_price numeric(12,2) NOT NULL,
  total_pieces bigint GENERATED ALWAYS AS (((quantity)::bigint * pieces_per_unit)) STORED,
  line_total numeric(12,2) GENERATED ALWAYS AS (((quantity)::numeric * unit_price)) STORED,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.order_status_history (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  order_id uuid NOT NULL,
  status text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.order_stock_allocations (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  order_item_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  quantity_pieces integer NOT NULL,
  allocation_status text DEFAULT 'reserved'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.orders (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  order_number text DEFAULT ('GFH-'::text || upper((gen_random_uuid())::text)) NOT NULL,
  customer_id uuid NOT NULL,
  customer_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  fulfillment_method text NOT NULL,
  delivery_address text,
  payment_method text NOT NULL,
  status text DEFAULT 'pending_confirmation'::text NOT NULL,
  subtotal numeric(12,2) NOT NULL,
  delivery_fee numeric(12,2),
  total numeric(12,2) GENERATED ALWAYS AS ((subtotal + delivery_fee)) STORED,
  notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  delivery_address_snapshot jsonb
);

CREATE TABLE public.payments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  order_id uuid,
  sale_id uuid,
  sale_channel text DEFAULT 'walk_in'::text NOT NULL,
  payment_method text NOT NULL,
  amount numeric(12,2) NOT NULL,
  payment_status text DEFAULT 'pending'::text NOT NULL,
  reference_number text,
  confirmed_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.product_variants (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  product_id uuid NOT NULL,
  sku text NOT NULL,
  variant_name text DEFAULT 'Standard'::text NOT NULL,
  size_label text,
  image_path text,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  row_version bigint DEFAULT 1 NOT NULL
);

CREATE TABLE public.products (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  category_id uuid NOT NULL,
  brand_id uuid NOT NULL,
  name text NOT NULL,
  description text,
  image_path text,
  is_active boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  row_version bigint DEFAULT 1 NOT NULL
);

CREATE TABLE public.profiles (
  id uuid NOT NULL,
  first_name text DEFAULT ''::text NOT NULL,
  last_name text DEFAULT ''::text NOT NULL,
  phone text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.purchase_order_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  purchase_order_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  unit_name text NOT NULL,
  pieces_per_unit integer NOT NULL,
  quantity integer NOT NULL,
  unit_cost numeric(12,2) NOT NULL,
  total_pieces bigint GENERATED ALWAYS AS (((quantity)::bigint * pieces_per_unit)) STORED,
  line_total numeric(12,2) GENERATED ALWAYS AS (((quantity)::numeric * unit_cost)) STORED,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  selling_unit_id uuid NOT NULL,
  product_name text NOT NULL,
  brand_name text NOT NULL,
  sku text NOT NULL,
  variant_name text NOT NULL,
  size_label text
);

CREATE TABLE public.purchase_orders (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  purchase_order_number text DEFAULT ('PO-'::text || upper((gen_random_uuid())::text)) NOT NULL,
  supplier_id uuid NOT NULL,
  supplier_reference text,
  created_by uuid NOT NULL,
  status text DEFAULT 'draft'::text NOT NULL,
  ordered_at timestamp with time zone,
  expected_delivery_date date,
  notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  row_version bigint DEFAULT 1 NOT NULL,
  supplier_snapshot jsonb NOT NULL,
  closure_reason text,
  closed_at timestamp with time zone
);

CREATE TABLE public.purchase_receipt_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  receipt_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  purchase_order_item_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  quantity integer NOT NULL,
  unit_cost numeric(12,2) NOT NULL,
  pieces_per_unit integer NOT NULL,
  total_pieces bigint GENERATED ALWAYS AS (((quantity)::bigint * pieces_per_unit)) STORED,
  line_total numeric(12,2) GENERATED ALWAYS AS (((quantity)::numeric * unit_cost)) STORED
);

CREATE TABLE public.purchase_receipts (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  purchase_order_id uuid NOT NULL,
  receipt_number text DEFAULT ('GRN-'::text || upper((gen_random_uuid())::text)) NOT NULL,
  supplier_delivery_reference text,
  notes text,
  received_by uuid NOT NULL,
  received_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE public.sale_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  sale_id uuid NOT NULL,
  order_item_id uuid,
  variant_id uuid NOT NULL,
  selling_unit_id uuid NOT NULL,
  product_name text NOT NULL,
  brand_name text NOT NULL,
  variant_name text,
  size_label text,
  unit_name text NOT NULL,
  pieces_per_unit integer NOT NULL,
  quantity integer NOT NULL,
  unit_price numeric(12,2) NOT NULL,
  total_pieces bigint GENERATED ALWAYS AS (((quantity)::bigint * pieces_per_unit)) STORED,
  line_total numeric(12,2) GENERATED ALWAYS AS (((quantity)::numeric * unit_price)) STORED,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.sale_stock_allocations (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  sale_item_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  quantity_pieces integer NOT NULL,
  purchase_unit_cost numeric(12,2),
  purchase_pieces_per_unit integer,
  created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE public.sales (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  sale_number text DEFAULT ('SALE-'::text || upper((gen_random_uuid())::text)) NOT NULL,
  order_id uuid,
  sales_channel text NOT NULL,
  customer_name text,
  processed_by uuid,
  subtotal numeric(12,2) NOT NULL,
  delivery_fee numeric(12,2) DEFAULT 0 NOT NULL,
  total numeric(12,2) GENERATED ALWAYS AS ((subtotal + delivery_fee)) STORED,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.selling_units (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  variant_id uuid NOT NULL,
  unit_name text NOT NULL,
  pieces_per_unit integer NOT NULL,
  price numeric(12,2) NOT NULL,
  is_online_enabled boolean DEFAULT false NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  row_version bigint DEFAULT 1 NOT NULL
);

CREATE TABLE public.stock_batches (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  variant_id uuid NOT NULL,
  batch_number text NOT NULL,
  quantity_on_hand integer DEFAULT 0 NOT NULL,
  quantity_reserved integer DEFAULT 0 NOT NULL,
  expiration_date date,
  received_at timestamp with time zone DEFAULT now() NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  purchase_order_item_id uuid,
  row_version bigint DEFAULT 1 NOT NULL,
  purchase_receipt_id uuid,
  purchase_unit_cost numeric(12,2),
  purchase_pieces_per_unit integer
);

CREATE TABLE public.stock_movements (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  batch_id uuid NOT NULL,
  movement_type text NOT NULL,
  quantity_change integer DEFAULT 0 NOT NULL,
  reserved_change integer DEFAULT 0 NOT NULL,
  remarks text,
  performed_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  order_id uuid,
  workflow_event_id uuid,
  sale_stock_allocation_id uuid
);

CREATE TABLE public.suppliers (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  contact_person text,
  email text,
  phone text,
  address text,
  notes text,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  row_version bigint DEFAULT 1 NOT NULL
);

CREATE TABLE public.user_roles (
  user_id uuid NOT NULL,
  role text DEFAULT 'customer'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE VIEW public.inventory WITH (security_invoker=true) AS  SELECT v.id AS variant_id,
    COALESCE(sum(b.quantity_on_hand), 0::bigint) AS total_stock,
    COALESCE(sum(b.quantity_reserved), 0::bigint) AS reserved_stock,
    COALESCE(sum(b.quantity_on_hand - b.quantity_reserved), 0::bigint) AS unreserved_stock
   FROM public.product_variants v
     LEFT JOIN public.stock_batches b ON v.id = b.variant_id
  GROUP BY v.id;

CREATE OR REPLACE FUNCTION gfh_private.admin_activity_list(p_start date, p_end date, p_search text, p_entity_type text, p_action text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,null);
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if length(coalesce(p_entity_type,''))>100 or length(coalesce(p_action,''))>100 or coalesce(p_entity_type,'') ~ '[[:cntrl:]]' or coalesce(p_action,'') ~ '[[:cntrl:]]' then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 with filtered as(
 select a.id,a.performed_by,a.action,a.entity_type,a.entity_id,a.description,a.created_at,
 coalesce(nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),''),case when a.performed_by is null then 'System / unavailable actor' else 'Unnamed actor' end) actor_name,
 jsonb_strip_nulls(jsonb_build_object('from_status',a.details->'from_status','to_status',a.details->'to_status','receipt_number',a.details->'receipt_number','sale_number',a.details->'sale_number','quantity_delta',a.details->'quantity_delta','received_pieces',a.details->'received_pieces','received_cost',a.details->'received_cost','total',a.details->'total')) summary
 from public.activity_logs a left join public.profiles p on p.id=a.performed_by
 where a.created_at>=(p_start::timestamp at time zone 'Asia/Manila') and a.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila')
 and (p_entity_type is null or a.entity_type=p_entity_type) and (p_action is null or a.action=p_action)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',a.action,a.entity_type,a.description,a.entity_id::text,p.first_name,p.last_name)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,
 'entity_types',(select coalesce(jsonb_agg(distinct entity_type order by entity_type),'[]'::jsonb) from public.activity_logs),
 'actions',(select coalesce(jsonb_agg(distinct action order by action),'[]'::jsonb) from public.activity_logs),
 'logs',(select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_advance_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin return gfh_private.advance_purchase_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_expected_version,p_action,p_reason); end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_begin_request(p_actor uuid, p_request_id uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_payload jsonb; v_result jsonb;
begin
 if p_request_id is null then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 insert into gfh_private.admin_mutation_requests(actor_id,request_id,payload) values(p_actor,p_request_id,p_payload) on conflict(actor_id,request_id) do nothing;
 select payload,result into v_payload,v_result from gfh_private.admin_mutation_requests where actor_id=p_actor and request_id=p_request_id for update;
 if v_payload is distinct from p_payload then raise exception 'GFH_ADMIN_REQUEST_CONFLICT' using errcode='22023'; end if;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_catalog_actor()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if gfh_private.order_workflow_actor() <> 'admin' then raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501'; end if;
 return auth.uid();
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_catalog_detail(p_product_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 select jsonb_build_object('product',to_jsonb(p),'category',to_jsonb(c),'brand',to_jsonb(b),'effective_active',p.is_active and c.is_active and b.is_active,
 'variants',(select coalesce(jsonb_agg(to_jsonb(v)||jsonb_build_object('identity_locked',exists(select 1 from public.stock_batches sb where sb.variant_id=v.id) or exists(select 1 from public.order_items oi where oi.variant_id=v.id) or exists(select 1 from public.sale_items si where si.variant_id=v.id) or exists(select 1 from public.purchase_order_items pi where pi.variant_id=v.id),'effective_active',p.is_active and c.is_active and b.is_active and v.is_active,'selling_units',(select coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object('effective_online',p.is_active and c.is_active and b.is_active and v.is_active and s.is_active and s.is_online_enabled) order by s.pieces_per_unit,s.unit_name,s.id),'[]'::jsonb) from public.selling_units s where s.variant_id=v.id)) order by v.sku,v.id),'[]'::jsonb) from public.product_variants v where v.product_id=p.id))
 into v_result from public.products p join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where p.id=p_product_id;
 if v_result is null then raise exception 'GFH_CATALOG_NOT_FOUND' using errcode='22023'; end if;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_catalog_list(p_search text, p_category_id uuid, p_brand_id uuid, p_status text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in ('all','active','inactive','online','offline') then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with source as (
 select p.*,c.name category_name,b.name brand_name,(p.is_active and c.is_active and b.is_active) effective_active,
 (select count(*) from public.product_variants v where v.product_id=p.id) variant_count,
 (select count(*) from public.product_variants v join public.selling_units s on s.variant_id=v.id where v.product_id=p.id) unit_count,
 (select count(*) from public.product_variants v join public.selling_units s on s.variant_id=v.id where v.product_id=p.id and p.is_active and c.is_active and b.is_active and v.is_active and s.is_active and s.is_online_enabled) online_unit_count
 from public.products p join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id
 where (p_category_id is null or p.category_id=p_category_id) and (p_brand_id is null or p.brand_id=p_brand_id)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.name,b.name,c.name)),lower(btrim(p_search)))>0 or exists(select 1 from public.product_variants v where v.product_id=p.id and strpos(lower(concat_ws(' ',v.sku,v.variant_name,v.size_label)),lower(btrim(p_search)))>0))
 ), filtered as (
 select * from source where p_status='all' or (p_status='active' and effective_active) or (p_status='inactive' and not effective_active) or (p_status='online' and online_unit_count>0) or (p_status='offline' and online_unit_count=0)
 ), page as (select * from filtered order by lower(name),id limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'products',(select coalesce(jsonb_agg(to_jsonb(page) order by lower(name),id),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_catalog_options()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform gfh_private.admin_catalog_actor();
 return jsonb_build_object('categories',(select coalesce(jsonb_agg(to_jsonb(c) order by c.sort_order,c.name,c.id),'[]'::jsonb) from public.categories c),
 'brands',(select coalesce(jsonb_agg(to_jsonb(b) order by b.name,b.id),'[]'::jsonb) from public.brands b),
 'counts',jsonb_build_object('products',(select count(*) from public.products),'variants',(select count(*) from public.product_variants),'selling_units',(select count(*) from public.selling_units),'categories',(select count(*) from public.categories),'brands',(select count(*) from public.brands),
 'active_products',(select count(*) from public.products p join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where p.is_active and c.is_active and b.is_active),
 'online_products',(select count(*) from public.products p join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where p.is_active and c.is_active and b.is_active and exists(select 1 from public.product_variants v join public.selling_units s on s.variant_id=v.id where v.product_id=p.id and v.is_active and s.is_active and s.is_online_enabled))));
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_change_stock(p_request_id uuid, p_action text, p_batch_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=gfh_private.admin_catalog_actor(); v_replay jsonb; v_old public.stock_batches%rowtype; v_new public.stock_batches%rowtype; v_variant uuid; v_reason text; v_batch_number text; v_exp date; v_delta integer; v_type text; v_physical bigint; v_reserved bigint; v_alloc_reserved bigint; v_transit bigint; v_movement uuid; v_today date; v_result jsonb; v_now timestamptz;
begin
 if p_action is null or p_action not in ('open_batch','adjustment','damaged','expired') or p_batch_id is null or p_expected_version is null or p_expected_version<0 or (p_action='open_batch')<>(p_expected_version=0) then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>20000 then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(v_actor,p_request_id,jsonb_build_object('kind','stock','action',p_action,'batch_id',p_batch_id,'version',p_expected_version,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 if p_action='open_batch' then
   perform gfh_private.catalog_keys(p_data,array['variant_id','batch_number','expiration_date','quantity_pieces','reason']);
   v_variant:=gfh_private.catalog_uuid(p_data,'variant_id');
   v_batch_number:=gfh_private.catalog_text(p_data,'batch_number',120,false);
   v_delta:=gfh_private.catalog_integer(p_data,'quantity_pieces',1,2147483647);
   v_reason:=gfh_private.catalog_text(p_data,'reason',500,false);
   if jsonb_typeof(p_data->'expiration_date') is distinct from 'string' or p_data->>'expiration_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'GFH_INVALID_EXPIRATION_DATE' using errcode='22023'; end if;
   begin v_exp:=(p_data->>'expiration_date')::date; exception when datetime_field_overflow or invalid_datetime_format then raise exception 'GFH_INVALID_EXPIRATION_DATE' using errcode='22023'; end;
   perform 1 from public.product_variants where id=v_variant for update;
   if not found then raise exception 'GFH_CATALOG_NOT_FOUND' using errcode='22023'; end if;
   v_now:=clock_timestamp(); v_today:=(v_now at time zone 'Asia/Manila')::date;
   if v_exp<=v_today then raise exception 'GFH_INVALID_EXPIRATION_DATE' using errcode='22023'; end if;
   if exists(select 1 from public.stock_batches where id=p_batch_id) or exists(select 1 from public.stock_batches where variant_id=v_variant and lower(btrim(batch_number))=lower(v_batch_number)) then raise exception 'GFH_BATCH_DUPLICATE' using errcode='22023'; end if;
   insert into public.stock_batches(id,variant_id,batch_number,quantity_on_hand,quantity_reserved,expiration_date,received_at,created_at) values(p_batch_id,v_variant,v_batch_number,v_delta,0,v_exp,v_now,v_now) returning * into v_new;
   v_type:='receipt';
 else
   perform gfh_private.catalog_keys(p_data,array['quantity_delta','reason']);
   v_delta:=gfh_private.catalog_integer(p_data,'quantity_delta',-2147483647,2147483647);
   v_reason:=gfh_private.catalog_text(p_data,'reason',500,false);
   if v_delta=0 or (p_action in ('damaged','expired') and v_delta>0) then raise exception 'GFH_INVALID_STOCK_DELTA' using errcode='22023'; end if;
   select variant_id into v_variant from public.stock_batches where id=p_batch_id;
   if not found then raise exception 'GFH_BATCH_NOT_FOUND' using errcode='22023'; end if;
   perform 1 from public.product_variants where id=v_variant for update;
   select * into v_old from public.stock_batches where id=p_batch_id for update;
   if not found or v_old.row_version<>p_expected_version then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
   select coalesce(sum(quantity_change),0),coalesce(sum(reserved_change),0) into v_physical,v_reserved from public.stock_movements where batch_id=p_batch_id;
   select coalesce(sum(quantity_pieces) filter(where allocation_status='reserved'),0),coalesce(sum(quantity_pieces) filter(where allocation_status='dispatched'),0) into v_alloc_reserved,v_transit from public.order_stock_allocations where batch_id=p_batch_id;
   if v_old.quantity_on_hand<>v_physical or v_old.quantity_reserved<>v_reserved or v_old.quantity_reserved<>v_alloc_reserved then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
   v_now:=clock_timestamp(); v_today:=(v_now at time zone 'Asia/Manila')::date;
   if p_action='expired' and (v_old.expiration_date is null or v_old.expiration_date>v_today) then raise exception 'GFH_BATCH_NOT_EXPIRED' using errcode='22023'; end if;
   if v_delta>0 and (v_old.expiration_date is null or v_old.expiration_date<=v_today) then raise exception 'GFH_INVALID_EXPIRATION_DATE' using errcode='22023'; end if;
   if v_old.quantity_on_hand::bigint+v_delta<v_old.quantity_reserved then raise exception 'GFH_STOCK_RESERVED_OR_INSUFFICIENT' using errcode='P0001'; end if;
   if v_old.quantity_on_hand::bigint+v_delta+v_transit>2147483647 then raise exception 'GFH_STOCK_LIMIT' using errcode='22023'; end if;
   update public.stock_batches set quantity_on_hand=quantity_on_hand+v_delta where id=p_batch_id returning * into v_new;
   v_type:=p_action;
 end if;
 insert into public.stock_movements(batch_id,movement_type,quantity_change,reserved_change,remarks,performed_by,created_at) values(p_batch_id,v_type,v_delta,0,v_reason,v_actor,v_now) returning id into v_movement;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details,created_at) values(v_actor,'stock_'||p_action,'stock_batch',p_batch_id,v_reason,jsonb_build_object('request_id',p_request_id,'movement_id',v_movement,'quantity_delta',v_delta,'before',case when p_action='open_batch' then null else to_jsonb(v_old) end,'after',to_jsonb(v_new)),v_now);
 v_result:=jsonb_build_object('action',p_action,'batch',to_jsonb(v_new),'movement_id',v_movement,'quantity_delta',v_delta);
 return gfh_private.admin_finish_request(v_actor,p_request_id,v_result);
exception when unique_violation then raise exception 'GFH_BATCH_DUPLICATE' using errcode='22023';
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_customer_detail(p_customer_id uuid, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_customer jsonb; v_orders jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.admin_validate_page(null,p_limit,p_offset);
 v_customer:=gfh_private.report_customer_row(p_customer_id);
 if v_customer is null then raise exception 'GFH_REPORT_CUSTOMER_NOT_FOUND' using errcode='22023'; end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]'::jsonb) into v_orders from(
 select o.id,o.order_number,o.status,o.fulfillment_method,o.payment_method,o.subtotal,o.delivery_fee,o.total,o.created_at,o.updated_at from public.orders o where o.customer_id=p_customer_id order by o.created_at desc,o.id desc limit p_limit offset p_offset)x;
 return jsonb_build_object('customer',v_customer,'orders',v_orders,'total_count',v_customer->'order_count','limit',p_limit,'offset',p_offset,'timezone','Asia/Manila');
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_customer_list(p_search text, p_status text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in('all','verified','unverified','disabled') then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 with filtered as(
 select u.id,u.created_at from auth.users u join public.profiles p on p.id=u.id join public.user_roles r on r.user_id=u.id where r.role='customer' and not u.is_anonymous and u.deleted_at is null and nullif(btrim(u.email),'') is not null
 and (p_status='all' or p_status=case when u.banned_until>now() then 'disabled' when u.email_confirmed_at is not null then 'verified' else 'unverified' end)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.first_name,p.last_name,u.email,p.phone)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'customers',(select coalesce(jsonb_agg(gfh_private.report_customer_row(page.id) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_dashboard()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date := (now() at time zone 'Asia/Manila')::date;
v_month date := date_trunc('month',v_today::timestamp)::date;
v_result jsonb;
begin
  perform gfh_private.require_admin();
  with days as (select v_today-i as d from generate_series(0,6) i),
  sales_daily as (
    select (s.created_at at time zone 'Asia/Manila')::date as d,
      coalesce(sum(s.subtotal) filter(where s.sales_channel='online'),0) online,
      coalesce(sum(s.subtotal) filter(where s.sales_channel='walk_in'),0) walk_in
    from public.sales s where s.created_at >= ((v_today-6)::timestamp at time zone 'Asia/Manila')
      and s.created_at < ((v_today+1)::timestamp at time zone 'Asia/Manila') group by 1
  ), units as (
    select s.variant_id,min(s.pieces_per_unit) smallest
    from public.selling_units s where s.is_active group by s.variant_id
  ), availability as (
    select v.id,p.name as product_name,v.variant_name,v.size_label,u.smallest,
      coalesce(sum(b.quantity_on_hand-b.quantity_reserved) filter(where b.expiration_date is null or b.expiration_date>v_today),0)::bigint available
    from public.product_variants v join units u on u.variant_id=v.id
      join public.products p on p.id=v.product_id
      join public.categories c on c.id=p.category_id join public.brands br on br.id=p.brand_id
      left join public.stock_batches b on b.variant_id=v.id
    where v.is_active and p.is_active and c.is_active and br.is_active
    group by v.id,p.name,v.variant_name,v.size_label,u.smallest
  ), stats as (
    select count(*) filter(where available<smallest) out_of_stock,
      count(*) filter(where available>=smallest and available/smallest<=5) low_stock
    from availability
  )
  select jsonb_build_object(
    'timezone','Asia/Manila','as_of',now(),'today',v_today,'month_start',v_month,
    'orders',jsonb_build_object(
      'pending',(select count(*) from public.orders where status='pending_confirmation'),
      'awaiting_fulfillment',(select count(*) from public.orders where status in ('confirmed','preparing','ready_for_pickup','out_for_delivery')),
      'completed',(select count(*) from public.orders where status in ('completed','delivered')),
      'cancelled',(select count(*) from public.orders where status='cancelled')),
    'sales',jsonb_build_object(
      'today_merchandise',(select coalesce(sum(subtotal),0) from public.sales where created_at>= (v_today::timestamp at time zone 'Asia/Manila') and created_at<((v_today+1)::timestamp at time zone 'Asia/Manila')),
      'month_merchandise',(select coalesce(sum(subtotal),0) from public.sales where created_at>= (v_month::timestamp at time zone 'Asia/Manila') and created_at<((v_today+1)::timestamp at time zone 'Asia/Manila')),
      'today_delivery_fees',(select coalesce(sum(delivery_fee),0) from public.sales where created_at>= (v_today::timestamp at time zone 'Asia/Manila') and created_at<((v_today+1)::timestamp at time zone 'Asia/Manila')),
      'month_delivery_fees',(select coalesce(sum(delivery_fee),0) from public.sales where created_at>= (v_month::timestamp at time zone 'Asia/Manila') and created_at<((v_today+1)::timestamp at time zone 'Asia/Manila')),
      'today_confirmed_payments',(select coalesce(sum(amount),0) from public.payments where payment_status='confirmed' and confirmed_at>= (v_today::timestamp at time zone 'Asia/Manila') and confirmed_at<((v_today+1)::timestamp at time zone 'Asia/Manila')),
      'month_confirmed_payments',(select coalesce(sum(amount),0) from public.payments where payment_status='confirmed' and confirmed_at>= (v_month::timestamp at time zone 'Asia/Manila') and confirmed_at<((v_today+1)::timestamp at time zone 'Asia/Manila'))),
    'customers',(select count(*) from public.user_roles where role='customer'),
    'stock',jsonb_build_object(
      'on_hand',(select coalesce(sum(quantity_on_hand),0) from public.stock_batches),
      'reserved',(select coalesce(sum(quantity_reserved),0) from public.stock_batches),
      'available_unexpired',(select coalesce(sum(quantity_on_hand-quantity_reserved),0) from public.stock_batches where expiration_date is null or expiration_date>v_today),
      'expired_on_hand',(select coalesce(sum(quantity_on_hand),0) from public.stock_batches where expiration_date<=v_today),
      'expiring_batches_30d',(select count(*) from public.stock_batches where quantity_on_hand>0 and expiration_date>v_today and expiration_date<=v_today+30),
      'low_stock_variants',(select low_stock from stats),'out_of_stock_variants',(select out_of_stock from stats),
      'low_stock_rule','1 to 5 smallest active wholesale units; out of stock means fewer pieces than one such unit'),
    'sales_7_days',(select jsonb_agg(jsonb_build_object('date',days.d,'online',coalesce(sd.online,0),'walk_in',coalesce(sd.walk_in,0)) order by days.d) from days left join sales_daily sd on sd.d=days.d),
    'stock_alerts',(select coalesce(jsonb_agg(to_jsonb(a) order by a.available_pieces,a.variant_id),'[]'::jsonb) from (select id as variant_id,product_name,variant_name,size_label,smallest as smallest_unit_pieces,available as available_pieces,case when available<smallest then 'out_of_stock' else 'low_stock' end as alert from availability where available/smallest<=5 order by available,id limit 12) a),
    'recent_orders',(select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc,o.id desc),'[]'::jsonb) from (select id,order_number,fulfillment_method,status,subtotal,total,created_at from public.orders order by created_at desc,id desc limit 8) o)
  ) into v_result;
  return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_financial_report(p_start date, p_end date, p_channel text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_summary jsonb; v_existing jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,p_channel);
 v_summary:=gfh_private.report_summarize_sales(p_start,p_end,p_channel,null,'all');
 v_existing:=gfh_private.admin_sales_analytics(p_start,p_end,p_channel);
 return v_existing||jsonb_build_object('summary',v_summary,'gross_profit',v_summary->'gross_profit','gross_profit_available',v_summary->'gross_profit_available','cost_of_goods_sold',v_summary->'cost_of_goods_sold','gross_margin_pct',v_summary->'gross_margin_pct','net_profit',null,'net_profit_available',false,'cost_rounding','sale_total_to_cent','payment_period_basis','confirmed_at','sale_period_basis','sale_created_at');
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_finish_request(p_actor uuid, p_request_id uuid, p_result jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 update gfh_private.admin_mutation_requests set result=p_result where actor_id=p_actor and request_id=p_request_id;
 return p_result || jsonb_build_object('replayed',false);
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_fulfillment_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_get_order(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
  perform gfh_private.require_admin();
  select jsonb_build_object('order',to_jsonb(o),
    'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.id) from public.order_items i where i.order_id=o.id),'[]'::jsonb),
    'status_history',coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at,h.id) from public.order_status_history h where h.order_id=o.id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'payment_method',p.payment_method,'amount',p.amount,'payment_status',p.payment_status,'reference_number',p.reference_number,'confirmed_at',p.confirmed_at,'created_at',p.created_at) order by p.created_at,p.id) from public.payments p where p.order_id=o.id),'[]'::jsonb),
    'sale',(select jsonb_build_object('id',s.id,'sale_number',s.sale_number,'subtotal',s.subtotal,'delivery_fee',s.delivery_fee,'total',s.total,'created_at',s.created_at) from public.sales s where s.order_id=o.id),
    'allocations',coalesce((select jsonb_agg(jsonb_build_object('order_item_id',a.order_item_id,'batch_number',b.batch_number,'expiration_date',b.expiration_date,'quantity_pieces',a.quantity_pieces,'allocation_status',a.allocation_status) order by a.order_item_id,b.expiration_date nulls last,b.id) from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id join public.stock_batches b on b.id=a.batch_id where i.order_id=o.id),'[]'::jsonb)
  ) into v_result from public.orders o where o.id=p_order_id;
  if v_result is null then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='22023'; end if;
  return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_inventory_batches(p_variant_id uuid, p_status text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb; v_today date:=(clock_timestamp() at time zone 'Asia/Manila')::date; v_identity jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(null,p_limit,p_offset);
 if p_status is null or p_status not in ('all','available','expired','expiring','depleted','reserved','in_transit','unknown_expiry','review_required') then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 select jsonb_build_object('variant',to_jsonb(v),'product',to_jsonb(p),'category',to_jsonb(c),'brand',to_jsonb(b),'effective_active',v.is_active and p.is_active and c.is_active and b.is_active) into v_identity from public.product_variants v join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where v.id=p_variant_id;
 if v_identity is null then raise exception 'GFH_CATALOG_NOT_FOUND' using errcode='22023'; end if;
 with source as (
 select sb.*,sb.quantity_on_hand-sb.quantity_reserved unreserved_pieces,
 case when sb.expiration_date is null or sb.expiration_date>v_today then sb.quantity_on_hand-sb.quantity_reserved else 0 end available_unexpired,
 case when sb.expiration_date is null then 'unknown' when sb.expiration_date<=v_today then 'expired' when sb.expiration_date<=v_today+30 then 'expiring' else 'valid' end expiry_status,
 coalesce(a.in_transit,0) in_transit,coalesce(a.allocated_reserved,0) allocated_reserved,
 coalesce(m.physical,0) ledger_on_hand,coalesce(m.reserved,0) ledger_reserved,
 (sb.quantity_on_hand<>coalesce(m.physical,0) or sb.quantity_reserved<>coalesce(m.reserved,0) or sb.quantity_reserved<>coalesce(a.allocated_reserved,0)) review_required
 from public.stock_batches sb
 left join lateral(select sum(quantity_pieces) filter(where allocation_status='dispatched') in_transit,sum(quantity_pieces) filter(where allocation_status='reserved') allocated_reserved from public.order_stock_allocations where batch_id=sb.id) a on true
 left join lateral(select sum(quantity_change) physical,sum(reserved_change) reserved from public.stock_movements where batch_id=sb.id) m on true where sb.variant_id=p_variant_id
 ), filtered as(select * from source where p_status='all' or (p_status='available' and available_unexpired>0) or (p_status='expired' and expiry_status='expired' and (quantity_on_hand>0 or in_transit>0)) or (p_status='expiring' and expiry_status='expiring' and quantity_on_hand>0) or (p_status='depleted' and quantity_on_hand=0 and in_transit=0) or (p_status='reserved' and quantity_reserved>0) or (p_status='in_transit' and in_transit>0) or (p_status='unknown_expiry' and expiry_status='unknown' and quantity_on_hand>0) or (p_status='review_required' and review_required)),
 page as(select * from filtered order by expiration_date nulls last,received_at,id limit p_limit offset p_offset)
 select v_identity||jsonb_build_object('as_of',clock_timestamp(),'today',v_today,'timezone','Asia/Manila','total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'batches',(select coalesce(jsonb_agg(to_jsonb(page) order by expiration_date nulls last,received_at,id),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_inventory_cost_report(p_search text, p_status text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb; v_today date:=(now() at time zone 'Asia/Manila')::date;
begin
 perform gfh_private.require_admin();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in('all','known_cost','unknown_cost','expired','expiring','reserved','inactive') then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 with filtered as(
 select b.id batch_id,b.variant_id,b.batch_number,b.expiration_date,b.received_at,b.quantity_on_hand,b.quantity_reserved,
 case when b.expiration_date is null or b.expiration_date>v_today then b.quantity_on_hand-b.quantity_reserved else 0 end available_unexpired,
 case when b.expiration_date<=v_today then b.quantity_on_hand else 0 end expired_pieces,
 b.purchase_unit_cost,b.purchase_pieces_per_unit,b.purchase_receipt_id,
 case when b.purchase_unit_cost is not null then b.quantity_on_hand::numeric*b.purchase_unit_cost/b.purchase_pieces_per_unit else null end cost_basis,
 p.name product_name,br.name brand_name,c.name category_name,v.sku,v.variant_name,v.size_label,(p.is_active and v.is_active and c.is_active and br.is_active) effective_active,
 case when b.expiration_date is null then 'unknown' when b.expiration_date<=v_today then 'expired' when b.expiration_date<=v_today+30 then 'expiring' else 'valid' end expiry_status
 from public.stock_batches b join public.product_variants v on v.id=b.variant_id join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id join public.brands br on br.id=p.brand_id
 where b.quantity_on_hand>0 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',b.batch_number,v.sku,p.name,br.name,c.name,v.variant_name,v.size_label)),lower(btrim(p_search)))>0)
 and (p_status='all' or (p_status='known_cost' and b.purchase_unit_cost is not null) or (p_status='unknown_cost' and b.purchase_unit_cost is null) or (p_status='expired' and b.expiration_date<=v_today) or (p_status='expiring' and b.expiration_date>v_today and b.expiration_date<=v_today+30) or (p_status='reserved' and b.quantity_reserved>0) or (p_status='inactive' and not(p.is_active and v.is_active and c.is_active and br.is_active)))
 ), page as(select * from filtered order by lower(product_name),sku,expiration_date nulls last,received_at,batch_id limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','as_of',now(),'today',v_today,'total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,
 'summary',(select jsonb_build_object('on_hand',coalesce(sum(quantity_on_hand),0),'reserved',coalesce(sum(quantity_reserved),0),'available_unexpired',coalesce(sum(available_unexpired),0),'expired_pieces',coalesce(sum(expired_pieces),0),
 'known_cost_pieces',coalesce(sum(quantity_on_hand) filter(where purchase_unit_cost is not null),0),'unknown_cost_pieces',coalesce(sum(quantity_on_hand) filter(where purchase_unit_cost is null),0),'known_cost_basis',round(coalesce(sum(cost_basis),0),2)) from filtered),
 'batches',(select coalesce(jsonb_agg(to_jsonb(page)||jsonb_build_object('cost_basis',round(cost_basis,2)) order by lower(product_name),sku,expiration_date nulls last,received_at,batch_id),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_inventory_list(p_search text, p_category_id uuid, p_status text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb; v_today date:=(clock_timestamp() at time zone 'Asia/Manila')::date;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in ('all','in_stock','low_stock','out_of_stock','expired','expiring','reserved','in_transit','inactive','no_selling_unit') then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with source as (
 select v.id variant_id,v.sku,v.variant_name,v.size_label,v.image_path variant_image_path,p.id product_id,p.name product_name,p.image_path product_image_path,c.id category_id,c.name category_name,b.id brand_id,b.name brand_name,
 (v.is_active and p.is_active and c.is_active and b.is_active) effective_active,
 coalesce(st.on_hand,0) on_hand,coalesce(st.reserved,0) reserved,coalesce(st.available_unexpired,0) available_unexpired,coalesce(st.expired_on_hand,0) expired_on_hand,
 coalesce(st.expiring_pieces,0) expiring_pieces,coalesce(st.expiring_batches,0) expiring_batches,coalesce(st.unknown_expiry_pieces,0) unknown_expiry_pieces,coalesce(st.batch_count,0) batch_count,
 coalesce(tr.in_transit,0) in_transit,coalesce(tr.expired_in_transit,0) expired_in_transit,
 u.smallest_unit_pieces,
 case when not(v.is_active and p.is_active and c.is_active and b.is_active) then 'inactive' when u.smallest_unit_pieces is null then 'no_selling_unit' when coalesce(st.available_unexpired,0)<u.smallest_unit_pieces then 'out_of_stock' when coalesce(st.available_unexpired,0)/u.smallest_unit_pieces<=5 then 'low_stock' else 'in_stock' end stock_status
 from public.product_variants v join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id
 left join lateral(select sum(quantity_on_hand) on_hand,sum(quantity_reserved) reserved,sum(quantity_on_hand-quantity_reserved) filter(where expiration_date is null or expiration_date>v_today) available_unexpired,sum(quantity_on_hand) filter(where expiration_date<=v_today) expired_on_hand,sum(quantity_on_hand) filter(where expiration_date>v_today and expiration_date<=v_today+30) expiring_pieces,count(*) filter(where quantity_on_hand>0 and expiration_date>v_today and expiration_date<=v_today+30) expiring_batches,sum(quantity_on_hand) filter(where expiration_date is null) unknown_expiry_pieces,count(*) batch_count from public.stock_batches sb where sb.variant_id=v.id) st on true
 left join lateral(select sum(a.quantity_pieces) in_transit,sum(a.quantity_pieces) filter(where sb.expiration_date<=v_today) expired_in_transit from public.order_stock_allocations a join public.stock_batches sb on sb.id=a.batch_id where a.variant_id=v.id and a.allocation_status='dispatched') tr on true
 left join lateral(select min(s.pieces_per_unit) smallest_unit_pieces from public.selling_units s where s.variant_id=v.id and s.is_active) u on true
 where (p_category_id is null or c.id=p_category_id) and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.name,b.name,c.name,v.sku,v.variant_name,v.size_label)),lower(btrim(p_search)))>0 or exists(select 1 from public.stock_batches sb where sb.variant_id=v.id and strpos(lower(sb.batch_number),lower(btrim(p_search)))>0))
 ), filtered as (select * from source where p_status='all' or p_status=stock_status or (p_status='expired' and (expired_on_hand>0 or expired_in_transit>0)) or (p_status='expiring' and expiring_batches>0) or (p_status='reserved' and reserved>0) or (p_status='in_transit' and in_transit>0)), page as(select * from filtered order by lower(product_name),sku,variant_id limit p_limit offset p_offset)
 select jsonb_build_object('as_of',clock_timestamp(),'today',v_today,'timezone','Asia/Manila','total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'variants',(select coalesce(jsonb_agg(to_jsonb(page) order by lower(product_name),sku,variant_id),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_invite_staff(p_request_id uuid, p_id uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin return gfh_private.staff_invite_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_data); end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_list_orders(p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_fulfillment text DEFAULT NULL::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_search text := nullif(btrim(p_search),''); v_result jsonb;
begin
  perform gfh_private.require_admin();
  if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 1000000
    or length(coalesce(v_search,''))>100
    or (p_status is not null and p_status not in ('pending_confirmation','confirmed','preparing','ready_for_pickup','out_for_delivery','completed','delivered','cancelled'))
    or (p_fulfillment is not null and p_fulfillment not in ('pickup','delivery')) then
    raise exception 'GFH_INVALID_FILTER' using errcode='22023';
  end if;
  with filtered as (
    select o.id,o.order_number,o.customer_name,o.fulfillment_method,o.payment_method,o.status,o.subtotal,o.delivery_fee,o.total,o.created_at,o.updated_at,
      (select coalesce(sum(p.amount),0) from public.payments p where p.order_id=o.id and p.payment_status='confirmed') confirmed_payment_amount,
      (select count(*) from public.order_items i where i.order_id=o.id) line_count
    from public.orders o
    where (p_status is null or o.status=p_status) and (p_fulfillment is null or o.fulfillment_method=p_fulfillment)
      and (v_search is null or strpos(lower(o.order_number),lower(v_search))>0 or strpos(lower(o.customer_name),lower(v_search))>0)
  ), page as (select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
  select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'orders',(select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
  return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_payment_ledger(p_start date, p_end date, p_channel text, p_search text, p_status text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,p_channel);
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in('all','pending','confirmed','failed','refunded') then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 with filtered as(
 select p.*,case when p.order_id is not null then 'online' else 'walk_in' end channel,
 coalesce(p.confirmed_at,p.created_at) effective_at,s.id transaction_id,s.sale_number,o.order_number,coalesce(s.customer_name,o.customer_name) customer_name
 from public.payments p left join public.orders o on o.id=p.order_id left join public.sales s on (p.sale_id=s.id or p.order_id=s.order_id)
 where coalesce(p.confirmed_at,p.created_at)>=(p_start::timestamp at time zone 'Asia/Manila') and coalesce(p.confirmed_at,p.created_at)<((p_end+1)::timestamp at time zone 'Asia/Manila')
 and (p_channel is null or (p_channel='online' and p.order_id is not null) or (p_channel='walk_in' and p.sale_id is not null))
 and (p_status='all' or p.payment_status=p_status)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.reference_number,s.sale_number,o.order_number,s.customer_name,o.customer_name)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by effective_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','start',p_start,'end',p_end,'channel',p_channel,'total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,
 'confirmed_amount',(select coalesce(sum(amount),0) from filtered where payment_status='confirmed' and confirmed_at is not null),
 'confirmed_count',(select count(*) from filtered where payment_status='confirmed' and confirmed_at is not null),
 'review_required_count',(select count(*) from filtered where payment_status='confirmed' and confirmed_at is null),
 'payments',(select coalesce(jsonb_agg(to_jsonb(page) order by effective_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_purchase_detail(p_purchase_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin perform gfh_private.admin_catalog_actor(); return gfh_private.purchase_snapshot(p_purchase_order_id); end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_purchase_list(p_search text, p_supplier_id uuid, p_status text, p_start date, p_end date, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in ('all','draft','ordered','partially_received','received','cancelled','closed_partial','open','overdue') or (p_start is not null and (not isfinite(p_start) or p_start<date '1900-01-01' or p_start>date '9999-12-30')) or (p_end is not null and (not isfinite(p_end) or p_end<date '1900-01-01' or p_end>date '9999-12-30')) or (p_start is not null and p_end is not null and p_start>p_end) then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with filtered as(
 select po.*,po.supplier_snapshot->>'name' supplier_name,
 (po.status in ('ordered','partially_received') and po.expected_delivery_date is not null and po.expected_delivery_date<(now() at time zone 'Asia/Manila')::date) overdue
 from public.purchase_orders po where (p_supplier_id is null or po.supplier_id=p_supplier_id)
 and (p_status='all' or p_status=po.status or (p_status='open' and po.status in ('ordered','partially_received')) or (p_status='overdue' and po.status in ('ordered','partially_received') and po.expected_delivery_date<(now() at time zone 'Asia/Manila')::date))
 and (p_start is null or po.created_at>=(p_start::timestamp at time zone 'Asia/Manila')) and (p_end is null or po.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila'))
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',po.purchase_order_number,po.supplier_snapshot->>'name',po.supplier_reference)),lower(btrim(p_search)))>0 or exists(select 1 from public.purchase_order_items i where i.purchase_order_id=po.id and strpos(lower(concat_ws(' ',i.product_name,i.brand_name,i.sku)),lower(btrim(p_search)))>0))
 ), page as(select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'orders',(select coalesce(jsonb_agg(to_jsonb(page)||jsonb_build_object('totals',gfh_private.purchase_totals(page.id)) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_purchase_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb; v_today date:=(now() at time zone 'Asia/Manila')::date;
begin
 perform gfh_private.admin_catalog_actor();
 with source as(select po.status,po.expected_delivery_date,gfh_private.purchase_totals(po.id) totals from public.purchase_orders po)
 select jsonb_build_object('timezone','Asia/Manila','as_of',clock_timestamp(),'today',v_today,
 'counts',jsonb_build_object('draft',count(*) filter(where status='draft'),'ordered',count(*) filter(where status='ordered'),'partially_received',count(*) filter(where status='partially_received'),'received',count(*) filter(where status='received'),'cancelled',count(*) filter(where status='cancelled'),'closed_partial',count(*) filter(where status='closed_partial'),'overdue',count(*) filter(where status in ('ordered','partially_received') and expected_delivery_date<v_today)),
 'open_ordered_cost',coalesce(sum((totals->>'ordered_cost')::numeric) filter(where status in ('ordered','partially_received')),0),
 'outstanding_cost',coalesce(sum((totals->>'unreceived_cost')::numeric) filter(where status in ('ordered','partially_received')),0),
 'outstanding_pieces',coalesce(sum((totals->>'unreceived_pieces')::bigint) filter(where status in ('ordered','partially_received')),0),
 'received_cost',coalesce(sum((totals->>'received_cost')::numeric),0),
 'received_pieces',coalesce(sum((totals->>'received_pieces')::bigint),0),
 'receipt_count',(select count(*) from public.purchase_receipts),
 'active_suppliers',(select count(*) from public.suppliers where is_active),
 'known_cost_on_hand_pieces',(select coalesce(sum(quantity_on_hand),0) from public.stock_batches where purchase_unit_cost is not null),
 'unknown_cost_on_hand_pieces',(select coalesce(sum(quantity_on_hand),0) from public.stock_batches where purchase_unit_cost is null),
 'known_cost_on_hand_value', (select round(coalesce(sum(quantity_on_hand::numeric*purchase_unit_cost/purchase_pieces_per_unit),0),2) from public.stock_batches where purchase_unit_cost is not null)
 ) into v_result from source;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_purchase_units(p_search text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 with filtered as(
 select s.id selling_unit_id,s.variant_id,s.unit_name,s.pieces_per_unit,s.price selling_price,s.is_online_enabled,v.sku,v.variant_name,v.size_label,p.id product_id,p.name product_name,b.name brand_name,c.name category_name
 from public.selling_units s join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id join public.brands b on b.id=p.brand_id join public.categories c on c.id=p.category_id
 where s.is_active and v.is_active and p.is_active and b.is_active and c.is_active
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.name,b.name,c.name,v.sku,v.variant_name,v.size_label,s.unit_name)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by lower(product_name),sku,pieces_per_unit,selling_unit_id limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'units',(select coalesce(jsonb_agg(to_jsonb(page) order by lower(product_name),sku,pieces_per_unit,selling_unit_id),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_receive_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin return gfh_private.receive_purchase_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_expected_version,p_data); end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_receiving_report(p_start date, p_end date, p_supplier_id uuid, p_search text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,null);
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 with filtered as(
 select r.id,r.receipt_number,r.purchase_order_id,po.purchase_order_number,po.supplier_id,po.supplier_snapshot->>'name' supplier_name,r.supplier_delivery_reference,r.received_at,r.received_by,
 nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),'') received_by_name,
 (select count(*) from public.purchase_receipt_items i where i.receipt_id=r.id) line_count,
 (select coalesce(sum(i.total_pieces),0) from public.purchase_receipt_items i where i.receipt_id=r.id) received_pieces,
 (select coalesce(sum(i.line_total),0) from public.purchase_receipt_items i where i.receipt_id=r.id) received_cost
 from public.purchase_receipts r join public.purchase_orders po on po.id=r.purchase_order_id left join public.profiles p on p.id=r.received_by
 where r.received_at>=(p_start::timestamp at time zone 'Asia/Manila') and r.received_at<((p_end+1)::timestamp at time zone 'Asia/Manila') and (p_supplier_id is null or po.supplier_id=p_supplier_id)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',r.receipt_number,po.purchase_order_number,po.supplier_snapshot->>'name',r.supplier_delivery_reference)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by received_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','start',p_start,'end',p_end,'total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,
 'summary',(select jsonb_build_object('receipt_count',count(*),'received_pieces',coalesce(sum(received_pieces),0),'received_cost',coalesce(sum(received_cost),0)) from filtered),
 'receipts',(select coalesce(jsonb_agg(to_jsonb(page) order by received_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_row_version()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin new.row_version:=old.row_version+1; return new; end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_sales_analytics(p_start date, p_end date, p_channel text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date := (now() at time zone 'Asia/Manila')::date;
v_from timestamptz; v_to timestamptz; v_grain text; v_result jsonb;
begin
 perform gfh_private.require_admin();
 if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
 or p_start < date '1900-01-01' or p_end>v_today or p_end<p_start
 or p_end-p_start>3659 or (p_channel is not null and p_channel not in ('online','walk_in')) then
 raise exception 'GFH_INVALID_FILTER' using errcode='22023'; end if;
 v_from:=p_start::timestamp at time zone 'Asia/Manila';
 v_to:=(p_end+1)::timestamp at time zone 'Asia/Manila';
 v_grain:=case when p_end-p_start<=62 then 'day' when p_end-p_start<=186 then 'week' else 'month' end;
 with selected_sales as (
 select s.* from public.sales s where s.created_at>=v_from and s.created_at<v_to
 and (p_channel is null or s.sales_channel=p_channel)
 ), buckets as (
 select g::date as period_start from generate_series(date_trunc(v_grain,p_start::timestamp),date_trunc(v_grain,p_end::timestamp),
 case v_grain when 'day' then interval '1 day' when 'week' then interval '1 week' else interval '1 month' end) g
 ), daily as (
 select date_trunc(v_grain,s.created_at at time zone 'Asia/Manila')::date as period_start,
 coalesce(sum(s.subtotal) filter(where s.sales_channel='online'),0) as online,
 coalesce(sum(s.subtotal) filter(where s.sales_channel='walk_in'),0) as walk_in
 from selected_sales s group by 1
 ), ranked as (
 select i.variant_id,(array_agg(i.product_name order by s.created_at desc,i.id desc))[1] as product_name,
 (array_agg(i.brand_name order by s.created_at desc,i.id desc))[1] as brand_name,
 (array_agg(i.variant_name order by s.created_at desc,i.id desc))[1] as variant_name,
 (array_agg(i.size_label order by s.created_at desc,i.id desc))[1] as size_label,
 sum(i.line_total) as revenue,sum(i.total_pieces) as pieces
 from public.sale_items i join selected_sales s on s.id=i.sale_id group by i.variant_id
 ), payment_totals as (
 select coalesce(sum(p.amount),0) as collected from public.payments p
 where p.payment_status='confirmed' and p.confirmed_at>=v_from and p.confirmed_at<v_to
 and (p_channel is null or (p_channel='online' and p.order_id is not null)
 or (p_channel='walk_in' and p.sale_id is not null))
 )
 select jsonb_build_object(
 'start',p_start,'end',p_end,'channel',p_channel,'timezone','Asia/Manila','as_of',now(),'granularity',v_grain,
 'merchandise_sales',(select coalesce(sum(subtotal),0) from selected_sales),
 'delivery_fees',(select coalesce(sum(delivery_fee),0) from selected_sales),
 'completed_transactions',(select count(*) from selected_sales),
 'confirmed_payments',(select collected from payment_totals),
 'gross_profit',null,'gross_profit_available',false,
 'online_sales',(select coalesce(sum(subtotal),0) from selected_sales where sales_channel='online'),
 'walk_in_sales',(select coalesce(sum(subtotal),0) from selected_sales where sales_channel='walk_in'),
 'series',(select jsonb_agg(jsonb_build_object('period_start',b.period_start,'online',coalesce(d.online,0),'walk_in',coalesce(d.walk_in,0)) order by b.period_start) from buckets b left join daily d using(period_start)),
 'top_by_revenue',(select coalesce(jsonb_agg(to_jsonb(r) order by r.revenue desc,r.variant_id),'[]'::jsonb) from (select * from ranked order by revenue desc,variant_id limit 5) r),
 'top_by_pieces',(select coalesce(jsonb_agg(to_jsonb(r) order by r.pieces desc,r.variant_id),'[]'::jsonb) from (select * from ranked order by pieces desc,variant_id limit 5) r)
 ) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_sales_detail(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.sales%rowtype; v_result jsonb;
begin
 perform gfh_private.require_admin();
 select * into s from public.sales where id=p_sale_id;
 if not found then raise exception 'GFH_REPORT_SALE_NOT_FOUND' using errcode='22023'; end if;
 select jsonb_build_object('sale',gfh_private.report_sale_row(s.id),'items',(
 select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('allocated_pieces',l.allocated_pieces,'known_cost_pieces',l.known_pieces,'unknown_cost_pieces',l.total_pieces-l.known_pieces,'allocation_valid',l.allocation_valid,'known_allocated_cost',case when l.known_pieces>0 then round(l.known_cost,2) else null end,'cost_of_goods_sold',case when l.allocation_valid and l.known_pieces=l.total_pieces then round(l.known_cost,2) else null end) order by i.created_at,i.id),'[]'::jsonb)
 from public.sale_items i join gfh_private.report_sale_lines(s.id) l on l.sale_item_id=i.id where i.sale_id=s.id),
 'payments',(select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at,p.id),'[]'::jsonb) from public.payments p where (s.sales_channel='online' and p.order_id=s.order_id) or (s.sales_channel='walk_in' and p.sale_id=s.id)),
 'cash_received',(select r.cash_received from gfh_private.pos_cash_receipts r where r.sale_id=s.id),'change_given',(select r.change_given from gfh_private.pos_cash_receipts r where r.sale_id=s.id),'timezone','Asia/Manila') into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_sales_ledger(p_start date, p_end date, p_channel text, p_search text, p_cost_status text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb; v_summary jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,p_channel);
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_cost_status is null or p_cost_status not in('all','known','partial','unknown','review_required') then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 v_summary:=gfh_private.report_summarize_sales(p_start,p_end,p_channel,p_search,p_cost_status);
 select coalesce(jsonb_agg(j order by (j->>'created_at')::timestamptz desc,j->>'id' desc),'[]'::jsonb) into v_result from (
 select j from gfh_private.report_sales_rows(p_start,p_end,p_channel,p_search) j where p_cost_status='all' or j->>'cost_status'=p_cost_status order by (j->>'created_at')::timestamptz desc,j->>'id' desc limit p_limit offset p_offset) page;
 return jsonb_build_object('start',p_start,'end',p_end,'channel',p_channel,'timezone','Asia/Manila','as_of',now(),'total_count',v_summary->'transactions','limit',p_limit,'offset',p_offset,'summary',v_summary,'sales',v_result);
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_save_catalog(p_request_id uuid, p_entity text, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=gfh_private.admin_catalog_actor(); v_replay jsonb; v_old jsonb; v_row jsonb; v_result jsonb;
begin
 if p_entity is null or p_entity not in ('category','brand','product','variant','selling_unit') or p_id is null or p_expected_version is null or p_expected_version<0 then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>20000 then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(v_actor,p_request_id,jsonb_build_object('kind','catalog','entity',p_entity,'id',p_id,'version',p_expected_version,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 case p_entity
 when 'category' then
 perform gfh_private.catalog_keys(p_data,array['name','sort_order','is_active']);
 select to_jsonb(t) into v_old from public.categories t where t.id=p_id for update;
 if (p_expected_version=0 and v_old is not null) or (p_expected_version>0 and (v_old is null or (v_old->>'row_version')::bigint<>p_expected_version)) then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 
 if p_expected_version=0 then
   insert into public.categories as t(id,name,sort_order,is_active) values(p_id,gfh_private.catalog_text(p_data,'name',120,false),gfh_private.catalog_integer(p_data,'sort_order',0,1000000),gfh_private.catalog_bool(p_data,'is_active')) returning to_jsonb(t) into v_row;
 else
   update public.categories as t set name=gfh_private.catalog_text(p_data,'name',120,false),sort_order=gfh_private.catalog_integer(p_data,'sort_order',0,1000000),is_active=gfh_private.catalog_bool(p_data,'is_active') where id=p_id returning to_jsonb(t) into v_row;
 end if;
when 'brand' then
 perform gfh_private.catalog_keys(p_data,array['name','is_active']);
 select to_jsonb(t) into v_old from public.brands t where t.id=p_id for update;
 if (p_expected_version=0 and v_old is not null) or (p_expected_version>0 and (v_old is null or (v_old->>'row_version')::bigint<>p_expected_version)) then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 
 if p_expected_version=0 then
   insert into public.brands as t(id,name,is_active) values(p_id,gfh_private.catalog_text(p_data,'name',120,false),gfh_private.catalog_bool(p_data,'is_active')) returning to_jsonb(t) into v_row;
 else
   update public.brands as t set name=gfh_private.catalog_text(p_data,'name',120,false),is_active=gfh_private.catalog_bool(p_data,'is_active') where id=p_id returning to_jsonb(t) into v_row;
 end if;
when 'product' then
 perform gfh_private.catalog_keys(p_data,array['name','category_id','brand_id','description','image_path','is_active']);
 select to_jsonb(t) into v_old from public.products t where t.id=p_id for update;
 if (p_expected_version=0 and v_old is not null) or (p_expected_version>0 and (v_old is null or (v_old->>'row_version')::bigint<>p_expected_version)) then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 if p_expected_version>0 and (v_old->>'brand_id')::uuid<>gfh_private.catalog_uuid(p_data,'brand_id') then raise exception 'GFH_CATALOG_IDENTITY_IMMUTABLE' using errcode='22023'; end if;
perform 1 from public.categories where id=gfh_private.catalog_uuid(p_data,'category_id') for share;
if not found then raise exception 'GFH_CATALOG_PARENT_NOT_FOUND' using errcode='22023'; end if;
perform 1 from public.brands where id=gfh_private.catalog_uuid(p_data,'brand_id') for share;
if not found then raise exception 'GFH_CATALOG_PARENT_NOT_FOUND' using errcode='22023'; end if;
 if p_expected_version=0 then
   insert into public.products as t(id,name,category_id,brand_id,description,image_path,is_active) values(p_id,gfh_private.catalog_text(p_data,'name',180,false),gfh_private.catalog_uuid(p_data,'category_id'),gfh_private.catalog_uuid(p_data,'brand_id'),gfh_private.catalog_text(p_data,'description',3000,true,true),gfh_private.catalog_image(p_data,'products',p_id),gfh_private.catalog_bool(p_data,'is_active')) returning to_jsonb(t) into v_row;
 else
   update public.products as t set name=gfh_private.catalog_text(p_data,'name',180,false),category_id=gfh_private.catalog_uuid(p_data,'category_id'),brand_id=gfh_private.catalog_uuid(p_data,'brand_id'),description=gfh_private.catalog_text(p_data,'description',3000,true,true),image_path=gfh_private.catalog_image(p_data,'products',p_id),is_active=gfh_private.catalog_bool(p_data,'is_active') where id=p_id returning to_jsonb(t) into v_row;
 end if;
when 'variant' then
 perform gfh_private.catalog_keys(p_data,array['product_id','sku','variant_name','size_label','image_path','is_active']);
 select to_jsonb(t) into v_old from public.product_variants t where t.id=p_id for update;
 if (p_expected_version=0 and v_old is not null) or (p_expected_version>0 and (v_old is null or (v_old->>'row_version')::bigint<>p_expected_version)) then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 if p_expected_version>0 and (v_old->>'product_id')::uuid<>gfh_private.catalog_uuid(p_data,'product_id') then raise exception 'GFH_CATALOG_IDENTITY_IMMUTABLE' using errcode='22023'; end if;
if p_expected_version>0 and ((v_old->>'sku') is distinct from gfh_private.catalog_text(p_data,'sku',100,false) or (v_old->>'variant_name') is distinct from gfh_private.catalog_text(p_data,'variant_name',150,false) or (v_old->>'size_label') is distinct from gfh_private.catalog_text(p_data,'size_label',100,true)) and
(exists(select 1 from public.stock_batches where variant_id=p_id) or exists(select 1 from public.order_items where variant_id=p_id) or exists(select 1 from public.sale_items where variant_id=p_id) or exists(select 1 from public.purchase_order_items where variant_id=p_id)) then raise exception 'GFH_CATALOG_IDENTITY_IMMUTABLE' using errcode='22023'; end if;
perform 1 from public.products where id=gfh_private.catalog_uuid(p_data,'product_id') for share;
if not found then raise exception 'GFH_CATALOG_PARENT_NOT_FOUND' using errcode='22023'; end if;
 if p_expected_version=0 then
   insert into public.product_variants as t(id,product_id,sku,variant_name,size_label,image_path,is_active) values(p_id,gfh_private.catalog_uuid(p_data,'product_id'),gfh_private.catalog_text(p_data,'sku',100,false),gfh_private.catalog_text(p_data,'variant_name',150,false),gfh_private.catalog_text(p_data,'size_label',100,true),gfh_private.catalog_image(p_data,'variants',p_id),gfh_private.catalog_bool(p_data,'is_active')) returning to_jsonb(t) into v_row;
 else
   update public.product_variants as t set product_id=gfh_private.catalog_uuid(p_data,'product_id'),sku=gfh_private.catalog_text(p_data,'sku',100,false),variant_name=gfh_private.catalog_text(p_data,'variant_name',150,false),size_label=gfh_private.catalog_text(p_data,'size_label',100,true),image_path=gfh_private.catalog_image(p_data,'variants',p_id),is_active=gfh_private.catalog_bool(p_data,'is_active') where id=p_id returning to_jsonb(t) into v_row;
 end if;
when 'selling_unit' then
 perform gfh_private.catalog_keys(p_data,array['variant_id','unit_name','pieces_per_unit','price','is_active','is_online_enabled']);
 select to_jsonb(t) into v_old from public.selling_units t where t.id=p_id for update;
 if (p_expected_version=0 and v_old is not null) or (p_expected_version>0 and (v_old is null or (v_old->>'row_version')::bigint<>p_expected_version)) then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 if gfh_private.catalog_text(p_data,'unit_name',4,false) not in ('pack','box','case') then raise exception 'GFH_INVALID_WHOLESALE_UNIT' using errcode='22023'; end if;
if p_expected_version>0 and ((v_old->>'variant_id')::uuid<>gfh_private.catalog_uuid(p_data,'variant_id') or v_old->>'unit_name'<>gfh_private.catalog_text(p_data,'unit_name',4,false) or (v_old->>'pieces_per_unit')::integer<>gfh_private.catalog_integer(p_data,'pieces_per_unit',2,2147483647)) then raise exception 'GFH_CATALOG_IDENTITY_IMMUTABLE' using errcode='22023'; end if;
perform 1 from public.product_variants where id=gfh_private.catalog_uuid(p_data,'variant_id') for share;
if not found then raise exception 'GFH_CATALOG_PARENT_NOT_FOUND' using errcode='22023'; end if;
 if p_expected_version=0 then
   insert into public.selling_units as t(id,variant_id,unit_name,pieces_per_unit,price,is_active,is_online_enabled) values(p_id,gfh_private.catalog_uuid(p_data,'variant_id'),gfh_private.catalog_text(p_data,'unit_name',4,false),gfh_private.catalog_integer(p_data,'pieces_per_unit',2,2147483647),gfh_private.catalog_price(p_data,'price'),gfh_private.catalog_bool(p_data,'is_active'),gfh_private.catalog_bool(p_data,'is_online_enabled')) returning to_jsonb(t) into v_row;
 else
   update public.selling_units as t set variant_id=gfh_private.catalog_uuid(p_data,'variant_id'),unit_name=gfh_private.catalog_text(p_data,'unit_name',4,false),pieces_per_unit=gfh_private.catalog_integer(p_data,'pieces_per_unit',2,2147483647),price=gfh_private.catalog_price(p_data,'price'),is_active=gfh_private.catalog_bool(p_data,'is_active'),is_online_enabled=gfh_private.catalog_bool(p_data,'is_online_enabled') where id=p_id returning to_jsonb(t) into v_row;
 end if;
 end case;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details)
 values(v_actor,case when p_expected_version=0 then 'catalog_create' else 'catalog_update' end,p_entity,p_id,'Administrator catalog change',jsonb_build_object('request_id',p_request_id,'before',v_old,'after',v_row));
 v_result:=jsonb_build_object('entity',p_entity,'row',v_row);
 return gfh_private.admin_finish_request(v_actor,p_request_id,v_result);
exception when unique_violation then raise exception 'GFH_CATALOG_DUPLICATE' using errcode='22023';
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_save_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin return gfh_private.save_purchase_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_expected_version,p_data); end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_save_supplier(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin return gfh_private.save_supplier_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_expected_version,p_data); end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_search_orders(p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_fulfillment text DEFAULT NULL::text, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_payment text DEFAULT NULL::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_search text := nullif(btrim(p_search),''); v_result jsonb;
begin
 perform gfh_private.require_admin();
 if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 1000000
 or length(coalesce(v_search,''))>100
 or (p_status is not null and p_status not in ('pending_confirmation','confirmed','preparing','ready_for_pickup','out_for_delivery','completed','delivered','cancelled'))
 or (p_fulfillment is not null and p_fulfillment not in ('pickup','delivery'))
 or (p_payment is not null and p_payment not in ('unpaid','partial','paid','refunded','review_required'))
 or (p_start is not null and (not isfinite(p_start) or p_start<date '1900-01-01'))
 or (p_end is not null and (not isfinite(p_end) or p_end>(now() at time zone 'Asia/Manila')::date))
 or (p_start is not null and p_end is not null and p_end<p_start)
 then raise exception 'GFH_INVALID_FILTER' using errcode='22023'; end if;
 with base as (
 select o.id,o.order_number,o.customer_name,o.fulfillment_method,o.payment_method,o.status,o.subtotal,o.delivery_fee,o.total,o.created_at,o.updated_at,
 coalesce(p.confirmed,0) confirmed_payment_amount,
 case when p.has_refund and coalesce(p.confirmed,0)>0 then 'review_required'
 when p.has_refund then 'refunded'
 when coalesce(p.confirmed,0)=0 then 'unpaid'
 when o.total is null or p.confirmed>o.total then 'review_required'
 when p.confirmed=o.total then 'paid' else 'partial' end as payment_state,
 (select count(*) from public.order_items i where i.order_id=o.id) line_count
 from public.orders o left join lateral (
 select sum(amount) filter(where payment_status='confirmed') confirmed,bool_or(payment_status='refunded') has_refund
 from public.payments where order_id=o.id
 ) p on true
 where (p_status is null or o.status=p_status) and (p_fulfillment is null or o.fulfillment_method=p_fulfillment)
 and (p_start is null or o.created_at>=(p_start::timestamp at time zone 'Asia/Manila'))
 and (p_end is null or o.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila'))
 and (v_search is null or strpos(lower(o.order_number),lower(v_search))>0 or strpos(lower(o.customer_name),lower(v_search))>0)
 ), filtered as (select * from base where p_payment is null or payment_state=p_payment),
 page as (select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'orders',(select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_staff_action(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin return gfh_private.staff_action_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_expected_version,p_action,p_data); end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_staff_list(p_search text, p_status text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in ('all','invited','active','suspended','cancelled') then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with filtered as(select a.id,a.display_name from gfh_private.staff_accounts a where (p_status='all' or a.status=p_status) and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',a.display_name,a.email)),lower(btrim(p_search)))>0)),
 page as(select * from filtered order by lower(display_name),id limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'staff',(select coalesce(jsonb_agg(gfh_private.staff_row(page.id) order by lower(display_name),id),'[]'::jsonb) from page),
 'counts',(select jsonb_build_object('total',count(*),'invited',count(*) filter(where status='invited'),'active',count(*) filter(where status='active'),'suspended',count(*) filter(where status='suspended'),'cancelled',count(*) filter(where status='cancelled')) from gfh_private.staff_accounts)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_stock_movements(p_search text, p_variant_id uuid, p_batch_id uuid, p_type text, p_start date, p_end date, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_type is null or p_type not in ('all','receipt','sale','return','adjustment','expired','damaged','reservation','release','dispatch') or (p_start is not null and not isfinite(p_start)) or (p_end is not null and not isfinite(p_end)) or (p_start is not null and p_end is not null and p_start>p_end) or (p_end is not null and p_end>date '9999-12-30') or (p_start is not null and p_start<date '1900-01-01') then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with filtered as(
 select m.*,sb.variant_id,sb.batch_number,sb.expiration_date,v.sku,v.variant_name,v.size_label,p.id product_id,p.name product_name,b.name brand_name,o.order_number,nullif(btrim(concat_ws(' ',pr.first_name,pr.last_name)),'') actor_name
 from public.stock_movements m join public.stock_batches sb on sb.id=m.batch_id join public.product_variants v on v.id=sb.variant_id join public.products p on p.id=v.product_id join public.brands b on b.id=p.brand_id left join public.orders o on o.id=m.order_id left join public.profiles pr on pr.id=m.performed_by
 where (p_variant_id is null or sb.variant_id=p_variant_id) and (p_batch_id is null or m.batch_id=p_batch_id) and (p_type='all' or m.movement_type=p_type)
 and (p_start is null or m.created_at>=(p_start::timestamp at time zone 'Asia/Manila')) and (p_end is null or m.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila'))
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',sb.batch_number,v.sku,p.name,b.name,o.order_number,m.remarks)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'movements',(select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_supplier_list(p_search text, p_status text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in ('all','active','inactive') then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with filtered as(
 select s.*,(select count(*) from public.purchase_orders po where po.supplier_id=s.id) purchase_count,
 (select count(*) from public.purchase_orders po where po.supplier_id=s.id and po.status in ('ordered','partially_received')) open_purchase_count
 from public.suppliers s where (p_status='all' or (p_status='active' and s.is_active) or (p_status='inactive' and not s.is_active))
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',s.name,s.contact_person,s.email,s.phone)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by lower(name),id limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'suppliers',(select coalesce(jsonb_agg(to_jsonb(page) order by lower(name),id),'[]'::jsonb) from page),'counts',jsonb_build_object('total',(select count(*) from public.suppliers),'active',(select count(*) from public.suppliers where is_active),'inactive',(select count(*) from public.suppliers where not is_active))) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.admin_validate_page(p_search text, p_limit integer, p_offset integer)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
begin
 if p_limit is null or p_limit<1 or p_limit>100 or p_offset is null or p_offset<0 or p_offset>1000000 or length(coalesce(p_search,''))>200 or coalesce(p_search,'') ~ '[[:cntrl:]]' then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.advance_order_fulfillment(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_cash_received numeric DEFAULT NULL::numeric, p_reason text DEFAULT NULL::text, p_return_verified boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$
;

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
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.advance_purchase_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_old public.purchase_orders%rowtype; v_supplier public.suppliers%rowtype; v_replay jsonb; v_reason text; v_status text; v_units uuid[]; v_now timestamptz; v_totals jsonb; v_result jsonb;
begin
 if p_id is null or p_expected_version is null or p_expected_version<1 or p_action is null or p_action not in ('mark_ordered','cancel','close_remaining') then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 v_reason:=gfh_private.catalog_text(jsonb_build_object('reason',p_reason),'reason',500,p_action='mark_ordered');
 if p_action='mark_ordered' and p_reason is not null then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','purchase_advance','id',p_id,'version',p_expected_version,'action',p_action,'reason',v_reason));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 select * into v_old from public.purchase_orders where id=p_id for update;
 if not found then raise exception 'GFH_PURCHASE_NOT_FOUND' using errcode='22023'; end if;
 if v_old.row_version<>p_expected_version then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 v_totals:=gfh_private.purchase_totals(p_id);
 v_now:=clock_timestamp();
 if p_action='mark_ordered' then
 if v_old.status<>'draft' or (v_totals->>'line_count')::integer=0 or (v_totals->>'received_units')::bigint<>0 then raise exception 'GFH_INVALID_PURCHASE_TRANSITION' using errcode='22023'; end if;
 select * into v_supplier from public.suppliers where id=v_old.supplier_id for share;
 if not found or not v_supplier.is_active then raise exception 'GFH_SUPPLIER_UNAVAILABLE' using errcode='22023'; end if;
 select array_agg(selling_unit_id order by selling_unit_id) into v_units from public.purchase_order_items where purchase_order_id=p_id;
 perform gfh_private.lock_purchase_units(v_units);
 if v_old.expected_delivery_date is not null and v_old.expected_delivery_date<(v_now at time zone 'Asia/Manila')::date then raise exception 'GFH_INVALID_PURCHASE_DATE' using errcode='22023'; end if;
 v_status:='ordered';
 update public.purchase_orders set status=v_status,ordered_at=v_now,updated_at=v_now,supplier_snapshot=gfh_private.purchase_supplier_snapshot(v_supplier) where id=p_id;
 elsif p_action='cancel' then
 if v_old.status not in ('draft','ordered') or (v_totals->>'received_units')::bigint<>0 then raise exception 'GFH_INVALID_PURCHASE_TRANSITION' using errcode='22023'; end if;
 v_status:='cancelled';
 update public.purchase_orders set status=v_status,closure_reason=v_reason,closed_at=v_now,updated_at=v_now where id=p_id;
 else
 if v_old.status<>'partially_received' or (v_totals->>'received_units')::bigint<=0 or (v_totals->>'unreceived_units')::bigint<=0 then raise exception 'GFH_INVALID_PURCHASE_TRANSITION' using errcode='22023'; end if;
 v_status:='closed_partial';
 update public.purchase_orders set status=v_status,closure_reason=v_reason,closed_at=v_now,updated_at=v_now where id=p_id;
 end if;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details,created_at) values(p_actor,'purchase_'||p_action,'purchase_order',p_id,coalesce(v_reason,'Purchase order marked as sent to supplier'),jsonb_build_object('request_id',p_request_id,'from_status',v_old.status,'to_status',v_status,'reason',v_reason),v_now);
 v_result:=jsonb_build_object('purchase',gfh_private.purchase_snapshot(p_id));
 return gfh_private.admin_finish_request(p_actor,p_request_id,v_result);
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.cancel_pending_order(p_order_id uuid, p_reason text DEFAULT 'Cancelled by authorized operator'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.catalog_availability()
 RETURNS TABLE(variant_id uuid, available_pieces bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not coalesce(
    pg_catalog.current_setting('role', true) = 'anon'
    or (pg_catalog.current_setting('role', true) = 'authenticated' and auth.uid() is not null),
    false
  ) then
    raise exception 'Unauthorized availability request' using errcode = '42501';
  end if;
  return query
  select v.id, coalesce(sum(b.quantity_on_hand - b.quantity_reserved),0)::bigint
  from public.product_variants v
  join public.products p on p.id=v.product_id and p.is_active
  join public.categories c on c.id=p.category_id and c.is_active
  join public.brands br on br.id=p.brand_id and br.is_active
  left join public.stock_batches b on b.variant_id=v.id
    and (b.expiration_date is null or b.expiration_date > (pg_catalog.now() at time zone 'Asia/Manila')::date)
  where v.is_active
    and exists(select 1 from public.selling_units s where s.variant_id=v.id and s.is_active and s.is_online_enabled and s.unit_name in ('pack','box','case') and s.pieces_per_unit>1)
  group by v.id;
end;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.catalog_bool(p_data jsonb, p_key text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if jsonb_typeof(p_data->p_key) is distinct from 'boolean' then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 return (p_data->>p_key)::boolean;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.catalog_image(p_data jsonb, p_folder text, p_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v text;
begin
 v:=gfh_private.catalog_text(p_data,'image_path',240,true);
 if v is null then return null; end if;
 if v !~ ('^'||p_folder||'/'||p_id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$') or not exists(select 1 from storage.objects where bucket_id='gfh-product-images' and name=v) then raise exception 'GFH_INVALID_PRODUCT_IMAGE' using errcode='22023'; end if;
 return v;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.catalog_image_admin()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin return gfh_private.order_workflow_actor()='admin';
exception when insufficient_privilege then return false;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.catalog_integer(p_data jsonb, p_key text, p_min integer, p_max integer)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v numeric;
begin
 if jsonb_typeof(p_data->p_key) is distinct from 'number' or (p_data->>p_key) !~ '^-?[0-9]{1,10}$' then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 v:=(p_data->>p_key)::numeric;
 if v<p_min or v>p_max then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 return v::integer;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.catalog_keys(p_data jsonb, p_keys text[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>20000 or not (p_data ?& p_keys) or p_data-p_keys<>'{}'::jsonb then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.catalog_price(p_data jsonb, p_key text)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v numeric;
begin
 if jsonb_typeof(p_data->p_key) is distinct from 'number' or p_data->>p_key !~ '^[0-9]{1,10}([.][0-9]{1,2})?$' then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 v:=(p_data->>p_key)::numeric;
 if v<=0 or v>9999999999.99 then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 return v;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.catalog_text(p_data jsonb, p_key text, p_max integer, p_nullable boolean, p_multiline boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v text;
begin
 if p_nullable and p_data->p_key='null'::jsonb then return null; end if;
 if jsonb_typeof(p_data->p_key) is distinct from 'string' then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 v:=btrim(p_data->>p_key);
 if char_length(v)>p_max or (case when p_multiline then translate(v,chr(10)||chr(13)||chr(9),'') else v end) ~ '[[:cntrl:]]' or (not p_nullable and v='') then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 return nullif(v,'');
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.catalog_uuid(p_data jsonb, p_key text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if jsonb_typeof(p_data->p_key) is distinct from 'string' or p_data->>p_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 return (p_data->>p_key)::uuid;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.checkout_customer_id()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.customer_order_result(p_order_id uuid, p_customer_id uuid, p_replayed boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'order', to_jsonb(o),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.id)
                      from public.order_items i where i.order_id = o.id), '[]'::jsonb),
    'status_history', coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at,h.id)
                               from public.order_status_history h where h.order_id=o.id), '[]'::jsonb),
    'replayed', p_replayed)
  from public.orders o where o.id=p_order_id and o.customer_id=p_customer_id;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.delete_customer_address(p_address_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid;
  v_deleted_id uuid;
begin
  v_uid := gfh_private.checkout_customer_id();
  if p_address_id is null then
    raise exception 'GFH_INVALID_ADDRESS_ID' using errcode = '22023';
  end if;
  perform 1 from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'GFH_PROFILE_INCOMPLETE' using errcode = '22023';
  end if;

  delete from public.addresses
    where id = p_address_id and user_id = v_uid
    returning id into v_deleted_id;
  -- Missing and foreign IDs have the same result. Deleting the default leaves
  -- no default; an explicit later customer choice sets the next one.
  return pg_catalog.jsonb_build_object(
    'address_id', p_address_id,
    'deleted', v_deleted_id is not null
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.employee_access()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text:=gfh_private.pos_employee_actor(); v_uid uuid:=auth.uid(); v_name text; v_staff_id uuid;
begin
 if v_role='staff' then select a.id,a.display_name into v_staff_id,v_name from gfh_private.staff_accounts a where a.user_id=v_uid;
 else select coalesce(nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),''),'Administrator') into v_name from public.profiles p where p.id=v_uid; end if;
 return jsonb_build_object('user_id',v_uid,'role',v_role,'display_name',v_name,'staff_id',v_staff_id,'permissions',case when v_role='admin' then jsonb_build_array('admin_portal','pos_sell','pos_all_receipts','staff_manage') else jsonb_build_array('pos_sell','pos_own_receipts') end);
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.get_customer_order(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid; v_result jsonb;
begin
  v_uid := gfh_private.checkout_customer_id();
  v_result := gfh_private.customer_order_result(p_order_id,v_uid,false);
  if v_result is null then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='42501'; end if;
  return v_result;
end;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.get_customer_order_by_request(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid; v_order_id uuid;
begin
  v_uid := gfh_private.checkout_customer_id();
  select order_id into v_order_id from gfh_private.checkout_requests where customer_id=v_uid and request_id=p_request_id;
  if v_order_id is null then return jsonb_build_object('found',false); end if;
  return gfh_private.customer_order_result(v_order_id,v_uid,true)||jsonb_build_object('found',true);
end;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.get_order_fulfillment(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text:=gfh_private.order_workflow_actor(); v_id uuid;
begin
 select id into v_id from public.orders where id=p_order_id and (v_role='admin' or customer_id=auth.uid()) for share;
 if not found then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='42501'; end if;
 return gfh_private.order_fulfillment_snapshot(v_id,v_role);
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.get_order_workflow(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text:=gfh_private.order_workflow_actor(); v_id uuid;
begin
 select id into v_id from public.orders where id=p_order_id and (v_role='admin' or customer_id=auth.uid()) for share;
 if not found then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='42501'; end if;
 return gfh_private.order_workflow_snapshot(v_id,v_role);
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.lock_purchase_units(p_units uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 perform s.id from public.selling_units s where s.id=any(p_units) order by s.id for share of s;
 perform v.id from public.product_variants v where v.id in(select s.variant_id from public.selling_units s where s.id=any(p_units)) order by v.id for share of v;
 perform p.id from public.products p where p.id in(select v.product_id from public.product_variants v join public.selling_units s on s.variant_id=v.id where s.id=any(p_units)) order by p.id for share of p;
 perform c.id from public.categories c where c.id in(select p.category_id from public.products p join public.product_variants v on v.product_id=p.id join public.selling_units s on s.variant_id=v.id where s.id=any(p_units)) order by c.id for share of c;
 perform b.id from public.brands b where b.id in(select p.brand_id from public.products p join public.product_variants v on v.product_id=p.id join public.selling_units s on s.variant_id=v.id where s.id=any(p_units)) order by b.id for share of b;
 if (select count(*) from public.selling_units s join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where s.id=any(p_units) and s.is_active and v.is_active and p.is_active and c.is_active and b.is_active)<>cardinality(p_units) then raise exception 'GFH_PURCHASE_UNIT_UNAVAILABLE' using errcode='22023'; end if;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.normalize_checkout_address(p_address jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.order_allocations_valid(p_order_id uuid, p_state text)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.order_delivery_quote_valid(p_order_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists(
  select 1 from public.orders o
  join lateral (select e.id,e.payload from gfh_private.order_workflow_events e where e.order_id=o.id and e.action='quote_delivery' order by e.version desc limit 1) q on true
  where o.id=p_order_id and o.fulfillment_method='delivery' and o.delivery_fee is not null
  and o.delivery_fee=(q.payload->>'delivery_fee')::numeric
  and exists(select 1 from gfh_private.order_workflow_events a where a.order_id=o.id and a.action='accept_delivery_quote' and a.actor_role='customer' and a.actor_id=o.customer_id and a.payload->>'quote_id'=q.id::text)
 );
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.order_financial_review_required(p_order_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.order_fulfillment_snapshot(p_order_id uuid, p_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.order_workflow_actor()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$
;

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
end; $function$
;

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
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.pos_catalog(p_search text, p_category_id uuid, p_brand_id uuid, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb; v_today date:=(now() at time zone 'Asia/Manila')::date;
begin
 perform gfh_private.pos_employee_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 with filtered as(
 select s.id selling_unit_id,s.variant_id,s.unit_name,s.pieces_per_unit,s.price unit_price,s.is_online_enabled,
 v.sku,v.variant_name,v.size_label,coalesce(v.image_path,p.image_path) image_path,p.id product_id,p.name product_name,
 b.id brand_id,b.name brand_name,c.id category_id,c.name category_name
 from public.selling_units s join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id join public.brands b on b.id=p.brand_id join public.categories c on c.id=p.category_id
 where s.is_active and v.is_active and p.is_active and b.is_active and c.is_active
 and (p_category_id is null or c.id=p_category_id) and (p_brand_id is null or b.id=p_brand_id)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.name,v.sku,v.variant_name,v.size_label,b.name,c.name,s.unit_name)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by lower(product_name),sku,pieces_per_unit,selling_unit_id limit p_limit offset p_offset),
 enriched as(select page.*,stock.available_pieces,stock.available_pieces/page.pieces_per_unit as available_units from page cross join lateral(select coalesce(sum(b.quantity_on_hand-b.quantity_reserved),0)::bigint available_pieces from public.stock_batches b where b.variant_id=page.variant_id and (b.expiration_date is null or b.expiration_date>v_today)) stock)
 select jsonb_build_object('today',v_today,'timezone','Asia/Manila','total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'units',(select coalesce(jsonb_agg(to_jsonb(enriched) order by lower(product_name),sku,pieces_per_unit,selling_unit_id),'[]'::jsonb) from enriched),
 'categories',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) order by c.sort_order,c.name,c.id),'[]'::jsonb) from public.categories c where c.is_active),
 'brands',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name) order by b.name,b.id),'[]'::jsonb) from public.brands b where b.is_active))
 into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.pos_complete_sale(p_request_id uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_access jsonb:=gfh_private.employee_access();
begin return gfh_private.pos_sale_core(auth.uid(),v_access->>'display_name',p_request_id,p_data); end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.pos_employee_actor()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid:=auth.uid(); v_session text:=auth.jwt()->>'session_id'; v_role text; v_email text; v_session_created timestamptz; v_access_since timestamptz;
begin
 if pg_catalog.current_setting('role',true) is distinct from 'authenticated' or v_uid is null then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 select r.role,lower(btrim(u.email)) into v_role,v_email from auth.users u join public.user_roles r on r.user_id=u.id
 where u.id=v_uid and r.role in ('admin','staff') and u.email_confirmed_at is not null and nullif(btrim(u.email),'') is not null and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) for share of u,r;
 if not found then raise exception 'GFH_POS_ACCESS_DENIED' using errcode='42501'; end if;
 if v_session is null or v_session !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 select s.created_at into v_session_created from auth.sessions s where s.id=v_session::uuid and s.user_id=v_uid and (s.not_after is null or s.not_after>clock_timestamp()) for key share of s;
 if not found then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 if v_role='staff' then
 select a.access_since into v_access_since from gfh_private.staff_accounts a where a.user_id=v_uid and a.email=v_email and a.status='active' for share;
 if not found then raise exception 'GFH_STAFF_INACTIVE' using errcode='42501'; end if;
 if v_access_since is null or v_session_created is null or v_session_created<v_access_since then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 end if;
 return v_role;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.pos_receipt_snapshot(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 select jsonb_build_object('sale',to_jsonb(s),'items',(select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at,i.id),'[]'::jsonb) from public.sale_items i where i.sale_id=s.id),
 'payment',to_jsonb(p),'cash_received',r.cash_received,'change_given',r.change_given,'operator_name',r.operator_name,'timezone','Asia/Manila')
 into v_result from public.sales s join gfh_private.pos_cash_receipts r on r.sale_id=s.id join public.payments p on p.id=r.payment_id and p.sale_id=s.id where s.id=p_sale_id and s.sales_channel='walk_in';
 if v_result is null then raise exception 'GFH_POS_SALE_NOT_FOUND' using errcode='22023'; end if;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.pos_sale_by_request(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 perform gfh_private.pos_employee_actor();
 if p_request_id is null then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 select result into v_result from gfh_private.admin_mutation_requests where actor_id=auth.uid() and request_id=p_request_id and payload->>'kind'='pos_sale';
 if v_result is null then return jsonb_build_object('found',false,'receipt',null); end if;
 return jsonb_build_object('found',true,'receipt',v_result->'receipt');
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.pos_sale_core(p_actor uuid, p_operator_name text, p_request_id uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_name text; v_cash numeric; v_replay jsonb; v_item jsonb; v_unit uuid; v_qty integer; v_price numeric; v_items jsonb:='[]'::jsonb; v_units uuid[]:=array[]::uuid[]; v_lines jsonb; v_line record; v_variant record; v_batch record; v_available bigint; v_remaining bigint; v_take integer; v_total numeric:=0; v_today date; v_now timestamptz; v_sale_id uuid; v_sale_number text; v_sale_item_id uuid; v_alloc_id uuid; v_payment_id uuid; v_result jsonb;
begin
 perform gfh_private.catalog_keys(p_data,array['customer_name','cash_received','items']);
 v_name:=gfh_private.catalog_text(p_data,'customer_name',180,true);
 v_cash:=gfh_private.catalog_price(p_data,'cash_received');
 if jsonb_typeof(p_data->'items') is distinct from 'array' then raise exception 'GFH_INVALID_POS_ITEMS' using errcode='22023'; end if;
 if jsonb_array_length(p_data->'items') not between 1 and 50 then raise exception 'GFH_INVALID_POS_ITEMS' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','pos_sale','data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 for v_item in select value from jsonb_array_elements(p_data->'items') loop
 perform gfh_private.catalog_keys(v_item,array['selling_unit_id','quantity','expected_unit_price']);
 v_unit:=gfh_private.catalog_uuid(v_item,'selling_unit_id');
 v_qty:=gfh_private.catalog_integer(v_item,'quantity',1,2147483647);
 v_price:=gfh_private.catalog_price(v_item,'expected_unit_price');
 if v_unit=any(v_units) then raise exception 'GFH_DUPLICATE_SELLING_UNIT' using errcode='22023'; end if;
 v_units:=array_append(v_units,v_unit);
 v_items:=v_items||jsonb_build_array(jsonb_build_object('selling_unit_id',v_unit,'quantity',v_qty,'expected_unit_price',v_price));
 end loop;
 -- Identical lock hierarchy to online checkout; staff and POS never bypass reservations.
 perform s.id from public.selling_units s where s.id=any(v_units) order by s.id for share of s;
 perform v.id from public.product_variants v where v.id in(select s.variant_id from public.selling_units s where s.id=any(v_units)) order by v.id for update of v;
 perform p.id from public.products p where p.id in(select v.product_id from public.product_variants v join public.selling_units s on s.variant_id=v.id where s.id=any(v_units)) order by p.id for share of p;
 perform c.id from public.categories c where c.id in(select p.category_id from public.products p join public.product_variants v on v.product_id=p.id join public.selling_units s on s.variant_id=v.id where s.id=any(v_units)) order by c.id for share of c;
 perform b.id from public.brands b where b.id in(select p.brand_id from public.products p join public.product_variants v on v.product_id=p.id join public.selling_units s on s.variant_id=v.id where s.id=any(v_units)) order by b.id for share of b;
 select jsonb_agg(jsonb_build_object('selling_unit_id',s.id,'variant_id',v.id,'product_name',p.name,'brand_name',b.name,'variant_name',v.variant_name,'size_label',v.size_label,'unit_name',s.unit_name,'pieces_per_unit',s.pieces_per_unit,'quantity',(j->>'quantity')::integer,'unit_price',s.price,'expected_unit_price',(j->>'expected_unit_price')::numeric) order by v.id,s.id)
 into v_lines from jsonb_array_elements(v_items) j join public.selling_units s on s.id=(j->>'selling_unit_id')::uuid join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id
 where s.is_active and v.is_active and p.is_active and b.is_active and c.is_active;
 if v_lines is null or jsonb_array_length(v_lines)<>cardinality(v_units) then raise exception 'GFH_ITEM_UNAVAILABLE' using errcode='22023'; end if;
 for v_line in select * from jsonb_to_recordset(v_lines) as l(quantity integer,pieces_per_unit integer,unit_price numeric,expected_unit_price numeric) loop
 if v_line.unit_price<>v_line.expected_unit_price then raise exception 'GFH_PRICE_CHANGED' using errcode='22023'; end if;
 if v_line.quantity::bigint*v_line.pieces_per_unit>2147483647 then raise exception 'GFH_STOCK_LIMIT' using errcode='22023'; end if;
 v_total:=v_total+v_line.quantity*v_line.unit_price;
 if v_total>9999999999.99 then raise exception 'GFH_ORDER_AMOUNT_TOO_LARGE' using errcode='22023'; end if;
 end loop;
 if v_cash<v_total then raise exception 'GFH_INSUFFICIENT_CASH' using errcode='22023'; end if;
 perform b.id from public.stock_batches b where b.variant_id in(select l.variant_id from jsonb_to_recordset(v_lines) as l(variant_id uuid))
 order by b.variant_id,b.expiration_date nulls last,b.received_at,b.id for update of b;
 v_now:=clock_timestamp(); v_today:=(v_now at time zone 'Asia/Manila')::date;
 for v_variant in select l.variant_id,sum(l.quantity::bigint*l.pieces_per_unit) required from jsonb_to_recordset(v_lines) as l(variant_id uuid,quantity integer,pieces_per_unit integer) group by l.variant_id order by l.variant_id loop
 if exists(select 1 from public.stock_batches b cross join lateral(select coalesce(sum(m.quantity_change),0) q,coalesce(sum(m.reserved_change),0) r from public.stock_movements m where m.batch_id=b.id)m
 where b.variant_id=v_variant.variant_id and (b.quantity_on_hand<>m.q or b.quantity_reserved<>m.r or b.quantity_reserved<>coalesce((select sum(a.quantity_pieces) from public.order_stock_allocations a where a.batch_id=b.id and a.allocation_status='reserved'),0))) then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
 select coalesce(sum(b.quantity_on_hand-b.quantity_reserved),0)::bigint into v_available from public.stock_batches b where b.variant_id=v_variant.variant_id and (b.expiration_date is null or b.expiration_date>v_today);
 if v_variant.required>v_available then raise exception 'GFH_INSUFFICIENT_STOCK' using errcode='P0001'; end if;
 end loop;
 insert into public.sales(sales_channel,customer_name,processed_by,subtotal,delivery_fee,created_at) values('walk_in',v_name,p_actor,v_total,0,v_now) returning id,sale_number into v_sale_id,v_sale_number;
 for v_line in select * from jsonb_to_recordset(v_lines) as l(selling_unit_id uuid,variant_id uuid,product_name text,brand_name text,variant_name text,size_label text,unit_name text,pieces_per_unit integer,quantity integer,unit_price numeric) order by l.variant_id,l.selling_unit_id loop
 insert into public.sale_items(sale_id,variant_id,selling_unit_id,product_name,brand_name,variant_name,size_label,unit_name,pieces_per_unit,quantity,unit_price,created_at)
 values(v_sale_id,v_line.variant_id,v_line.selling_unit_id,v_line.product_name,v_line.brand_name,v_line.variant_name,v_line.size_label,v_line.unit_name,v_line.pieces_per_unit,v_line.quantity,v_line.unit_price,v_now) returning id into v_sale_item_id;
 v_remaining:=v_line.quantity::bigint*v_line.pieces_per_unit;
 for v_batch in select b.id,b.quantity_on_hand-b.quantity_reserved available,b.purchase_unit_cost,b.purchase_pieces_per_unit from public.stock_batches b where b.variant_id=v_line.variant_id and (b.expiration_date is null or b.expiration_date>v_today) and b.quantity_on_hand>b.quantity_reserved order by b.expiration_date nulls last,b.received_at,b.id loop
 exit when v_remaining=0;
 v_take:=least(v_remaining,v_batch.available)::integer;
 update public.stock_batches set quantity_on_hand=quantity_on_hand-v_take where id=v_batch.id and quantity_on_hand-quantity_reserved>=v_take;
 if not found then raise exception 'GFH_INVENTORY_CONFLICT' using errcode='40001'; end if;
 insert into public.sale_stock_allocations(sale_item_id,batch_id,variant_id,quantity_pieces,purchase_unit_cost,purchase_pieces_per_unit,created_at) values(v_sale_item_id,v_batch.id,v_line.variant_id,v_take,v_batch.purchase_unit_cost,v_batch.purchase_pieces_per_unit,v_now) returning id into v_alloc_id;
 insert into public.stock_movements(batch_id,movement_type,quantity_change,reserved_change,remarks,performed_by,created_at,sale_stock_allocation_id) values(v_batch.id,'sale',-v_take,0,'Walk-in sale '||v_sale_number,p_actor,v_now,v_alloc_id);
 v_remaining:=v_remaining-v_take;
 end loop;
 if v_remaining<>0 then raise exception 'GFH_INVENTORY_CONFLICT' using errcode='40001'; end if;
 end loop;
 insert into public.payments(sale_id,sale_channel,payment_method,amount,payment_status,reference_number,confirmed_at,created_at)
 values(v_sale_id,'walk_in','cash',v_total,'confirmed','CASH-'||upper(gen_random_uuid()::text),v_now,v_now) returning id into v_payment_id;
 insert into gfh_private.pos_cash_receipts(sale_id,payment_id,operator_name,cash_received,change_given,created_at) values(v_sale_id,v_payment_id,p_operator_name,v_cash,v_cash-v_total,v_now);
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details,created_at) values(p_actor,'pos_sale_completed','sale',v_sale_id,'Completed cash walk-in wholesale sale',jsonb_build_object('request_id',p_request_id,'sale_number',v_sale_number,'total',v_total,'payment_id',v_payment_id,'cash_received',v_cash,'change_given',v_cash-v_total),v_now);
 v_result:=jsonb_build_object('receipt',gfh_private.pos_receipt_snapshot(v_sale_id));
 return gfh_private.admin_finish_request(p_actor,p_request_id,v_result);
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.pos_sale_detail(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text:=gfh_private.pos_employee_actor();
begin
 if not exists(select 1 from public.sales s join gfh_private.pos_cash_receipts r on r.sale_id=s.id where s.id=p_sale_id and s.sales_channel='walk_in' and (v_role='admin' or s.processed_by=auth.uid())) then raise exception 'GFH_POS_SALE_NOT_FOUND' using errcode='22023'; end if;
 return gfh_private.pos_receipt_snapshot(p_sale_id);
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.pos_sales_list(p_search text, p_start date, p_end date, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text:=gfh_private.pos_employee_actor(); v_uid uuid:=auth.uid(); v_result jsonb;
begin
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if (p_start is not null and (not isfinite(p_start) or p_start<date '1900-01-01' or p_start>date '9999-12-30')) or (p_end is not null and (not isfinite(p_end) or p_end<date '1900-01-01' or p_end>date '9999-12-30')) or (p_start is not null and p_end is not null and p_start>p_end) then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with filtered as(
 select s.id,s.sale_number,s.sales_channel,s.customer_name,s.processed_by,s.subtotal,s.delivery_fee,s.total,s.created_at,r.operator_name,r.cash_received,r.change_given,p.reference_number payment_reference,
 (select count(*) from public.sale_items i where i.sale_id=s.id) line_count
 from public.sales s join gfh_private.pos_cash_receipts r on r.sale_id=s.id join public.payments p on p.id=r.payment_id and p.sale_id=s.id
 where s.sales_channel='walk_in' and (v_role='admin' or s.processed_by=v_uid)
 and (p_start is null or s.created_at>=(p_start::timestamp at time zone 'Asia/Manila')) and (p_end is null or s.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila'))
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',s.sale_number,s.customer_name,r.operator_name,p.reference_number)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','total_count',(select count(*) from filtered),'total_sales',(select coalesce(sum(total),0) from filtered),'limit',p_limit,'offset',p_offset,'sales',(select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.protect_purchase_batch_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if row(new.variant_id,new.batch_number,new.expiration_date,new.received_at,new.purchase_order_item_id,new.purchase_receipt_id,new.purchase_unit_cost,new.purchase_pieces_per_unit) is distinct from row(old.variant_id,old.batch_number,old.expiration_date,old.received_at,old.purchase_order_item_id,old.purchase_receipt_id,old.purchase_unit_cost,old.purchase_pieces_per_unit) then
 raise exception 'GFH_BATCH_IDENTITY_IMMUTABLE' using errcode='22023';
 end if;
 return new;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.protect_purchased_stock_adjustment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if new.movement_type='adjustment' and new.quantity_change>0 and exists(select 1 from public.stock_batches b where b.id=new.batch_id and b.purchase_order_item_id is not null) then
 raise exception 'GFH_PURCHASE_STOCK_INCREASE_FORBIDDEN' using errcode='22023';
 end if;
 return new;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.purchase_date(p_data jsonb, p_key text, p_nullable boolean)
 RETURNS date
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v date;
begin
 if p_nullable and p_data->p_key='null'::jsonb then return null; end if;
 if jsonb_typeof(p_data->p_key) is distinct from 'string' or p_data->>p_key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'GFH_INVALID_PURCHASE_DATE' using errcode='22023'; end if;
 begin v:=(p_data->>p_key)::date; exception when datetime_field_overflow or invalid_datetime_format then raise exception 'GFH_INVALID_PURCHASE_DATE' using errcode='22023'; end;
 if v<date '1900-01-01' or v>date '9999-12-30' then raise exception 'GFH_INVALID_PURCHASE_DATE' using errcode='22023'; end if;
 return v;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.purchase_snapshot(p_purchase_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 select jsonb_build_object(
 'order',to_jsonb(po),
 'supplier',po.supplier_snapshot,
 'supplier_current_active',s.is_active,
 'totals',gfh_private.purchase_totals(po.id),
 'items',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('received_quantity',coalesce(r.received_quantity,0),'received_pieces',coalesce(r.received_pieces,0),'received_cost',coalesce(r.received_cost,0),'remaining_quantity',i.quantity-coalesce(r.received_quantity,0),'remaining_pieces',i.total_pieces-coalesce(r.received_pieces,0),'remaining_cost',i.line_total-coalesce(r.received_cost,0),'current_active',su.is_active and v.is_active and p.is_active and c.is_active and b.is_active) order by i.created_at,i.id),'[]'::jsonb)
 from public.purchase_order_items i join public.selling_units su on su.id=i.selling_unit_id join public.product_variants v on v.id=i.variant_id join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id
 left join lateral(select sum(ri.quantity) received_quantity,sum(ri.total_pieces) received_pieces,sum(ri.line_total) received_cost from public.purchase_receipt_items ri where ri.purchase_order_item_id=i.id) r on true
 where i.purchase_order_id=po.id),
 'receipts',(select coalesce(jsonb_agg(to_jsonb(pr)||jsonb_build_object('received_by_name',nullif(btrim(concat_ws(' ',u.first_name,u.last_name)),''),
 'total_pieces',(select coalesce(sum(ri.total_pieces),0) from public.purchase_receipt_items ri where ri.receipt_id=pr.id),
 'total_cost',(select coalesce(sum(ri.line_total),0) from public.purchase_receipt_items ri where ri.receipt_id=pr.id),
 'items',(select coalesce(jsonb_agg(to_jsonb(ri)||jsonb_build_object('batch_number',sb.batch_number,'expiration_date',sb.expiration_date,'product_name',pi.product_name,'brand_name',pi.brand_name,'sku',pi.sku,'variant_name',pi.variant_name,'size_label',pi.size_label,'unit_name',pi.unit_name) order by ri.id),'[]'::jsonb) from public.purchase_receipt_items ri join public.stock_batches sb on sb.id=ri.batch_id join public.purchase_order_items pi on pi.id=ri.purchase_order_item_id where ri.receipt_id=pr.id)
 ) order by pr.received_at,pr.id),'[]'::jsonb) from public.purchase_receipts pr left join public.profiles u on u.id=pr.received_by where pr.purchase_order_id=po.id),
 'history',(select coalesce(jsonb_agg(jsonb_build_object('id',al.id,'action',al.action,'description',al.description,'details',al.details,'created_at',al.created_at,'performed_by',al.performed_by,'actor_name',nullif(btrim(concat_ws(' ',u.first_name,u.last_name)),'')) order by al.created_at,al.id),'[]'::jsonb) from public.activity_logs al left join public.profiles u on u.id=al.performed_by where al.entity_type='purchase_order' and al.entity_id=po.id),
 'allowed_actions',case po.status when 'draft' then jsonb_build_array('save_draft','mark_ordered','cancel') when 'ordered' then jsonb_build_array('receive','cancel') when 'partially_received' then jsonb_build_array('receive','close_remaining') else '[]'::jsonb end,
 'timezone','Asia/Manila','today',(now() at time zone 'Asia/Manila')::date
 ) into v_result from public.purchase_orders po join public.suppliers s on s.id=po.supplier_id where po.id=p_purchase_order_id;
 if v_result is null then raise exception 'GFH_PURCHASE_NOT_FOUND' using errcode='22023'; end if;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.purchase_supplier_snapshot(p_supplier public.suppliers)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
select jsonb_build_object('id',p_supplier.id,'name',p_supplier.name,'contact_person',p_supplier.contact_person,'email',p_supplier.email,'phone',p_supplier.phone,'address',p_supplier.address)
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.purchase_totals(p_purchase_order_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with lines as (
 select i.id,i.quantity,i.total_pieces,i.line_total,i.unit_cost,i.pieces_per_unit,coalesce(r.received_quantity,0) received_quantity,coalesce(r.received_pieces,0) received_pieces,coalesce(r.received_cost,0) received_cost
 from public.purchase_order_items i left join lateral(select sum(ri.quantity) received_quantity,sum(ri.total_pieces) received_pieces,sum(ri.line_total) received_cost from public.purchase_receipt_items ri where ri.purchase_order_item_id=i.id) r on true
 where i.purchase_order_id=p_purchase_order_id
 )
 select jsonb_build_object(
 'line_count',count(*),'ordered_units',coalesce(sum(quantity),0),'ordered_pieces',coalesce(sum(total_pieces),0),'ordered_cost',coalesce(sum(line_total),0),
 'received_units',coalesce(sum(received_quantity),0),'received_pieces',coalesce(sum(received_pieces),0),'received_cost',coalesce(sum(received_cost),0),
 'unreceived_units',coalesce(sum(quantity-received_quantity),0),'unreceived_pieces',coalesce(sum(total_pieces-received_pieces),0),'unreceived_cost',coalesce(sum(line_total-received_cost),0)
 ) from lines;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.receive_purchase_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_old public.purchase_orders%rowtype; v_replay jsonb; v_reference text; v_notes text; v_item jsonb; v_line public.purchase_order_items%rowtype; v_line_id uuid; v_batch_number text; v_exp date; v_qty integer; v_lines jsonb:='[]'::jsonb; v_now timestamptz; v_today date; v_group record; v_received bigint; v_receipt public.purchase_receipts%rowtype; v_batch uuid; v_record record; v_status text; v_totals jsonb; v_result jsonb;
begin
 if p_id is null or p_expected_version is null or p_expected_version<1 then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 perform gfh_private.catalog_keys(p_data,array['supplier_delivery_reference','notes','lines']);
 if jsonb_typeof(p_data->'lines') is distinct from 'array' then raise exception 'GFH_INVALID_RECEIPT_ITEMS' using errcode='22023'; end if;
 if jsonb_array_length(p_data->'lines') not between 1 and 100 then raise exception 'GFH_INVALID_RECEIPT_ITEMS' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','purchase_receive','id',p_id,'version',p_expected_version,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 select * into v_old from public.purchase_orders where id=p_id for update;
 if not found then raise exception 'GFH_PURCHASE_NOT_FOUND' using errcode='22023'; end if;
 if v_old.row_version<>p_expected_version then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 if v_old.status not in ('ordered','partially_received') then raise exception 'GFH_INVALID_PURCHASE_TRANSITION' using errcode='22023'; end if;
 v_reference:=gfh_private.catalog_text(p_data,'supplier_delivery_reference',120,true);
 v_notes:=gfh_private.catalog_text(p_data,'notes',3000,true,true);
 v_now:=clock_timestamp(); v_today:=(v_now at time zone 'Asia/Manila')::date;
 for v_item in select value from jsonb_array_elements(p_data->'lines') loop
 perform gfh_private.catalog_keys(v_item,array['purchase_order_item_id','batch_number','expiration_date','quantity']);
 v_line_id:=gfh_private.catalog_uuid(v_item,'purchase_order_item_id');
 v_batch_number:=gfh_private.catalog_text(v_item,'batch_number',120,false);
 v_exp:=gfh_private.purchase_date(v_item,'expiration_date',false);
 v_qty:=gfh_private.catalog_integer(v_item,'quantity',1,2147483647);
 if v_exp<=v_today then raise exception 'GFH_INVALID_EXPIRATION_DATE' using errcode='22023'; end if;
 select * into v_line from public.purchase_order_items where id=v_line_id and purchase_order_id=p_id;
 if not found then raise exception 'GFH_PURCHASE_LINE_NOT_FOUND' using errcode='22023'; end if;
 if v_qty::bigint*v_line.pieces_per_unit>2147483647 then raise exception 'GFH_STOCK_LIMIT' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(v_lines) j where (j->>'purchase_order_item_id')::uuid=v_line_id and lower(j->>'batch_number')=lower(v_batch_number) and (j->>'expiration_date')::date=v_exp) then raise exception 'GFH_DUPLICATE_RECEIPT_LOT' using errcode='22023'; end if;
 v_lines:=v_lines||jsonb_build_array(jsonb_build_object('purchase_order_item_id',v_line_id,'variant_id',v_line.variant_id,'batch_number',v_batch_number,'expiration_date',v_exp,'quantity',v_qty,'pieces_per_unit',v_line.pieces_per_unit,'unit_cost',v_line.unit_cost));
 end loop;
 -- The purchase order lock serializes all receipts and closure operations.
 for v_group in select (j->>'purchase_order_item_id')::uuid line_id,sum((j->>'quantity')::bigint) qty from jsonb_array_elements(v_lines) j group by 1 loop
 select * into v_line from public.purchase_order_items where id=v_group.line_id and purchase_order_id=p_id;
 select coalesce(sum(quantity),0) into v_received from public.purchase_receipt_items where purchase_order_item_id=v_group.line_id;
 if v_received+v_group.qty>v_line.quantity then raise exception 'GFH_PURCHASE_OVER_RECEIPT' using errcode='22023'; end if;
 end loop;
 -- Match the existing checkout and stock adjustment variant lock order.
 perform v.id from public.product_variants v where v.id in(select (j->>'variant_id')::uuid from jsonb_array_elements(v_lines) j) order by v.id for update of v;
 v_now:=clock_timestamp(); v_today:=(v_now at time zone 'Asia/Manila')::date;
 if exists(select 1 from jsonb_array_elements(v_lines) j where (j->>'expiration_date')::date<=v_today) then raise exception 'GFH_INVALID_EXPIRATION_DATE' using errcode='22023'; end if;
 insert into public.purchase_receipts(purchase_order_id,supplier_delivery_reference,notes,received_by,received_at) values(p_id,v_reference,v_notes,p_actor,v_now) returning * into v_receipt;
 -- Each accepted lot gets a new physical batch; identical supplier lot labels in
 -- different receipts are deliberately not merged across cost bases.
 for v_record in select (j->>'purchase_order_item_id')::uuid line_id,(j->>'variant_id')::uuid variant_id,j->>'batch_number' batch_number,(j->>'expiration_date')::date expiration_date,(j->>'quantity')::integer qty,(j->>'pieces_per_unit')::integer pieces,(j->>'unit_cost')::numeric cost from jsonb_array_elements(v_lines) j order by (j->>'variant_id')::uuid,(j->>'purchase_order_item_id')::uuid,(j->>'expiration_date')::date,j->>'batch_number' loop
 insert into public.stock_batches(variant_id,batch_number,quantity_on_hand,quantity_reserved,expiration_date,received_at,created_at,purchase_order_item_id,purchase_receipt_id,purchase_unit_cost,purchase_pieces_per_unit)
 values(v_record.variant_id,v_record.batch_number,(v_record.qty::bigint*v_record.pieces)::integer,0,v_record.expiration_date,v_now,v_now,v_record.line_id,v_receipt.id,v_record.cost,v_record.pieces) returning id into v_batch;
 insert into public.purchase_receipt_items(receipt_id,purchase_order_id,purchase_order_item_id,batch_id,quantity,unit_cost,pieces_per_unit) values(v_receipt.id,p_id,v_record.line_id,v_batch,v_record.qty,v_record.cost,v_record.pieces);
 insert into public.stock_movements(batch_id,movement_type,quantity_change,reserved_change,remarks,performed_by,created_at)
 values(v_batch,'receipt',(v_record.qty::bigint*v_record.pieces)::integer,0,'Purchase receipt '||v_receipt.receipt_number||' / '||v_old.purchase_order_number,p_actor,v_now);
 end loop;
 v_totals:=gfh_private.purchase_totals(p_id);
 v_status:=case when (v_totals->>'unreceived_units')::bigint=0 then 'received' else 'partially_received' end;
 update public.purchase_orders set status=v_status,updated_at=v_now where id=p_id;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details,created_at) values(p_actor,'purchase_receive','purchase_order',p_id,'Accepted inspected supplier goods into warehouse',jsonb_build_object('request_id',p_request_id,'receipt_id',v_receipt.id,'receipt_number',v_receipt.receipt_number,'from_status',v_old.status,'to_status',v_status,'received_pieces',(select sum(total_pieces) from public.purchase_receipt_items where receipt_id=v_receipt.id),'received_cost',(select sum(line_total) from public.purchase_receipt_items where receipt_id=v_receipt.id)),v_now);
 v_result:=jsonb_build_object('receipt_id',v_receipt.id,'receipt_number',v_receipt.receipt_number,'purchase',gfh_private.purchase_snapshot(p_id));
 return gfh_private.admin_finish_request(p_actor,p_request_id,v_result);
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.report_customer_row(p_customer_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select jsonb_build_object('id',u.id,'first_name',p.first_name,'last_name',p.last_name,'email',u.email,'phone',p.phone,'created_at',u.created_at,
 'status',case when u.banned_until>now() then 'disabled' when u.email_confirmed_at is not null then 'verified' else 'unverified' end,
 'profile_complete',btrim(p.first_name)<>'' and btrim(p.last_name)<>'' and coalesce(p.phone,'') ~ '^[+]639[0-9]{9}$',
 'order_count',(select count(*) from public.orders o where o.customer_id=u.id),
 'completed_order_count',(select count(*) from public.orders o where o.customer_id=u.id and o.status in('completed','delivered')),
 'cancelled_order_count',(select count(*) from public.orders o where o.customer_id=u.id and o.status='cancelled'),
 'lifetime_merchandise',(select coalesce(sum(s.subtotal),0) from public.sales s join public.orders o on o.id=s.order_id where o.customer_id=u.id and s.sales_channel='online'),
 'last_order_at',(select max(o.created_at) from public.orders o where o.customer_id=u.id))
from auth.users u join public.profiles p on p.id=u.id join public.user_roles r on r.user_id=u.id where u.id=p_customer_id and r.role='customer' and not u.is_anonymous and u.deleted_at is null and nullif(btrim(u.email),'') is not null;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.report_sale_lines(p_sale_id uuid)
 RETURNS TABLE(sale_item_id uuid, total_pieces bigint, allocated_pieces bigint, known_pieces bigint, known_cost numeric, allocation_valid boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with source as (
 select i.id,i.total_pieces,i.order_item_id,i.variant_id,s.sales_channel,s.order_id
 from public.sale_items i join public.sales s on s.id=i.sale_id where i.sale_id=p_sale_id
), allocations as (
 select i.id sale_item_id,a.quantity_pieces,b.purchase_unit_cost unit_cost,b.purchase_pieces_per_unit denominator,
 (a.allocation_status='fulfilled' and a.variant_id=i.variant_id and oi.order_id=i.order_id and oi.variant_id=i.variant_id) valid
 from source i join public.order_items oi on oi.id=i.order_item_id join public.order_stock_allocations a on a.order_item_id=oi.id join public.stock_batches b on b.id=a.batch_id
 where i.sales_channel='online'
 union all
 select i.id,a.quantity_pieces,a.purchase_unit_cost,a.purchase_pieces_per_unit,
 (i.order_item_id is null and a.variant_id=i.variant_id and m.id is not null and m.batch_id=a.batch_id and m.movement_type='sale' and m.quantity_change=-a.quantity_pieces and m.reserved_change=0 and row(a.purchase_unit_cost,a.purchase_pieces_per_unit) is not distinct from row(b.purchase_unit_cost,b.purchase_pieces_per_unit)) valid
 from source i join public.sale_stock_allocations a on a.sale_item_id=i.id join public.stock_batches b on b.id=a.batch_id left join public.stock_movements m on m.sale_stock_allocation_id=a.id
 where i.sales_channel='walk_in'
), sums as (
 select i.id,i.total_pieces,coalesce(sum(a.quantity_pieces),0)::bigint allocated,
 coalesce(sum(a.quantity_pieces) filter(where a.unit_cost is not null and a.denominator>1),0)::bigint known,
 coalesce(sum(a.quantity_pieces::numeric*a.unit_cost/nullif(a.denominator,0)),0) cost,
 coalesce(bool_and(a.valid),false) and coalesce(sum(a.quantity_pieces),0)=i.total_pieces valid
 from source i left join allocations a on a.sale_item_id=i.id group by i.id,i.total_pieces
)
select id,total_pieces,allocated,case when valid then known else 0 end,case when valid then cost else 0 end,valid from sums;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.report_sale_row(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare s public.sales%rowtype; v_order_number text; v_customer uuid; v_operator text; v_lines bigint; v_pieces bigint; v_known bigint; v_cost numeric; v_line_total numeric; v_alloc_valid boolean; v_review boolean; v_financial_review boolean; v_allocation_review boolean; v_status text; v_paid numeric; v_payment_count bigint; v_payment_valid boolean; v_cogs numeric; v_profit numeric;
begin
 select * into s from public.sales where id=p_sale_id;
 if not found then raise exception 'GFH_REPORT_SALE_NOT_FOUND' using errcode='22023'; end if;
 select o.order_number,o.customer_id into v_order_number,v_customer from public.orders o where o.id=s.order_id;
 select coalesce(r.operator_name,nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),'')) into v_operator from public.sales x left join gfh_private.pos_cash_receipts r on r.sale_id=x.id left join public.profiles p on p.id=x.processed_by where x.id=s.id;
 select count(*),coalesce(sum(l.total_pieces),0),coalesce(sum(l.known_pieces),0),coalesce(sum(l.known_cost),0),coalesce(bool_and(l.allocation_valid),false)
 into v_lines,v_pieces,v_known,v_cost,v_alloc_valid from gfh_private.report_sale_lines(s.id) l;
 select coalesce(sum(i.line_total),0) into v_line_total from public.sale_items i where i.sale_id=s.id;
 select count(*),coalesce(sum(p.amount) filter(where p.payment_status='confirmed'),0),coalesce(bool_and(p.payment_status='confirmed' and p.confirmed_at is not null and p.amount=s.total),false) into v_payment_count,v_paid,v_payment_valid
 from public.payments p where (s.sales_channel='online' and p.order_id=s.order_id) or (s.sales_channel='walk_in' and p.sale_id=s.id);
 v_allocation_review:=not v_alloc_valid or v_lines=0 or v_pieces<=0 or v_line_total<>s.subtotal; v_financial_review:=v_payment_count<>1 or not v_payment_valid or v_paid<>s.total;
 if s.sales_channel='online' then
 v_financial_review:=v_financial_review or gfh_private.order_financial_review_required(s.order_id);
 else
 v_financial_review:=v_financial_review or not exists(select 1 from gfh_private.pos_cash_receipts r join public.payments p on p.id=r.payment_id and p.sale_id=r.sale_id where r.sale_id=s.id and r.cash_received-r.change_given=s.total and p.payment_status='confirmed' and p.payment_method='cash');
 end if;
 v_review:=v_allocation_review or v_financial_review; v_status:=case when v_review then 'review_required' when v_known=0 then 'unknown' when v_known<v_pieces then 'partial' else 'known' end;
 if v_review then v_known:=0; v_cost:=0; end if;
 if v_status='known' then v_cogs:=round(v_cost,2); v_profit:=s.subtotal-v_cogs; end if;
 return to_jsonb(s)||jsonb_build_object('order_number',v_order_number,'customer_id',v_customer,'operator_name',v_operator,'operator_name_historical',s.sales_channel='walk_in',
 'line_count',v_lines,'pieces',v_pieces,'confirmed_payment_amount',v_paid,'review_required',v_review,'financial_review_required',v_financial_review,'allocation_review_required',v_allocation_review,
 'cost_status',v_status,'known_cost_pieces',v_known,'unknown_cost_pieces',v_pieces-v_known,'known_allocated_cost',case when v_known>0 then round(v_cost,2) else null end,
 'cost_of_goods_sold',v_cogs,'gross_profit',v_profit,'gross_margin_pct',case when v_profit is not null and s.subtotal>0 then round(100*v_profit/s.subtotal,2) else null end);
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.report_sales_rows(p_start date, p_end date, p_channel text, p_search text)
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select gfh_private.report_sale_row(s.id) from public.sales s left join public.orders o on o.id=s.order_id left join gfh_private.pos_cash_receipts r on r.sale_id=s.id
where s.created_at>=(p_start::timestamp at time zone 'Asia/Manila') and s.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila')
and (p_channel is null or s.sales_channel=p_channel)
and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',s.sale_number,s.customer_name,o.order_number,r.operator_name)),lower(btrim(p_search)))>0
or exists(select 1 from public.sale_items i where i.sale_id=s.id and strpos(lower(concat_ws(' ',i.product_name,i.brand_name,i.variant_name,i.size_label)),lower(btrim(p_search)))>0)
or exists(select 1 from public.payments p where ((s.sales_channel='online' and p.order_id=s.order_id) or (s.sales_channel='walk_in' and p.sale_id=s.id)) and strpos(lower(coalesce(p.reference_number,'')),lower(btrim(p_search)))>0));
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.report_summarize_sales(p_start date, p_end date, p_channel text, p_search text, p_cost_status text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with rows as materialized(select j from gfh_private.report_sales_rows(p_start,p_end,p_channel,p_search) j where p_cost_status='all' or j->>'cost_status'=p_cost_status),
 sums as (
 select count(*) n,coalesce(sum((j->>'subtotal')::numeric),0) merchandise,coalesce(sum((j->>'delivery_fee')::numeric),0) fees,
 coalesce(sum((j->>'total')::numeric),0) total,coalesce(sum((j->>'confirmed_payment_amount')::numeric),0) confirmed,
 coalesce(sum((j->>'pieces')::bigint),0) pieces,coalesce(sum((j->>'known_cost_pieces')::bigint),0) known_pieces,
 count(*) filter(where j->>'cost_status'='known') known_sales,
 count(*) filter(where j->>'cost_status'='partial') partial_sales,
 count(*) filter(where j->>'cost_status'='unknown') unknown_sales,
 count(*) filter(where j->>'cost_status'='review_required') review_sales,
 coalesce(sum((j->>'subtotal')::numeric) filter(where j->>'cost_status'='known'),0) costed_revenue,
 sum((j->>'cost_of_goods_sold')::numeric) costed_cogs,
 sum((j->>'gross_profit')::numeric) costed_profit,
 sum((j->>'known_allocated_cost')::numeric) known_allocated_cost,
 coalesce(sum((j->>'subtotal')::numeric) filter(where j->>'sales_channel'='online'),0) online,
 coalesce(sum((j->>'subtotal')::numeric) filter(where j->>'sales_channel'='walk_in'),0) walk_in
 from rows)
select jsonb_build_object('transactions',n,'merchandise_sales',merchandise,'delivery_fees',fees,'transaction_total',total,'confirmed_payments_for_sales',confirmed,
 'pieces_sold',pieces,'known_cost_pieces',known_pieces,'unknown_cost_pieces',pieces-known_pieces,
 'cost_coverage_pct',case when pieces>0 then round(100::numeric*known_pieces/pieces,2) else null end,
 'fully_costed_sales',known_sales,'partially_costed_sales',partial_sales,'unknown_cost_sales',unknown_sales,'review_required_sales',review_sales,
 'fully_costed_merchandise',costed_revenue,'fully_costed_cogs',costed_cogs,'fully_costed_gross_profit',costed_profit,
 'fully_costed_margin_pct',case when costed_revenue>0 then round(100*costed_profit/costed_revenue,2) else null end,
 'known_allocated_cost',known_allocated_cost,'gross_profit_available',n>0 and known_sales=n,
 'cost_of_goods_sold',case when n>0 and known_sales=n then costed_cogs else null end,
 'gross_profit',case when n>0 and known_sales=n then costed_profit else null end,
 'gross_margin_pct',case when n>0 and known_sales=n and merchandise>0 then round(100*costed_profit/merchandise,2) else null end,
 'online_sales',online,'walk_in_sales',walk_in) from sums;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.report_validate_period(p_start date, p_end date, p_channel text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
 if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end) or p_start<date '1900-01-01' or p_end>(now() at time zone 'Asia/Manila')::date or p_end<p_start or p_end-p_start>3659 or (p_channel is not null and p_channel not in ('online','walk_in')) then
 raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023';
 end if;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.require_admin()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid:=auth.uid(); v_session text:=auth.jwt()->>'session_id';
begin
 if pg_catalog.current_setting('role',true) is distinct from 'authenticated' or v_uid is null then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 if not exists(select 1 from auth.users u join public.user_roles r on r.user_id=u.id where u.id=v_uid and r.role='admin' and u.email_confirmed_at is not null and nullif(btrim(u.email),'') is not null and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) then raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501'; end if;
 if v_session is null or v_session !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 if not exists(select 1 from auth.sessions s where s.id=v_session::uuid and s.user_id=v_uid and (s.not_after is null or s.not_after>now())) then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 return v_uid;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.save_customer_address(p_address_id uuid, p_address jsonb, p_label text DEFAULT 'Home'::text, p_make_default boolean DEFAULT false, p_create boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid;
  v_address jsonb;
  v_label text;
  v_existing public.addresses%rowtype;
  v_saved public.addresses%rowtype;
  v_exists boolean;
begin
  v_uid := gfh_private.checkout_customer_id();
  if p_address_id is null then
    raise exception 'GFH_INVALID_ADDRESS_ID' using errcode = '22023';
  end if;
  if p_make_default is null or p_create is null then
    raise exception 'GFH_INVALID_ADDRESS_OPTIONS' using errcode = '22023';
  end if;
  v_label := pg_catalog.btrim(p_label);
  if v_label is null or v_label = '' or pg_catalog.length(v_label) > 50
     or v_label ~ '[[:cntrl:]]' then
    raise exception 'GFH_INVALID_ADDRESS_LABEL' using errcode = '22023';
  end if;
  v_address := gfh_private.normalize_checkout_address(p_address);

  -- An existing parent row also serializes creation when this owner has no
  -- address rows yet. Never lock an address before taking this owner mutex.
  perform 1 from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'GFH_PROFILE_INCOMPLETE' using errcode = '22023';
  end if;

  select a.* into v_existing from public.addresses a
    where a.id = p_address_id and a.user_id = v_uid for update;
  v_exists := found;

  if p_create then
    if v_exists then
      -- The client persists a UUID for a new form before sending it. A retry
      -- with the identical normalized address/label returns the current row.
      -- It never re-applies an older default choice or overwrites later edits.
      if v_existing.label is distinct from v_label
         or pg_catalog.jsonb_build_object(
           'recipient_name', v_existing.recipient_name,
           'phone', v_existing.phone,
           'province', v_existing.province,
           'city', v_existing.city,
           'barangay', v_existing.barangay,
           'street', v_existing.street,
           'zip_code', v_existing.zip_code,
           'landmark', v_existing.landmark
         ) is distinct from v_address then
        raise exception 'GFH_ADDRESS_CONFLICT' using errcode = 'P0001';
      end if;
      return pg_catalog.to_jsonb(v_existing);
    end if;

    -- Give the same conflict response for an ID owned by another customer.
    -- Read it only for collision detection; do not lock or return that row.
    if exists (select 1 from public.addresses a where a.id = p_address_id) then
      raise exception 'GFH_ADDRESS_CONFLICT' using errcode = 'P0001';
    end if;

    if p_make_default then
      update public.addresses set is_default = false
        where user_id = v_uid and is_default;
    end if;

    insert into public.addresses (
      id, user_id, label, recipient_name, phone, province, city, barangay,
      street, zip_code, landmark, is_default
    ) values (
      p_address_id, v_uid, v_label,
      v_address->>'recipient_name', v_address->>'phone',
      v_address->>'province', v_address->>'city', v_address->>'barangay',
      v_address->>'street', v_address->>'zip_code', v_address->>'landmark',
      p_make_default
    ) returning * into v_saved;
  else
    -- An edit can never insert or recreate a deleted address.
    if not v_exists then
      raise exception 'GFH_ADDRESS_NOT_FOUND' using errcode = '22023';
    end if;
    if p_make_default then
      update public.addresses set is_default = false
        where user_id = v_uid and is_default and id <> p_address_id;
    end if;

    update public.addresses set
      label = v_label,
      recipient_name = v_address->>'recipient_name',
      phone = v_address->>'phone',
      province = v_address->>'province',
      city = v_address->>'city',
      barangay = v_address->>'barangay',
      street = v_address->>'street',
      zip_code = v_address->>'zip_code',
      landmark = v_address->>'landmark',
      is_default = case when p_make_default then true else v_existing.is_default end
    where id = p_address_id and user_id = v_uid
    returning * into v_saved;
    if not found then
      raise exception 'GFH_ADDRESS_NOT_FOUND' using errcode = '22023';
    end if;
  end if;
  return pg_catalog.to_jsonb(v_saved);
exception when unique_violation then
  -- Handles a concurrent cross-owner UUID collision without exposing row data.
  -- Reraising rolls back this call, including any previous default change.
  raise exception 'GFH_ADDRESS_CONFLICT' using errcode = 'P0001';
end;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.save_purchase_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_old public.purchase_orders%rowtype; v_supplier public.suppliers%rowtype; v_supplier_id uuid; v_reference text; v_notes text; v_expected date; v_replay jsonb; v_item jsonb; v_unit uuid; v_units uuid[]:=array[]::uuid[]; v_qty integer; v_cost numeric; v_lines jsonb:='[]'::jsonb; v_total numeric:=0; v_record record; v_result jsonb;
begin
 if p_id is null or p_expected_version is null or p_expected_version<0 then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 perform gfh_private.catalog_keys(p_data,array['supplier_id','supplier_reference','expected_delivery_date','notes','items']);
 if jsonb_typeof(p_data->'items') is distinct from 'array' then raise exception 'GFH_INVALID_PURCHASE_ITEMS' using errcode='22023'; end if;
 if jsonb_array_length(p_data->'items') not between 1 and 50 then raise exception 'GFH_INVALID_PURCHASE_ITEMS' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','purchase_save','id',p_id,'version',p_expected_version,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 select * into v_old from public.purchase_orders where id=p_id for update;
 if (p_expected_version=0 and found) or (p_expected_version>0 and (not found or v_old.row_version<>p_expected_version)) then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 if p_expected_version>0 and v_old.status<>'draft' then raise exception 'GFH_INVALID_PURCHASE_TRANSITION' using errcode='22023'; end if;
 v_supplier_id:=gfh_private.catalog_uuid(p_data,'supplier_id');
 v_reference:=gfh_private.catalog_text(p_data,'supplier_reference',120,true);
 v_notes:=gfh_private.catalog_text(p_data,'notes',3000,true,true);
 v_expected:=gfh_private.purchase_date(p_data,'expected_delivery_date',true);
 if v_expected is not null and v_expected<(clock_timestamp() at time zone 'Asia/Manila')::date then raise exception 'GFH_INVALID_PURCHASE_DATE' using errcode='22023'; end if;
 select * into v_supplier from public.suppliers where id=v_supplier_id for share;
 if not found or not v_supplier.is_active then raise exception 'GFH_SUPPLIER_UNAVAILABLE' using errcode='22023'; end if;
 for v_item in select value from jsonb_array_elements(p_data->'items') loop
 perform gfh_private.catalog_keys(v_item,array['selling_unit_id','quantity','unit_cost']);
 v_unit:=gfh_private.catalog_uuid(v_item,'selling_unit_id');
 v_qty:=gfh_private.catalog_integer(v_item,'quantity',1,2147483647);
 v_cost:=gfh_private.catalog_price(v_item,'unit_cost');
 if v_unit=any(v_units) then raise exception 'GFH_DUPLICATE_PURCHASE_UNIT' using errcode='22023'; end if;
 v_units:=array_append(v_units,v_unit);
 v_total:=v_total+v_qty*v_cost;
 if v_total>9999999999.99 then raise exception 'GFH_PURCHASE_AMOUNT_TOO_LARGE' using errcode='22023'; end if;
 v_lines:=v_lines||jsonb_build_array(jsonb_build_object('selling_unit_id',v_unit,'quantity',v_qty,'unit_cost',v_cost));
 end loop;
 perform gfh_private.lock_purchase_units(v_units);
 for v_record in select s.id,s.pieces_per_unit,(j->>'quantity')::integer qty from public.selling_units s join jsonb_array_elements(v_lines) j on s.id=(j->>'selling_unit_id')::uuid loop
 if v_record.qty::bigint*v_record.pieces_per_unit>2147483647 then raise exception 'GFH_STOCK_LIMIT' using errcode='22023'; end if;
 end loop;
 if p_expected_version=0 then
 insert into public.purchase_orders(id,supplier_id,supplier_reference,created_by,status,expected_delivery_date,notes,supplier_snapshot) values(p_id,v_supplier_id,v_reference,p_actor,'draft',v_expected,v_notes,gfh_private.purchase_supplier_snapshot(v_supplier));
 else
 update public.purchase_orders set supplier_id=v_supplier_id,supplier_reference=v_reference,expected_delivery_date=v_expected,notes=v_notes,supplier_snapshot=gfh_private.purchase_supplier_snapshot(v_supplier),updated_at=clock_timestamp() where id=p_id;
 -- Draft line replacement only; ordered and received lines are immutable.
 delete from public.purchase_order_items where purchase_order_id=p_id;
 end if;
 insert into public.purchase_order_items(purchase_order_id,variant_id,selling_unit_id,product_name,brand_name,sku,variant_name,size_label,unit_name,pieces_per_unit,quantity,unit_cost)
 select p_id,v.id,s.id,p.name,b.name,v.sku,v.variant_name,v.size_label,s.unit_name,s.pieces_per_unit,(j->>'quantity')::int,(j->>'unit_cost')::numeric
 from jsonb_array_elements(v_lines) j join public.selling_units s on s.id=(j->>'selling_unit_id')::uuid join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id join public.brands b on b.id=p.brand_id;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details) values(p_actor,case when p_expected_version=0 then 'purchase_create_draft' else 'purchase_update_draft' end,'purchase_order',p_id,'Saved purchase order draft',jsonb_build_object('request_id',p_request_id,'from_status',case when p_expected_version=0 then null else 'draft' end,'to_status','draft','ordered_cost',v_total));
 v_result:=jsonb_build_object('purchase',gfh_private.purchase_snapshot(p_id));
 return gfh_private.admin_finish_request(p_actor,p_request_id,v_result);
exception when unique_violation then raise exception 'GFH_PURCHASE_DUPLICATE' using errcode='22023';
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.save_supplier_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_old public.suppliers%rowtype; v_new public.suppliers%rowtype; v_replay jsonb; v_name text; v_contact text; v_email text; v_phone text; v_address text; v_notes text; v_active boolean;
begin
 if p_id is null or p_expected_version is null or p_expected_version<0 then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 perform gfh_private.catalog_keys(p_data,array['name','contact_person','email','phone','address','notes','is_active']);
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','supplier','id',p_id,'version',p_expected_version,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 v_name:=gfh_private.catalog_text(p_data,'name',180,false);
 v_contact:=gfh_private.catalog_text(p_data,'contact_person',150,true);
 v_email:=gfh_private.catalog_text(p_data,'email',254,true);
 v_phone:=gfh_private.catalog_text(p_data,'phone',50,true);
 v_address:=gfh_private.catalog_text(p_data,'address',1000,true,true);
 v_notes:=gfh_private.catalog_text(p_data,'notes',2000,true,true);
 v_active:=gfh_private.catalog_bool(p_data,'is_active');
 if v_email is not null and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'GFH_INVALID_SUPPLIER_EMAIL' using errcode='22023'; end if;
 if v_phone is not null and (v_phone !~ '^[+0-9() .-]+$' or v_phone !~ '[0-9]') then raise exception 'GFH_INVALID_SUPPLIER_PHONE' using errcode='22023'; end if;
 select * into v_old from public.suppliers where id=p_id for update;
 if (p_expected_version=0 and found) or (p_expected_version>0 and (not found or v_old.row_version<>p_expected_version)) then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 if p_expected_version=0 then
 insert into public.suppliers(id,name,contact_person,email,phone,address,notes,is_active) values(p_id,v_name,v_contact,v_email,v_phone,v_address,v_notes,v_active) returning * into v_new;
 else
 update public.suppliers set name=v_name,contact_person=v_contact,email=v_email,phone=v_phone,address=v_address,notes=v_notes,is_active=v_active,updated_at=clock_timestamp() where id=p_id returning * into v_new;
 end if;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details) values(p_actor,case when p_expected_version=0 then 'supplier_create' else 'supplier_update' end,'supplier',p_id,'Administrator supplier change',jsonb_build_object('request_id',p_request_id,'before',case when p_expected_version=0 then null else to_jsonb(v_old) end,'after',to_jsonb(v_new)));
 return gfh_private.admin_finish_request(p_actor,p_request_id,jsonb_build_object('supplier',to_jsonb(v_new)));
exception when unique_violation then raise exception 'GFH_SUPPLIER_DUPLICATE' using errcode='22023';
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.set_customer_default_address(p_address_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid;
  v_saved public.addresses%rowtype;
begin
  v_uid := gfh_private.checkout_customer_id();
  if p_address_id is null then
    raise exception 'GFH_INVALID_ADDRESS_ID' using errcode = '22023';
  end if;
  perform 1 from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'GFH_PROFILE_INCOMPLETE' using errcode = '22023';
  end if;

  -- Verify ownership/existence before changing the current default.
  select a.* into v_saved from public.addresses a
    where a.id = p_address_id and a.user_id = v_uid for update;
  if not found then
    raise exception 'GFH_ADDRESS_NOT_FOUND' using errcode = '22023';
  end if;
  if v_saved.is_default then
    return pg_catalog.to_jsonb(v_saved);
  end if;

  update public.addresses set is_default = false
    where user_id = v_uid and is_default and id <> p_address_id;
  update public.addresses set is_default = true
    where id = p_address_id and user_id = v_uid
    returning * into v_saved;
  if not found then
    raise exception 'GFH_ADDRESS_NOT_FOUND' using errcode = '22023';
  end if;
  return pg_catalog.to_jsonb(v_saved);
end;
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.staff_access_epoch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if new.status='active' and old.status is distinct from 'active' then
 new.access_since:=clock_timestamp();
 else
 new.access_since:=old.access_since;
 end if;
 return new;
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.staff_action_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_old gfh_private.staff_accounts%rowtype; v_replay jsonb; v_reason text; v_name text; v_uid uuid; v_status text; v_now timestamptz:=clock_timestamp();
begin
 if p_id is null or p_expected_version is null or p_expected_version<1 or p_action is null or p_action not in ('activate','suspend','reactivate','cancel_invite','reopen_invite','rename') then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 if p_action='rename' then
 perform gfh_private.catalog_keys(p_data,array['display_name']); v_name:=gfh_private.catalog_text(p_data,'display_name',180,false);
 else
 perform gfh_private.catalog_keys(p_data,array['reason']); v_reason:=gfh_private.catalog_text(p_data,'reason',500,false);
 end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','staff_action','id',p_id,'version',p_expected_version,'action',p_action,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 -- For linked staff, lock the identity before the staff record: same lock order as POS.
 select a.user_id into v_uid from gfh_private.staff_accounts a where a.id=p_id;
 if v_uid is not null then
 perform u.id from auth.users u where u.id=v_uid for share of u;
 perform r.user_id from public.user_roles r where r.user_id=v_uid for share of r;
 end if;
 select * into v_old from gfh_private.staff_accounts where id=p_id for update;
 if not found then raise exception 'GFH_STAFF_NOT_FOUND' using errcode='22023'; end if;
 if v_old.row_version<>p_expected_version then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 v_status:=v_old.status;
 if p_action='activate' then
 if v_old.status<>'invited' then raise exception 'GFH_INVALID_STAFF_TRANSITION' using errcode='22023'; end if;
 -- The admin chooses an invitation created BEFORE a verified dedicated account.
 -- Existing customers cannot be selected and customer history disqualifies enrollment.
 select u.id into v_uid from auth.users u join public.user_roles r on r.user_id=u.id
 where lower(btrim(u.email))=v_old.email and u.created_at>=v_old.created_at and u.email_confirmed_at is not null
 and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) and r.role='customer'
 for update of u,r;
 if not found or v_uid=p_actor or not gfh_private.staff_ready(v_old.email,v_old.created_at) then raise exception 'GFH_STAFF_ENROLLMENT_NOT_READY' using errcode='22023'; end if;
 update public.user_roles set role='staff' where user_id=v_uid and role='customer';
 if not found then raise exception 'GFH_STAFF_ENROLLMENT_NOT_READY' using errcode='22023'; end if;
 v_status:='active';
 update gfh_private.staff_accounts set user_id=v_uid,status=v_status,activated_at=v_now,status_reason=v_reason,updated_at=v_now where id=p_id;
 elsif p_action='suspend' then
 if v_old.status<>'active' then raise exception 'GFH_INVALID_STAFF_TRANSITION' using errcode='22023'; end if;
 v_status:='suspended';
 update gfh_private.staff_accounts set status=v_status,status_reason=v_reason,updated_at=v_now where id=p_id;
 elsif p_action='reactivate' then
 if v_old.status<>'suspended' then raise exception 'GFH_INVALID_STAFF_TRANSITION' using errcode='22023'; end if;
 if not exists(select 1 from auth.users u join public.user_roles r on r.user_id=u.id where u.id=v_old.user_id and lower(btrim(u.email))=v_old.email and r.role='staff' and u.email_confirmed_at is not null and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) then raise exception 'GFH_STAFF_ENROLLMENT_NOT_READY' using errcode='22023'; end if;
 v_status:='active';
 update gfh_private.staff_accounts set status=v_status,status_reason=v_reason,updated_at=v_now where id=p_id;
 elsif p_action='cancel_invite' then
 if v_old.status<>'invited' then raise exception 'GFH_INVALID_STAFF_TRANSITION' using errcode='22023'; end if;
 v_status:='cancelled';
 update gfh_private.staff_accounts set status=v_status,status_reason=v_reason,updated_at=v_now where id=p_id;
 elsif p_action='reopen_invite' then
 if v_old.status<>'cancelled' then raise exception 'GFH_INVALID_STAFF_TRANSITION' using errcode='22023'; end if;
 v_status:='invited';
 update gfh_private.staff_accounts set status=v_status,status_reason=v_reason,updated_at=v_now where id=p_id;
 else
 update gfh_private.staff_accounts set display_name=v_name,updated_at=v_now where id=p_id;
 end if;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details) values(p_actor,'staff_'||p_action,'staff',p_id,coalesce(v_reason,'Updated staff display name'),jsonb_build_object('request_id',p_request_id,'from_status',v_old.status,'to_status',v_status,'staff_user_id',case when p_action='activate' then v_uid else v_old.user_id end,'reason',v_reason,'display_name',v_name));
 return gfh_private.admin_finish_request(p_actor,p_request_id,jsonb_build_object('staff',gfh_private.staff_row(p_id)));
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.staff_invite_core(p_actor uuid, p_request_id uuid, p_id uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_email text; v_name text; v_replay jsonb;
begin
 if p_id is null then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 perform gfh_private.catalog_keys(p_data,array['email','display_name']);
 v_email:=lower(gfh_private.catalog_text(p_data,'email',254,false));
 v_name:=gfh_private.catalog_text(p_data,'display_name',180,false);
 if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'GFH_INVALID_STAFF_EMAIL' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','staff_invite','id',p_id,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 if exists(select 1 from auth.users u where lower(btrim(u.email))=v_email) then raise exception 'GFH_STAFF_EMAIL_ALREADY_REGISTERED' using errcode='22023'; end if;
 insert into gfh_private.staff_accounts(id,email,display_name,created_by) values(p_id,v_email,v_name,p_actor);
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details) values(p_actor,'staff_invite','staff',p_id,'Created staff enrollment record',jsonb_build_object('request_id',p_request_id,'email',v_email,'role','staff','status','invited'));
 return gfh_private.admin_finish_request(p_actor,p_request_id,jsonb_build_object('staff',gfh_private.staff_row(p_id)));
exception when unique_violation then raise exception 'GFH_STAFF_DUPLICATE' using errcode='22023';
end; $function$
;

CREATE OR REPLACE FUNCTION gfh_private.staff_ready(p_email text, p_created_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select exists(
 select 1 from auth.users u join public.user_roles r on r.user_id=u.id
 where lower(btrim(u.email))=p_email and u.created_at>=p_created_at and u.email_confirmed_at is not null
 and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 and r.role='customer'
 and not exists(select 1 from public.orders o where o.customer_id=u.id)
 and not exists(select 1 from public.addresses a where a.user_id=u.id)
 and not exists(select 1 from gfh_private.checkout_requests q where q.customer_id=u.id)
 and not exists(select 1 from gfh_private.staff_accounts a where a.user_id=u.id)
);
$function$
;

CREATE OR REPLACE FUNCTION gfh_private.staff_row(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select to_jsonb(a)||jsonb_build_object('enrollment_ready',case when a.status='invited' then gfh_private.staff_ready(a.email,a.created_at) else false end,
 'login_eligible',case when a.status='active' then exists(select 1 from auth.users u join public.user_roles r on r.user_id=u.id where u.id=a.user_id and lower(btrim(u.email))=a.email and r.role='staff' and u.email_confirmed_at is not null and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) else false end,
 'sales_count',(select count(*) from public.sales s where s.sales_channel='walk_in' and s.processed_by=a.user_id))
from gfh_private.staff_accounts a where a.id=p_id;
$function$
;

CREATE OR REPLACE FUNCTION public.admin_activity_list(p_start date, p_end date, p_search text DEFAULT NULL::text, p_entity_type text DEFAULT NULL::text, p_action text DEFAULT NULL::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select gfh_private.admin_activity_list(p_start,p_end,p_search,p_entity_type,p_action,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_advance_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_advance_purchase(p_request_id,p_id,p_expected_version,p_action,p_reason);$function$
;

CREATE OR REPLACE FUNCTION public.admin_catalog_detail(p_product_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_catalog_detail(p_product_id);$function$
;

CREATE OR REPLACE FUNCTION public.admin_catalog_list(p_search text DEFAULT NULL::text, p_category_id uuid DEFAULT NULL::uuid, p_brand_id uuid DEFAULT NULL::uuid, p_status text DEFAULT 'all'::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_catalog_list(p_search,p_category_id,p_brand_id,p_status,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_catalog_options()
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_catalog_options();$function$
;

CREATE OR REPLACE FUNCTION public.admin_change_stock(p_request_id uuid, p_action text, p_batch_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_change_stock(p_request_id,p_action,p_batch_id,p_expected_version,p_data);$function$
;

CREATE OR REPLACE FUNCTION public.admin_customer_detail(p_customer_id uuid, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select gfh_private.admin_customer_detail(p_customer_id,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_customer_list(p_search text DEFAULT NULL::text, p_status text DEFAULT 'all'::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select gfh_private.admin_customer_list(p_search,p_status,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_dashboard()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select gfh_private.admin_dashboard(); $function$
;

CREATE OR REPLACE FUNCTION public.admin_financial_report(p_start date, p_end date, p_channel text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select gfh_private.admin_financial_report(p_start,p_end,p_channel);$function$
;

CREATE OR REPLACE FUNCTION public.admin_fulfillment_overview()
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select gfh_private.admin_fulfillment_overview(); $function$
;

CREATE OR REPLACE FUNCTION public.admin_get_order(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select gfh_private.admin_get_order(p_order_id); $function$
;

CREATE OR REPLACE FUNCTION public.admin_inventory_batches(p_variant_id uuid, p_status text DEFAULT 'all'::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_inventory_batches(p_variant_id,p_status,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_inventory_cost_report(p_search text DEFAULT NULL::text, p_status text DEFAULT 'all'::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select gfh_private.admin_inventory_cost_report(p_search,p_status,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_inventory_list(p_search text DEFAULT NULL::text, p_category_id uuid DEFAULT NULL::uuid, p_status text DEFAULT 'all'::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_inventory_list(p_search,p_category_id,p_status,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_invite_staff(p_request_id uuid, p_id uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_invite_staff(p_request_id,p_id,p_data);$function$
;

CREATE OR REPLACE FUNCTION public.admin_list_orders(p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_fulfillment text DEFAULT NULL::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select gfh_private.admin_list_orders(p_search,p_status,p_fulfillment,p_limit,p_offset); $function$
;

CREATE OR REPLACE FUNCTION public.admin_payment_ledger(p_start date, p_end date, p_channel text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_status text DEFAULT 'all'::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select gfh_private.admin_payment_ledger(p_start,p_end,p_channel,p_search,p_status,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_purchase_detail(p_purchase_order_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_purchase_detail(p_purchase_order_id);$function$
;

CREATE OR REPLACE FUNCTION public.admin_purchase_list(p_search text DEFAULT NULL::text, p_supplier_id uuid DEFAULT NULL::uuid, p_status text DEFAULT 'all'::text, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_purchase_list(p_search,p_supplier_id,p_status,p_start,p_end,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_purchase_summary()
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_purchase_summary();$function$
;

CREATE OR REPLACE FUNCTION public.admin_purchase_units(p_search text DEFAULT NULL::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_purchase_units(p_search,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_receive_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_receive_purchase(p_request_id,p_id,p_expected_version,p_data);$function$
;

CREATE OR REPLACE FUNCTION public.admin_receiving_report(p_start date, p_end date, p_supplier_id uuid DEFAULT NULL::uuid, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select gfh_private.admin_receiving_report(p_start,p_end,p_supplier_id,p_search,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_sales_analytics(p_start date, p_end date, p_channel text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select gfh_private.admin_sales_analytics(p_start,p_end,p_channel); $function$
;

CREATE OR REPLACE FUNCTION public.admin_sales_detail(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select gfh_private.admin_sales_detail(p_sale_id);$function$
;

CREATE OR REPLACE FUNCTION public.admin_sales_ledger(p_start date, p_end date, p_channel text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_cost_status text DEFAULT 'all'::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select gfh_private.admin_sales_ledger(p_start,p_end,p_channel,p_search,p_cost_status,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_save_catalog(p_request_id uuid, p_entity text, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_save_catalog(p_request_id,p_entity,p_id,p_expected_version,p_data);$function$
;

CREATE OR REPLACE FUNCTION public.admin_save_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_save_purchase(p_request_id,p_id,p_expected_version,p_data);$function$
;

CREATE OR REPLACE FUNCTION public.admin_save_supplier(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_save_supplier(p_request_id,p_id,p_expected_version,p_data);$function$
;

CREATE OR REPLACE FUNCTION public.admin_search_orders(p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_fulfillment text DEFAULT NULL::text, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_payment text DEFAULT NULL::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select gfh_private.admin_search_orders(p_search,p_status,p_fulfillment,p_start,p_end,p_payment,p_limit,p_offset); $function$
;

CREATE OR REPLACE FUNCTION public.admin_staff_action(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_staff_action(p_request_id,p_id,p_expected_version,p_action,p_data);$function$
;

CREATE OR REPLACE FUNCTION public.admin_staff_list(p_search text DEFAULT NULL::text, p_status text DEFAULT 'all'::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_staff_list(p_search,p_status,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_stock_movements(p_search text DEFAULT NULL::text, p_variant_id uuid DEFAULT NULL::uuid, p_batch_id uuid DEFAULT NULL::uuid, p_type text DEFAULT 'all'::text, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_stock_movements(p_search,p_variant_id,p_batch_id,p_type,p_start,p_end,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.admin_supplier_list(p_search text DEFAULT NULL::text, p_status text DEFAULT 'all'::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.admin_supplier_list(p_search,p_status,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.advance_order_fulfillment(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_cash_received numeric DEFAULT NULL::numeric, p_reason text DEFAULT NULL::text, p_return_verified boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select gfh_private.advance_order_fulfillment(p_order_id,p_request_id,p_expected_version,p_action,p_cash_received,p_reason,p_return_verified); $function$
;

CREATE OR REPLACE FUNCTION public.advance_order_workflow(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_delivery_fee numeric DEFAULT NULL::numeric, p_quote_id uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select gfh_private.advance_order_workflow(p_order_id,p_request_id,p_expected_version,p_action,p_delivery_fee,p_quote_id,p_reason); $function$
;

CREATE OR REPLACE FUNCTION public.delete_customer_address(p_address_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select gfh_private.delete_customer_address(p_address_id);
$function$
;

CREATE OR REPLACE FUNCTION public.employee_access()
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.employee_access();$function$
;

CREATE OR REPLACE FUNCTION public.get_catalog_availability()
 RETURNS TABLE(variant_id uuid, available_pieces bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select a.variant_id,a.available_pieces from gfh_private.catalog_availability() a; $function$
;

CREATE OR REPLACE FUNCTION public.get_customer_order(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select gfh_private.get_customer_order(p_order_id); $function$
;

CREATE OR REPLACE FUNCTION public.get_customer_order_by_request(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select gfh_private.get_customer_order_by_request(p_request_id); $function$
;

CREATE OR REPLACE FUNCTION public.get_order_fulfillment(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select gfh_private.get_order_fulfillment(p_order_id); $function$
;

CREATE OR REPLACE FUNCTION public.get_order_workflow(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select gfh_private.get_order_workflow(p_order_id); $function$
;

CREATE OR REPLACE FUNCTION public.gfh_handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    INSERT INTO public.profiles (
        id,
        first_name,
        last_name,
        phone
    )
    VALUES (
        NEW.id,
        COALESCE(
            NEW.raw_user_meta_data ->> 'first_name', ''
        ),
        COALESCE(
            NEW.raw_user_meta_data ->> 'last_name', ''
        ),
        NEW.raw_user_meta_data ->> 'phone'
    );

    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'customer');

    RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.place_customer_order(p_request_id uuid, p_items jsonb, p_fulfillment_method text, p_payment_method text, p_delivery_address jsonb DEFAULT NULL::jsonb, p_notes text DEFAULT NULL::text, p_address_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select gfh_private.place_customer_order(p_request_id,p_items,p_fulfillment_method,p_payment_method,p_delivery_address,p_notes,p_address_id);
$function$
;

CREATE OR REPLACE FUNCTION public.pos_catalog(p_search text DEFAULT NULL::text, p_category_id uuid DEFAULT NULL::uuid, p_brand_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.pos_catalog(p_search,p_category_id,p_brand_id,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.pos_complete_sale(p_request_id uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.pos_complete_sale(p_request_id,p_data);$function$
;

CREATE OR REPLACE FUNCTION public.pos_sale_by_request(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.pos_sale_by_request(p_request_id);$function$
;

CREATE OR REPLACE FUNCTION public.pos_sale_detail(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.pos_sale_detail(p_sale_id);$function$
;

CREATE OR REPLACE FUNCTION public.pos_sales_list(p_search text DEFAULT NULL::text, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select gfh_private.pos_sales_list(p_search,p_start,p_end,p_limit,p_offset);$function$
;

CREATE OR REPLACE FUNCTION public.save_customer_address(p_address_id uuid, p_address jsonb, p_label text DEFAULT 'Home'::text, p_make_default boolean DEFAULT false, p_create boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select gfh_private.save_customer_address(
    p_address_id, p_address, p_label, p_make_default, p_create
  );
$function$
;

CREATE OR REPLACE FUNCTION public.set_customer_default_address(p_address_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select gfh_private.set_customer_default_address(p_address_id);
$function$
;

ALTER TABLE gfh_private.admin_mutation_requests ADD CONSTRAINT admin_mutation_requests_payload_check CHECK ((jsonb_typeof(payload) = 'object'::text));

ALTER TABLE gfh_private.admin_mutation_requests ADD CONSTRAINT admin_mutation_requests_pkey PRIMARY KEY (actor_id, request_id);

ALTER TABLE gfh_private.admin_mutation_requests ADD CONSTRAINT admin_mutation_requests_result_check CHECK (((result IS NULL) OR (jsonb_typeof(result) = 'object'::text)));

ALTER TABLE gfh_private.checkout_requests ADD CONSTRAINT checkout_requests_order_id_key UNIQUE (order_id);

ALTER TABLE gfh_private.checkout_requests ADD CONSTRAINT checkout_requests_pkey PRIMARY KEY (customer_id, request_id);

ALTER TABLE gfh_private.checkout_requests ADD CONSTRAINT checkout_requests_request_payload_check CHECK ((jsonb_typeof(request_payload) = 'object'::text));

ALTER TABLE gfh_private.order_workflow_events ADD CONSTRAINT order_workflow_events_action_check CHECK ((action = ANY (ARRAY['quote_delivery'::text, 'accept_delivery_quote'::text, 'confirm_pickup'::text, 'start_preparing'::text, 'ready_for_pickup'::text, 'cancel'::text, 'dispatch_delivery'::text, 'complete_pickup'::text, 'complete_delivery'::text, 'record_delivery_failure'::text, 'retry_delivery'::text, 'return_delivery'::text])));

ALTER TABLE gfh_private.order_workflow_events ADD CONSTRAINT order_workflow_events_actor_role_check CHECK ((actor_role = ANY (ARRAY['admin'::text, 'customer'::text])));

ALTER TABLE gfh_private.order_workflow_events ADD CONSTRAINT order_workflow_events_check CHECK (((action = 'quote_delivery'::text) = (quote_expires_at IS NOT NULL)));

ALTER TABLE gfh_private.order_workflow_events ADD CONSTRAINT order_workflow_events_id_order_key UNIQUE (id, order_id);

ALTER TABLE gfh_private.order_workflow_events ADD CONSTRAINT order_workflow_events_order_id_actor_id_request_id_key UNIQUE (order_id, actor_id, request_id);

ALTER TABLE gfh_private.order_workflow_events ADD CONSTRAINT order_workflow_events_order_id_version_key UNIQUE (order_id, version);

ALTER TABLE gfh_private.order_workflow_events ADD CONSTRAINT order_workflow_events_payload_check CHECK ((jsonb_typeof(payload) = 'object'::text));

ALTER TABLE gfh_private.order_workflow_events ADD CONSTRAINT order_workflow_events_pkey PRIMARY KEY (id);

ALTER TABLE gfh_private.order_workflow_events ADD CONSTRAINT order_workflow_events_version_check CHECK ((version > 0));

ALTER TABLE gfh_private.pos_cash_receipts ADD CONSTRAINT pos_cash_receipts_cash_received_check CHECK (((cash_received > (0)::numeric) AND (cash_received <> 'NaN'::numeric)));

ALTER TABLE gfh_private.pos_cash_receipts ADD CONSTRAINT pos_cash_receipts_check CHECK (((change_given >= (0)::numeric) AND (change_given < cash_received)));

ALTER TABLE gfh_private.pos_cash_receipts ADD CONSTRAINT pos_cash_receipts_operator_name_check CHECK ((length(btrim(operator_name)) > 0));

ALTER TABLE gfh_private.pos_cash_receipts ADD CONSTRAINT pos_cash_receipts_payment_id_key UNIQUE (payment_id);

ALTER TABLE gfh_private.pos_cash_receipts ADD CONSTRAINT pos_cash_receipts_pkey PRIMARY KEY (sale_id);

ALTER TABLE gfh_private.pos_cash_receipts ADD CONSTRAINT pos_cash_receipts_sales_channel_check CHECK ((sales_channel = 'walk_in'::text));

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT gfh_staff_access_since_check CHECK (((user_id IS NOT NULL) = (access_since IS NOT NULL)));

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_check CHECK (((status = ANY (ARRAY['active'::text, 'suspended'::text])) = (user_id IS NOT NULL)));

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_check1 CHECK (((user_id IS NOT NULL) = (activated_at IS NOT NULL)));

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_display_name_check CHECK (((length(btrim(display_name)) >= 1) AND (length(btrim(display_name)) <= 180)));

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_email_check CHECK (((email = lower(btrim(email))) AND ((length(email) >= 3) AND (length(email) <= 254))));

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_email_key UNIQUE (email);

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_pkey PRIMARY KEY (id);

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_row_version_check CHECK ((row_version >= 1));

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_status_check CHECK ((status = ANY (ARRAY['invited'::text, 'active'::text, 'suspended'::text, 'cancelled'::text])));

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_user_id_key UNIQUE (user_id);

ALTER TABLE public.activity_logs ADD CONSTRAINT activity_logs_action_check CHECK ((TRIM(BOTH FROM action) <> ''::text));

ALTER TABLE public.activity_logs ADD CONSTRAINT activity_logs_details_check CHECK ((jsonb_typeof(details) = 'object'::text));

ALTER TABLE public.activity_logs ADD CONSTRAINT activity_logs_pkey PRIMARY KEY (id);

ALTER TABLE public.addresses ADD CONSTRAINT addresses_pkey PRIMARY KEY (id);

ALTER TABLE public.brands ADD CONSTRAINT brands_name_key UNIQUE (name);

ALTER TABLE public.brands ADD CONSTRAINT brands_pkey PRIMARY KEY (id);

ALTER TABLE public.brands ADD CONSTRAINT brands_row_version_check CHECK ((row_version >= 1));

ALTER TABLE public.categories ADD CONSTRAINT categories_name_key UNIQUE (name);

ALTER TABLE public.categories ADD CONSTRAINT categories_pkey PRIMARY KEY (id);

ALTER TABLE public.categories ADD CONSTRAINT categories_row_version_check CHECK ((row_version >= 1));

ALTER TABLE public.order_items ADD CONSTRAINT order_items_id_variant_id_key UNIQUE (id, variant_id);

ALTER TABLE public.order_items ADD CONSTRAINT order_items_pieces_per_unit_check CHECK ((pieces_per_unit > 1));

ALTER TABLE public.order_items ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);

ALTER TABLE public.order_items ADD CONSTRAINT order_items_quantity_check CHECK ((quantity > 0));

ALTER TABLE public.order_items ADD CONSTRAINT order_items_unit_name_check CHECK ((unit_name = ANY (ARRAY['pack'::text, 'box'::text, 'case'::text])));

ALTER TABLE public.order_items ADD CONSTRAINT order_items_unit_price_check CHECK (((unit_price > (0)::numeric) AND (unit_price <> 'NaN'::numeric)));

ALTER TABLE public.order_status_history ADD CONSTRAINT order_status_history_pkey PRIMARY KEY (id);

ALTER TABLE public.order_status_history ADD CONSTRAINT order_status_history_status_check CHECK ((status = ANY (ARRAY['pending_confirmation'::text, 'confirmed'::text, 'preparing'::text, 'ready_for_pickup'::text, 'out_for_delivery'::text, 'completed'::text, 'delivered'::text, 'cancelled'::text])));

ALTER TABLE public.order_stock_allocations ADD CONSTRAINT order_stock_allocations_allocation_status_check CHECK ((allocation_status = ANY (ARRAY['reserved'::text, 'fulfilled'::text, 'released'::text, 'dispatched'::text, 'returned'::text])));

ALTER TABLE public.order_stock_allocations ADD CONSTRAINT order_stock_allocations_order_item_id_batch_id_key UNIQUE (order_item_id, batch_id);

ALTER TABLE public.order_stock_allocations ADD CONSTRAINT order_stock_allocations_pkey PRIMARY KEY (id);

ALTER TABLE public.order_stock_allocations ADD CONSTRAINT order_stock_allocations_quantity_pieces_check CHECK ((quantity_pieces > 0));

ALTER TABLE public.orders ADD CONSTRAINT orders_check CHECK (((fulfillment_method <> 'pickup'::text) OR ((delivery_fee IS NOT NULL) AND (delivery_fee = (0)::numeric))));

ALTER TABLE public.orders ADD CONSTRAINT orders_check1 CHECK (((fulfillment_method <> 'delivery'::text) OR ((delivery_address IS NOT NULL) AND (TRIM(BOTH FROM delivery_address) <> ''::text))));

ALTER TABLE public.orders ADD CONSTRAINT orders_check2 CHECK ((((fulfillment_method = 'pickup'::text) AND (status <> ALL (ARRAY['out_for_delivery'::text, 'delivered'::text]))) OR ((fulfillment_method = 'delivery'::text) AND (status <> ALL (ARRAY['ready_for_pickup'::text, 'completed'::text])))));

ALTER TABLE public.orders ADD CONSTRAINT orders_delivery_fee_check CHECK (((delivery_fee >= (0)::numeric) AND (delivery_fee <> 'NaN'::numeric)));

ALTER TABLE public.orders ADD CONSTRAINT orders_fulfillment_method_check CHECK ((fulfillment_method = ANY (ARRAY['pickup'::text, 'delivery'::text])));

ALTER TABLE public.orders ADD CONSTRAINT orders_order_number_key UNIQUE (order_number);

ALTER TABLE public.orders ADD CONSTRAINT orders_pkey PRIMARY KEY (id);

ALTER TABLE public.orders ADD CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['pending_confirmation'::text, 'confirmed'::text, 'preparing'::text, 'ready_for_pickup'::text, 'out_for_delivery'::text, 'completed'::text, 'delivered'::text, 'cancelled'::text])));

ALTER TABLE public.orders ADD CONSTRAINT orders_subtotal_check CHECK (((subtotal >= (0)::numeric) AND (subtotal <> 'NaN'::numeric)));

ALTER TABLE public.payments ADD CONSTRAINT payments_amount_check CHECK (((amount > (0)::numeric) AND (amount <> 'NaN'::numeric)));

ALTER TABLE public.payments ADD CONSTRAINT payments_check CHECK ((num_nonnulls(order_id, sale_id) = 1));

ALTER TABLE public.payments ADD CONSTRAINT payments_payment_method_check CHECK ((TRIM(BOTH FROM payment_method) <> ''::text));

ALTER TABLE public.payments ADD CONSTRAINT payments_payment_status_check CHECK ((payment_status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'failed'::text, 'refunded'::text])));

ALTER TABLE public.payments ADD CONSTRAINT payments_pkey PRIMARY KEY (id);

ALTER TABLE public.payments ADD CONSTRAINT payments_sale_channel_check CHECK ((sale_channel = 'walk_in'::text));

ALTER TABLE public.product_variants ADD CONSTRAINT product_variants_pkey PRIMARY KEY (id);

ALTER TABLE public.product_variants ADD CONSTRAINT product_variants_row_version_check CHECK ((row_version >= 1));

ALTER TABLE public.product_variants ADD CONSTRAINT product_variants_sku_key UNIQUE (sku);

ALTER TABLE public.products ADD CONSTRAINT products_brand_id_category_id_name_key UNIQUE (brand_id, category_id, name);

ALTER TABLE public.products ADD CONSTRAINT products_pkey PRIMARY KEY (id);

ALTER TABLE public.products ADD CONSTRAINT products_row_version_check CHECK ((row_version >= 1));

ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);

ALTER TABLE public.purchase_order_items ADD CONSTRAINT gfh_purchase_item_order_unit_uq UNIQUE (purchase_order_id, selling_unit_id);

ALTER TABLE public.purchase_order_items ADD CONSTRAINT gfh_purchase_item_order_uq UNIQUE (id, purchase_order_id);

ALTER TABLE public.purchase_order_items ADD CONSTRAINT gfh_purchase_item_size_check CHECK ((total_pieces <= 2147483647));

ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_id_variant_id_key UNIQUE (id, variant_id);

ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_pieces_per_unit_check CHECK ((pieces_per_unit > 1));

ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_pkey PRIMARY KEY (id);

ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_quantity_check CHECK ((quantity > 0));

ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_unit_cost_check CHECK (((unit_cost > (0)::numeric) AND (unit_cost <> 'NaN'::numeric)));

ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_unit_name_check CHECK ((unit_name = ANY (ARRAY['pack'::text, 'box'::text, 'case'::text])));

ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_closure_check CHECK (((status = ANY (ARRAY['cancelled'::text, 'closed_partial'::text])) = ((closure_reason IS NOT NULL) AND (closed_at IS NOT NULL))));

ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_ordered_at_check CHECK ((((status = 'draft'::text) AND (ordered_at IS NULL)) OR (status = 'cancelled'::text) OR ((status = ANY (ARRAY['ordered'::text, 'partially_received'::text, 'received'::text, 'closed_partial'::text])) AND (ordered_at IS NOT NULL))));

ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_pkey PRIMARY KEY (id);

ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_purchase_order_number_key UNIQUE (purchase_order_number);

ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_row_version_check CHECK ((row_version >= 1));

ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'ordered'::text, 'partially_received'::text, 'received'::text, 'cancelled'::text, 'closed_partial'::text])));

ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_supplier_snapshot_check CHECK ((jsonb_typeof(supplier_snapshot) = 'object'::text));

ALTER TABLE public.purchase_receipt_items ADD CONSTRAINT purchase_receipt_items_batch_id_key UNIQUE (batch_id);

ALTER TABLE public.purchase_receipt_items ADD CONSTRAINT purchase_receipt_items_pieces_per_unit_check CHECK ((pieces_per_unit > 1));

ALTER TABLE public.purchase_receipt_items ADD CONSTRAINT purchase_receipt_items_pkey PRIMARY KEY (id);

ALTER TABLE public.purchase_receipt_items ADD CONSTRAINT purchase_receipt_items_quantity_check CHECK ((quantity > 0));

ALTER TABLE public.purchase_receipt_items ADD CONSTRAINT purchase_receipt_items_total_pieces_check CHECK ((total_pieces <= 2147483647));

ALTER TABLE public.purchase_receipt_items ADD CONSTRAINT purchase_receipt_items_unit_cost_check CHECK (((unit_cost > (0)::numeric) AND (unit_cost <> 'NaN'::numeric)));

ALTER TABLE public.purchase_receipts ADD CONSTRAINT purchase_receipts_id_purchase_order_id_key UNIQUE (id, purchase_order_id);

ALTER TABLE public.purchase_receipts ADD CONSTRAINT purchase_receipts_pkey PRIMARY KEY (id);

ALTER TABLE public.purchase_receipts ADD CONSTRAINT purchase_receipts_receipt_number_key UNIQUE (receipt_number);

ALTER TABLE public.sale_items ADD CONSTRAINT gfh_sale_item_variant_uq UNIQUE (id, variant_id);

ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_order_item_id_key UNIQUE (order_item_id);

ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_pieces_per_unit_check CHECK ((pieces_per_unit > 1));

ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_pkey PRIMARY KEY (id);

ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_quantity_check CHECK ((quantity > 0));

ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_unit_name_check CHECK ((unit_name = ANY (ARRAY['pack'::text, 'box'::text, 'case'::text])));

ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_unit_price_check CHECK (((unit_price > (0)::numeric) AND (unit_price <> 'NaN'::numeric)));

ALTER TABLE public.sale_stock_allocations ADD CONSTRAINT sale_stock_allocations_check CHECK ((((purchase_unit_cost IS NULL) AND (purchase_pieces_per_unit IS NULL)) OR ((purchase_unit_cost IS NOT NULL) AND (purchase_unit_cost > (0)::numeric) AND (purchase_unit_cost <> 'NaN'::numeric) AND (purchase_pieces_per_unit IS NOT NULL) AND (purchase_pieces_per_unit > 1))));

ALTER TABLE public.sale_stock_allocations ADD CONSTRAINT sale_stock_allocations_pkey PRIMARY KEY (id);

ALTER TABLE public.sale_stock_allocations ADD CONSTRAINT sale_stock_allocations_quantity_pieces_check CHECK ((quantity_pieces > 0));

ALTER TABLE public.sale_stock_allocations ADD CONSTRAINT sale_stock_allocations_sale_item_id_batch_id_key UNIQUE (sale_item_id, batch_id);

ALTER TABLE public.sales ADD CONSTRAINT sales_check CHECK ((((sales_channel = 'online'::text) AND (order_id IS NOT NULL)) OR ((sales_channel = 'walk_in'::text) AND (order_id IS NULL) AND (processed_by IS NOT NULL) AND (delivery_fee = (0)::numeric))));

ALTER TABLE public.sales ADD CONSTRAINT sales_delivery_fee_check CHECK (((delivery_fee >= (0)::numeric) AND (delivery_fee <> 'NaN'::numeric)));

ALTER TABLE public.sales ADD CONSTRAINT sales_id_sales_channel_key UNIQUE (id, sales_channel);

ALTER TABLE public.sales ADD CONSTRAINT sales_order_id_key UNIQUE (order_id);

ALTER TABLE public.sales ADD CONSTRAINT sales_pkey PRIMARY KEY (id);

ALTER TABLE public.sales ADD CONSTRAINT sales_sale_number_key UNIQUE (sale_number);

ALTER TABLE public.sales ADD CONSTRAINT sales_sales_channel_check CHECK ((sales_channel = ANY (ARRAY['online'::text, 'walk_in'::text])));

ALTER TABLE public.sales ADD CONSTRAINT sales_subtotal_check CHECK (((subtotal > (0)::numeric) AND (subtotal <> 'NaN'::numeric)));

ALTER TABLE public.selling_units ADD CONSTRAINT selling_units_check CHECK ((((unit_name = 'piece'::text) AND (pieces_per_unit = 1)) OR ((unit_name <> 'piece'::text) AND (pieces_per_unit > 1))));

ALTER TABLE public.selling_units ADD CONSTRAINT selling_units_id_variant_unique UNIQUE (id, variant_id);

ALTER TABLE public.selling_units ADD CONSTRAINT selling_units_pieces_per_unit_check CHECK ((pieces_per_unit > 0));

ALTER TABLE public.selling_units ADD CONSTRAINT selling_units_pkey PRIMARY KEY (id);

ALTER TABLE public.selling_units ADD CONSTRAINT selling_units_price_check CHECK (((price > (0)::numeric) AND (price <> 'NaN'::numeric)));

ALTER TABLE public.selling_units ADD CONSTRAINT selling_units_row_version_check CHECK ((row_version >= 1));

ALTER TABLE public.selling_units ADD CONSTRAINT selling_units_unit_name_check CHECK ((unit_name = ANY (ARRAY['piece'::text, 'pack'::text, 'box'::text, 'case'::text])));

ALTER TABLE public.selling_units ADD CONSTRAINT selling_units_variant_id_unit_name_pieces_per_unit_key UNIQUE (variant_id, unit_name, pieces_per_unit);

ALTER TABLE public.selling_units ADD CONSTRAINT selling_units_wholesale_only CHECK (((unit_name = ANY (ARRAY['pack'::text, 'box'::text, 'case'::text])) AND (pieces_per_unit > 1)));

ALTER TABLE public.stock_batches ADD CONSTRAINT gfh_batch_purchase_cost_check CHECK ((((purchase_order_item_id IS NULL) AND (purchase_receipt_id IS NULL) AND (purchase_unit_cost IS NULL) AND (purchase_pieces_per_unit IS NULL)) OR ((purchase_order_item_id IS NOT NULL) AND (purchase_receipt_id IS NOT NULL) AND (purchase_unit_cost IS NOT NULL) AND (purchase_unit_cost > (0)::numeric) AND (purchase_unit_cost <> 'NaN'::numeric) AND (purchase_pieces_per_unit IS NOT NULL) AND (purchase_pieces_per_unit > 1))));

ALTER TABLE public.stock_batches ADD CONSTRAINT gfh_batch_purchase_receipt_uq UNIQUE (id, purchase_order_item_id, purchase_receipt_id);

ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_batch_number_check CHECK ((TRIM(BOTH FROM batch_number) <> ''::text));

ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_check CHECK ((quantity_reserved <= quantity_on_hand));

ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_id_variant_unique UNIQUE (id, variant_id);

ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_pkey PRIMARY KEY (id);

ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_quantity_on_hand_check CHECK ((quantity_on_hand >= 0));

ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_quantity_reserved_check CHECK ((quantity_reserved >= 0));

ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_row_version_check CHECK ((row_version >= 1));

ALTER TABLE public.stock_movements ADD CONSTRAINT gfh_pos_movement_check CHECK (((sale_stock_allocation_id IS NULL) OR ((movement_type = 'sale'::text) AND (quantity_change < 0) AND (reserved_change = 0) AND (order_id IS NULL) AND (workflow_event_id IS NULL))));

ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_check CHECK (((quantity_change <> 0) OR (reserved_change <> 0)));

ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_movement_type_check CHECK ((movement_type = ANY (ARRAY['receipt'::text, 'sale'::text, 'return'::text, 'adjustment'::text, 'expired'::text, 'damaged'::text, 'reservation'::text, 'release'::text, 'dispatch'::text])));

ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_pkey PRIMARY KEY (id);

ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_sale_stock_allocation_id_key UNIQUE (sale_stock_allocation_id);

ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_workflow_event_pair_check CHECK (((order_id IS NULL) = (workflow_event_id IS NULL)));

ALTER TABLE public.suppliers ADD CONSTRAINT suppliers_name_check CHECK ((TRIM(BOTH FROM name) <> ''::text));

ALTER TABLE public.suppliers ADD CONSTRAINT suppliers_pkey PRIMARY KEY (id);

ALTER TABLE public.suppliers ADD CONSTRAINT suppliers_row_version_check CHECK ((row_version >= 1));

ALTER TABLE public.user_roles ADD CONSTRAINT user_roles_pkey PRIMARY KEY (user_id);

ALTER TABLE public.user_roles ADD CONSTRAINT user_roles_role_check CHECK ((role = ANY (ARRAY['customer'::text, 'admin'::text, 'staff'::text])));

CREATE INDEX activity_logs_created_at_idx ON public.activity_logs USING btree (created_at);

CREATE INDEX activity_logs_user_idx ON public.activity_logs USING btree (performed_by);

CREATE INDEX gfh_activity_created_idx ON public.activity_logs USING btree (created_at DESC, id DESC);

CREATE INDEX gfh_activity_entity_created_idx ON public.activity_logs USING btree (entity_type, created_at DESC, id DESC);

CREATE INDEX addresses_user_id_idx ON public.addresses USING btree (user_id);

CREATE UNIQUE INDEX one_default_address_per_user ON public.addresses USING btree (user_id) WHERE (is_default = true);

CREATE UNIQUE INDEX gfh_brands_normalized_name_uq ON public.brands USING btree (lower(btrim(name)));

CREATE UNIQUE INDEX gfh_categories_normalized_name_uq ON public.categories USING btree (lower(btrim(name)));

CREATE INDEX order_items_order_idx ON public.order_items USING btree (order_id);

CREATE INDEX order_history_order_idx ON public.order_status_history USING btree (order_id, created_at);

CREATE INDEX order_allocations_batch_idx ON public.order_stock_allocations USING btree (batch_id);

CREATE INDEX orders_customer_idx ON public.orders USING btree (customer_id, created_at);

CREATE INDEX orders_status_idx ON public.orders USING btree (status);

CREATE UNIQUE INDEX gfh_one_confirmed_walk_in_payment ON public.payments USING btree (sale_id) WHERE ((sale_id IS NOT NULL) AND (payment_status = 'confirmed'::text));

CREATE INDEX gfh_payment_effective_idx ON public.payments USING btree (COALESCE(confirmed_at, created_at), id);

CREATE UNIQUE INDEX payments_one_confirmed_order_cash_idx ON public.payments USING btree (order_id) WHERE ((order_id IS NOT NULL) AND (payment_status = 'confirmed'::text) AND (payment_method = ANY (ARRAY['cash_on_pickup'::text, 'cash_on_delivery'::text])));

CREATE INDEX payments_order_idx ON public.payments USING btree (order_id);

CREATE INDEX payments_sale_idx ON public.payments USING btree (sale_id);

CREATE UNIQUE INDEX gfh_variants_normalized_sku_uq ON public.product_variants USING btree (lower(btrim(sku)));

CREATE INDEX variants_product_idx ON public.product_variants USING btree (product_id);

CREATE UNIQUE INDEX gfh_products_normalized_name_uq ON public.products USING btree (brand_id, category_id, lower(btrim(name)));

CREATE INDEX products_brand_idx ON public.products USING btree (brand_id);

CREATE INDEX products_category_idx ON public.products USING btree (category_id);

CREATE INDEX purchase_items_order_idx ON public.purchase_order_items USING btree (purchase_order_id);

CREATE INDEX purchase_items_variant_idx ON public.purchase_order_items USING btree (variant_id);

CREATE INDEX gfh_purchase_orders_created_idx ON public.purchase_orders USING btree (created_at DESC, id DESC);

CREATE INDEX purchase_orders_status_idx ON public.purchase_orders USING btree (status);

CREATE INDEX purchase_orders_supplier_idx ON public.purchase_orders USING btree (supplier_id);

CREATE INDEX gfh_receipt_items_order_idx ON public.purchase_receipt_items USING btree (purchase_order_id);

CREATE INDEX gfh_receipt_items_purchase_item_idx ON public.purchase_receipt_items USING btree (purchase_order_item_id);

CREATE INDEX gfh_receipt_items_receipt_idx ON public.purchase_receipt_items USING btree (receipt_id);

CREATE INDEX gfh_receipts_order_idx ON public.purchase_receipts USING btree (purchase_order_id, received_at, id);

CREATE INDEX gfh_receipts_received_idx ON public.purchase_receipts USING btree (received_at DESC, id DESC);

CREATE INDEX sale_items_sale_idx ON public.sale_items USING btree (sale_id);

CREATE INDEX sale_items_variant_idx ON public.sale_items USING btree (variant_id);

CREATE INDEX gfh_sale_allocations_batch_idx ON public.sale_stock_allocations USING btree (batch_id);

CREATE INDEX gfh_sales_channel_actor_created_idx ON public.sales USING btree (sales_channel, processed_by, created_at DESC, id DESC);

CREATE INDEX gfh_sales_channel_created_idx ON public.sales USING btree (sales_channel, created_at DESC, id DESC);

CREATE INDEX sales_channel_idx ON public.sales USING btree (sales_channel);

CREATE INDEX sales_created_at_idx ON public.sales USING btree (created_at);

CREATE INDEX selling_units_variant_idx ON public.selling_units USING btree (variant_id);

CREATE INDEX gfh_stock_batch_receipt_idx ON public.stock_batches USING btree (purchase_receipt_id) WHERE (purchase_receipt_id IS NOT NULL);

CREATE INDEX stock_batches_checkout_order_idx ON public.stock_batches USING btree (variant_id, expiration_date, received_at, id);

CREATE INDEX stock_batches_expiration_idx ON public.stock_batches USING btree (expiration_date);

CREATE INDEX stock_batches_purchase_item_idx ON public.stock_batches USING btree (purchase_order_item_id);

CREATE INDEX stock_batches_variant_idx ON public.stock_batches USING btree (variant_id);

CREATE INDEX stock_movements_batch_idx ON public.stock_movements USING btree (batch_id, created_at);

CREATE INDEX stock_movements_workflow_event_idx ON public.stock_movements USING btree (workflow_event_id, order_id) WHERE (workflow_event_id IS NOT NULL);

CREATE UNIQUE INDEX gfh_supplier_normalized_name_uq ON public.suppliers USING btree (lower(btrim(name)));

ALTER TABLE gfh_private.checkout_requests ADD CONSTRAINT checkout_requests_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.profiles(id);

ALTER TABLE gfh_private.checkout_requests ADD CONSTRAINT checkout_requests_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE gfh_private.order_workflow_events ADD CONSTRAINT order_workflow_events_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE gfh_private.pos_cash_receipts ADD CONSTRAINT pos_cash_receipts_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);

ALTER TABLE gfh_private.pos_cash_receipts ADD CONSTRAINT pos_cash_receipts_sale_id_sales_channel_fkey FOREIGN KEY (sale_id, sales_channel) REFERENCES public.sales(id, sales_channel);

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);

ALTER TABLE gfh_private.staff_accounts ADD CONSTRAINT staff_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id);

ALTER TABLE public.activity_logs ADD CONSTRAINT activity_logs_performed_by_fkey FOREIGN KEY (performed_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.addresses ADD CONSTRAINT addresses_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE public.order_items ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE public.order_items ADD CONSTRAINT order_items_selling_unit_id_variant_id_fkey FOREIGN KEY (selling_unit_id, variant_id) REFERENCES public.selling_units(id, variant_id);

ALTER TABLE public.order_items ADD CONSTRAINT order_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);

ALTER TABLE public.order_status_history ADD CONSTRAINT order_status_history_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE public.order_stock_allocations ADD CONSTRAINT order_stock_allocations_batch_id_variant_id_fkey FOREIGN KEY (batch_id, variant_id) REFERENCES public.stock_batches(id, variant_id);

ALTER TABLE public.order_stock_allocations ADD CONSTRAINT order_stock_allocations_order_item_id_variant_id_fkey FOREIGN KEY (order_item_id, variant_id) REFERENCES public.order_items(id, variant_id);

ALTER TABLE public.orders ADD CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.profiles(id);

ALTER TABLE public.payments ADD CONSTRAINT payments_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE public.payments ADD CONSTRAINT payments_sale_id_sale_channel_fkey FOREIGN KEY (sale_id, sale_channel) REFERENCES public.sales(id, sales_channel);

ALTER TABLE public.product_variants ADD CONSTRAINT product_variants_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id);

ALTER TABLE public.products ADD CONSTRAINT products_brand_id_fkey FOREIGN KEY (brand_id) REFERENCES public.brands(id);

ALTER TABLE public.products ADD CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id);

ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.purchase_order_items ADD CONSTRAINT gfh_purchase_item_selling_unit_fk FOREIGN KEY (selling_unit_id, variant_id) REFERENCES public.selling_units(id, variant_id);

ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders(id);

ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);

ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);

ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers(id);

ALTER TABLE public.purchase_receipt_items ADD CONSTRAINT purchase_receipt_items_batch_id_purchase_order_item_id_rec_fkey FOREIGN KEY (batch_id, purchase_order_item_id, receipt_id) REFERENCES public.stock_batches(id, purchase_order_item_id, purchase_receipt_id);

ALTER TABLE public.purchase_receipt_items ADD CONSTRAINT purchase_receipt_items_purchase_order_item_id_purchase_ord_fkey FOREIGN KEY (purchase_order_item_id, purchase_order_id) REFERENCES public.purchase_order_items(id, purchase_order_id);

ALTER TABLE public.purchase_receipt_items ADD CONSTRAINT purchase_receipt_items_receipt_id_purchase_order_id_fkey FOREIGN KEY (receipt_id, purchase_order_id) REFERENCES public.purchase_receipts(id, purchase_order_id);

ALTER TABLE public.purchase_receipts ADD CONSTRAINT purchase_receipts_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders(id);

ALTER TABLE public.purchase_receipts ADD CONSTRAINT purchase_receipts_received_by_fkey FOREIGN KEY (received_by) REFERENCES public.profiles(id);

ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);

ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales(id);

ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_selling_unit_id_variant_id_fkey FOREIGN KEY (selling_unit_id, variant_id) REFERENCES public.selling_units(id, variant_id);

ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);

ALTER TABLE public.sale_stock_allocations ADD CONSTRAINT sale_stock_allocations_batch_id_variant_id_fkey FOREIGN KEY (batch_id, variant_id) REFERENCES public.stock_batches(id, variant_id);

ALTER TABLE public.sale_stock_allocations ADD CONSTRAINT sale_stock_allocations_sale_item_id_variant_id_fkey FOREIGN KEY (sale_item_id, variant_id) REFERENCES public.sale_items(id, variant_id);

ALTER TABLE public.sales ADD CONSTRAINT sales_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE public.sales ADD CONSTRAINT sales_processed_by_fkey FOREIGN KEY (processed_by) REFERENCES public.profiles(id);

ALTER TABLE public.selling_units ADD CONSTRAINT selling_units_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);

ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_purchase_item_fk FOREIGN KEY (purchase_order_item_id, variant_id) REFERENCES public.purchase_order_items(id, variant_id);

ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_purchase_receipt_id_fkey FOREIGN KEY (purchase_receipt_id) REFERENCES public.purchase_receipts(id);

ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);

ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.stock_batches(id);

ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_performed_by_fkey FOREIGN KEY (performed_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_sale_stock_allocation_id_fkey FOREIGN KEY (sale_stock_allocation_id) REFERENCES public.sale_stock_allocations(id);

ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_workflow_event_fkey FOREIGN KEY (workflow_event_id, order_id) REFERENCES gfh_private.order_workflow_events(id, order_id);

ALTER TABLE public.user_roles ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE gfh_private.admin_mutation_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE gfh_private.checkout_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE gfh_private.order_workflow_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE gfh_private.pos_cash_receipts ENABLE ROW LEVEL SECURITY;

ALTER TABLE gfh_private.staff_accounts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.brands ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.order_stock_allocations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.purchase_receipt_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.purchase_receipts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sale_stock_allocations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.selling_units ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.stock_batches ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER gfh_on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.gfh_handle_new_user();

CREATE TRIGGER gfh_row_version BEFORE UPDATE ON gfh_private.staff_accounts FOR EACH ROW EXECUTE FUNCTION gfh_private.admin_row_version();

CREATE TRIGGER gfh_staff_access_epoch BEFORE UPDATE ON gfh_private.staff_accounts FOR EACH ROW EXECUTE FUNCTION gfh_private.staff_access_epoch();

CREATE TRIGGER gfh_row_version BEFORE UPDATE ON public.brands FOR EACH ROW EXECUTE FUNCTION gfh_private.admin_row_version();

CREATE TRIGGER gfh_row_version BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION gfh_private.admin_row_version();

CREATE TRIGGER gfh_row_version BEFORE UPDATE ON public.product_variants FOR EACH ROW EXECUTE FUNCTION gfh_private.admin_row_version();

CREATE TRIGGER gfh_row_version BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION gfh_private.admin_row_version();

CREATE TRIGGER gfh_row_version BEFORE UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION gfh_private.admin_row_version();

CREATE TRIGGER gfh_row_version BEFORE UPDATE ON public.selling_units FOR EACH ROW EXECUTE FUNCTION gfh_private.admin_row_version();

CREATE TRIGGER gfh_purchase_batch_identity BEFORE UPDATE ON public.stock_batches FOR EACH ROW EXECUTE FUNCTION gfh_private.protect_purchase_batch_identity();

CREATE TRIGGER gfh_row_version BEFORE UPDATE ON public.stock_batches FOR EACH ROW EXECUTE FUNCTION gfh_private.admin_row_version();

CREATE TRIGGER gfh_purchased_stock_adjustment BEFORE INSERT ON public.stock_movements FOR EACH ROW EXECUTE FUNCTION gfh_private.protect_purchased_stock_adjustment();

CREATE TRIGGER gfh_row_version BEFORE UPDATE ON public.suppliers FOR EACH ROW EXECUTE FUNCTION gfh_private.admin_row_version();

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types) VALUES ('gfh-product-images','gfh-product-images','t','5242880','{image/jpeg,image/png,image/webp}'::text[]);

CREATE POLICY "Users can manage own addresses" ON public.addresses AS PERMISSIVE FOR ALL TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id)) WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Browse active brands" ON public.brands AS PERMISSIVE FOR SELECT TO anon, authenticated USING ((is_active = true));

CREATE POLICY "Browse active categories" ON public.categories AS PERMISSIVE FOR SELECT TO anon, authenticated USING ((is_active = true));

CREATE POLICY "Customers can view own order items" ON public.order_items AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.orders o
  WHERE ((o.id = order_items.order_id) AND (o.customer_id = ( SELECT auth.uid() AS uid))))));

CREATE POLICY "Customers can view own order history" ON public.order_status_history AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.orders o
  WHERE ((o.id = order_status_history.order_id) AND (o.customer_id = ( SELECT auth.uid() AS uid))))));

CREATE POLICY "Customers can view own orders" ON public.orders AS PERMISSIVE FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) = customer_id));

CREATE POLICY "Customers can view own payments" ON public.payments AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.orders o
  WHERE ((o.id = payments.order_id) AND (o.customer_id = ( SELECT auth.uid() AS uid))))));

CREATE POLICY "Browse active variants" ON public.product_variants AS PERMISSIVE FOR SELECT TO anon, authenticated USING (((is_active = true) AND (EXISTS ( SELECT 1
   FROM public.products p
  WHERE ((p.id = product_variants.product_id) AND (p.is_active = true))))));

CREATE POLICY "Browse active products" ON public.products AS PERMISSIVE FOR SELECT TO anon, authenticated USING (((is_active = true) AND (EXISTS ( SELECT 1
   FROM public.categories c
  WHERE ((c.id = products.category_id) AND (c.is_active = true)))) AND (EXISTS ( SELECT 1
   FROM public.brands b
  WHERE ((b.id = products.brand_id) AND (b.is_active = true))))));

CREATE POLICY "Users can update own profile" ON public.profiles AS PERMISSIVE FOR UPDATE TO authenticated USING ((( SELECT auth.uid() AS uid) = id)) WITH CHECK ((( SELECT auth.uid() AS uid) = id));

CREATE POLICY "Users can view own profile" ON public.profiles AS PERMISSIVE FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) = id));

CREATE POLICY "Browse online selling units" ON public.selling_units AS PERMISSIVE FOR SELECT TO anon, authenticated USING (((is_active = true) AND (is_online_enabled = true) AND (EXISTS ( SELECT 1
   FROM public.product_variants v
  WHERE ((v.id = selling_units.variant_id) AND (v.is_active = true))))));

CREATE POLICY "Users can view own role" ON public.user_roles AS PERMISSIVE FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "GFH admin product image insert" ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'gfh-product-images'::text) AND (name ~ '^(products|variants)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$'::text) AND ( SELECT gfh_private.catalog_image_admin() AS catalog_image_admin)));

CREATE POLICY "GFH admin product image select" ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated USING (((bucket_id = 'gfh-product-images'::text) AND ( SELECT gfh_private.catalog_image_admin() AS catalog_image_admin)));

REVOKE ALL ON FUNCTION gfh_private.admin_activity_list(p_start date, p_end date, p_search text, p_entity_type text, p_action text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_advance_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_reason text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_begin_request(p_actor uuid, p_request_id uuid, p_payload jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_catalog_actor() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_catalog_detail(p_product_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_catalog_list(p_search text, p_category_id uuid, p_brand_id uuid, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_catalog_options() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_change_stock(p_request_id uuid, p_action text, p_batch_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_customer_detail(p_customer_id uuid, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_customer_list(p_search text, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_dashboard() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_financial_report(p_start date, p_end date, p_channel text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_finish_request(p_actor uuid, p_request_id uuid, p_result jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_fulfillment_overview() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_get_order(p_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_inventory_batches(p_variant_id uuid, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_inventory_cost_report(p_search text, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_inventory_list(p_search text, p_category_id uuid, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_invite_staff(p_request_id uuid, p_id uuid, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_list_orders(p_search text, p_status text, p_fulfillment text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE gfh_private.admin_mutation_requests FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_payment_ledger(p_start date, p_end date, p_channel text, p_search text, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_purchase_detail(p_purchase_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_purchase_list(p_search text, p_supplier_id uuid, p_status text, p_start date, p_end date, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_purchase_summary() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_purchase_units(p_search text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_receive_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_receiving_report(p_start date, p_end date, p_supplier_id uuid, p_search text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_row_version() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_sales_analytics(p_start date, p_end date, p_channel text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_sales_detail(p_sale_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_sales_ledger(p_start date, p_end date, p_channel text, p_search text, p_cost_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_save_catalog(p_request_id uuid, p_entity text, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_save_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_save_supplier(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_search_orders(p_search text, p_status text, p_fulfillment text, p_start date, p_end date, p_payment text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_staff_action(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_staff_list(p_search text, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_stock_movements(p_search text, p_variant_id uuid, p_batch_id uuid, p_type text, p_start date, p_end date, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_supplier_list(p_search text, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.admin_validate_page(p_search text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.advance_order_fulfillment(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_cash_received numeric, p_reason text, p_return_verified boolean) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.advance_order_workflow(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_delivery_fee numeric, p_quote_id uuid, p_reason text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.advance_purchase_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_reason text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.cancel_pending_order(p_order_id uuid, p_reason text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.catalog_availability() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.catalog_bool(p_data jsonb, p_key text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.catalog_image(p_data jsonb, p_folder text, p_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.catalog_image_admin() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.catalog_integer(p_data jsonb, p_key text, p_min integer, p_max integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.catalog_keys(p_data jsonb, p_keys text[]) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.catalog_price(p_data jsonb, p_key text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.catalog_text(p_data jsonb, p_key text, p_max integer, p_nullable boolean, p_multiline boolean) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.catalog_uuid(p_data jsonb, p_key text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.checkout_customer_id() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE gfh_private.checkout_requests FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.customer_order_result(p_order_id uuid, p_customer_id uuid, p_replayed boolean) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.delete_customer_address(p_address_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.employee_access() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.get_customer_order(p_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.get_customer_order_by_request(p_request_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.get_order_fulfillment(p_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.get_order_workflow(p_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.lock_purchase_units(p_units uuid[]) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.normalize_checkout_address(p_address jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.order_allocations_valid(p_order_id uuid, p_state text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.order_delivery_quote_valid(p_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.order_financial_review_required(p_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.order_fulfillment_snapshot(p_order_id uuid, p_role text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.order_workflow_actor() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE gfh_private.order_workflow_events FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.order_workflow_snapshot(p_order_id uuid, p_role text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.place_customer_order(p_request_id uuid, p_items jsonb, p_fulfillment_method text, p_payment_method text, p_delivery_address jsonb, p_notes text, p_address_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE gfh_private.pos_cash_receipts FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.pos_catalog(p_search text, p_category_id uuid, p_brand_id uuid, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.pos_complete_sale(p_request_id uuid, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.pos_employee_actor() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.pos_receipt_snapshot(p_sale_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.pos_sale_by_request(p_request_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.pos_sale_core(p_actor uuid, p_operator_name text, p_request_id uuid, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.pos_sale_detail(p_sale_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.pos_sales_list(p_search text, p_start date, p_end date, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.protect_purchase_batch_identity() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.protect_purchased_stock_adjustment() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.purchase_date(p_data jsonb, p_key text, p_nullable boolean) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.purchase_snapshot(p_purchase_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.purchase_supplier_snapshot(p_supplier public.suppliers) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.purchase_totals(p_purchase_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.receive_purchase_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.report_customer_row(p_customer_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.report_sale_lines(p_sale_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.report_sale_row(p_sale_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.report_sales_rows(p_start date, p_end date, p_channel text, p_search text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.report_summarize_sales(p_start date, p_end date, p_channel text, p_search text, p_cost_status text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.report_validate_period(p_start date, p_end date, p_channel text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.require_admin() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.save_customer_address(p_address_id uuid, p_address jsonb, p_label text, p_make_default boolean, p_create boolean) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.save_purchase_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.save_supplier_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.set_customer_default_address(p_address_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.staff_access_epoch() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE gfh_private.staff_accounts FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.staff_action_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.staff_invite_core(p_actor uuid, p_request_id uuid, p_id uuid, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.staff_ready(p_email text, p_created_at timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION gfh_private.staff_row(p_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.activity_logs FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.addresses FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_activity_list(p_start date, p_end date, p_search text, p_entity_type text, p_action text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_advance_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_reason text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_catalog_detail(p_product_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_catalog_list(p_search text, p_category_id uuid, p_brand_id uuid, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_catalog_options() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_change_stock(p_request_id uuid, p_action text, p_batch_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_customer_detail(p_customer_id uuid, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_customer_list(p_search text, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_dashboard() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_financial_report(p_start date, p_end date, p_channel text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_fulfillment_overview() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_order(p_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_inventory_batches(p_variant_id uuid, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_inventory_cost_report(p_search text, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_inventory_list(p_search text, p_category_id uuid, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_invite_staff(p_request_id uuid, p_id uuid, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_list_orders(p_search text, p_status text, p_fulfillment text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_payment_ledger(p_start date, p_end date, p_channel text, p_search text, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_purchase_detail(p_purchase_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_purchase_list(p_search text, p_supplier_id uuid, p_status text, p_start date, p_end date, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_purchase_summary() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_purchase_units(p_search text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_receive_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_receiving_report(p_start date, p_end date, p_supplier_id uuid, p_search text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_sales_analytics(p_start date, p_end date, p_channel text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_sales_detail(p_sale_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_sales_ledger(p_start date, p_end date, p_channel text, p_search text, p_cost_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_save_catalog(p_request_id uuid, p_entity text, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_save_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_save_supplier(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_search_orders(p_search text, p_status text, p_fulfillment text, p_start date, p_end date, p_payment text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_staff_action(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_staff_list(p_search text, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_stock_movements(p_search text, p_variant_id uuid, p_batch_id uuid, p_type text, p_start date, p_end date, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_supplier_list(p_search text, p_status text, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.advance_order_fulfillment(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_cash_received numeric, p_reason text, p_return_verified boolean) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.advance_order_workflow(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_delivery_fee numeric, p_quote_id uuid, p_reason text) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.brands FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.categories FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.delete_customer_address(p_address_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.employee_access() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_catalog_availability() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_customer_order(p_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_customer_order_by_request(p_request_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_order_fulfillment(p_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_order_workflow(p_order_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.gfh_handle_new_user() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.inventory FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.order_items FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.order_status_history FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.order_stock_allocations FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.orders FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.place_customer_order(p_request_id uuid, p_items jsonb, p_fulfillment_method text, p_payment_method text, p_delivery_address jsonb, p_notes text, p_address_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.pos_catalog(p_search text, p_category_id uuid, p_brand_id uuid, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.pos_complete_sale(p_request_id uuid, p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.pos_sale_by_request(p_request_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.pos_sale_detail(p_sale_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.pos_sales_list(p_search text, p_start date, p_end date, p_limit integer, p_offset integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.product_variants FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.products FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.purchase_order_items FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.purchase_orders FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.purchase_receipt_items FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.purchase_receipts FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.sale_items FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.sale_stock_allocations FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.sales FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.save_customer_address(p_address_id uuid, p_address jsonb, p_label text, p_make_default boolean, p_create boolean) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.selling_units FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.set_customer_default_address(p_address_id uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.stock_batches FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.stock_movements FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.suppliers FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.user_roles FROM PUBLIC, anon, authenticated, service_role;

GRANT USAGE ON SCHEMA gfh_private TO anon;

GRANT USAGE ON SCHEMA gfh_private TO authenticated;

GRANT USAGE ON SCHEMA gfh_private TO service_role;

GRANT MAINTAIN ON TABLE public.activity_logs TO service_role;

GRANT REFERENCES ON TABLE public.activity_logs TO service_role;

GRANT TRIGGER ON TABLE public.activity_logs TO service_role;

GRANT TRUNCATE ON TABLE public.activity_logs TO service_role;

GRANT MAINTAIN ON TABLE public.addresses TO service_role;

GRANT REFERENCES ON TABLE public.addresses TO service_role;

GRANT SELECT ON TABLE public.addresses TO authenticated;

GRANT TRIGGER ON TABLE public.addresses TO service_role;

GRANT TRUNCATE ON TABLE public.addresses TO service_role;

GRANT MAINTAIN ON TABLE public.brands TO service_role;

GRANT REFERENCES ON TABLE public.brands TO service_role;

GRANT SELECT ON TABLE public.brands TO anon;

GRANT SELECT ON TABLE public.brands TO authenticated;

GRANT TRIGGER ON TABLE public.brands TO service_role;

GRANT TRUNCATE ON TABLE public.brands TO service_role;

GRANT MAINTAIN ON TABLE public.categories TO service_role;

GRANT REFERENCES ON TABLE public.categories TO service_role;

GRANT SELECT ON TABLE public.categories TO anon;

GRANT SELECT ON TABLE public.categories TO authenticated;

GRANT TRIGGER ON TABLE public.categories TO service_role;

GRANT TRUNCATE ON TABLE public.categories TO service_role;

GRANT MAINTAIN ON TABLE public.inventory TO service_role;

GRANT REFERENCES ON TABLE public.inventory TO service_role;

GRANT TRIGGER ON TABLE public.inventory TO service_role;

GRANT TRUNCATE ON TABLE public.inventory TO service_role;

GRANT MAINTAIN ON TABLE public.order_items TO service_role;

GRANT REFERENCES ON TABLE public.order_items TO service_role;

GRANT SELECT ON TABLE public.order_items TO authenticated;

GRANT TRIGGER ON TABLE public.order_items TO service_role;

GRANT TRUNCATE ON TABLE public.order_items TO service_role;

GRANT MAINTAIN ON TABLE public.order_status_history TO service_role;

GRANT REFERENCES ON TABLE public.order_status_history TO service_role;

GRANT SELECT ON TABLE public.order_status_history TO authenticated;

GRANT TRIGGER ON TABLE public.order_status_history TO service_role;

GRANT TRUNCATE ON TABLE public.order_status_history TO service_role;

GRANT MAINTAIN ON TABLE public.order_stock_allocations TO service_role;

GRANT REFERENCES ON TABLE public.order_stock_allocations TO service_role;

GRANT TRIGGER ON TABLE public.order_stock_allocations TO service_role;

GRANT TRUNCATE ON TABLE public.order_stock_allocations TO service_role;

GRANT MAINTAIN ON TABLE public.orders TO service_role;

GRANT REFERENCES ON TABLE public.orders TO service_role;

GRANT SELECT ON TABLE public.orders TO authenticated;

GRANT TRIGGER ON TABLE public.orders TO service_role;

GRANT TRUNCATE ON TABLE public.orders TO service_role;

GRANT MAINTAIN ON TABLE public.payments TO service_role;

GRANT REFERENCES ON TABLE public.payments TO service_role;

GRANT SELECT ON TABLE public.payments TO authenticated;

GRANT TRIGGER ON TABLE public.payments TO service_role;

GRANT TRUNCATE ON TABLE public.payments TO service_role;

GRANT MAINTAIN ON TABLE public.product_variants TO service_role;

GRANT REFERENCES ON TABLE public.product_variants TO service_role;

GRANT SELECT ON TABLE public.product_variants TO anon;

GRANT SELECT ON TABLE public.product_variants TO authenticated;

GRANT TRIGGER ON TABLE public.product_variants TO service_role;

GRANT TRUNCATE ON TABLE public.product_variants TO service_role;

GRANT MAINTAIN ON TABLE public.products TO service_role;

GRANT REFERENCES ON TABLE public.products TO service_role;

GRANT SELECT ON TABLE public.products TO anon;

GRANT SELECT ON TABLE public.products TO authenticated;

GRANT TRIGGER ON TABLE public.products TO service_role;

GRANT TRUNCATE ON TABLE public.products TO service_role;

GRANT MAINTAIN ON TABLE public.profiles TO service_role;

GRANT REFERENCES ON TABLE public.profiles TO service_role;

GRANT SELECT ON TABLE public.profiles TO authenticated;

GRANT TRIGGER ON TABLE public.profiles TO service_role;

GRANT TRUNCATE ON TABLE public.profiles TO service_role;

GRANT MAINTAIN ON TABLE public.purchase_order_items TO service_role;

GRANT REFERENCES ON TABLE public.purchase_order_items TO service_role;

GRANT TRIGGER ON TABLE public.purchase_order_items TO service_role;

GRANT TRUNCATE ON TABLE public.purchase_order_items TO service_role;

GRANT MAINTAIN ON TABLE public.purchase_orders TO service_role;

GRANT REFERENCES ON TABLE public.purchase_orders TO service_role;

GRANT TRIGGER ON TABLE public.purchase_orders TO service_role;

GRANT TRUNCATE ON TABLE public.purchase_orders TO service_role;

GRANT MAINTAIN ON TABLE public.sale_items TO service_role;

GRANT REFERENCES ON TABLE public.sale_items TO service_role;

GRANT TRIGGER ON TABLE public.sale_items TO service_role;

GRANT TRUNCATE ON TABLE public.sale_items TO service_role;

GRANT MAINTAIN ON TABLE public.sales TO service_role;

GRANT REFERENCES ON TABLE public.sales TO service_role;

GRANT TRIGGER ON TABLE public.sales TO service_role;

GRANT TRUNCATE ON TABLE public.sales TO service_role;

GRANT MAINTAIN ON TABLE public.selling_units TO service_role;

GRANT REFERENCES ON TABLE public.selling_units TO service_role;

GRANT SELECT ON TABLE public.selling_units TO anon;

GRANT SELECT ON TABLE public.selling_units TO authenticated;

GRANT TRIGGER ON TABLE public.selling_units TO service_role;

GRANT TRUNCATE ON TABLE public.selling_units TO service_role;

GRANT MAINTAIN ON TABLE public.stock_batches TO service_role;

GRANT REFERENCES ON TABLE public.stock_batches TO service_role;

GRANT TRIGGER ON TABLE public.stock_batches TO service_role;

GRANT TRUNCATE ON TABLE public.stock_batches TO service_role;

GRANT MAINTAIN ON TABLE public.stock_movements TO service_role;

GRANT REFERENCES ON TABLE public.stock_movements TO service_role;

GRANT TRIGGER ON TABLE public.stock_movements TO service_role;

GRANT TRUNCATE ON TABLE public.stock_movements TO service_role;

GRANT MAINTAIN ON TABLE public.suppliers TO service_role;

GRANT REFERENCES ON TABLE public.suppliers TO service_role;

GRANT TRIGGER ON TABLE public.suppliers TO service_role;

GRANT TRUNCATE ON TABLE public.suppliers TO service_role;

GRANT MAINTAIN ON TABLE public.user_roles TO service_role;

GRANT REFERENCES ON TABLE public.user_roles TO service_role;

GRANT SELECT ON TABLE public.user_roles TO authenticated;

GRANT TRIGGER ON TABLE public.user_roles TO service_role;

GRANT TRUNCATE ON TABLE public.user_roles TO service_role;

GRANT UPDATE (first_name) ON TABLE public.profiles TO authenticated;

GRANT UPDATE (last_name) ON TABLE public.profiles TO authenticated;

GRANT UPDATE (phone) ON TABLE public.profiles TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_activity_list(p_start date, p_end date, p_search text, p_entity_type text, p_action text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_advance_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_reason text) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_catalog_detail(p_product_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_catalog_list(p_search text, p_category_id uuid, p_brand_id uuid, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_catalog_options() TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_change_stock(p_request_id uuid, p_action text, p_batch_id uuid, p_expected_version bigint, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_customer_detail(p_customer_id uuid, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_customer_list(p_search text, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_dashboard() TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_financial_report(p_start date, p_end date, p_channel text) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_fulfillment_overview() TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_get_order(p_order_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_inventory_batches(p_variant_id uuid, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_inventory_cost_report(p_search text, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_inventory_list(p_search text, p_category_id uuid, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_invite_staff(p_request_id uuid, p_id uuid, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_list_orders(p_search text, p_status text, p_fulfillment text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_payment_ledger(p_start date, p_end date, p_channel text, p_search text, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_purchase_detail(p_purchase_order_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_purchase_list(p_search text, p_supplier_id uuid, p_status text, p_start date, p_end date, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_purchase_summary() TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_purchase_units(p_search text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_receive_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_receiving_report(p_start date, p_end date, p_supplier_id uuid, p_search text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_sales_analytics(p_start date, p_end date, p_channel text) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_sales_detail(p_sale_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_sales_ledger(p_start date, p_end date, p_channel text, p_search text, p_cost_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_save_catalog(p_request_id uuid, p_entity text, p_id uuid, p_expected_version bigint, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_save_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_save_supplier(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_search_orders(p_search text, p_status text, p_fulfillment text, p_start date, p_end date, p_payment text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_staff_action(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_staff_list(p_search text, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_stock_movements(p_search text, p_variant_id uuid, p_batch_id uuid, p_type text, p_start date, p_end date, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.admin_supplier_list(p_search text, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.advance_order_fulfillment(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_cash_received numeric, p_reason text, p_return_verified boolean) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.advance_order_workflow(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_delivery_fee numeric, p_quote_id uuid, p_reason text) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.cancel_pending_order(p_order_id uuid, p_reason text) TO service_role;

GRANT EXECUTE ON FUNCTION gfh_private.catalog_availability() TO anon;

GRANT EXECUTE ON FUNCTION gfh_private.catalog_availability() TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.catalog_image_admin() TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.delete_customer_address(p_address_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.employee_access() TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.get_customer_order(p_order_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.get_customer_order_by_request(p_request_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.get_order_fulfillment(p_order_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.get_order_workflow(p_order_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.place_customer_order(p_request_id uuid, p_items jsonb, p_fulfillment_method text, p_payment_method text, p_delivery_address jsonb, p_notes text, p_address_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.pos_catalog(p_search text, p_category_id uuid, p_brand_id uuid, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.pos_complete_sale(p_request_id uuid, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.pos_sale_by_request(p_request_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.pos_sale_detail(p_sale_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.pos_sales_list(p_search text, p_start date, p_end date, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.save_customer_address(p_address_id uuid, p_address jsonb, p_label text, p_make_default boolean, p_create boolean) TO authenticated;

GRANT EXECUTE ON FUNCTION gfh_private.set_customer_default_address(p_address_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_activity_list(p_start date, p_end date, p_search text, p_entity_type text, p_action text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_advance_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_reason text) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_catalog_detail(p_product_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_catalog_list(p_search text, p_category_id uuid, p_brand_id uuid, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_catalog_options() TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_change_stock(p_request_id uuid, p_action text, p_batch_id uuid, p_expected_version bigint, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_customer_detail(p_customer_id uuid, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_customer_list(p_search text, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_dashboard() TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_financial_report(p_start date, p_end date, p_channel text) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_fulfillment_overview() TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_order(p_order_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_inventory_batches(p_variant_id uuid, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_inventory_cost_report(p_search text, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_inventory_list(p_search text, p_category_id uuid, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_invite_staff(p_request_id uuid, p_id uuid, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_list_orders(p_search text, p_status text, p_fulfillment text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_payment_ledger(p_start date, p_end date, p_channel text, p_search text, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_purchase_detail(p_purchase_order_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_purchase_list(p_search text, p_supplier_id uuid, p_status text, p_start date, p_end date, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_purchase_summary() TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_purchase_units(p_search text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_receive_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_receiving_report(p_start date, p_end date, p_supplier_id uuid, p_search text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_sales_analytics(p_start date, p_end date, p_channel text) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_sales_detail(p_sale_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_sales_ledger(p_start date, p_end date, p_channel text, p_search text, p_cost_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_save_catalog(p_request_id uuid, p_entity text, p_id uuid, p_expected_version bigint, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_save_purchase(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_save_supplier(p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_search_orders(p_search text, p_status text, p_fulfillment text, p_start date, p_end date, p_payment text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_staff_action(p_request_id uuid, p_id uuid, p_expected_version bigint, p_action text, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_staff_list(p_search text, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_stock_movements(p_search text, p_variant_id uuid, p_batch_id uuid, p_type text, p_start date, p_end date, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_supplier_list(p_search text, p_status text, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.advance_order_fulfillment(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_cash_received numeric, p_reason text, p_return_verified boolean) TO authenticated;

GRANT EXECUTE ON FUNCTION public.advance_order_workflow(p_order_id uuid, p_request_id uuid, p_expected_version integer, p_action text, p_delivery_fee numeric, p_quote_id uuid, p_reason text) TO authenticated;

GRANT EXECUTE ON FUNCTION public.delete_customer_address(p_address_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.employee_access() TO authenticated;

GRANT EXECUTE ON FUNCTION public.get_catalog_availability() TO anon;

GRANT EXECUTE ON FUNCTION public.get_catalog_availability() TO authenticated;

GRANT EXECUTE ON FUNCTION public.get_customer_order(p_order_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.get_customer_order_by_request(p_request_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.get_order_fulfillment(p_order_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.get_order_workflow(p_order_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.place_customer_order(p_request_id uuid, p_items jsonb, p_fulfillment_method text, p_payment_method text, p_delivery_address jsonb, p_notes text, p_address_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.pos_catalog(p_search text, p_category_id uuid, p_brand_id uuid, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.pos_complete_sale(p_request_id uuid, p_data jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.pos_sale_by_request(p_request_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.pos_sale_detail(p_sale_id uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.pos_sales_list(p_search text, p_start date, p_end date, p_limit integer, p_offset integer) TO authenticated;

GRANT EXECUTE ON FUNCTION public.save_customer_address(p_address_id uuid, p_address jsonb, p_label text, p_make_default boolean, p_create boolean) TO authenticated;

GRANT EXECUTE ON FUNCTION public.set_customer_default_address(p_address_id uuid) TO authenticated;

SET LOCAL check_function_bodies = true;
