-- Phase 9 case-only wholesale. Apply with the migration runner on lgixsxwtvzoqfnkyqbgd.
begin;
set local lock_timeout = '8s';
-- This variant UUID/SKU pair was verified on staging and is absent from main.
-- Also verify the project ref on the authenticated connection before execution.
do $target$
begin
  if current_user <> 'postgres' or not exists (
    select from public.product_variants where id='c873e500-0d0b-4b91-b300-72005e50248d'
      and sku='STAGE-RACE-ONLINE-001'
  ) then
    raise exception 'Phase 9 requires the verified GFH staging database and migration owner';
  end if;
end
$target$;

-- Reject schema drift or an older POS authorization baseline before any changes.
do $preflight$
begin
  if exists (
    select from (values
      ('employee_access', 'dce23a34ab355723c5cc4ed6f4c5f28c'),
      ('pos_catalog', 'ed9e9958cf03a6edd73e23378cb379a7'),
      ('pos_complete_sale', 'e2189ea2400e1cb7a2ff152bbd4ff7be'),
      ('pos_sale_by_request', '8a5974a9e90704892b8c21742d54a613'),
      ('lock_purchase_units', '0d4a8887a84f37b772a7e43193b4f30d'),
      ('admin_save_catalog', '784e223391f32a06cc63159161005f5b')
    ) expected(name, digest)
    where (select md5(p.prosrc) from pg_proc p where p.pronamespace='gfh_private'::regnamespace
           and p.proname=expected.name) is distinct from expected.digest
  ) then raise exception 'Phase 9 requires the reviewed cashier and catalog baseline'; end if;
end
$preflight$;

lock table public.selling_units in access exclusive mode;
create table gfh_private.phase9_deactivated_selling_units (
  selling_unit_id uuid primary key,
  prior_row_version bigint not null,
  prior_is_active boolean not null,
  prior_is_online_enabled boolean not null
);
create table gfh_private.phase9_rpc_backup (
  signature regprocedure primary key,
  previous_definition text not null,
  installed_digest text not null
);
revoke all on gfh_private.phase9_deactivated_selling_units, gfh_private.phase9_rpc_backup
  from public, anon, authenticated, service_role;
insert into gfh_private.phase9_deactivated_selling_units
select id, row_version, is_active, is_online_enabled
from public.selling_units where unit_name <> 'case' and (is_active or is_online_enabled);
update public.selling_units s set is_active=false, is_online_enabled=false
from gfh_private.phase9_deactivated_selling_units old where s.id=old.selling_unit_id;

alter table public.selling_units add constraint selling_units_active_case_only_check
  check (unit_name='case' or (not is_active and not is_online_enabled));
create unique index selling_units_one_active_case_per_variant_idx on public.selling_units(variant_id)
  where unit_name='case' and is_active;

-- Preserve immutable packaging, including dormant records. The existing catalog
-- RPC continues to validate row versions, active parents, price and request IDs.
create function gfh_private.phase9_case_configuration() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.unit_name <> 'case' or (tg_op='UPDATE' and old.unit_name <> 'case') then
    raise exception 'GFH_INVALID_WHOLESALE_UNIT' using errcode='22023';
  end if;
  return new;
end;
$$;
revoke all on function gfh_private.phase9_case_configuration() from public, anon, authenticated, service_role;
create trigger phase9_case_configuration before insert or update on public.selling_units
  for each row execute function gfh_private.phase9_case_configuration();

