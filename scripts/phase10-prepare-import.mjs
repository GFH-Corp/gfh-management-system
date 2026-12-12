/** Emit a psql rehearsal script. This program has no database client or connection option. */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const masterRelease=process.argv.includes('--master')
const dir=masterRelease?'datasets/phase10-3/':'datasets/phase10/'
const manifest=JSON.parse(readFileSync(dir+'manifest.json','utf8'))
const order='brands suppliers products product_variants selling_units purchase_orders purchase_order_items purchase_receipts stock_batches purchase_receipt_items online_orders order_items order_status_history order_workflow_events order_stock_allocations sales sale_items sale_stock_allocations payments pos_cash_receipts stock_movements'.split(' ')
const schema=t=>['order_workflow_events','pos_cash_receipts'].includes(t)?'gfh_private.':'public.'
const target=t=>schema(t)+(t==='online_orders'?'orders':t)
const sql=[String.raw`\set ON_ERROR_STOP on
\conninfo
select :'HOST' = 'db.lgixsxwtvzoqfnkyqbgd.supabase.co' and current_database()='postgres'
 and exists(select from public.product_variants where sku='STAGE-RACE-ONLINE-001' and id='c873e500-0d0b-4b91-b300-72005e50248d') as verified_staging
\gset
\if :verified_staging
\else
  \echo 'Stopping. Expected a direct TLS staging connection and its recorded marker.'
  do $guard$begin raise exception 'Wrong staging target'; end$guard$;
\endif
begin isolation level serializable;
set local lock_timeout='5s';
set local timezone='Asia/Manila';
create temp table identity_map (fixture uuid primary key, destination uuid unique not null, expected_role text not null);
\copy identity_map from 'phase10-approved-identities.csv' with(format csv,header true)
create temp table approved_categories(id uuid primary key,name text,sort_order int,created_at timestamptz);
\copy approved_categories from '${dir}categories.csv' with(format csv,header true)
create temp table required_people(id uuid primary key, expected_role text not null);
`]
for(const t of ['customers','employees',...order,'categories']) {
  const bytes=readFileSync(dir+t+'.csv')
  assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.files[t].sha256)
  if(t==='customers'||t==='employees') {
    const lines=bytes.toString().trimEnd().split('\n').slice(1)
    for(const line of lines) {
      const [id,role]=line.split(',')
      assert(/^[a-f0-9-]{36}$/.test(id))
      const expected=t==='customers'?'customer':role==='cashier'?'staff':'admin'
      sql.push("insert into required_people values ('"+id+"','"+expected+"');")
    }
  }
}
sql.push(`do $$begin
 if exists(select id,expected_role from required_people except select fixture,expected_role from identity_map)
 or exists(select fixture,expected_role from identity_map except select id,expected_role from required_people)
 or exists(select from identity_map m where not exists(select from public.profiles p join public.user_roles r on r.user_id=p.id where p.id=m.destination and r.role=m.expected_role))
 or exists(select from identity_map m where m.expected_role='staff' and not exists(select from gfh_private.staff_accounts s where s.user_id=m.destination and s.status='active'))
 then raise exception 'Approved one-to-one identity map is incomplete or mismatched'; end if;
 if exists(select from approved_categories a where (select count(*) from public.categories c where c.is_active and c.name=a.name)<>1)
 then raise exception 'Expected exactly one active match per category'; end if;
 if pg_database_size(current_database()) + 2 * 1024::bigint*1024*100 >= 500000000
 then raise exception 'Refresh measured capacity and headroom before import'; end if;
end$$;
create temp table baseline_records(relation_name text,record_key text,checksum text,primary key(relation_name,record_key));
create temp table inserted_records(relation_name text,record_key text,primary key(relation_name,record_key));
`)
const protectedTables=[...order.map(target),'public.categories','public.profiles','public.user_roles','public.addresses','public.activity_logs','gfh_private.staff_accounts','gfh_private.checkout_requests','gfh_private.admin_mutation_requests'].sort()
function key(t) {
  if(t.endsWith('.user_roles')) return 'user_id'
  if(t.endsWith('.pos_cash_receipts')) return 'sale_id'
  if(t.endsWith('.checkout_requests')) return "customer_id::text||'/'||request_id"
  if(t.endsWith('.admin_mutation_requests')) return "actor_id::text||'/'||request_id"
  return 'id'
}
for(const table of protectedTables) {
  sql.push('lock table '+table+' in share row exclusive mode;')
  sql.push("insert into baseline_records select '"+table+"',("+key(table)+")::text,md5(to_jsonb(r)::text) from "+table+" r;")
}
if(masterRelease) sql.push("do $old$begin if exists(select from public.sales where sale_number like 'AC10-S-%') then raise exception 'Existing Phase 10 history requires explicit reconciliation'; end if; end$old$;")
const actorKeys=['customer_id','created_by','received_by','processed_by','performed_by','actor_id']
for(const t of order) {
  const table=target(t)
  const columns=readFileSync(dir+t+'.csv','utf8').split('\n')[0].split(',')
  assert(columns.every(k=>/^[a-z_]+$/.test(k)))
  const archived = masterRelease && ['products','product_variants','selling_units'].includes(t)
  const selected=columns.map(k=>archived && ['is_active','is_online_enabled'].includes(k)?'false':actorKeys.includes(k)?'(select destination from identity_map where fixture=s.'+k+')':k==='category_id'?'(select c.id from approved_categories a join public.categories c on c.name=a.name and c.is_active where a.id=s.category_id)':'s.'+k)
  sql.push('create temp table stage_'+t+' as select '+columns+' from '+table+' with no data;')
  sql.push("\\copy stage_"+t+' from '+ "'"+dir+t+".csv' with(format csv,header true)")
  sql.push("do $$begin if (select count(*) from stage_"+t+")<>"+manifest.files[t].rows+" then raise exception 'CSV row count mismatch'; end if; end$$;")
  sql.push('with loaded as (insert into '+table+' ('+columns+') select '+selected+' from stage_'+t+' s returning '+key(table)+' as k) insert into inserted_records select '+ "'"+table+"',k::text from loaded;")
}
for(const table of protectedTables) {
  sql.push("do $$begin if exists(select record_key,checksum from baseline_records where relation_name='"+table+"' except select ("+key(table)+")::text,md5(to_jsonb(r)::text) from "+table+" r) then raise exception 'Protected record changed in "+table+"'; end if; end$$;")
}
sql.push(`do $guard$begin
 if exists(select from public.sales s join inserted_records i on i.relation_name='public.sales' and i.record_key=s.id::text
 where (gfh_private.report_sale_row(s.id)->>'cost_status') is distinct from 'known')
 then raise exception 'Imported sales failed financial reconciliation'; end if;
 if exists(select from stage_stock_batches b left join (select batch_id,sum(quantity_change) h,sum(reserved_change) r from stage_stock_movements group by 1) m on m.batch_id=b.id
 where (b.quantity_on_hand,b.quantity_reserved) is distinct from (m.h,m.r))
 then raise exception 'Imported batch ledger failed'; end if;
end$guard$;`)
sql.push('-- Inspect reconciliation before the transaction ends. This rehearsal always rolls back.',
  'select relation_name,count(*) from inserted_records group by 1 order by 1;',
  'rollback;')
writeFileSync(dir+'staging-rehearsal.sql',sql.join('\n')+'\n')

