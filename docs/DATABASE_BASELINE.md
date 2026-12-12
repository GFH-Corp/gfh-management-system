# GFH Corp — Database Reproducibility & Clean-Environment Baseline Procedure

> **Critical Safety Rule**: **NEVER** run `supabase db reset`, `supabase migration repair`, `supabase db push`, or destructive DDL against the existing development project (`pzejcnkyoavzchvwkyig`). All export steps below are strictly **read-only**.
>
> **Recovery & Staging Restoration Status (Dec 8, 2026)**:
> - All 13 historical migrations (`278,258` bytes combined) and the separate schema-only baseline candidate (`336,275` bytes, MD5 `95e9a0f62babea36f58cc674fcddcc93`) are preserved inside [supabase/recovered-20261208/](file:///c:/Users/vitol/OneDrive/Desktop/Midterm_Project/GFH-Corp/supabase/recovered-20261208/recovery_manifest.json).
> - **Clean Restoration & Acceptance Verified**: ChatGPT restored the clean schema baseline into an isolated Supabase staging project (`lgixsxwtvzoqfnkyqbgd`), applied post-restore hardening migration `20261208131820_gfh_post_restore_security_defaults`, and seeded isolated QA staging fixtures (`174` initial pcs: `150` available + `24` expired). All **12/12** isolated staging backend checks (Stages B & C: direct Customer/Staff Admin RPC blocks, unauthorized Storage upload blocks, Customer order & Staff receipt ownership isolation, live Staff suspension + pre-reactivation `access_since` rejection + fresh login, overlapping concurrent checkout & Online-vs-POS stock races, exact Customer #1 checkout replay `016d2e4c-...` → `c9870c40-...` with `replayed: true` and unchanged stock, and stale positive row-version rejection `GFH_ADMIN_VERSION_CHANGED`) plus Stage D (expired-stock disposal `-24` pcs, full pickup fulfillment, Staff & Admin POS sales, 100% inventory/financial reconciliation: `4` sales / `₱970` / `108` on-hand / `102` avail / `6` reserved / `0` expired / `0` discrepancies) **PASSED**.
> - **Local Staging Launch**: Run `npm run dev:staging` (Vite `--mode staging --port 5174 --strictPort`, backed by `.env.staging.local`, enforced by `EXPECTED_STAGING_PROJECT_REF = 'lgixsxwtvzoqfnkyqbgd'`). Both baseline files are now saved locally in `supabase/recovered-20261208/recovery_candidate/`: [gfh_schema_baseline.sql](file:///c:/Users/vitol/OneDrive/Desktop/Midterm_Project/GFH-Corp/supabase/recovered-20261208/recovery_candidate/gfh_schema_baseline.sql) (`336,275` bytes) and [20261208131820_gfh_post_restore_security_defaults.sql](file:///c:/Users/vitol/OneDrive/Desktop/Midterm_Project/GFH-Corp/supabase/recovered-20261208/recovery_candidate/20261208131820_gfh_post_restore_security_defaults.sql) (`1,196` bytes) (see [PRODUCTION_SETUP.md](file:///c:/Users/vitol/OneDrive/Desktop/Midterm_Project/GFH-Corp/docs/PRODUCTION_SETUP.md)).

---

## 1. Why a Single Current-Schema Baseline Is Required

The earliest recorded migration in `pzejcnkyoavzchvwkyig` (`20261204022338_gfh_read_only_catalog_availability`) alters and references core application tables (`products`, `product_variants`, `inventory_batches`, `orders`, `sales`, etc.) that predated recorded migration tracking. Consequently:

1. The 13 recorded historical migrations **must be recovered and preserved separately as an archive** (`supabase/migrations_archive/`).
2. Fresh production or staging environments **must initialize from one verified schema-only baseline** (`supabase/migrations/00000000000000_gfh_schema_baseline.sql`) rather than replaying the 13 historical migrations on top of an empty database or on top of the baseline.

---

## 2. Prerequisites (Missing on Current Local Host)

The current Windows development host has Node.js (`v26.13.1`) and npm, but does **not** have the following tools installed and currently lacks outbound DNS to `registry.npmjs.org`:

- **Supabase CLI** (`supabase`)
- **Docker Desktop** (`docker`) — required for isolated local `supabase start` restoration testing
- **PostgreSQL client tools** (`psql`, `pg_dump`)
- **Git** (`git`)

Install these prerequisites on a networked workstation or CI runner before executing the recovery commands below.

---

## 3. Read-Only Recovery of the 13 Historical Migrations (Archive)

Authenticate via the official browser login flow (never paste access tokens or DB passwords in chat):

```bash
supabase login
supabase init
supabase link --project-ref pzejcnkyoavzchvwkyig
```

Fetch the 13 recorded migration files read-only and move them into a separate archive folder so they are never accidentally replayed on top of the clean baseline:

```bash
supabase migration fetch
mkdir -p supabase/migrations_archive
mv supabase/migrations/2026*.sql supabase/migrations_archive/
```

---

## 4. Read-Only Schema-Only Baseline Export

Export **schema only** (zero `auth.users`, passwords, sessions, PII, orders, payments, or synthetic QA records):

```bash
# 1. Core application schemas (tables, constraints, indexes, views, functions, triggers, grants, RLS)
supabase db dump \
  --linked \
  --schema public,gfh_private \
  --file supabase/migrations/00000000000000_gfh_schema_baseline.sql
```

Verify that the baseline file (or an accompanying `00000000000001_gfh_auth_storage_baseline.sql` file) explicitly includes:

1. **Custom Auth Trigger (`gfh_on_auth_user_created`)**:
   Export the exact trigger definition on `auth.users` (schema-only, no `auth.users` rows):
   ```sql
   -- Inspect from development project (read-only):
   SELECT pg_get_triggerdef(oid)
   FROM pg_trigger
   WHERE tgname = 'gfh_on_auth_user_created';
   ```
2. **Product Image Storage Bucket (`gfh-product-images`)**:
   ```sql
   INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
   VALUES (
     'gfh-product-images',
     'gfh-product-images',
     true,
     5242880, -- 5 MiB
     ARRAY['image/jpeg', 'image/png', 'image/webp']
   )
   ON CONFLICT (id) DO UPDATE
   SET public = EXCLUDED.public,
       file_size_limit = EXCLUDED.file_size_limit,
       allowed_mime_types = EXCLUDED.allowed_mime_types;
   ```
3. **Custom Storage RLS Policies on `storage.objects`** for `gfh-product-images`:
   Export exact `CREATE POLICY` statements from `pg_policies` where `schemaname = 'storage' AND tablename = 'objects'` (read-only) and append them to `00000000000001_gfh_auth_storage_baseline.sql`.

---

## 5. Isolated Clean-Environment Restoration Test

Test restoration **only** in a local Docker Supabase instance or an explicitly authorized blank staging project:

```bash
# Start isolated local Supabase (requires Docker)
supabase start

# Apply ONLY the clean baseline files in supabase/migrations/ (NOT migrations_archive/)
supabase db reset
```

Confirm after `supabase db reset`:
- Zero SQL errors during clean replay.
- `public` and `gfh_private` schemas, all RPCs, RLS policies (`relrowsecurity = true` on all protected tables), trigger `gfh_on_auth_user_created`, bucket `gfh-product-images` (public, 5 MiB, JPEG/PNG/WebP), and Storage policies are present.
- Zero synthetic QA rows, zero demo orders/sales/payments, and zero development `auth.users` exist.
- Seed only the initial production administrator account and genuine business catalog/inventory data.
