-- ============================================================================
-- GFH Corp — Pending Review Migration (NOT YET APPLIED TO ANY DATABASE)
-- Purpose: Enforce Cashier-only (role = 'staff') authorization for creating
--          walk-in POS sales while preserving Admin read/print access to all
--          POS transactions and Staff own-receipt isolation.
--
-- Scope of changes (minimal, non-destructive):
--   1. gfh_private.employee_access()        — remove 'pos_sell' from admin
--   2. gfh_private.pos_complete_sale(...)   — require role = 'staff'
--   3. gfh_private.pos_catalog(...)         — require role = 'staff'
--   4. gfh_private.pos_sale_by_request(...) — require role = 'staff'
--
-- Unchanged & preserved:
--   - gfh_private.pos_sales_list(...)  (admin sees all; staff sees own only)
--   - gfh_private.pos_sale_detail(...) (admin views/prints all; staff own only)
--   - All historical sales, payments, inventory batches, and admin reports.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION gfh_private.employee_access()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text:=gfh_private.pos_employee_actor(); v_uid uuid:=auth.uid(); v_name text; v_staff_id uuid;
begin
 if v_role='staff' then
   select a.id,a.display_name into v_staff_id,v_name from gfh_private.staff_accounts a where a.user_id=v_uid;
 else
   select coalesce(nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),''),'Administrator') into v_name from public.profiles p where p.id=v_uid;
 end if;
 return jsonb_build_object(
   'user_id',v_uid,
   'role',v_role,
   'display_name',v_name,
   'staff_id',v_staff_id,
   'permissions',case when v_role='admin'
     then jsonb_build_array('admin_portal','pos_all_receipts','staff_manage')
     else jsonb_build_array('pos_sell','pos_own_receipts')
   end
 );
end;
$function$;

CREATE OR REPLACE FUNCTION gfh_private.pos_complete_sale(p_request_id uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_access jsonb:=gfh_private.employee_access();
begin
 if (v_access->>'role') is distinct from 'staff' then
   raise exception 'GFH_POS_ACCESS_DENIED' using errcode='42501';
 end if;
 return gfh_private.pos_sale_core(auth.uid(),v_access->>'display_name',p_request_id,p_data);
end;
$function$;

CREATE OR REPLACE FUNCTION gfh_private.pos_catalog(p_search text, p_category_id uuid, p_brand_id uuid, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text:=gfh_private.pos_employee_actor(); v_result jsonb; v_today date:=(now() at time zone 'Asia/Manila')::date;
begin
 if v_role is distinct from 'staff' then
   raise exception 'GFH_POS_ACCESS_DENIED' using errcode='42501';
 end if;
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 with filtered as(
   select s.id selling_unit_id,s.variant_id,s.unit_name,s.pieces_per_unit,s.price unit_price,s.is_online_enabled,
     v.sku,v.variant_name,v.size_label,coalesce(v.image_path,p.image_path) image_path,p.id product_id,p.name product_name,
     b.id brand_id,b.name brand_name,c.id category_id,c.name category_name
   from public.selling_units s
   join public.product_variants v on v.id=s.variant_id
   join public.products p on p.id=v.product_id
   join public.brands b on b.id=p.brand_id
   join public.categories c on c.id=p.category_id
   where s.is_active and v.is_active and p.is_active and b.is_active and c.is_active
     and (p_category_id is null or c.id=p_category_id)
     and (p_brand_id is null or b.id=p_brand_id)
     and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.name,v.sku,v.variant_name,v.size_label,b.name,c.name,s.unit_name)),lower(btrim(p_search)))>0)
 ), page as(
   select * from filtered order by lower(product_name),sku,pieces_per_unit,selling_unit_id limit p_limit offset p_offset
 ), enriched as(
   select page.*,stock.available_pieces,stock.available_pieces/page.pieces_per_unit as available_units
   from page cross join lateral(
     select coalesce(sum(b.quantity_on_hand-b.quantity_reserved),0)::bigint available_pieces
     from public.stock_batches b
     where b.variant_id=page.variant_id and (b.expiration_date is null or b.expiration_date>v_today)
   ) stock
 )
 select jsonb_build_object(
   'today',v_today,
   'timezone','Asia/Manila',
   'total_count',(select count(*) from filtered),
   'limit',p_limit,
   'offset',p_offset,
   'units',(select coalesce(jsonb_agg(to_jsonb(enriched) order by lower(product_name),sku,pieces_per_unit,selling_unit_id),'[]'::jsonb) from enriched),
   'categories',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) order by c.sort_order,c.name,c.id),'[]'::jsonb) from public.categories c where c.is_active),
   'brands',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name) order by b.name,b.id),'[]'::jsonb) from public.brands b where b.is_active)
 ) into v_result;
 return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION gfh_private.pos_sale_by_request(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text:=gfh_private.pos_employee_actor(); v_result jsonb;
begin
 if v_role is distinct from 'staff' then
   raise exception 'GFH_POS_ACCESS_DENIED' using errcode='42501';
 end if;
 if p_request_id is null then
   raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023';
 end if;
 select result into v_result from gfh_private.admin_mutation_requests where actor_id=auth.uid() and request_id=p_request_id and payload->>'kind'='pos_sale';
 if v_result is null then
   return jsonb_build_object('found',false,'receipt',null);
 end if;
 return jsonb_build_object('found',true,'receipt',v_result->'receipt');
end;
$function$;

COMMIT;
