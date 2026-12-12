-- Store portable SQL signatures for rollback after backup/restore.
begin;
set local lock_timeout='8s';
set local search_path=pg_catalog;
do $guard$
begin
  if current_user<>'postgres' or not exists(select from public.product_variants
      where id='c873e500-0d0b-4b91-b300-72005e50248d' and sku='STAGE-RACE-ONLINE-001')
     or not exists(select from pg_attribute where attrelid='gfh_private.phase9_rpc_backup'::regclass
      and attname='signature' and atttypid='regprocedure'::regtype)
  then raise exception 'Expected Phase 9 staging rollback metadata'; end if;
end
$guard$;

-- The pg_catalog-only path forces regprocedure output to qualify every GFH function.
alter table gfh_private.phase9_rpc_backup alter column signature type text using signature::text;
do $verify$
begin
  if exists(select from gfh_private.phase9_rpc_backup where signature not like 'gfh_private.%'
    or md5(pg_get_functiondef(to_regprocedure(signature))) is distinct from installed_digest)
  then raise exception 'Stored function signatures could not be resolved'; end if;
end
$verify$;
commit;
