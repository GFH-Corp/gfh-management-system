-- Create a new product and its cases together. Existing records and stock are never updated.
create function gfh_private.admin_create_product_with_cases(
  p_request_id uuid, p_product_id uuid, p_product jsonb, p_variants jsonb, p_online boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := gfh_private.admin_catalog_actor();
  replay jsonb;
  item jsonb;
  vid uuid;
  published boolean;
begin
  if p_product_id is null or p_online is null or jsonb_typeof(p_variants) is distinct from 'array' then
    raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023';
  end if;
  replay := gfh_private.admin_begin_request(actor,p_request_id,jsonb_build_object(
    'kind','new_product_with_cases','product_id',p_product_id,'product',p_product,'variants',p_variants,'online',p_online));
  if replay is not null then return replay || jsonb_build_object('replayed',true); end if;
  published := gfh_private.catalog_bool(p_product,'is_active');
  if published then
    if jsonb_array_length(p_variants)=0 then
      raise exception 'GFH_CASE_REQUIRED' using errcode='22023';
    end if;
    perform 1 from public.categories c join public.brands b on b.id=gfh_private.catalog_uuid(p_product,'brand_id')
      where c.id=gfh_private.catalog_uuid(p_product,'category_id') and c.is_active and b.is_active for share of c,b;
    if not found then raise exception 'GFH_INACTIVE_PARENT' using errcode='22023'; end if;
  end if;
  if exists(select 1 from jsonb_array_elements(p_variants) r
    group by lower(btrim(r->>'variant_name')),lower(btrim(coalesce(r->>'size_label',''))) having count(*)>1) then
    raise exception 'GFH_DUPLICATE_VARIANT' using errcode='22023';
  end if;
  perform gfh_private.admin_save_catalog(gen_random_uuid(),'product',p_product_id,0,p_product);
  for item in select value from jsonb_array_elements(p_variants) loop
    perform gfh_private.catalog_keys(item,array['id','variant_name','size_label','image_path','pieces_per_unit','price']);
    vid := gfh_private.catalog_uuid(item,'id');
    perform gfh_private.admin_save_catalog(gen_random_uuid(),'variant',vid,0,jsonb_build_object(
      'product_id',p_product_id,'variant_name',item->'variant_name','size_label',item->'size_label',
      'sku','GFH-'||upper(left(replace(vid::text,'-',''),12)),'image_path',item->'image_path','is_active',true));
    perform gfh_private.admin_save_catalog(gen_random_uuid(),'selling_unit',gen_random_uuid(),0,jsonb_build_object(
      'variant_id',vid,'unit_name','case','pieces_per_unit',item->'pieces_per_unit',
      'price',item->'price','is_active',true,'is_online_enabled',p_online));
  end loop;
  return gfh_private.admin_finish_request(actor,p_request_id,jsonb_build_object('product_id',p_product_id));
end;
$$;

create function public.admin_create_product_with_cases(
  p_request_id uuid, p_product_id uuid, p_product jsonb, p_variants jsonb, p_online boolean
) returns jsonb language sql security invoker set search_path = '' as $$
  select gfh_private.admin_create_product_with_cases(p_request_id,p_product_id,p_product,p_variants,p_online);
$$;
revoke all on function gfh_private.admin_create_product_with_cases(uuid,uuid,jsonb,jsonb,boolean) from public,anon,authenticated;
revoke all on function public.admin_create_product_with_cases(uuid,uuid,jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function gfh_private.admin_create_product_with_cases(uuid,uuid,jsonb,jsonb,boolean) to authenticated;
grant execute on function public.admin_create_product_with_cases(uuid,uuid,jsonb,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
