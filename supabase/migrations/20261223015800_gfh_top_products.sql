begin;

create function gfh_private.admin_top_products(
  p_start date, p_end date, p_channel text
)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  perform gfh_private.require_admin();
  perform gfh_private.report_validate_period(p_start, p_end, p_channel);

  -- Rank products after combining every size. Historical packs contribute
  -- merchandise revenue but are never counted as whole cases.
  with totals as (
    select v.product_id as id,
           sum(i.line_total) as revenue,
           coalesce(sum(i.quantity) filter (where i.unit_name = 'case'), 0) as cases
    from public.sales s
    join public.sale_items i on i.sale_id = s.id
    join public.product_variants v on v.id = i.variant_id
    where s.created_at >= (p_start::timestamp at time zone 'Asia/Manila')
      and s.created_at < ((p_end + 1)::timestamp at time zone 'Asia/Manila')
      and (p_channel is null or s.sales_channel = p_channel)
    group by v.product_id
  ), ranked as (
    select t.*, p.name, b.name as brand,
      row_number() over (order by t.revenue desc, t.cases desc, p.name, b.name, t.id) as by_sales,
      row_number() over (order by t.cases desc, t.revenue desc, p.name, b.name, t.id) as by_cases
    from totals t
    join public.products p on p.id = t.id
    join public.brands b on b.id = p.brand_id
  )
  select jsonb_build_object(
    'revenue', coalesce(jsonb_agg(
      jsonb_build_object('id', id, 'name', name, 'brand', brand, 'value', revenue)
      order by by_sales) filter (where by_sales <= 5 and revenue > 0), '[]'::jsonb),
    'cases', coalesce(jsonb_agg(
      jsonb_build_object('id', id, 'name', name, 'brand', brand, 'value', cases)
      order by by_cases) filter (where by_cases <= 5 and cases > 0), '[]'::jsonb)
  ) into result
  from ranked;
  return result;
end;
$$;

create function public.admin_top_products(
  p_start date, p_end date, p_channel text default null
)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select gfh_private.admin_top_products(p_start, p_end, p_channel);
$$;

revoke all on function gfh_private.admin_top_products(date, date, text),
  public.admin_top_products(date, date, text) from public, anon, authenticated, service_role;
grant execute on function gfh_private.admin_top_products(date, date, text),
  public.admin_top_products(date, date, text) to authenticated;

notify pgrst, 'reload schema';
commit;
