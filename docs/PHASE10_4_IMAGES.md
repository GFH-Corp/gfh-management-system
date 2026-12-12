# Catalog photo intake

Run these commands from the repository root after `npm ci`. The approved master CSV defines the SKU, brand, product and size for each of the 121 rows in `datasets/catalog-image-manifest.json`. The catalog reference URL is for product identification. Record the actual photograph's provenance and permission separately.

1. Collect the original photos in a local folder outside the web root. Name each file with the exact SKU and a lowercase `.jpg`, `.jpeg`, `.png` or `.webp` extension. Supply one photograph per SKU, with a white or transparent background and legible packaging. The normalizer preserves the background inside opaque photographs. Example filename for the 320 mL variant is `BEV-COKE-ORG-320ML.png`.
2. Register candidates in bulk. The scan records the filenames and SHA-256 digests for previously missing SKUs. Existing reviews are preserved. Unmatched filenames are skipped.

   ```powershell
   npm run catalog:images -- scan "C:\GFH\approved-photo-intake"
   npm run catalog:images -- report
   ```

3. In the manifest, compare each candidate with the master and inspect the brand, product, flavor, package type and printed size. Record the actual image source in `source_url`, or identify the shoot or supplier delivery in `source_description` for an offline source. Use `permission_record` for a non-sensitive reference to evidence allowing the intended catalog display and redistribution of the prepared asset. Keep private evidence outside the repository. Enter the reviewer in `reviewed_by`. Set `permission_status` to `authorized` and `verification_status` to `verified` only after both reviews pass. Candidates with pending or denied permission stay out of the bundle. When replacing a reviewed original, clear its filename, digest and review fields, reset its statuses to `unknown` and `missing`, then scan and review the replacement.
4. Normalize the batch and check the results. Inspect prepared images for readable labels, white margins and the correct package size. The CLI checks the reviewed source digest and writes proportional 800 × 800 WebP images under `catalog-assets/prepared/`. The manifest binds each output to its SHA-256 digest. A subsequent batch can reuse an existing prepared file whose digest matches.

   ```powershell
   npm run catalog:images -- prepare "C:\GFH\approved-photo-intake"
   npm run catalog:images -- check
   npm run catalog:images -- report
   npm run dev:academic
   ```

5. Open a card, then switch sizes on its details page. Each size should show its own package or a placeholder. If a photo fails review, mark it `unverified`. If permission is withdrawn, mark it `denied`. Restart the preview or rebuild to apply the updated manifest. When sharing a future authorized revision, include the manifest and its approved prepared files together. A clean production build needs neither original photos nor historical dataset exports.

`report` lists verified, unverified and missing SKUs separately. All commands operate locally.
