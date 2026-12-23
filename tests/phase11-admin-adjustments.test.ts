import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import {
  normalizeAdminPhoneDigits,
  validateAdminEmailChangeInput,
  validateAdminPasswordChangeInput,
  validateAdminProfileInput,
} from '../src/utils/adminAccountModel.ts'
import { parseCategoryRevenue } from '../src/utils/dashboardCategories.ts'

const root = process.cwd()
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

describe('Phase 11 — Category Revenue Model & Pending SQL Migration/Rollback', () => {
  it('ranks non-zero categories descending by merchandise sales value and preserves Uncategorized', () => {
    const parsed = parseCategoryRevenue({
      total: 1000.5,
      categories: [
        { category: 'Biscuits', revenue: 150.25 },
        { category: 'Coffee & Dairy', revenue: 600.0 },
        { category: 'Uncategorized', revenue: 250.25 },
      ],
    })
    assert.ok(parsed)
    assert.equal(parsed.total, 1000.5)
    assert.deepEqual(parsed.rankedRows, [
      { label: 'Coffee & Dairy', value: 600.0 },
      { label: 'Uncategorized', value: 250.25 },
      { label: 'Biscuits', value: 150.25 },
    ])
  })

  it('rejects unreconciled category totals and handles empty periods without fabricating categories', () => {
    assert.equal(
      parseCategoryRevenue({
        total: 500,
        categories: [{ category: 'Beverages', revenue: 499 }],
      }),
      null
    )
    const empty = parseCategoryRevenue({ total: 0, categories: [] })
    assert.ok(empty)
    assert.equal(empty.total, 0)
    assert.deepEqual(empty.rankedRows, [])
  })

  it('applies admin_category_revenue migration, groups missing/blank categories under Uncategorized, ranks descending, and rolls back cleanly', async () => {
    const db = new PGlite()
    const baseline = read(
      'supabase/recovered-20261208/recovery_candidate/gfh_schema_baseline.sql'
    )
    const migration = read(
      'supabase/pending_review/20261214_admin_category_revenue.sql'
    )
    const rollback = read(
      'supabase/pending_review/20261214_admin_category_revenue_rollback.sql'
    )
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
        insert into auth.users values(auth.uid(), 'admin@example.invalid', now(), false, null, null);
        insert into auth.sessions values((auth.jwt()->>'session_id')::uuid, auth.uid(), null);
        insert into user_roles values(auth.uid(), 'admin');
        create table categories(id int, name text);
        create table products(id int, category_id int);
        create table product_variants(id int, product_id int, is_active boolean);
        create table sales(id int, subtotal numeric, delivery_fee numeric, sales_channel text, created_at timestamptz);
        create table sale_items(sale_id int, variant_id int, line_total numeric);
        insert into categories values (1, 'Beverages'), (2, '   ');
        insert into products values (1, 1), (2, 2), (3, null);
        insert into product_variants values (1, 1, true), (2, 2, false), (3, 3, true);
        insert into sales values (1, 350, 50, 'online', '2026-05-10 04:00Z');
        insert into sale_items values (1, 1, 100), (1, 2, 120), (1, 3, 130);
      `)
      for (const name of ['require_admin', 'report_validate_period']) {
        const start = baseline.indexOf(
          'CREATE OR REPLACE FUNCTION gfh_private.' + name + '('
        )
        assert.ok(start >= 0)
        const end = baseline.indexOf(
          '$function$',
          baseline.indexOf('AS $function$', start) + 13
        )
        await db.exec(baseline.slice(start, end + 10))
      }

      // Apply twice to verify idempotency
      await db.exec(migration)
      await db.exec(migration)

      await db.exec('set role authenticated')
      const res = await db.query<{ data: { total: number; categories: { category: string; revenue: number }[] } }>(
        "select public.admin_category_revenue('2026-05-10','2026-05-10',null) as data"
      )
      await db.exec('reset role')

      assert.equal(res.rows[0].data.total, 350)
      assert.deepEqual(res.rows[0].data.categories, [
        { category: 'Uncategorized', revenue: 250 },
        { category: 'Beverages', revenue: 100 },
      ])

      // Verify rollback removes both functions
      await db.exec(rollback)
      const remaining = await db.query<{ c: number }>(
        "select count(*)::int as c from pg_proc where proname = 'admin_category_revenue'"
      )
      assert.equal(remaining.rows[0].c, 0)
    } finally {
      await db.close()
    }
  })
})

describe('Phase 11 — Account Settings Validation', () => {
  it('validates personal profile fields and normalizes optional Philippine phone numbers', () => {
    assert.equal(normalizeAdminPhoneDigits('+639171234567'), '9171234567')
    assert.equal(normalizeAdminPhoneDigits('09171234567'), '9171234567')
    assert.deepEqual(
      validateAdminProfileInput({
        firstName: ' Maria ',
        lastName: ' Santos ',
        phoneDigits: '',
      }),
      { ok: true, firstName: 'Maria', lastName: 'Santos', phone: null }
    )
    assert.deepEqual(
      validateAdminProfileInput({
        firstName: 'Maria',
        lastName: 'Santos',
        phoneDigits: '9171234567',
      }),
      { ok: true, firstName: 'Maria', lastName: 'Santos', phone: '+639171234567' }
    )
    assert.equal(
      validateAdminProfileInput({
        firstName: '',
        lastName: 'Santos',
        phoneDigits: '',
      }).ok,
      false
    )
    assert.equal(
      validateAdminProfileInput({
        firstName: 'Maria',
        lastName: 'Santos',
        phoneDigits: '12345',
      }).ok,
      false
    )
  })

  it('validates email change and password change inputs securely', () => {
    assert.equal(
      validateAdminEmailChangeInput('admin@gfh.test', 'ADMIN@gfh.test').ok,
      false
    )
    assert.equal(
      validateAdminEmailChangeInput('admin@gfh.test', 'not-an-email').ok,
      false
    )
    assert.deepEqual(
      validateAdminEmailChangeInput('admin@gfh.test', '  New.Admin@GFH.test '),
      { ok: true, email: 'new.admin@gfh.test' }
    )

    assert.equal(
      validateAdminPasswordChangeInput({
        currentPassword: '',
        newPassword: 'newpassword123',
        confirmPassword: 'newpassword123',
      }).ok,
      false
    )
    assert.equal(
      validateAdminPasswordChangeInput({
        currentPassword: 'oldpassword123',
        newPassword: 'short',
        confirmPassword: 'short',
      }).ok,
      false
    )
    assert.equal(
      validateAdminPasswordChangeInput({
        currentPassword: 'samepassword',
        newPassword: 'samepassword',
        confirmPassword: 'samepassword',
      }).ok,
      false
    )
    assert.equal(
      validateAdminPasswordChangeInput({
        currentPassword: 'oldpassword123',
        newPassword: 'newpassword123',
        confirmPassword: 'mismatch123',
      }).ok,
      false
    )
    assert.equal(
      validateAdminPasswordChangeInput({
        currentPassword: 'oldpassword123',
        newPassword: 'newpassword123',
        confirmPassword: 'newpassword123',
      }).ok,
      true
    )
  })
})

describe('Phase 11 — Requested Removals & Structural Regressions', () => {
  it('keeps KPI comparisons and category analysis alongside the top products chart', () => {
    const src = read('src/admin/AdminDashboard.tsx')
    assert.ok(!src.includes('Gross Profit'))
    assert.ok(!src.includes('Gross Profit Margin'))
    assert.ok(!src.includes('Sales by Channel'))
    assert.ok(src.includes('<TopProductsChart'))
    assert.ok(!src.includes('<PeriodComparisonCard'))
    assert.ok(!src.includes('Historical Comparison'))
    assert.ok(!src.includes('OrderDistribution'))
    assert.ok(!src.includes('Order status distribution'))
    assert.ok(!src.includes('Order Status Distribution'))
    assert.ok(src.includes('admin-kpi-grid-3'))
    assert.ok(src.includes('CategoryPieChart'))
    assert.ok(src.includes('<SalesChart\n                  lines'))
    assert.ok(src.includes('showCompare'))
    assert.ok(src.includes('comparison={profit.comparison}'))
    assert.ok(read('src/admin/AdminReports.tsx').includes('<PeriodComparisonCard'))
  })

  it('removes OrderDistribution completely from DashboardCharts and removes disabled category feature flag', () => {
    const charts = read('src/admin/components/DashboardCharts.tsx')
    const pie = read('src/admin/components/CategoryPieChart.tsx')
    assert.ok(!charts.includes('OrderDistribution'))
    assert.ok(!charts.includes('Order status distribution'))
    assert.ok(!charts.includes('VITE_DASHBOARD_CATEGORY_REVENUE'))
    assert.ok(!pie.includes('VITE_DASHBOARD_CATEGORY_REVENUE'))
    assert.ok(pie.includes('fetchAdminCategoryRevenue'))
  })

  it('removes Gross Profit and Acquisition Cost Status UI from AdminSales while preserving reconciliation and timeout RPC', () => {
    const src = read('src/admin/AdminSales.tsx')
    assert.ok(!src.includes('Gross Profit'))
    assert.ok(!src.includes('Gross Margin'))
    assert.ok(!src.includes('Acquisition Cost Status'))
    assert.ok(!src.includes('Cost & Gross Profit'))
    assert.ok(src.includes('fetchAdminSalesLedger'))
    assert.ok(src.includes('Review Required'))
    assert.ok(src.includes('Reconciled'))
  })

  it('removes Channel Breakdown and Best Sellers from AdminReports Sales Performance tab and uses CategoryPieChart', () => {
    const src = read('src/admin/AdminReports.tsx')
    assert.ok(!src.includes('Channel Breakdown'))
    assert.ok(!src.includes('Best Sellers'))
    assert.ok(src.includes('CategoryPieChart'))
  })

  it('redesigns AdminSettings as personal Account Settings with read-only role and no role editing', () => {
    const src = read('src/admin/AdminSettings.tsx')
    assert.ok(src.includes('Account Settings'))
    assert.ok(src.includes('Personal Information'))
    assert.ok(src.includes('Email Address'))
    assert.ok(src.includes('Change Password'))
    assert.ok(src.includes('Read-Only'))
    assert.ok(src.includes('aria-readonly="true"'))
    assert.ok(!src.includes('user_roles'))
  })
})
