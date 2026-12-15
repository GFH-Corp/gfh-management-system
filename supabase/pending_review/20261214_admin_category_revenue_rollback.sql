-- ============================================================================
-- GFH Corp — Phase 11 Pending Review Rollback (DO NOT APPLY WITHOUT REVIEW)
-- Purpose: Remove public.admin_category_revenue and
--          gfh_private.admin_category_revenue introduced by
--          20261214_admin_category_revenue.sql.
-- ============================================================================

begin;

drop function if exists public.admin_category_revenue(date, date, text);
drop function if exists gfh_private.admin_category_revenue(date, date, text);

commit;
