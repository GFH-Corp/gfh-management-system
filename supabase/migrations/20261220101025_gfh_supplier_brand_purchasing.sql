-- Assignments survive renames. Only seed unambiguous exact matches from the active catalog.
create table gfh_private.supplier_brands (
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  primary key (supplier_id, brand_id)
);
create index supplier_brands_brand_idx on gfh_private.supplier_brands (brand_id);
alter table gfh_private.supplier_brands enable row level security;
revoke all on table gfh_private.supplier_brands from public, anon, authenticated;

insert into gfh_private.supplier_brands (supplier_id, brand_id)
select s.id, b.id
from public.suppliers s
join public.brands b on lower(btrim(b.name)) = lower(btrim(s.name))
where s.is_active and b.is_active
  and not exists (
    select 1 from public.brands x
    where x.is_active and x.id <> b.id and lower(btrim(x.name)) = lower(btrim(s.name))
  );

-- Include the assignment and choices with the existing admin-only supplier list.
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
 select s.*,
 array(select sb.brand_id from gfh_private.supplier_brands sb where sb.supplier_id=s.id order by sb.brand_id) brand_ids,
 (select count(*) from public.purchase_orders po where po.supplier_id=s.id) purchase_count,
 (select count(*) from public.purchase_orders po where po.supplier_id=s.id and po.status in ('ordered','partially_received')) open_purchase_count
 from public.suppliers s where (p_status='all' or (p_status='active' and s.is_active) or (p_status='inactive' and not s.is_active))
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',s.name,s.contact_person,s.email,s.phone)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by lower(name),id limit p_limit offset p_offset)
 select jsonb_build_object(
 'brand_options', (select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'is_active',b.is_active) order by lower(b.name),b.id),'[]'::jsonb) from public.brands b),
 'total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'suppliers',(select coalesce(jsonb_agg(to_jsonb(page) order by lower(name),id),'[]'::jsonb) from page),'counts',jsonb_build_object('total',(select count(*) from public.suppliers),'active',(select count(*) from public.suppliers where is_active),'inactive',(select count(*) from public.suppliers where not is_active))) into v_result;
 return v_result;
end; $function$;

-- One version check and one transaction for the supplier and its brand assignments.
-- Existing archive/restore requests omit brand_ids and preserve all assignments.
create or replace function gfh_private.admin_save_supplier(
  p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := gfh_private.admin_catalog_actor();
  prior_ids uuid[];
  ids uuid[];
  result jsonb;
begin
  if actor is null then raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501'; end if;
  if not (p_data ? 'brand_ids') then
    return gfh_private.save_supplier_core(actor,p_request_id,p_id,p_expected_version,p_data);
  end if;
  if jsonb_typeof(p_data->'brand_ids') is distinct from 'array' or octet_length(p_data::text)>40000 then
    raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023';
  end if;
  result := gfh_private.admin_begin_request(actor,p_request_id,jsonb_build_object(
    'kind','save_supplier_brands','id',p_id,'version',p_expected_version,'data',p_data));
  if result is not null then return result || jsonb_build_object('replayed',true); end if;

  result := gfh_private.save_supplier_core(actor,gen_random_uuid(),p_id,p_expected_version,p_data-'brand_ids');
  prior_ids := array(select brand_id from gfh_private.supplier_brands where supplier_id=p_id order by brand_id);
  ids := array(
    select distinct gfh_private.catalog_uuid(jsonb_build_object('id',value),'id')
    from jsonb_array_elements(p_data->'brand_ids') order by 1
  );
  perform b.id from public.brands b
  where b.id=any(ids) and (b.is_active or b.id=any(prior_ids)) order by b.id for share;
  if exists (
    select 1 from unnest(ids) id_to_check
    where not exists (
      select 1 from public.brands b where b.id=id_to_check and (b.is_active or b.id=any(prior_ids))
    )
  ) then
    raise exception 'GFH_CATALOG_PARENT_NOT_FOUND' using errcode='22023';
  end if;
  if ids <> prior_ids then
    delete from gfh_private.supplier_brands where supplier_id=p_id and not (brand_id=any(ids));
    insert into gfh_private.supplier_brands (supplier_id,brand_id)
    select p_id,b from unnest(ids) b where not (b=any(prior_ids));
    insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details)
    values(actor,'supplier_update','supplier',p_id,'Updated supplier brands',
      jsonb_build_object('request_id',p_request_id,'before_brand_ids',prior_ids,'after_brand_ids',ids));
  end if;
  return gfh_private.admin_finish_request(actor,p_request_id,jsonb_build_object(
    'supplier',(result->'supplier') || jsonb_build_object('brand_ids',ids)));
