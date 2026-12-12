/** Compile the production runbook SQL offline from the reviewed staging release. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
const masterRelease = process.argv.includes('--master')
const dir = masterRelease ? 'datasets/phase10-3/' : 'datasets/phase10/'
function checked(file, digest) {
  const buffer = readFileSync(dir + file)
  assert.equal(createHash('sha256').update(buffer).digest('hex'), digest, file)
  return buffer.toString()
}
const manifest = JSON.parse(checked('manifest.json',masterRelease?'a94f7eb5b08c16cf47f534d1ec0a3aa7027296c67b01cea36b25da0c917df77a':'2fa3762a1dbde84861b87c690b86a447830b2404d7cc1633e1201d248337bb3f'))
for (const [name,file] of Object.entries(manifest.files)) checked(name+'.csv', file.sha256)
checked('year-reconciliation.csv',masterRelease?'9ef8a058ceb2476eed66c82e18f7e0af48fe82fa5f19b16010e8ca45c2fa4abe':'ce0f33c365a90b5e07c323b0cd0d5af3c3bfd5d99647e2359fc05f786e62bd8a')
const guard = String.raw`\set ON_ERROR_STOP on
select :'HOST'='db.pzejcnkyoavzchvwkyig.supabase.co' and current_database()='postgres'
 and (select system_identifier::text from pg_control_system())='7709921036448056681'
 and exists(select from pg_stat_ssl where pid=pg_backend_pid() and ssl)
 and exists(select from supabase_migrations.schema_migrations where version='20261212033353') as is_main
\gset
\if :is_main
\else
do $$begin raise exception 'Expected verified production cluster and Phase 9 migration'; end$$;
\endif
`
function production(source) {
  const start = source.indexOf('begin isolation level serializable;')
  assert(start>0)
  return guard + source.slice(start).replaceAll('phase10-staging','phase10-main')
    .replaceAll('phase10-approved-identities.csv','phase10-main-identities.csv')
    .replaceAll('phase103-commit-receipt.csv','phase103-main-receipt.csv')
    .replaceAll('phase10-commit-receipt.csv','phase10-main-receipt.csv')
}
let load = production(checked('staging-import.sql',masterRelease?'638d2633211bb7e830c225fb77451d867756dc4a0c2020d9a22500de56246134':'a30ff584716bf8e014297fb3b04c96a655054dfa81e16dd8bf4b6f9cd91af5ed'))
load = load.replace('where u.deleted_at is not null or u.is_anonymous or',
  "where u.deleted_at is not null or u.is_anonymous or u.last_sign_in_at is not null or u.raw_app_meta_data->>'gfh_academic_project' is distinct from 'pzejcnkyoavzchvwkyig' or (m.expected_role='admin' and u.email is distinct from 'admin@academic.example') or (m.expected_role='staff' and u.email is distinct from 'cashier@academic.example') or")
// Change only the imported rows' availability. Historical snapshots are preserved.
load = load.split('\n').map(line=>{
  if (/^with loaded as \(insert into public\.(products|product_variants|selling_units) /.test(line)) {
    return line.replaceAll('s.is_active','false').replaceAll('s.is_online_enabled','false')
  }
  return line
}).join('\n')
const capacity = String.raw`create temp table disk_evidence(ref text,observed_at timestamptz,total_bytes bigint,available_bytes bigint,peak_increment_budget bigint);
\copy disk_evidence from 'phase10-main-disk.csv' with(format csv,header true)
do $$begin
 if (select count(*) from disk_evidence)<>1 or not exists(select from disk_evidence
 where ref='pzejcnkyoavzchvwkyig' and observed_at between now()-interval '1 hour' and now()
 and available_bytes between 1 and total_bytes and peak_increment_budget>=${masterRelease?66715648:64733184}
 and available_bytes - total_bytes*0.05 > peak_increment_budget)
 then raise exception 'Missing or inadequate recent operator disk/WAL evidence'; end if;
end$$;`
const stamp = "set local lock_timeout='5s';"
const withCapacity = sql => sql.replace(stamp,()=>stamp+'\n'+capacity)
const expected = String.raw`create temp table expected_year(period_start date,sales bigint,online_php numeric,walk_in_php numeric,fees_php numeric,payments_php numeric,cogs_php numeric,gross_profit_php numeric,merchandise_php numeric,gross_margin_pct numeric);
\copy expected_year from '${dir}year-reconciliation.csv' with(format csv,header true)`
let reconcile = readFileSync('scripts/phase10-reconcile.sql','utf8').trim().replaceAll('PERIOD_GRAIN','year')
const join='from public.sales s join costs c'
assert(reconcile.includes(join))
reconcile = reconcile.replace(join,'from (select real.* from public.sales real join stage_sales imported using(id)) s join costs c')
const validation = expected+'\ncreate temp table actual_year as '+reconcile+';\n'+`
do $$begin
 if exists(table expected_year except table actual_year) or exists(table actual_year except table expected_year)
 then raise exception 'Production academic-only annual financial mismatch'; end if;
 if exists(select from public.products p join stage_products s using(id) where p.is_active)
 or exists(select from public.product_variants v join stage_product_variants s using(id) where v.is_active)
 or exists(select from public.selling_units u join stage_selling_units s using(id) where u.is_active or u.is_online_enabled)
 then raise exception 'Academic inventory is sellable'; end if;
 if exists(select from public.stock_batches b join stage_stock_batches s using(id)
 left join (select m.batch_id,sum(m.quantity_change) h,sum(m.reserved_change) r
 from public.stock_movements m join stage_stock_batches x on x.id=m.batch_id group by 1) ledger on ledger.batch_id=b.id
 where (b.quantity_on_hand,b.quantity_reserved) is distinct from (ledger.h,ledger.r))
 or (select row(sum(b.quantity_on_hand),sum(b.quantity_reserved)) from public.stock_batches b join stage_stock_batches s using(id))
 is distinct from row(${masterRelease?257323:69236}::bigint,${masterRelease?738:120}::bigint)
 then raise exception 'Imported stock differs from the ledger or cutoff totals'; end if;
end$$;
set constraints all immediate;
table actual_year;`
const decision = '\\if :{?approved_action}'
assert(load.includes(decision))
load = load.replace(decision,()=>validation+'\n'+decision)
writeFileSync(dir+'main-import.sql',withCapacity(load))
const recovery=production(checked('staging-recovery.sql',masterRelease?'3d4d2ebb9068b612459f22d4fc7af1fe48d8bceeafc1bfa7b909c61953866c90':'4902ecd775e07c576a5f0bd1787972e617cfdef3fe9c5865cc6774ad11eab5e2'))
writeFileSync(dir+'main-recovery.sql',withCapacity(recovery))
writeFileSync(dir+'main-target.sql',guard)

