-- Staging-only post-restore hardening. Existing object grants stay unchanged.
alter default privileges for role postgres in schema public revoke all on tables from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema gfh_private revoke all on tables from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema gfh_private revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema gfh_private revoke execute on functions from public, anon, authenticated, service_role;
-- PUBLIC's built-in function EXECUTE default is global, not schema-specific.
alter default privileges for role postgres revoke execute on functions from public;
-- The address normalizer calls STABLE jsonb expressions. Preserve its body.
alter function gfh_private.normalize_checkout_address(jsonb) stable;