-- The PO is locked by save_purchase_core or advance_purchase_core before this
-- call. The only archived configurations admitted are already on this PO and
-- were active immediately before the cutover. Preserve the original lock order.
create function gfh_private.phase9_lock_purchase_units(p_units uuid[], p_existing_po uuid)
returns void language plpgsql set search_path='' as $$
begin
 perform s.id from public.selling_units s where s.id=any(p_units) order by s.id for share of s;
 perform v.id from public.product_variants v where v.id in(select s.variant_id from public.selling_units s where s.id=any(p_units)) order by v.id for share of v;
 perform p.id from public.products p where p.id in(select v.product_id from public.product_variants v join public.selling_units s on s.variant_id=v.id where s.id=any(p_units)) order by p.id for share of p;
 perform c.id from public.categories c where c.id in(select p.category_id from public.products p join public.product_variants v on v.product_id=p.id join public.selling_units s on s.variant_id=v.id where s.id=any(p_units)) order by c.id for share of c;
 perform b.id from public.brands b where b.id in(select p.brand_id from public.products p join public.product_variants v on v.product_id=p.id join public.selling_units s on s.variant_id=v.id where s.id=any(p_units)) order by b.id for share of b;
 if (
   select count(*) from public.selling_units s
   join public.product_variants v on v.id=s.variant_id and v.is_active
   join public.products p on p.id=v.product_id and p.is_active
   join public.categories c on c.id=p.category_id and c.is_active
   join public.brands b on b.id=p.brand_id and b.is_active
   where s.id=any(p_units) and (
     (s.is_active and s.unit_name='case') or exists (
       select from public.purchase_order_items i
       join gfh_private.phase9_deactivated_selling_units legacy on legacy.selling_unit_id=i.selling_unit_id
       where i.purchase_order_id=p_existing_po and i.selling_unit_id=s.id and legacy.prior_is_active
     )
   )
 ) <> cardinality(p_units) then
   raise exception 'GFH_PURCHASE_UNIT_UNAVAILABLE' using errcode='22023';
 end if;
end;
$$;
revoke all on function gfh_private.phase9_lock_purchase_units(uuid[],uuid) from public, anon, authenticated, service_role;

-- Patch only the reviewed predicates/calls. CREATE OR REPLACE retains the
-- existing owner, signature and ACL. Save installed definitions for rollback.
do $patch$
declare
  change record;
  fn pg_proc%rowtype;
  previous text;
  installed text;
begin
  for change in select * from (values
      ('place_customer_order', 'b7dcc98afa84cc00b5eb2775cc7713b1', 's.unit_name in (''pack'',''box'',''case'')', 's.unit_name = ''case'''),
      ('pos_sale_core', 'a36380998106948feff17eda8cbe8178', 'where s.is_active and v.is_active', 'where s.unit_name=''case'' and s.is_active and v.is_active'),
      ('admin_catalog_list', 'fce057562374f7c069f0f8b7ad21718d', 'where v.product_id=p.id) unit_count', 'where v.product_id=p.id and s.unit_name=''case'') unit_count'),
      ('admin_catalog_options', '7bad89584c071d5defe96fa3c24b9737', '''selling_units'',(select count(*) from public.selling_units)', '''selling_units'',(select count(*) from public.selling_units where unit_name=''case'')'),
      ('save_purchase_core', '942943faab8d09bdd1cc90d127bb0874', 'perform gfh_private.lock_purchase_units(v_units);', 'perform gfh_private.phase9_lock_purchase_units(v_units, p_id);'),
      ('advance_purchase_core', '44d276ecd305b43d9ea32286835630c7', 'perform gfh_private.lock_purchase_units(v_units);', 'perform gfh_private.phase9_lock_purchase_units(v_units, p_id);')
  ) as edits(name,digest,original,replacement) loop
    select * into strict fn from pg_proc where pronamespace='gfh_private'::regnamespace and proname=change.name;
    previous := pg_get_functiondef(fn.oid);
    if md5(fn.prosrc) <> change.digest or
       cardinality(string_to_array(previous,change.original)) <> 2 then
      raise exception 'Unreviewed function definition for %',change.name;
    end if;
    execute replace(previous,change.original,change.replacement);
    installed := pg_get_functiondef(fn.oid);
    insert into gfh_private.phase9_rpc_backup values(fn.oid,previous,md5(installed));
  end loop;
end
$patch$;

insert into public.activity_logs(action,entity_type,description,details)
values ('phase9_case_only_migration','selling_unit','Restricted new transactions to cases',
  jsonb_build_object('deactivated_units',(select count(*) from gfh_private.phase9_deactivated_selling_units)));
notify pgrst, 'reload schema';
commit;
