-- The price list is private to purchasing. Selling prices and posted orders stay unchanged.
create table gfh_private.supplier_case_prices (
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  selling_unit_id uuid not null references public.selling_units(id) on delete cascade,
  pieces_per_unit integer not null check (pieces_per_unit >= 2),
  unit_cost numeric(12,2) not null check (unit_cost > 0 and unit_cost <= 9999999999.99),
  source text not null check (source in ('delivery','manual','demo')),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (supplier_id, selling_unit_id, pieces_per_unit)
);
create index supplier_case_prices_unit_idx on gfh_private.supplier_case_prices (selling_unit_id);
alter table gfh_private.supplier_case_prices enable row level security;
revoke all on table gfh_private.supplier_case_prices from public, anon, authenticated;

-- Use only the latest accepted receipt for this supplier, exact case and pack size.
insert into gfh_private.supplier_case_prices
  (supplier_id,selling_unit_id,pieces_per_unit,unit_cost,source,updated_at)
select distinct on (sp.id,s.id) sp.id, s.id, s.pieces_per_unit, ri.unit_cost, 'delivery', r.received_at
from gfh_private.supplier_brands sb
join public.suppliers sp on sp.id=sb.supplier_id and sp.is_active
join public.brands b on b.id=sb.brand_id and b.is_active
join public.products p on p.brand_id=b.id and p.is_active
join public.categories c on c.id=p.category_id and c.is_active
join public.product_variants v on v.product_id=p.id and v.is_active
join public.selling_units s on s.variant_id=v.id and s.is_active and s.unit_name='case'
join public.purchase_order_items i on i.selling_unit_id=s.id and i.pieces_per_unit=s.pieces_per_unit and i.unit_name='case'
join public.purchase_orders po on po.id=i.purchase_order_id and po.supplier_id=sp.id
join public.purchase_receipt_items ri on ri.purchase_order_item_id=i.id and ri.pieces_per_unit=s.pieces_per_unit
join public.purchase_receipts r on r.id=ri.receipt_id and r.purchase_order_id=po.id
where ri.unit_cost>0
order by sp.id,s.id,r.received_at desc nulls last,r.id desc;

-- One-time, explicitly approved demo prices. New cases never inherit this formula.
with approved(supplier_name,sku,case_size) as (values
  ('Crisp & Crunch','GFH-CHIPS-60',48),
  ('Crisp & Crunch','GFH-CRACKER-30',40),
  ('Daily Dairy','GFH-MILK-250',24),
  ('Fizzworks','GFH-COLA-1000',12),
  ('Fizzworks','GFH-COLA-330',24),
  ('Freshdrop','GFH-JUICE-250',24),
  ('Golden Pantry','GFH-RICE-1000',12),
  ('Golden Pantry','GFH-SARDINES-155',48),
  ('Golden Pantry','GFH-SOY-350',24),
  ('Harvest Table','GFH-NOODLES-60',72),
  ('Harvest Table','GFH-NOODLES-80',48),
  ('Harvest Table','GFH-TUNA-180',24),
  ('Harvest Table','GFH-VINEGAR-350',24),
  ('Morning Brew','GFH-COFFEE-20',100),
  ('Sweet Corner','GFH-BISCUIT-40',48),
  ('Sweet Corner','GFH-WAFER-30',48)
)
insert into gfh_private.supplier_case_prices
  (supplier_id,selling_unit_id,pieces_per_unit,unit_cost,source)
select sp.id, s.id, s.pieces_per_unit, round(s.price*0.80,2), 'demo'
from approved a
join public.suppliers sp on sp.name=a.supplier_name and sp.is_active
join gfh_private.supplier_brands sb on sb.supplier_id=sp.id
join public.brands b on b.id=sb.brand_id and b.is_active
join public.products p on p.brand_id=b.id and p.is_active
join public.categories c on c.id=p.category_id and c.is_active
join public.product_variants v on v.product_id=p.id and v.sku=a.sku and v.is_active
join public.selling_units s on s.variant_id=v.id and s.is_active and s.unit_name='case'
  and s.pieces_per_unit=a.case_size
on conflict do nothing;

-- Snapshot the source for future orders so later edits cannot erase a demo label.
alter table public.purchase_order_items add column supplier_price_source text
  check (supplier_price_source in ('delivery','manual','demo'));

