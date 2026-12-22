-- Filter before pagination. Keep the original all and inactive views available for review.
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
 if p_status is null or p_status not in ('all','active','in_stock','low_stock','out_of_stock','expired','expiring','reserved','in_transit','inactive','no_selling_unit') then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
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
 ), filtered as (select * from source where p_status='all'
   or (p_status='active' and effective_active)
   or p_status=stock_status
   -- Explicit warehouse alerts include physical stock even after an item is archived.
   or (p_status='expired' and (expired_on_hand>0 or expired_in_transit>0)) or (p_status='expiring' and expiring_batches>0) or (p_status='reserved' and reserved>0) or (p_status='in_transit' and in_transit>0)), page as(select * from filtered order by lower(product_name),sku,variant_id limit p_limit offset p_offset)
 select jsonb_build_object('as_of',clock_timestamp(),'today',v_today,'timezone','Asia/Manila','total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'variants',(select coalesce(jsonb_agg(to_jsonb(page) order by lower(product_name),sku,variant_id),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$;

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
 (select count(*) from public.product_variants v where v.product_id=p.id and (p_status in ('all','inactive') or v.is_active)) variant_count,
 (select count(*) from public.product_variants v join public.selling_units s on s.variant_id=v.id where v.product_id=p.id and s.unit_name='case' and (p_status in ('all','inactive') or (v.is_active and s.is_active))) unit_count,
 (select count(*) from public.product_variants v join public.selling_units s on s.variant_id=v.id where v.product_id=p.id and p.is_active and c.is_active and b.is_active and v.is_active and s.is_active and s.is_online_enabled) online_unit_count
 from public.products p join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id
 where (p_category_id is null or p.category_id=p_category_id) and (p_brand_id is null or p.brand_id=p_brand_id)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.name,b.name,c.name)),lower(btrim(p_search)))>0 or exists(select 1 from public.product_variants v where v.product_id=p.id and (p_status in ('all','inactive') or v.is_active) and strpos(lower(concat_ws(' ',v.sku,v.variant_name,v.size_label)),lower(btrim(p_search)))>0))
 ), filtered as (
 select * from source where p_status='all' or (p_status='active' and effective_active) or (p_status='inactive' and not effective_active) or (p_status='online' and online_unit_count>0) or (p_status='offline' and effective_active and online_unit_count=0)
 ), page as (select * from filtered order by lower(name),id limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'products',(select coalesce(jsonb_agg(to_jsonb(page) order by lower(name),id),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $function$;

-- Preserve the original totals for existing callers.
CREATE OR REPLACE FUNCTION gfh_private.admin_catalog_options()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform gfh_private.admin_catalog_actor();
 return (
 with active_variants as (
   select v.id from public.product_variants v
   join public.products p on p.id=v.product_id
   join public.categories c on c.id=p.category_id
   join public.brands b on b.id=p.brand_id
   where v.is_active and p.is_active and c.is_active and b.is_active
 )
 select jsonb_build_object('categories',(select coalesce(jsonb_agg(to_jsonb(c) order by c.sort_order,c.name,c.id),'[]'::jsonb) from public.categories c),
 'brands',(select coalesce(jsonb_agg(to_jsonb(b) order by b.name,b.id),'[]'::jsonb) from public.brands b),
 'counts',jsonb_build_object('products',(select count(*) from public.products),'variants',(select count(*) from public.product_variants),'selling_units',(select count(*) from public.selling_units where unit_name='case'),'categories',(select count(*) from public.categories),'brands',(select count(*) from public.brands),
 'active_variants',(select count(*) from active_variants),
 'active_selling_units',(select count(*) from public.selling_units s join active_variants v on v.id=s.variant_id where s.is_active and s.unit_name='case'),
 'active_products',(select count(*) from public.products p join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where p.is_active and c.is_active and b.is_active),
 'online_products',(select count(*) from public.products p join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where p.is_active and c.is_active and b.is_active and exists(select 1 from public.product_variants v join public.selling_units s on s.variant_id=v.id where v.product_id=p.id and v.is_active and s.is_active and s.is_online_enabled)))));
end; $function$;
