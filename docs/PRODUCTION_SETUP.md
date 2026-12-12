# GFH Corp — Academic Demonstration Setup & Synthetic Data Workflow (Vercel Hobby)

> **Academic Scope Notice**: GFH Corp is strictly a **non-commercial academic project** hosted on **Vercel Hobby**. It does **not** serve real customers, process commercial payments, or require a third Supabase project unless explicitly authorized by the owner. Nothing in this guide provisions, resets, or modifies any database automatically; every deployment or data step requires owner approval.

## 1. Hosting & Database Strategy (No Third Supabase Project by Default)

- **Hosting Platform**: **Vercel Hobby** (connected via Git repository or Vercel CLI; `vercel.json` is pre-configured for `npm run build`, `dist/` output, SPA rewrites, and security headers).
- **Default Hosted Demo Database**: Reuse the existing, already-verified isolated staging Supabase project (`lgixsxwtvzoqfnkyqbgd`) rather than creating a third Supabase project. Keep the development project (`pzejcnkyoavzchvwkyig`) strictly for local development.
- **Environment Safeguards**:
  - Set `VITE_APP_ENV=staging`, `VITE_SUPABASE_URL=https://lgixsxwtvzoqfnkyqbgd.supabase.co`, `VITE_SUPABASE_PUBLISHABLE_KEY=<staging-publishable-key>`, and `VITE_SUPABASE_OTP_LENGTH=6` in Vercel Project Settings.
  - Leaving `VITE_APP_ENV=staging` keeps the built-in `EXPECTED_STAGING_PROJECT_REF` safety guard (`src/utils/appEnvironment.ts`), isolated auth storage key, and clear `STAGING — TEST DATA` banner active on screen and on printed documents.
- **If a Separate Clean Database Is Explicitly Authorized Later**:
  1. Create a new, empty Supabase project (different from `pzejcnkyoavzchvwkyig` and `lgixsxwtvzoqfnkyqbgd`).
  2. In the SQL editor, run as `postgres`, in one transaction, stopping on first error:
     1. `supabase/recovered-20261208/recovery_candidate/gfh_schema_baseline.sql` (byte-verified, MD5 `95e9a0f62babea36f58cc674fcddcc93`).
     2. `supabase/recovered-20261208/recovery_candidate/20261208131820_gfh_post_restore_security_defaults.sql` (`1,196` bytes).
  3. Never replay `migrations_archive/` on top of the baseline, and never copy development `auth.users` or raw QA dump rows.

## 2. Authentication Configuration (Hosted Vercel Origin)

In **Supabase (`lgixsxwtvzoqfnkyqbgd`) → Authentication → URL Configuration**:

| Setting | Value |
|---|---|
| Site URL | `https://<your-vercel-app>.vercel.app` |
| Redirect URLs | `https://<your-vercel-app>.vercel.app/auth/callback`, `/verify-email`, `/reset-password` (retain `http://localhost:5174/*` only if local staging testing is still active) |
| Email OTP length | `6` (must equal `VITE_SUPABASE_OTP_LENGTH`) |
| SMTP | Existing verified staging SMTP configuration; re-test OTP delivery from the hosted Vercel URL |
| Google OAuth | Existing staging Google Cloud OAuth client; retain `https://lgixsxwtvzoqfnkyqbgd.supabase.co/auth/v1/callback` in Google Cloud Console and ensure academic demo tester accounts are permitted |
| Email confirmation | Required |

## 3. Demo Accounts & Access Control

- **Administrator Account**: Already provisioned on staging (`lgixsxwtvzoqfnkyqbgd`). Manages Dashboard, Online Orders, Catalog, Inventory, Purchasing, POS Transactions (view & print all), Sales Ledger, Customers, Reports, Staff, and Activity Logs; cannot access the POS Cashier screen. If a fresh database is ever authorized, register via `/register`, verify email, and grant the admin role via the audited SQL step (never from the browser).
- **Staff Cashier & Customer Demo Accounts**: Staff Cashier accounts exclusively process walk-in POS sales (`/staff/pos`) and only access their own receipts (`/staff/receipts`). Use clearly labeled academic demo accounts only (never real customer personal data). Pending backend RPC restriction (`supabase/pending_review/20261210_gfh_pos_cashier_only_authorization.sql`) awaits owner review before applying to staging.
- **No Commercial Payments**: All checkout, COD/pickup confirmation, and walk-in POS cash tenders are simulated academic workflows with non-official reference documents (never BIR official invoices or real payment gateways).

## 4. Vercel Hobby Frontend Configuration

1. Initialize Git locally (if not yet initialized) and push to a private or academic GitHub repository, ensuring `.gitignore` excludes `.env*` (except `.env.example`), `src/.env.local`, `gfh-db-export*.csv`, and `staging-qa-report-*.json`.
2. Import the repository into **Vercel Hobby**:
   - Framework Preset: `Vite`
   - Build Command: `npm run build` (from `vercel.json`)
   - Output Directory: `dist` (from `vercel.json`)
   - Environment Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_OTP_LENGTH=6`, `VITE_APP_ENV=staging`
3. Verify no `service_role` key, database password, or SMTP credential is ever added to Vercel `VITE_*` variables.

## 5. Realistic Synthetic Catalog, Inventory & Demo Transactions Workflow

Use the Administrator portal to maintain realistic **synthetic** wholesale food & beverage data for the academic presentation. Receive opening stock through Procurement so acquisition costs are recorded (manual positive adjustments create *unknown-cost* stock and withhold gross profit):

1. **Suppliers** (`/admin/suppliers`): create realistic synthetic wholesale suppliers.
2. **Catalog** (`/admin/products`): create categories, brands, products, variants (SKU, size label), and wholesale selling units (Pack/Box/Case, pieces per unit, selling price) with sample product images (JPEG/PNG/WebP up to 5 MiB).
3. **Synthetic Opening Stock** (`/admin/purchasing`): create purchase orders with realistic unit costs and **Receive** deliveries with batch numbers and expiration dates so cost-basis and expiry alerts work end-to-end.
4. **Verify** in `/admin/inventory` and `/admin/reports` → Inventory Valuation (known-cost pieces match on-hand; unknown-cost = 0 for newly received demo items).
5. **Sample Demo Transactions**: record a small set of realistic synthetic online orders and walk-in POS sales so Dashboard charts, Sales Ledger, Payment History, Reports & Analytics, and Print views showcase realistic figures during defense/demo.

## 6. Academic Deployment Cut-Over Checklist

- [ ] Git installed, repository initialized, and `.gitignore` verified (no `.env*`, CSV exports, or QA reports tracked)
- [ ] `src/.env.local` removed or confirmed untracked before initial commit
- [ ] Vercel Hobby project configured with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_OTP_LENGTH=6`, and `VITE_APP_ENV=staging`
- [ ] Supabase Auth Site URL and Redirect URLs updated for the Vercel Hobby domain
- [ ] Realistic synthetic suppliers, products, inventory batches, and sample transactions verified on staging (`lgixsxwtvzoqfnkyqbgd`)
- [ ] Smoke tests from `DEPLOYMENT_READINESS.md` Section 7 (including print checks in light & dark themes) pass on the hosted URL
- [ ] Owner sign-off before sharing the academic demo link
