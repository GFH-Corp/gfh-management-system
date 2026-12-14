import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { resolveReportingPeriod, resolveComparisonPeriod } from '../src/utils/businessDates.ts'
import { parseCategoryRevenue } from '../src/utils/dashboardCategories.ts'

test('rolling Manila periods include today and compare adjacent equal windows', () => {
  for (const [preset, start, previous] of [
    ['last_7_days', '2024-02-25', '2024-02-18'],
    ['last_30_days', '2024-02-02', '2024-01-03'],
  ] as const) {
    const period = resolveReportingPeriod(preset, '2024-03-02')
    assert.deepEqual([period.start, period.end], [start, '2024-03-02'])
    assert.equal(resolveComparisonPeriod(preset, start, period.end).start, previous)
  }
})

test('category shares require reconciled sale lines and retain additional catalog categories', () => {
  assert.equal(parseCategoryRevenue({ total: 10, categories: [] }), null)
  const result = parseCategoryRevenue({ total: 0.3, categories: [
    { category: 'Beverages', revenue: 0.1 }, { category: 'Archived category', revenue: 0.2 },
  ] })
  assert.equal(result?.rows.length, 8)
  assert.equal(result?.rows.find(r => r.label === 'Coffee & Dairy')?.value, 0)
  assert.equal(result?.rows.find(r => r.label === 'Archived category')?.value, 0.2)
})

test('review RPC reconciles all variants, Manila boundaries and channels under the existing admin guard', async () => {
  const db = new PGlite()
  const baseline = readFileSync(new URL('../supabase/recovered-20261208/recovery_candidate/gfh_schema_baseline.sql', import.meta.url), 'utf8')
  const proposal = readFileSync(new URL('../supabase/pending_review/20261214_admin_category_revenue.sql', import.meta.url), 'utf8')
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
      insert into auth.users values(auth.uid(), 'fixture@example.invalid', now(), false, null, null);
      insert into auth.sessions values((auth.jwt()->>'session_id')::uuid, auth.uid(), null);
      insert into user_roles values(auth.uid(), 'customer');
      create table categories(id int, name text);
      create table products(id int, category_id int);
      create table product_variants(id int, product_id int, is_active boolean);
      create table sales(id int, subtotal numeric, sales_channel text, created_at timestamptz);
      create table sale_items(sale_id int, variant_id int, line_total numeric);
      insert into categories values (1, 'Beverages'), (2, 'Biscuits');
      insert into products values (1,1), (2,2);
      insert into product_variants select i, case when i=7 then 2 else 1 end, i<>7 from generate_series(1,7) i;
      insert into sales values (1,6,'online','2024-01-31 16:00Z'), (2,4,'walk_in','2024-02-01 15:59Z'),
        (3,55,'online','2024-02-01 16:00Z');
      insert into sale_items select 1,i,1 from generate_series(1,6) i;
      insert into sale_items values (2,7,4), (3,7,55);
      alter table sales add column delivery_fee numeric default 9;
      alter table sale_items add column id serial, add column product_name text default 'Fixture',
        add column brand_name text default 'Fixture brand', add column variant_name text default 'Case',
        add column size_label text default '500 ml', add column total_pieces int default 24;
      create table payments(amount numeric, payment_status text, confirmed_at timestamptz, order_id int, sale_id int);
    `)
    for (const name of ['require_admin', 'report_validate_period', 'admin_sales_analytics']) {
      const start = baseline.indexOf('CREATE OR REPLACE FUNCTION gfh_private.' + name + '(')
      assert.ok(start >= 0)
      const end = baseline.indexOf('$function$', baseline.indexOf('AS $function$', start) + 13)
      await db.exec(baseline.slice(start, end + 10))
    }
    await db.exec(proposal)
    const read = async (channel: string | null) => {
      const result = await db.query<{ data: unknown }>(
        "select public.admin_category_revenue('2024-02-01','2024-02-01',$1) as data", [channel])
      return parseCategoryRevenue(result.rows[0].data)
    }
    await db.exec('set role anon')
    await assert.rejects(read(null), /permission denied/)
    await db.exec('set role authenticated')
    await assert.rejects(read(null), /GFH_ADMIN_REQUIRED/)
    await db.exec("reset role; update user_roles set role='admin'; set role authenticated")
    const all = await read(null)
    assert.equal(all?.total, 10)
    assert.equal(all?.rows.find(r => r.label === 'Biscuits')?.value, 4)
    assert.equal((await read('online'))?.total, 6)
    assert.equal((await read('walk_in'))?.total, 4)
    await assert.rejects(read('invalid'), /GFH_INVALID_REPORT_FILTER/)
    for (const [start, grain] of [['2024-02-01', 'day'], ['2023-11-30', 'week'], ['2023-01-01', 'month']]) {
      const { rows } = await db.query<{ data: {
        granularity: string; merchandise_sales: number; delivery_fees: number;
        series: { online: number; walk_in: number }[]; top_by_revenue: { revenue: number; pieces: number }[];
      } }>("select gfh_private.admin_sales_analytics($1, '2024-02-01', null) as data", [start])
      const sales = rows[0].data
      assert.equal(sales.granularity, grain)
      assert.equal(sales.merchandise_sales, 10)
      assert.equal(sales.delivery_fees, 18)
      assert.equal(sales.series.reduce((sum, point) => sum + point.online, 0), 6)
      assert.equal(sales.series.reduce((sum, point) => sum + point.walk_in, 0), 4)
      assert.equal(sales.top_by_revenue.length, 5)
      assert.equal(sales.top_by_revenue[0].revenue, 4)
      assert.equal(sales.top_by_revenue[0].pieces, 24)
    }
    await db.exec("reset role; insert into sales(id,subtotal,sales_channel,created_at) values(4,3,'walk_in','2024-02-01 08:00Z'); insert into sale_items(sale_id,variant_id,line_total) values(4,7,3); set role authenticated")
    assert.equal((await read(null))?.total, 13)
  } finally {
    await db.close()
  }
})
