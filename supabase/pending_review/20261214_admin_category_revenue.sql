-- ============================================================================
-- GFH Corp — Phase 11 Pending Review Migration (DO NOT APPLY WITHOUT REVIEW)
-- Purpose: Provide admin-only merchandise sales totals grouped by catalog
--          category, excluding delivery fees, ranked by merchandise sales
--          value, with Uncategorized fallback when a category link is absent.
--
-- Attribution note:
--   Sale items snapshot prices and quantities. Category labels resolve from
--   the linked catalog (including inactive variants) because public.sale_items
--   has no historical category column. Missing/blank category names group
--   under 'Uncategorized' without fabricating category data.
-- ============================================================================

begin;

create or replace function gfh_private.admin_category_revenue(
  p_start date,
  p_end date,
  p_channel text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  perform gfh_private.require_admin();
  perform gfh_private.report_validate_period(p_start, p_end, p_channel);
  with selected_sales as (
    select s.id, s.subtotal
    from public.sales s
    where s.created_at >= (p_start::timestamp at time zone 'Asia/Manila')
      and s.created_at < ((p_end + 1)::timestamp at time zone 'Asia/Manila')
      and (p_channel is null or s.sales_channel = p_channel)
  ), category_totals as (
    select
      coalesce(nullif(btrim(c.name), ''), 'Uncategorized') as category,
      sum(i.line_total) as revenue
    from selected_sales s
    join public.sale_items i on i.sale_id = s.id
    left join public.product_variants v on v.id = i.variant_id
    left join public.products p on p.id = v.product_id
    left join public.categories c on c.id = p.category_id
    group by coalesce(nullif(btrim(c.name), ''), 'Uncategorized')
  )
  select jsonb_build_object(
    'total', (select coalesce(sum(subtotal), 0) from selected_sales),
    'categories', (
      select coalesce(
        jsonb_agg(to_jsonb(t) order by t.revenue desc, t.category asc),
        '[]'::jsonb
      )
      from category_totals t
    )
  ) into result;
  return result;
end;
$$;

create or replace function public.admin_category_revenue(
  p_start date,
  p_end date,
  p_channel text default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select gfh_private.admin_category_revenue(p_start, p_end, p_channel);
$$;

revoke all on function gfh_private.admin_category_revenue(date, date, text),
  public.admin_category_revenue(date, date, text)
  from public, anon, authenticated, service_role;

grant execute on function gfh_private.admin_category_revenue(date, date, text),
  public.admin_category_revenue(date, date, text)
  to authenticated;

commit;
