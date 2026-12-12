
create table gfh_private.admin_mutation_requests (
 actor_id uuid not null,
 request_id uuid not null,
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 result jsonb check(result is null or jsonb_typeof(result)='object'),
 created_at timestamptz not null default clock_timestamp(),
 primary key(actor_id,request_id)
);
alter table gfh_private.admin_mutation_requests enable row level security;
revoke all on gfh_private.admin_mutation_requests from public,anon,authenticated,service_role;

create function gfh_private.admin_catalog_actor() returns uuid
language plpgsql security definer set search_path='' as $$
begin
 if gfh_private.order_workflow_actor() <> 'admin' then raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501'; end if;
 return auth.uid();
end; $$;

create function gfh_private.admin_row_version() returns trigger language plpgsql set search_path='' as $$
begin new.row_version:=old.row_version+1; return new; end; $$;
alter table public.categories add column row_version bigint not null default 1 check(row_version>=1);
create trigger gfh_row_version before update on public.categories for each row execute function gfh_private.admin_row_version();
alter table public.brands add column row_version bigint not null default 1 check(row_version>=1);
create trigger gfh_row_version before update on public.brands for each row execute function gfh_private.admin_row_version();
alter table public.products add column row_version bigint not null default 1 check(row_version>=1);
create trigger gfh_row_version before update on public.products for each row execute function gfh_private.admin_row_version();
alter table public.product_variants add column row_version bigint not null default 1 check(row_version>=1);
create trigger gfh_row_version before update on public.product_variants for each row execute function gfh_private.admin_row_version();
alter table public.selling_units add column row_version bigint not null default 1 check(row_version>=1);
create trigger gfh_row_version before update on public.selling_units for each row execute function gfh_private.admin_row_version();
alter table public.stock_batches add column row_version bigint not null default 1 check(row_version>=1);
create trigger gfh_row_version before update on public.stock_batches for each row execute function gfh_private.admin_row_version();
create unique index gfh_categories_normalized_name_uq on public.categories(lower(btrim(name)));
create unique index gfh_brands_normalized_name_uq on public.brands(lower(btrim(name)));
create unique index gfh_products_normalized_name_uq on public.products(brand_id,category_id,lower(btrim(name)));
create unique index gfh_variants_normalized_sku_uq on public.product_variants(lower(btrim(sku)));

