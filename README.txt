GFH CORP - DATABASE RECOVERY TOOLKIT
Development snapshot: December 8, 2026
Source Supabase project: pzejcnkyoavzchvwkyig

PURPOSE
Recover the 13 recorded historical migrations and a separate current schema-only
baseline candidate using only the Supabase browser dashboard and Node.js.
No Supabase CLI, PostgreSQL command-line client, Docker, Git or npm install is
needed for this export step. The toolkit does not connect to or write to a database.
The schema recovery query was checked against the existing development database.
The actual CSV still needs to be downloaded and unpacked on the owner's computer.

1. Extract this ZIP to a normal local folder.
2. Open https://supabase.com/dashboard/project/pzejcnkyoavzchvwkyig/sql/new
   in your browser. Confirm that the project is the existing GFH development project.
3. Open GFH_READ_ONLY_EXPORT.sql in Notepad or VS Code. Copy its entire contents
   into a new SQL Editor query. Set the result row limit to No limit (or at least
   1,000 rows), if the editor provides this option, and run the query.
4. Export ALL results as CSV using the results export/download control. Save the
   unedited file as gfh-db-export.csv next to unpack-gfh-export.cjs. Do not open and
   resave it in Excel. The expected export is 348 rows, excluding the header.
5. Open a regular terminal in that folder, or ask Antigravity to run:

   node unpack-gfh-export.cjs gfh-db-export.csv gfh-recovered-database

   The output directory must not already exist. All 14 file sizes and checksums
   must match the independently verified snapshot before any files are written.
   If an export is incomplete or has changed, the script stops rather than guessing.
   You can test the unpacker without a CSV using:

   node unpack-gfh-export.cjs --self-test

6. Preserve the verified output in the local project's supabase directory, for
   example supabase/recovered-20261208/. Keep a private backup.

EXPECTED OUTPUT
- migrations_archive/: 13 original historical SQL files, 278,258 bytes combined.
- recovery_candidate/gfh_schema_baseline.sql: 336,275-byte current-schema candidate.
- recovery_manifest.json: byte sizes, MD5 checksums, verification status.
The baseline candidate includes 29 application tables, 1 view, 154 functions,
197 constraints, independent indexes, RLS enablement, 13 application/auth triggers,
13 application RLS policies, 2 product image Storage policies, explicit object and
column grants, and the gfh-product-images bucket definition.
It does not select business table rows, auth users, passwords, sessions, or files
from storage.objects. Historical migrations are exact archival SQL, not data dumps.
MD5 checks detect accidental export corruption; they are not cryptographic signing.

IMPORTANT - RESTORATION IS NOT YET VERIFIED
This is a catalog-based schema recovery candidate, not an official pg_dump output
or proof of a clean restore. It was generated for the observed application schema,
which has ordinary tables, one view, no custom types or sequences, and no app
Realtime publication entries. It does not reproduce all project-level settings,
managed auth/storage schemas, global/default privileges, extensions, platform
configuration, SMTP/OAuth secrets, or actual Storage files. Those need independent
comparison/configuration in a fresh Supabase environment. The clean database must
already have Supabase's managed schemas, roles and applicable default extensions.

Never run the baseline or the historical migrations on the existing development
project. The baseline is a full current snapshot; the historical archive is NOT
an executable migration chain because the original foundation predates it.
Do not replay the archive on top of the baseline. Keep both outside the active
supabase/migrations folder until the fresh-restore procedure has been reviewed.
A fresh local/staging environment must be explicitly approved and isolated.
Run the candidate as postgres in ONE transaction, with stop-on-error behavior.
Compare schema objects, indexes, grants, policies, functions, triggers and bucket
settings with the source; run fresh authentication, RPC and transaction tests.
Do not copy real users, QA sales, demo inventory, or production credentials.
No public deployment until the remaining release gates pass.

Verification performed: source query generated expected file metadata; offline
unpacker self-tests passed (CSV parsing, UTF-8, missing/duplicate parts, checksum
metadata rejection, path allowlist). Actual owner-side CSV recovery and clean
restoration have not yet been performed.