-- Return the price with the product so a slow secondary lookup can never overwrite it.
CREATE OR REPLACE FUNCTION gfh_private.admin_supplier_purchase_units(p_supplier_id uuid, p_search text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if gfh_private.admin_catalog_actor() is null then
    raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501';
  end if;
  perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
  return (
    with filtered as (
      select s.id selling_unit_id, s.variant_id, s.unit_name, s.pieces_per_unit, s.price selling_price,
        cp.unit_cost supplier_cost, cp.source price_source, coalesce(cp.version,0) price_version,
        s.is_online_enabled, v.sku, v.variant_name, v.size_label, p.id product_id, p.name product_name,
        b.name brand_name, c.name category_name
      from gfh_private.supplier_brands sb
      join public.suppliers sp on sp.id=sb.supplier_id and sp.is_active
      join public.brands b on b.id=sb.brand_id and b.is_active
      join public.products p on p.brand_id=b.id and p.is_active
      join public.categories c on c.id=p.category_id and c.is_active
      join public.product_variants v on v.product_id=p.id and v.is_active
      join public.selling_units s on s.variant_id=v.id and s.is_active and s.unit_name='case'
      left join gfh_private.supplier_case_prices cp on cp.supplier_id=sb.supplier_id
        and cp.selling_unit_id=s.id and cp.pieces_per_unit=s.pieces_per_unit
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
$function$;

-- Keep the old admin read endpoint compatible during the rollout.
create or replace function gfh_private.admin_supplier_case_costs(p_supplier_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if gfh_private.admin_catalog_actor() is null then
    raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501';
  end if;
  return (
    select coalesce(jsonb_object_agg(cp.selling_unit_id::text,cp.unit_cost),'{}'::jsonb)
    from gfh_private.supplier_case_prices cp
    join public.selling_units s on s.id=cp.selling_unit_id and s.pieces_per_unit=cp.pieces_per_unit
    join public.product_variants v on v.id=s.variant_id
    join public.products p on p.id=v.product_id
    join gfh_private.supplier_brands sb on sb.supplier_id=cp.supplier_id and sb.brand_id=p.brand_id
    where cp.supplier_id=p_supplier_id
  );
end;
$$;

create function gfh_private.admin_save_supplier_prices(p_request_id uuid, p_supplier_id uuid, p_prices jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := gfh_private.admin_catalog_actor();
  replay jsonb;
  changed jsonb := '[]';
  seen uuid[] := '{}';
  line jsonb;
  unit_id uuid;
  pieces integer;
  amount numeric;
  expected integer;
  prior gfh_private.supplier_case_prices%rowtype;
begin
  if actor is null then raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501'; end if;
  if p_supplier_id is null or jsonb_typeof(p_prices) is distinct from 'array'
     or octet_length(p_prices::text)>20000 then
    raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023';
  end if;
  if jsonb_array_length(p_prices) not between 1 and 100 then
    raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023';
  end if;
  replay := gfh_private.admin_begin_request(actor,p_request_id,jsonb_build_object(
    'kind','supplier_prices','supplier_id',p_supplier_id,'prices',p_prices));
  if replay is not null then return replay || jsonb_build_object('replayed',true); end if;

  -- Purchase creation and draft approval both hold a share lock on the supplier.
  perform id from public.suppliers where id=p_supplier_id and is_active for update;
  if not found then raise exception 'GFH_SUPPLIER_UNAVAILABLE' using errcode='22023'; end if;
  for line in select value from jsonb_array_elements(p_prices) loop
    perform gfh_private.catalog_keys(line,array['selling_unit_id','pieces_per_unit','unit_cost','expected_version']);
    unit_id := gfh_private.catalog_uuid(line,'selling_unit_id');
    pieces := gfh_private.catalog_integer(line,'pieces_per_unit',2,2147483647);
    amount := gfh_private.catalog_price(line,'unit_cost');
    expected := gfh_private.catalog_integer(line,'expected_version',0,2147483647);
    if unit_id=any(seen) then raise exception 'GFH_DUPLICATE_PURCHASE_UNIT' using errcode='22023'; end if;
    seen := array_append(seen,unit_id);
    if not exists (
      select 1 from gfh_private.supplier_brands sb
      join public.brands b on b.id=sb.brand_id and b.is_active
      join public.products p on p.brand_id=b.id and p.is_active
      join public.categories c on c.id=p.category_id and c.is_active
      join public.product_variants v on v.product_id=p.id and v.is_active
      join public.selling_units s on s.variant_id=v.id and s.is_active and s.unit_name='case'
      where sb.supplier_id=p_supplier_id and s.id=unit_id and s.pieces_per_unit=pieces
    ) then raise exception 'GFH_SUPPLIER_PRODUCT_MISMATCH' using errcode='22023'; end if;

    select * into prior from gfh_private.supplier_case_prices
    where supplier_id=p_supplier_id and selling_unit_id=unit_id and pieces_per_unit=pieces for update;
    if coalesce(prior.version,0)<>expected then
      raise exception 'GFH_SUPPLIER_PRICE_CHANGED' using errcode='P0001';
    end if;
    insert into gfh_private.supplier_case_prices as cp
      (supplier_id,selling_unit_id,pieces_per_unit,unit_cost,source,updated_by)
    values(p_supplier_id,unit_id,pieces,amount,'manual',actor)
    on conflict (supplier_id,selling_unit_id,pieces_per_unit) do update
      set unit_cost=excluded.unit_cost, source='manual', version=cp.version+1,
          updated_by=actor, updated_at=clock_timestamp();
    changed := changed || jsonb_build_array(jsonb_build_object(
      'selling_unit_id',unit_id,'pieces_per_unit',pieces,'before',prior.unit_cost,'after',amount,
      'previous_source',prior.source,'version',expected+1));
  end loop;
  insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details)
  values(actor,'supplier_price_update','supplier',p_supplier_id,'Updated supplier case prices',
    jsonb_build_object('request_id',p_request_id,'changes',changed));
  return gfh_private.admin_finish_request(actor,p_request_id,
    jsonb_build_object('supplier_id',p_supplier_id,'updated',jsonb_array_length(changed)));
end;
$$;

create function public.admin_save_supplier_prices(p_request_id uuid, p_supplier_id uuid, p_prices jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select gfh_private.admin_save_supplier_prices(p_request_id,p_supplier_id,p_prices); $$;
revoke all on function public.admin_save_supplier_prices(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.admin_save_supplier_prices(uuid,uuid,jsonb) to authenticated;
revoke all on function gfh_private.admin_save_supplier_prices(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function gfh_private.admin_save_supplier_prices(uuid,uuid,jsonb) to authenticated;

-- Compare the price seen by the admin with the current list, including on draft approval.
-- Never reprice a pending delivery, historical receipt or stock batch.
create function gfh_private.check_supplier_case_price()
returns trigger language plpgsql set search_path = ''
as $$
declare
  current_cost numeric;
begin
  if tg_table_name='purchase_order_items' then
    select cp.unit_cost,cp.source into current_cost,new.supplier_price_source
    from public.purchase_orders po
    join gfh_private.supplier_case_prices cp on cp.supplier_id=po.supplier_id
    where po.id=new.purchase_order_id and cp.selling_unit_id=new.selling_unit_id
      and cp.pieces_per_unit=new.pieces_per_unit;
    if current_cost is null then raise exception 'GFH_SUPPLIER_PRICE_MISSING' using errcode='22023'; end if;
    if current_cost is distinct from new.unit_cost then
      raise exception 'GFH_SUPPLIER_PRICE_CHANGED' using errcode='P0001';
    end if;
  elsif exists (
    select 1 from public.purchase_order_items i
    left join gfh_private.supplier_case_prices cp on cp.supplier_id=new.supplier_id
      and cp.selling_unit_id=i.selling_unit_id and cp.pieces_per_unit=i.pieces_per_unit
    where i.purchase_order_id=new.id and cp.unit_cost is distinct from i.unit_cost
  ) then
    raise exception 'GFH_SUPPLIER_PRICE_CHANGED' using errcode='P0001';
  end if;
  return new;
end;
$$;
revoke all on function gfh_private.check_supplier_case_price() from public, anon, authenticated;
create trigger verify_purchase_case_price
before insert or update of purchase_order_id, selling_unit_id, pieces_per_unit, unit_cost, supplier_price_source on public.purchase_order_items
for each row execute function gfh_private.check_supplier_case_price();
create trigger verify_draft_case_prices
before update of status on public.purchase_orders
for each row when (old.status='draft' and new.status='ordered')
execute function gfh_private.check_supplier_case_price();

notify pgrst,'reload schema';