create function gfh_private.admin_begin_request(p_actor uuid,p_request_id uuid,p_payload jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare v_payload jsonb; v_result jsonb;
begin
 if p_request_id is null then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 insert into gfh_private.admin_mutation_requests(actor_id,request_id,payload) values(p_actor,p_request_id,p_payload) on conflict(actor_id,request_id) do nothing;
 select payload,result into v_payload,v_result from gfh_private.admin_mutation_requests where actor_id=p_actor and request_id=p_request_id for update;
 if v_payload is distinct from p_payload then raise exception 'GFH_ADMIN_REQUEST_CONFLICT' using errcode='22023'; end if;
 return v_result;
end; $$;

create function gfh_private.admin_finish_request(p_actor uuid,p_request_id uuid,p_result jsonb) returns jsonb
language plpgsql set search_path='' as $$
begin
 update gfh_private.admin_mutation_requests set result=p_result where actor_id=p_actor and request_id=p_request_id;
 return p_result || jsonb_build_object('replayed',false);
end; $$;

create function gfh_private.catalog_keys(p_data jsonb,p_keys text[]) returns void
language plpgsql set search_path='' as $$
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>20000 or not (p_data ?& p_keys) or p_data-p_keys<>'{}'::jsonb then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
end; $$;
create function gfh_private.catalog_text(p_data jsonb,p_key text,p_max integer,p_nullable boolean,p_multiline boolean default false) returns text
language plpgsql set search_path='' as $$
declare v text;
begin
 if p_nullable and p_data->p_key='null'::jsonb then return null; end if;
 if jsonb_typeof(p_data->p_key) is distinct from 'string' then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 v:=btrim(p_data->>p_key);
 if char_length(v)>p_max or (case when p_multiline then translate(v,chr(10)||chr(13)||chr(9),'') else v end) ~ '[[:cntrl:]]' or (not p_nullable and v='') then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 return nullif(v,'');
end; $$;
create function gfh_private.catalog_integer(p_data jsonb,p_key text,p_min integer,p_max integer) returns integer
language plpgsql set search_path='' as $$
declare v numeric;
begin
 if jsonb_typeof(p_data->p_key) is distinct from 'number' or (p_data->>p_key) !~ '^-?[0-9]{1,10}$' then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 v:=(p_data->>p_key)::numeric;
 if v<p_min or v>p_max then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 return v::integer;
end; $$;
create function gfh_private.catalog_bool(p_data jsonb,p_key text) returns boolean
language plpgsql set search_path='' as $$
begin
 if jsonb_typeof(p_data->p_key) is distinct from 'boolean' then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 return (p_data->>p_key)::boolean;
end; $$;
create function gfh_private.catalog_uuid(p_data jsonb,p_key text) returns uuid
language plpgsql set search_path='' as $$
begin
 if jsonb_typeof(p_data->p_key) is distinct from 'string' or p_data->>p_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 return (p_data->>p_key)::uuid;
end; $$;
create function gfh_private.catalog_price(p_data jsonb,p_key text) returns numeric
language plpgsql set search_path='' as $$
declare v numeric;
begin
 if jsonb_typeof(p_data->p_key) is distinct from 'number' or p_data->>p_key !~ '^[0-9]{1,10}([.][0-9]{1,2})?$' then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 v:=(p_data->>p_key)::numeric;
 if v<=0 or v>9999999999.99 then raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023'; end if;
 return v;
end; $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('gfh-product-images','gfh-product-images',true,5242880,array['image/jpeg','image/png','image/webp']);

create function gfh_private.catalog_image_admin() returns boolean
language plpgsql security definer set search_path='' as $$
begin return gfh_private.order_workflow_actor()='admin';
exception when insufficient_privilege then return false;
end; $$;
create policy "GFH admin product image insert" on storage.objects for insert to authenticated with check (
 bucket_id='gfh-product-images' and name ~ '^(products|variants)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$' and (select gfh_private.catalog_image_admin())
);
create policy "GFH admin product image select" on storage.objects for select to authenticated using (
 bucket_id='gfh-product-images' and (select gfh_private.catalog_image_admin())
);
create function gfh_private.catalog_image(p_data jsonb,p_folder text,p_id uuid) returns text
language plpgsql set search_path='' as $$
declare v text;
begin
 v:=gfh_private.catalog_text(p_data,'image_path',240,true);
 if v is null then return null; end if;
 if v !~ ('^'||p_folder||'/'||p_id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$') or not exists(select 1 from storage.objects where bucket_id='gfh-product-images' and name=v) then raise exception 'GFH_INVALID_PRODUCT_IMAGE' using errcode='22023'; end if;
 return v;
end; $$;

create function gfh_private.admin_save_catalog(p_request_id uuid,p_entity text,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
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
end; $$;

create function gfh_private.admin_catalog_options() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform gfh_private.admin_catalog_actor();
 return jsonb_build_object('categories',(select coalesce(jsonb_agg(to_jsonb(c) order by c.sort_order,c.name,c.id),'[]'::jsonb) from public.categories c),
 'brands',(select coalesce(jsonb_agg(to_jsonb(b) order by b.name,b.id),'[]'::jsonb) from public.brands b),
 'counts',jsonb_build_object('products',(select count(*) from public.products),'variants',(select count(*) from public.product_variants),'selling_units',(select count(*) from public.selling_units),'categories',(select count(*) from public.categories),'brands',(select count(*) from public.brands),
 'active_products',(select count(*) from public.products p join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where p.is_active and c.is_active and b.is_active),
 'online_products',(select count(*) from public.products p join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where p.is_active and c.is_active and b.is_active and exists(select 1 from public.product_variants v join public.selling_units s on s.variant_id=v.id where v.product_id=p.id and v.is_active and s.is_active and s.is_online_enabled))));
end; $$;

create function gfh_private.admin_validate_page(p_search text,p_limit integer,p_offset integer) returns void
language plpgsql set search_path='' as $$
begin
 if p_limit is null or p_limit<1 or p_limit>100 or p_offset is null or p_offset<0 or p_offset>1000000 or length(coalesce(p_search,''))>200 or coalesce(p_search,'') ~ '[[:cntrl:]]' then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
end; $$;
create function gfh_private.admin_catalog_list(p_search text,p_category_id uuid,p_brand_id uuid,p_status text,p_limit integer,p_offset integer) returns jsonb
language plpgsql security definer set search_path='' as $$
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
end; $$;

create function gfh_private.admin_catalog_detail(p_product_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 select jsonb_build_object('product',to_jsonb(p),'category',to_jsonb(c),'brand',to_jsonb(b),'effective_active',p.is_active and c.is_active and b.is_active,
 'variants',(select coalesce(jsonb_agg(to_jsonb(v)||jsonb_build_object('identity_locked',exists(select 1 from public.stock_batches sb where sb.variant_id=v.id) or exists(select 1 from public.order_items oi where oi.variant_id=v.id) or exists(select 1 from public.sale_items si where si.variant_id=v.id) or exists(select 1 from public.purchase_order_items pi where pi.variant_id=v.id),'effective_active',p.is_active and c.is_active and b.is_active and v.is_active,'selling_units',(select coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object('effective_online',p.is_active and c.is_active and b.is_active and v.is_active and s.is_active and s.is_online_enabled) order by s.pieces_per_unit,s.unit_name,s.id),'[]'::jsonb) from public.selling_units s where s.variant_id=v.id)) order by v.sku,v.id),'[]'::jsonb) from public.product_variants v where v.product_id=p.id))
 into v_result from public.products p join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where p.id=p_product_id;
 if v_result is null then raise exception 'GFH_CATALOG_NOT_FOUND' using errcode='22023'; end if;
 return v_result;
end; $$;

create function gfh_private.admin_inventory_list(p_search text,p_category_id uuid,p_status text,p_limit integer,p_offset integer) returns jsonb
language plpgsql security definer set search_path='' as $$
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
end; $$;

create function gfh_private.admin_inventory_batches(p_variant_id uuid,p_status text,p_limit integer,p_offset integer) returns jsonb
language plpgsql security definer set search_path='' as $$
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
end; $$;

create function gfh_private.admin_stock_movements(p_search text,p_variant_id uuid,p_batch_id uuid,p_type text,p_start date,p_end date,p_limit integer,p_offset integer) returns jsonb
language plpgsql security definer set search_path='' as $$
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
end; $$;

create function gfh_private.admin_change_stock(p_request_id uuid,p_action text,p_batch_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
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
end; $$;
create function public.admin_catalog_options() returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_catalog_options();$$;
revoke all on function public.admin_catalog_options(),gfh_private.admin_catalog_options() from public,anon,authenticated,service_role;
grant execute on function public.admin_catalog_options(),gfh_private.admin_catalog_options() to authenticated;
create function public.admin_catalog_list(p_search text default null,p_category_id uuid default null,p_brand_id uuid default null,p_status text default 'all',p_limit integer default 25,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_catalog_list(p_search,p_category_id,p_brand_id,p_status,p_limit,p_offset);$$;
revoke all on function public.admin_catalog_list(text,uuid,uuid,text,integer,integer),gfh_private.admin_catalog_list(text,uuid,uuid,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_catalog_list(text,uuid,uuid,text,integer,integer),gfh_private.admin_catalog_list(text,uuid,uuid,text,integer,integer) to authenticated;
create function public.admin_catalog_detail(p_product_id uuid) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_catalog_detail(p_product_id);$$;
revoke all on function public.admin_catalog_detail(uuid),gfh_private.admin_catalog_detail(uuid) from public,anon,authenticated,service_role;
grant execute on function public.admin_catalog_detail(uuid),gfh_private.admin_catalog_detail(uuid) to authenticated;
create function public.admin_save_catalog(p_request_id uuid,p_entity text,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_save_catalog(p_request_id,p_entity,p_id,p_expected_version,p_data);$$;
revoke all on function public.admin_save_catalog(uuid,text,uuid,bigint,jsonb),gfh_private.admin_save_catalog(uuid,text,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_save_catalog(uuid,text,uuid,bigint,jsonb),gfh_private.admin_save_catalog(uuid,text,uuid,bigint,jsonb) to authenticated;
create function public.admin_inventory_list(p_search text default null,p_category_id uuid default null,p_status text default 'all',p_limit integer default 25,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_inventory_list(p_search,p_category_id,p_status,p_limit,p_offset);$$;
revoke all on function public.admin_inventory_list(text,uuid,text,integer,integer),gfh_private.admin_inventory_list(text,uuid,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_inventory_list(text,uuid,text,integer,integer),gfh_private.admin_inventory_list(text,uuid,text,integer,integer) to authenticated;
create function public.admin_inventory_batches(p_variant_id uuid,p_status text default 'all',p_limit integer default 25,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_inventory_batches(p_variant_id,p_status,p_limit,p_offset);$$;
revoke all on function public.admin_inventory_batches(uuid,text,integer,integer),gfh_private.admin_inventory_batches(uuid,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_inventory_batches(uuid,text,integer,integer),gfh_private.admin_inventory_batches(uuid,text,integer,integer) to authenticated;
create function public.admin_stock_movements(p_search text default null,p_variant_id uuid default null,p_batch_id uuid default null,p_type text default 'all',p_start date default null,p_end date default null,p_limit integer default 25,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_stock_movements(p_search,p_variant_id,p_batch_id,p_type,p_start,p_end,p_limit,p_offset);$$;
revoke all on function public.admin_stock_movements(text,uuid,uuid,text,date,date,integer,integer),gfh_private.admin_stock_movements(text,uuid,uuid,text,date,date,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_stock_movements(text,uuid,uuid,text,date,date,integer,integer),gfh_private.admin_stock_movements(text,uuid,uuid,text,date,date,integer,integer) to authenticated;
create function public.admin_change_stock(p_request_id uuid,p_action text,p_batch_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_change_stock(p_request_id,p_action,p_batch_id,p_expected_version,p_data);$$;
revoke all on function public.admin_change_stock(uuid,text,uuid,bigint,jsonb),gfh_private.admin_change_stock(uuid,text,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_change_stock(uuid,text,uuid,bigint,jsonb),gfh_private.admin_change_stock(uuid,text,uuid,bigint,jsonb) to authenticated;revoke all on function gfh_private.admin_catalog_actor() from public,anon,authenticated,service_role;
revoke all on function gfh_private.admin_row_version() from public,anon,authenticated,service_role;
revoke all on function gfh_private.admin_begin_request(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
revoke all on function gfh_private.admin_finish_request(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
revoke all on function gfh_private.catalog_keys(jsonb,text[]) from public,anon,authenticated,service_role;
revoke all on function gfh_private.catalog_text(jsonb,text,integer,boolean,boolean) from public,anon,authenticated,service_role;
revoke all on function gfh_private.catalog_integer(jsonb,text,integer,integer) from public,anon,authenticated,service_role;
revoke all on function gfh_private.catalog_bool(jsonb,text) from public,anon,authenticated,service_role;
revoke all on function gfh_private.catalog_uuid(jsonb,text) from public,anon,authenticated,service_role;
revoke all on function gfh_private.catalog_price(jsonb,text) from public,anon,authenticated,service_role;
revoke all on function gfh_private.catalog_image_admin() from public,anon,authenticated,service_role;
revoke all on function gfh_private.catalog_image(jsonb,text,uuid) from public,anon,authenticated,service_role;
revoke all on function gfh_private.admin_validate_page(text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function gfh_private.catalog_image_admin() to authenticated;