end;
$$;

-- Restrict the server query before searching, counting or paginating cases.
create function gfh_private.admin_supplier_purchase_units(
  p_supplier_id uuid, p_search text, p_limit integer, p_offset integer
) returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if gfh_private.admin_catalog_actor() is null then
    raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501';
  end if;
  perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
  return (
    with filtered as (
      select s.id selling_unit_id, s.variant_id, s.unit_name, s.pieces_per_unit, s.price selling_price,
        s.is_online_enabled, v.sku, v.variant_name, v.size_label, p.id product_id, p.name product_name,
        b.name brand_name, c.name category_name
      from gfh_private.supplier_brands sb
      join public.suppliers sp on sp.id=sb.supplier_id and sp.is_active
      join public.brands b on b.id=sb.brand_id and b.is_active
      join public.products p on p.brand_id=b.id and p.is_active
      join public.categories c on c.id=p.category_id and c.is_active
      join public.product_variants v on v.product_id=p.id and v.is_active
      join public.selling_units s on s.variant_id=v.id and s.is_active and s.unit_name='case'
      where sb.supplier_id=p_supplier_id
        and (nullif(btrim(coalesce(p_search,'')),'') is null or
          strpos(lower(concat_ws(' ',p.name,b.name,c.name,v.sku,v.variant_name,v.size_label)),lower(btrim(p_search)))>0)
    ), page as (
      select * from filtered order by lower(product_name),sku,pieces_per_unit,selling_unit_id
      limit p_limit offset p_offset
    )
    select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,
      'units',(select coalesce(jsonb_agg(to_jsonb(page) order by lower(product_name),sku,pieces_per_unit,selling_unit_id),'[]'::jsonb) from page))
  );
end;
$$;

create function public.admin_supplier_purchase_units(
  p_supplier_id uuid, p_search text, p_limit integer, p_offset integer
) returns jsonb language sql security invoker set search_path = ''
as $$ select gfh_private.admin_supplier_purchase_units(p_supplier_id,p_search,p_limit,p_offset); $$;

revoke all on function public.admin_supplier_purchase_units(uuid,text,integer,integer) from public, anon, authenticated;
grant execute on function public.admin_supplier_purchase_units(uuid,text,integer,integer) to authenticated;
revoke all on function gfh_private.admin_supplier_purchase_units(uuid,text,integer,integer) from public, anon, authenticated;
grant execute on function gfh_private.admin_supplier_purchase_units(uuid,text,integer,integer) to authenticated;

-- Enforce the same relationship for quick purchases, draft saves and draft ordering.
-- Existing ordered or partially received purchases can still be received after reassignment.
create function gfh_private.check_purchase_supplier_brand()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_table_name = 'purchase_order_items' then
    if not exists (
      select 1 from public.purchase_orders po
      join gfh_private.supplier_brands sb on sb.supplier_id=po.supplier_id
      join public.products p on p.brand_id=sb.brand_id
      join public.product_variants v on v.product_id=p.id
      join public.selling_units su on su.variant_id=v.id
      where po.id=new.purchase_order_id and v.id=new.variant_id and su.id=new.selling_unit_id
    ) then
      raise exception 'GFH_SUPPLIER_PRODUCT_MISMATCH' using errcode='22023';
    end if;
  elsif exists (
    select 1 from public.purchase_order_items i
    join public.product_variants v on v.id=i.variant_id
    join public.products p on p.id=v.product_id
    where i.purchase_order_id=new.id and not exists (
      select 1 from gfh_private.supplier_brands sb
      where sb.supplier_id=new.supplier_id and sb.brand_id=p.brand_id
    )
  ) then
    raise exception 'GFH_SUPPLIER_PRODUCT_MISMATCH' using errcode='22023';
  end if;
  return new;
end;
$$;
revoke all on function gfh_private.check_purchase_supplier_brand() from public, anon, authenticated;
create trigger check_supplier_on_purchase_item
before insert or update of purchase_order_id, selling_unit_id, variant_id on public.purchase_order_items
for each row execute function gfh_private.check_purchase_supplier_brand();
create trigger check_supplier_on_order
before update of status on public.purchase_orders
for each row when (old.status='draft' and new.status='ordered')
execute function gfh_private.check_purchase_supplier_brand();

notify pgrst,'reload schema';
