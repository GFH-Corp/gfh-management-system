# Phase 10.3 · Real catalog and academic history

Run `npm run dev:academic` to open the read-only customer catalog at `/products`. Its startup step prepares the catalog preview from the supplied master CSV without generating historical transactions. Each of the 121 sizes has a card and detail link keyed by variant ID. The desktop grid shows nine cards per page, with category, brand and text filters. Variant image paths are supported. The supplied master has no image paths, so the cards display placeholders. Live stock is unconfirmed and ordering is disabled in this mode.

## Source and pricing

[GFH_product_master_catalog.csv](../datasets/GFH_product_master_catalog.csv) is the source for 61 parent keys, 121 SKUs, 45 brands, seven categories, case sizes, research URLs, source dates and notes. The manifest pins the exact master bytes. Parent and variant fixture IDs derive from the parent key and SKU. Historical lines retain the original unit, case quantity, price and physical-piece count.

The academic dataset uses the reference case price as a simulated selling price for 117 SKUs. Four SKUs require quotations. Their explicit assumptions appear in academic-pricing.csv.

| SKU | Simulated PHP per piece | Simulated PHP per case |
|---|---:|---:|
| SNK-PIA-CHS-40G | 14 | 1,120 |
| BIS-SKY-ORG-850G | 180 | 2,160 |
| BIS-HANSEL-MILK-31G | 8 | 3,200 |
| BIS-REB-CREAM-30G | 8 | 3,200 |

Acquisition costs are simulated for each receipt using the generator's year and lot cost model. Reported COGS uses actual allocated pieces and the cost of their originating simulated batches. All enrolled products retain case-only ordering and piece-level stock accounting.

## Delivered dataset

The local export directory is `datasets/phase10-3/`. Keep it separate from the original Phase 10 release. The 24 manifest-listed CSVs contain 189,640 rows for January 1, 2024 through December 12, 2026 in Asia/Manila.

| Measure | Total |
|---|---:|
| Fictional customers / suppliers / employee actors | 200 / 15 / 2 |
| Online orders / completed POS transactions | 3,600 / 5,400 |
| Completed sales / confirmed payments | 8,781 / 8,781 |
| Completed sale lines | 26,314 |
| Purchase orders / receipts / batches | 360 / 504 / 6,120 |
| Stock movements | 46,287 |
| Closing physical / reserved pieces | 257,323 / 738 |

| Year | Merchandise (PHP) | Acquisition cost (PHP) | Gross profit (PHP) |
|---|---:|---:|---:|
| 2024 | 9,718,074.07 | 6,455,799.43 | 3,262,274.64 |
| 2025 | 12,577,549.93 | 8,602,998.61 | 3,974,551.32 |
| 2026 through December 12 | 15,478,621.53 | 10,989,680.37 | 4,488,941.16 |

See counts-by-year.csv, academic-pricing.csv, manifest.json, validation.json and the day/month/year reconciliation CSVs in the export directory. All 1,077 daily rows rolled up to the annual totals. All 36 monthly and three annual financial report comparisons passed. Repeated generation produced manifest SHA-256 `a94f7eb5b08c16cf47f534d1ec0a3aa7027296c67b01cea36b25da0c917df77a`.

## Local reproduction

The repository intentionally ignores generated release data. The production build works without those files. From a fresh checkout with dependencies installed, use this sequence only when a full local regeneration is needed.

```sh
node scripts/phase10-generate.mjs
node scripts/phase10-dry-run.mjs --master
node scripts/phase10-prepare-import.mjs --master
node scripts/phase10-release-plan.mjs --master
node scripts/phase10-production-plan.mjs --master
node scripts/phase10-dry-run.mjs --master --test-main --test-recovery
node --test tests/phase10-master-catalog.test.mjs tests/*.test.ts
npm run build
```

The guarded SQL files in the new directory leave imported academic products, variants and selling units inactive and online selling disabled. SKU/name collisions fail the transaction. The prior AC10 sales history also blocks an overlapping import. The same fictional people keep their previous fixture IDs for identity mapping. The new transaction IDs, business references and recovery receipts belong to this release. Recovery checks the exact manifest keys and row signatures. Fresh remote conflict, identity and capacity checks would be needed for any future release decision. Local preparation does not authorize an import.

## Implementation files

- **Customer catalog:** src/customer/ProductCatalog.tsx, ProductCatalog.css and ProductDetails.tsx; src/services/catalogService.ts and src/lib/supabaseClient.ts. package.json defines the local preview entry point.
- **Dataset:** scripts/phase10-master-catalog.mjs and phase10-generate.mjs. Source URLs and packaging notes remain in the master, keyed by SKU; the preview and pricing assumptions are generated alongside the business CSVs.
- **Release and verification:** scripts/phase10-prepare-import.mjs, phase10-release-plan.mjs, phase10-production-plan.mjs, phase10-dry-run.mjs, phase10-test-main.mjs and phase10-test-rehearsal.mjs; tests/phase10-master-catalog.test.mjs and tests/product-image-integration.test.ts.
- **Packaging:** .gitattributes preserves the approved master CSV's byte representation on checkout. The ignore rules keep generated history, receipts and credentials outside the application release.

