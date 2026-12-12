-- Targeted Phase 9 staging rollback. Run as one transaction.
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
lock table public.selling_units in access exclusive mode;
do $guard$
begin
  if to_regclass('gfh_private.phase9_rpc_backup') is null
     or to_regclass('gfh_private.phase9_deactivated_selling_units') is null then
    raise exception 'Phase 9 rollback snapshot missing';
  end if;
  if (select count(*) from gfh_private.phase9_rpc_backup) <> 6
    or exists (select from gfh_private.phase9_rpc_backup b
       where md5(pg_get_functiondef(to_regprocedure(b.signature::text))) is distinct from b.installed_digest)
    or exists (select from gfh_private.phase9_deactivated_selling_units b
       left join public.selling_units s on s.id=b.selling_unit_id
       where s.id is null or s.row_version<>b.prior_row_version+1 or s.is_active or s.is_online_enabled)
  then raise exception 'Phase 9 state changed since installation. Review before rollback.'; end if;
end
$guard$;

drop trigger phase9_case_configuration on public.selling_units;
drop function gfh_private.phase9_case_configuration();
drop index public.selling_units_one_active_case_per_variant_idx;
alter table public.selling_units drop constraint selling_units_active_case_only_check;
update public.selling_units s set is_active=b.prior_is_active, is_online_enabled=b.prior_is_online_enabled
from gfh_private.phase9_deactivated_selling_units b where s.id=b.selling_unit_id;
do $restore$
declare previous record;
begin
  for previous in select previous_definition from gfh_private.phase9_rpc_backup loop
    execute previous.previous_definition;
  end loop;
end
$restore$;
drop function gfh_private.phase9_lock_purchase_units(uuid[],uuid);
insert into public.activity_logs(action,entity_type,description,details)
values ('phase9_case_only_rollback','selling_unit','Restored catalog flags from Phase 9 snapshot',
  jsonb_build_object('restored_units',(select count(*) from gfh_private.phase9_deactivated_selling_units)));
drop table gfh_private.phase9_rpc_backup, gfh_private.phase9_deactivated_selling_units;
notify pgrst, 'reload schema';
commit;
