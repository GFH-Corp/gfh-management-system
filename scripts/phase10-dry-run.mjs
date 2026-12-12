import { PGlite } from '@electric-sql/pglite'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { testRehearsal } from './phase10-test-rehearsal.mjs'
import assert from 'node:assert/strict'

const dir=resolve(process.argv.includes('--master')?'datasets/phase10-3':'datasets/phase10')
const read=p=>readFileSync(p,'utf8')
const db=new PGlite()
async function sql(input) {
  const last=(await db.exec(input)).at(-1)
  return Object.values(last?.rows[0]??{})[0]
}
const schema=read('supabase/recovered-20261208/recovery_candidate/gfh_schema_baseline.sql')
const manifest=JSON.parse(read(join(dir,'manifest.json')))
const order='categories brands customers employees suppliers products product_variants selling_units purchase_orders purchase_order_items purchase_receipts stock_batches purchase_receipt_items online_orders order_items order_status_history order_workflow_events order_stock_allocations sales sale_items sale_stock_allocations payments pos_cash_receipts stock_movements'.split(' ')
const privateTables=['order_workflow_events','pos_cash_receipts']
const target=t=>privateTables.includes(t)?'gfh_private.'+t:t==='online_orders'?'public.orders':['customers','employees'].includes(t)?t:'public.'+t
const csv=t=>read(join(dir,t+'.csv'))
const cols=t=>csv(t).split('\n',1)[0]
async function copy(t) {
  const header=cols(t)
  assert(/^[a-z_,]+$/.test(header))
  await db.query("copy "+target(t)+" ("+header+") from '/dev/blob' with (format csv,header true)",[],{blob:new Blob([csv(t)])})
}
assert.deepEqual(Object.keys(manifest.files).sort(),[...order].sort())
for(const t of order) assert.equal(createHash('sha256').update(csv(t)).digest('hex'),manifest.files[t].sha256)
try {
  await sql(`begin;
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean default false,deleted_at timestamptz,banned_until timestamptz,raw_user_meta_data jsonb);
    create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz);
    create function auth.uid() returns uuid language sql as $$select current_setting('fixture.uid',true)::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('session_id',current_setting('fixture.session',true))$$;
    create table storage.objects(bucket_id text,name text);
    create table storage.buckets(id text,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    `+schema+'\ncommit;')
  const phase9=read('supabase/migrations/20261212011737_gfh_phase9_case_only_wholesale.sql')
  // Apply only the exact catalog constraints and trigger to this empty fixture.
  await sql(phase9.slice(phase9.indexOf('alter table public.selling_units add constraint'),phase9.indexOf('-- The PO is locked')))
  const bytes=async()=>Number(await sql("select pg_database_size(current_database())"))
  const before=await bytes()
  const fixture=`create temp table customers(id uuid,first_name text,last_name text,email text,phone text,city text,street text,created_at timestamptz);
    create temp table employees(id uuid,role text,display_name text,created_at timestamptz);`
  const identities=`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    select id,email,created_at,to_jsonb(c) from customers c union all
    select id,role||'@academic.example',created_at,jsonb_build_object('first_name',display_name) from employees;
    update public.user_roles r set role=case e.role when 'cashier' then 'staff' else 'admin' end from employees e where e.id=r.user_id;
    insert into auth.sessions select id,id,null,created_at from employees where role='admin';`
  if(process.argv.includes('--test-main')) {
    const {testMain}=await import('./phase10-test-main.mjs')
    await testMain(db,sql,copy,fixture,identities)
  } else if(process.argv.includes('--test-rehearsal')) {
    await testRehearsal(db,sql,copy,fixture,identities)
  } else {
    await sql('begin;'+fixture)
    for(const t of order) {
      await copy(t)
      if(t==='employees') await sql(identities)
    }
    await sql('commit; analyze;')
    const after=await bytes()
    const admin=await sql("select user_id from public.user_roles where role='admin'")
    const role="set fixture.uid='"+admin+"'; set fixture.session='"+admin+"'; set role authenticated; "
    const result={localPostgres:await sql('show server_version'),beforeBytes:before,afterBytes:after,growthBytes:after-before,counts:{},checks:{}}
    for(const t of order.filter(t=>!['customers','employees'].includes(t))) {
      const count=Number(await sql('select count(*) from '+target(t)))
      assert.equal(count,manifest.files[t].rows)
      result.counts[t]=count
    }
    const checks={
      ledger:`with steps as(select m.*,sum(quantity_change) over w h,sum(reserved_change) over w r from public.stock_movements m window w as(partition by batch_id order by created_at,id)) select count(*) from steps join public.stock_batches b on b.id=batch_id where h<r or r<0 or steps.created_at<b.received_at or (movement_type in ('sale','dispatch','reservation') and (steps.created_at at time zone 'Asia/Manila')::date>=expiration_date)`,
      balances:`select count(*) from public.stock_batches b join (select batch_id,sum(quantity_change) h,sum(reserved_change) r from public.stock_movements group by 1) m on b.id=m.batch_id where (b.quantity_on_hand,b.quantity_reserved)<>(m.h,m.r) or b.quantity_reserved<>(select coalesce(sum(quantity_pieces),0) from public.order_stock_allocations a where a.batch_id=b.id and allocation_status='reserved')`,
      receipts:`select count(*) from public.purchase_order_items i where quantity<>(select sum(r.quantity) from public.purchase_receipt_items r where r.purchase_order_item_id=i.id) or exists(select from public.purchase_receipt_items r join public.stock_batches b on b.id=r.batch_id where r.purchase_order_item_id=i.id and (r.unit_cost,r.pieces_per_unit,b.purchase_unit_cost,b.purchase_pieces_per_unit)<>(i.unit_cost,i.pieces_per_unit,i.unit_cost,i.pieces_per_unit))`,
      orders:`select count(*) from public.orders o where gfh_private.order_financial_review_required(id) or status<>(select h.status from public.order_status_history h where h.order_id=o.id order by created_at desc limit 1) or (fulfillment_method='delivery' and status='delivered' and not gfh_private.order_delivery_quote_valid(id))`,
      histories: `with events as(select e.*,lag(to_status,1,'pending_confirmation') over(partition by order_id order by version) prior,row_number() over(partition by order_id order by version) seq from gfh_private.order_workflow_events e) select count(*) from events where prior<>from_status or version<>seq`,
      dates: `select count(*) from public.stock_movements where (created_at at time zone 'Asia/Manila')::date not between date '2024-01-01' and date '2026-12-12'`,
      lineAllocations: `select count(*) from public.order_items i join public.orders o on o.id=i.order_id where i.total_pieces<>(select coalesce(sum(a.quantity_pieces),0) from public.order_stock_allocations a where a.order_item_id=i.id and a.allocation_status=case o.status when 'pending_confirmation' then 'reserved' when 'cancelled' then 'released' else 'fulfilled' end)`,
      caseOnly:`select count(*) from (select unit_name from public.order_items union all select unit_name from public.sale_items union all select unit_name from public.purchase_order_items) i where unit_name<>'case'`,
    }
    for(const [name,q] of Object.entries(checks)) {result.checks[name]=Number(await sql(q));assert.equal(result.checks[name],0,name)}
    const query=read('scripts/phase10-reconcile.sql')
    const reports={}
    for(const grain of ['day','month','year']) {
      const data=await db.query(query.replaceAll('PERIOD_GRAIN',grain))
      const output=[data.fields.map(f=>f.name).join(','),...data.rows.map(r=>Object.values(r).map(v=>v instanceof Date?v.toISOString().slice(0,10):v).join(','))].join('\n')
      writeFileSync(join(dir,grain+'-reconciliation.csv'),output+'\n')
      reports[grain]=output.split(/\r?\n/).slice(1)
    }
    for(const grain of ['year','month']) {
      const startedAt=performance.now()
      const durations=[]
      for(const row of reports[grain]) {
        const [start,count,online,walk,fees,payments,cost,profit]=row.split(',')
        const end="least(('"+start+"'::date + interval '1 "+grain+" - 1 day')::date,date '2026-12-12')"
        const began=performance.now()
        const report=(await sql(role+"select public.admin_financial_report('"+start+"',"+end+") -> 'summary'"))
        durations.push(Math.round(performance.now()-began))
        await sql('reset role')
        for(const [key,value] of Object.entries({transactions:count,online_sales:online,walk_in_sales:walk,delivery_fees:fees,confirmed_payments_for_sales:payments,cost_of_goods_sold:cost,gross_profit:profit,cost_coverage_pct:100,review_required_sales:0})) {
          assert(report[key]!=null && Number(report[key])===Number(value),start+' '+key+' '+report[key]+' / '+value)
        }
      }
      console.log('Reconciled '+reports[grain].length+' '+grain+' periods')
      result[grain+'LongestReportMs']=Math.max(...durations)
      result[grain+'ReportPeriods']=reports[grain].length
      result[grain+'ReportElapsedMs']=Math.round(performance.now()-startedAt)
    }
    const clock=performance.now()
    result.catalogVariants=Number(await sql("set role anon; select count(*) from public.get_catalog_availability()"))
    await sql('reset role')
    result.catalogElapsedMs=Math.round(performance.now()-clock)
    result.inventory=(await sql("select json_object_agg(movement_type,net) from (select movement_type,sum(quantity_change) net from public.stock_movements group by 1) m"))
    result.onHandPieces=Number(await sql('select sum(quantity_on_hand) from public.stock_batches'))
    result.reservedPieces=Number(await sql('select sum(quantity_reserved) from public.stock_batches'))
    writeFileSync(join(dir,'validation.json'),JSON.stringify(result,null,2)+'\n')
    console.log(result)
  }
} catch(error) {
  console.error(error.stderr?.toString()||error.message)
  process.exitCode=1
} finally {
  await db.close()
}

