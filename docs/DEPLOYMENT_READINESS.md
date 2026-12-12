# GFH Corp — Academic Deployment Readiness Guide (Vercel Hobby)

> **Scope & Safety Notice**: GFH Corp is strictly a **non-commercial academic demonstration project**. It will not serve real customers, process commercial payments, or handle live business transactions. **Vercel Hobby** is the selected hosting platform. Do **not** provision a third Supabase project unless explicitly authorized, and do **not** deploy publicly or modify any database without explicit owner approval.

---

## 1. Build Command & Output (Vercel Hobby)

- **Node.js**: `>= 20 LTS` (verified on Node `v26.13.1`).
- **Install (reproducible)**: `npm ci` (preserves pinned `package-lock.json`).
- **Quality gates**:
  - `node --test tests/*.test.ts` (automated regression suite)
  - `npx tsc -b` (0 TypeScript errors)
  - `npm run lint` (`oxlint`, 0 errors)
  - `npm audit --omit=dev` (**0 vulnerabilities** via `"overrides": { "minimatch": "11.0.12" }` in `package.json`; `minimatch` is also confirmed absent from `dist/assets/*.js`)
  - Academic demo environment & realistic synthetic data workflow: [PRODUCTION_SETUP.md](file:///c:/Users/vitol/OneDrive/Desktop/Midterm_Project/GFH-Corp/docs/PRODUCTION_SETUP.md)
- **Build command**: `npm run build` (`tsc -b && vite build`, configured in [vercel.json](file:///c:/Users/vitol/OneDrive/Desktop/Midterm_Project/GFH-Corp/vercel.json))
- **Output directory**: `dist/`
- **Code splitting**: Route-level `React.lazy` splits Admin, Staff POS, and secondary Auth/Checkout routes into on-demand chunks; `write-excel-file` (`vendor-excel`) loads dynamically only when an administrator clicks **Export Excel (.xlsx)**.

---

## 2. Required Environment Variables (Vercel Project Settings)

Configure these Vite client variables in **Vercel → Project → Settings → Environment Variables** (see [.env.example](file:///c:/Users/vitol/OneDrive/Desktop/Midterm_Project/GFH-Corp/.env.example); **never** commit `.env*` local files and **never** expose `service_role` keys, database passwords, or SMTP credentials in frontend code):

| Variable | Description | Example |
|---|---|---|
| `VITE_SUPABASE_URL` | Supabase project HTTPS URL (default: isolated staging project `lgixsxwtvzoqfnkyqbgd`) | `https://lgixsxwtvzoqfnkyqbgd.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public anon/publishable key for the target Supabase project | `sb_publishable_...` |
| `VITE_SUPABASE_OTP_LENGTH` | Integer OTP length configured in Supabase Auth | `6` |
| `VITE_APP_ENV` | Set to `staging` when hosting against `lgixsxwtvzoqfnkyqbgd` to activate the built-in staging safety guard (`EXPECTED_STAGING_PROJECT_REF`), isolated auth storage key, and visible `STAGING — TEST DATA` banner | `staging` |

- **No third Supabase project** is required unless explicitly authorized by the owner. Keep the local development project (`pzejcnkyoavzchvwkyig`) strictly for local development and use the isolated staging project (`lgixsxwtvzoqfnkyqbgd`) for the hosted academic demonstration.

---

## 3. SPA Deep-Link Routing (Vercel Hobby)

GFH Corp uses `BrowserRouter` across Customer (`/*`), Administrator (`/admin/*`), and Staff POS (`/staff/*`) portals. Static assets in `dist/` are served directly by Vercel before rewrites, while all non-asset routes rewrite to `/index.html` with HTTP `200` so direct navigation and page refreshes on nested routes (e.g. `/admin/sales/<uuid>`, `/staff/pos`, `/auth/callback`) succeed:

- **Vercel Hobby (`vercel.json`)**: Pre-configured in [vercel.json](file:///c:/Users/vitol/OneDrive/Desktop/Midterm_Project/GFH-Corp/vercel.json) (`buildCommand`, `outputDirectory`, `/(.*) -> /index.html` rewrite, and baseline security headers).
- **Fallback reference (`public/_redirects`)**: Also retained in [public/_redirects](file:///c:/Users/vitol/OneDrive/Desktop/Midterm_Project/GFH-Corp/public/_redirects).

---

## 4. HTTPS & Security Headers

Vercel Hobby serves all deployments over HTTPS automatically. Baseline HTTP security headers are configured in [vercel.json](file:///c:/Users/vitol/OneDrive/Desktop/Midterm_Project/GFH-Corp/vercel.json):

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

Optional hardened CSP (if added later for the hosted Vercel origin):
- `default-src 'self'`
- `script-src 'self'`
- `style-src 'self' 'unsafe-inline'`
- `img-src 'self' data: blob: https://lgixsxwtvzoqfnkyqbgd.supabase.co`
- `connect-src 'self' https://lgixsxwtvzoqfnkyqbgd.supabase.co wss://lgixsxwtvzoqfnkyqbgd.supabase.co`
- `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`

---

## 5. Supabase Auth, Google OAuth & Email Setup (Academic Demo)

In the target **Supabase Project (`lgixsxwtvzoqfnkyqbgd`) → Authentication → URL Configuration**:

1. **Site URL**: `https://<your-vercel-app>.vercel.app`
2. **Additional Redirect URLs** (keep localhost entries only if still needed for local staging testing):
   - `https://<your-vercel-app>.vercel.app/auth/callback` (Google OAuth)
   - `https://<your-vercel-app>.vercel.app/verify-email` (Customer & Staff email OTP verification)
   - `https://<your-vercel-app>.vercel.app/reset-password` (Password recovery)
3. **Google OAuth Provider**:
   - Already verified on staging (`lgixsxwtvzoqfnkyqbgd`); ensure the Google Cloud OAuth consent screen allows academic demo tester emails (if in Testing mode) and retains `https://lgixsxwtvzoqfnkyqbgd.supabase.co/auth/v1/callback` as an Authorized Redirect URI.
4. **SMTP & OTP**:
   - Confirm email OTP length matches `VITE_SUPABASE_OTP_LENGTH` (`6`) and verify email delivery on the hosted Vercel origin for Customer signup, Staff enrollment (`/staff/register`), and Password Recovery.

---

## 6. Database Verification, Synthetic Data & Payment Scope

- **No Commercial Payment Processing**: All payment flows (Cash on Delivery, Cash on Pickup, Walk-in POS Cash) are strictly academic demonstration workflows with manual confirmation and non-official reference receipts/summaries. No payment gateways, credit cards, or real money are integrated.
- **Realistic Synthetic Data Only**: Populate the hosted academic demonstration with realistic synthetic products, suppliers, opening inventory batches, and sample transactions (never real customer PII or real commercial accounting records).
- **Staging Verification Summary (`lgixsxwtvzoqfnkyqbgd`, Dec 9, 2026)**:
  - **12/12** backend authorization, ownership, suspension/reactivation epoch, overlapping concurrency, exact checkout replay (`replayed: true`), and stale-version (`GFH_ADMIN_VERSION_CHANGED`) checks passed with `0` ledger/reservation discrepancies.
  - **Google OAuth** and **Password Recovery (OTP)** passed live staging verification.
  - **Reproducible Baseline**: Both `gfh_schema_baseline.sql` and `20261208131820_gfh_post_restore_security_defaults.sql` are preserved in `supabase/recovered-20261208/recovery_candidate/` in case a fresh database is ever explicitly authorized later.

---

## 7. Hosted Academic Demo Smoke-Test Checklist

Execute immediately after deploying to Vercel Hobby:

1. **Public & Guest Storefront**: `/` and `/products` render over HTTPS with zero console errors; product images load from Supabase Storage; guest cart add/remove works; `STAGING — TEST DATA` banner displays when `VITE_APP_ENV=staging`.
2. **Customer Auth**: Registration OTP email delivers; Google OAuth redirects cleanly to `/auth/callback`; password recovery OTP works.
3. **Administrator Portal**: `/admin/login` signs in; Dashboard, Orders, Products, Inventory, Suppliers, Purchasing, POS Transactions (view/print only; `/admin/pos` redirects to `/admin/pos/receipts`), Sales Ledger (All/Online/Walk-in), Customers, Reports (all 4 tabs + `.xlsx` export + Print), Staff, Activity Logs, and Settings load with HTTP 200 RPC responses.
4. **Staff POS Portal (Exclusive Walk-In Cashier)**: Invited staff registers via `/staff/register`, admin activates, staff signs in at `/staff/login`, processes walk-in POS sales at `/staff/pos`, views/prints only their own receipts at `/staff/receipts`, and is rejected (`GFH_ADMIN_REQUIRED`) from `/admin/*` endpoints.
5. **Print & Deep Links**: Refreshing `/admin/reports` and `/staff/pos` returns HTTP `200` (not `404`); printing Sale Details, Reports & Analytics (all 4 tabs), Sales Ledger, Payment History, POS Receipts, and Customer Order Summary produces readable output in both light and dark screen themes.

---

## 8. Rollback Procedure

1. **Frontend Rollback**: Revert instantly to a previous immutable deployment in the Vercel Hobby dashboard — zero database changes are required for frontend-only rollbacks.
2. **Database Safety**: Never run destructive resets against `pzejcnkyoavzchvwkyig` or `lgixsxwtvzoqfnkyqbgd` without explicit owner authorization.
