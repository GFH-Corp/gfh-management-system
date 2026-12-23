import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { isProductRankings, productAxis } from '../src/utils/dashboardProducts.ts'

test('product axes use four equal intervals and show integer case counts', () => {
  assert.deepEqual(productAxis(70399.13, 'revenue').labels, ['₱0','₱20K','₱40K','₱60K','₱80K'])
  assert.equal(productAxis(65, 'cases').ceiling, 80)
  assert.deepEqual(productAxis(1, 'cases').labels, ['0','1','2','3','4'])
  for (const amount of [0, 0.01, 2.2, 500, 2_100_000]) {
    const axis = productAxis(amount, 'revenue')
    assert.ok(axis.ceiling > 0 && axis.ceiling >= amount)
    assert.equal(new Set(axis.labels).size, 5)
  }
})

test('rankings reject duplicates, inconsistent order and malformed values', () => {
  const a = {id:'a', name:'Apple', brand:'Brand', value:1}
  const b = {...a, id:'b', value:2}
  assert.ok(isProductRankings({revenue:[b,a],cases:[]}))
  for (const bad of [[a,a],[a,b],[{...a,value:1.5}],[null],[{...a,value:0}]]) {
    assert.equal(isProductRankings({revenue:[],cases:bad}),false)
  }
})

test('admin rankings combine sizes before limiting and filter on Manila sale dates and channel', async () => {
  const db = new PGlite()
  const baseline = readFileSync('supabase/recovered-20261208/recovery_candidate/gfh_schema_baseline.sql','utf8')
  const migration = readFileSync('supabase/migrations/20261223015800_gfh_top_products.sql','utf8')
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema gfh_private;
      grant usage on schema gfh_private to authenticated;
      create function auth.uid() returns uuid language sql as $$ select '10000000-0000-4000-8000-000000000001'::uuid $$;
      create function auth.jwt() returns jsonb language sql as $$ select '{"session_id":"10000000-0000-4000-8000-000000000002"}'::jsonb $$;
      create table auth.users(id uuid, email text, email_confirmed_at timestamptz, is_anonymous boolean, deleted_at timestamptz, banned_until timestamptz);
      create table auth.sessions(id uuid, user_id uuid, not_after timestamptz);
      create table user_roles(user_id uuid, role text);
      insert into auth.users values(auth.uid(),'test@example.invalid',now(),false,null,null);
      insert into auth.sessions values((auth.jwt()->>'session_id')::uuid,auth.uid(),null);
      insert into user_roles values(auth.uid(),'customer');
      create table brands(id int, name text);
      create table products(id text, name text, brand_id int);
      create table product_variants(id int, product_id text);
      create table sales(id int, sales_channel text, created_at timestamptz);
      create table sale_items(sale_id int,variant_id int,unit_name text,quantity int,line_total numeric);
      insert into brands values(1,'Demo');
      insert into products select i::text,'Item '||i,1 from generate_series(1,8) i;
      insert into product_variants select i,i::text from generate_series(1,8) i;
      insert into product_variants values(9,'1');
      insert into sales values (1,'online','2024-01-31 16:00Z'),(2,'walk_in','2024-02-01 15:59Z'),
        (3,'online','2024-02-01 16:00Z'),(4,'online','2024-01-31 15:59Z');
      insert into sale_items values (1,1,'case',5,110),(2,9,'case',6,150),(2,8,'pack',50,330),
        (3,2,'case',100,9999),(4,2,'case',100,9999);
      insert into sale_items select 1,i,'case',i,200 from generate_series(2,7) i;
    `)
    for (const name of ['require_admin', 'report_validate_period']) {
      const start = baseline.indexOf('CREATE OR REPLACE FUNCTION gfh_private.' + name + '(')
      assert.ok(start >= 0)
      const end = baseline.indexOf('$function$', baseline.indexOf('AS $function$', start) + 13)
      await db.exec(baseline.slice(start, end + 10))
    }
    await db.exec(migration)
    async function read(channel=null, day='2024-02-01') {
      const res=await db.query('select public.admin_top_products($1::date,$1::date,$2::text) as ranks',[day,channel])
      const data=res.rows[0].ranks
      assert.ok(isProductRankings(data))
      return data
    }
    await db.exec('set role anon')
    await assert.rejects(read(), /permission denied/)
    await db.exec('set role authenticated')
    await assert.rejects(read(), /GFH_ADMIN_REQUIRED/)
    await db.exec("reset role; update user_roles set role='admin'; set role authenticated")
    await assert.rejects(read('other'), /GFH_INVALID_REPORT_FILTER/)
    const { revenue,cases }=await read()
    assert.deepEqual(revenue.map(r=>r.value), [330,260,200,200,200])
    assert.deepEqual(cases.map(r=>r.value), [11,7,6,5,4])
    assert.equal(cases[0].id, '1')
    assert.deepEqual((await read('walk_in')).cases.map(r=>r.value), [6])
    assert.equal((await read('online')).revenue[0].id,'7')
    assert.deepEqual(await read(null,'2024-02-03'), {revenue:[],cases:[]})
  } finally { await db.close() }
})
