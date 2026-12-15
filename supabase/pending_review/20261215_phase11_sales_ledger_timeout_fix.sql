-- ============================================================================
-- GFH Corp — Phase 11 Pending Review Migration (DO NOT APPLY WITHOUT REVIEW)
-- Purpose: Eliminate Sales Ledger HTTP 500 / 8-second statement timeouts on
--          annual queries while preserving exact financial calculations,
--          reconciliation flags, cost coverage, authorization, filters,
--          pagination, and RPC response structure.
--
-- Scope of changes (minimal, non-destructive):
--   1. gfh_private.report_sales_rows(...)
--      Replace row-by-row PL/pgSQL calls to gfh_private.report_sale_row(s.id)
--      with an equivalent set-based SQL query using existing indexes.
--   2. gfh_private.admin_sales_ledger(...)
--      Evaluate gfh_private.report_sales_rows(...) once in a shared
--      MATERIALIZED CTE to compute both the summary and the paginated slice.
--
-- Unchanged & preserved:
--   - public.admin_sales_ledger(...) wrapper and signature
--   - gfh_private.report_sale_row(...) and gfh_private.report_sale_lines(...)
--   - gfh_private.report_summarize_sales(...) (benefits automatically)
--   - Existing function privileges, authorization checks, and database indexes.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION gfh_private.report_sales_rows(
  p_start date,
  p_end date,
  p_channel text,
  p_search text
)
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with params as (
  select
    (p_start::timestamp at time zone 'Asia/Manila') as start_ts,
    ((p_end + 1)::timestamp at time zone 'Asia/Manila') as end_ts,
    lower(nullif(btrim(coalesce(p_search, '')), '')) as search_term
),
base_sales as materialized (
  select
    s.id,
    s.sales_channel,
    s.order_id,
    s.processed_by,
    s.subtotal,
    s.delivery_fee,
    s.total,
    to_jsonb(s) as sale_json,
    o.id as matched_order_id,
    o.order_number,
    o.customer_id,
    o.status as order_status,
    o.subtotal as order_subtotal,
    o.delivery_fee as order_delivery_fee,
    o.total as order_total,
    o.payment_method as order_payment_method,
    coalesce(r.operator_name, nullif(btrim(concat_ws(' ', pr.first_name, pr.last_name)), '')) as operator_name,
    r.payment_id as receipt_payment_id,
    r.cash_received as receipt_cash_received,
    r.change_given as receipt_change_given
  from params pm
  join public.sales s
    on s.created_at >= pm.start_ts
   and s.created_at < pm.end_ts
  left join public.orders o on o.id = s.order_id
  left join gfh_private.pos_cash_receipts r on r.sale_id = s.id
  left join public.profiles pr on pr.id = s.processed_by
  where (p_channel is null or s.sales_channel = p_channel)
    and (
      pm.search_term is null
      or strpos(lower(concat_ws(' ', s.sale_number, s.customer_name, o.order_number, r.operator_name)), pm.search_term) > 0
      or exists (
        select 1
        from public.sale_items i
        where i.sale_id = s.id
          and strpos(lower(concat_ws(' ', i.product_name, i.brand_name, i.variant_name, i.size_label)), pm.search_term) > 0
      )
      or (
        s.sales_channel = 'online'
        and exists (
          select 1
          from public.payments p
          where p.order_id = s.order_id
            and strpos(lower(coalesce(p.reference_number, '')), pm.search_term) > 0
        )
      )
      or (
        s.sales_channel = 'walk_in'
        and exists (
          select 1
          from public.payments p
          where p.sale_id = s.id
            and strpos(lower(coalesce(p.reference_number, '')), pm.search_term) > 0
        )
      )
    )
),
sale_item_rows as materialized (
  select
    i.id as sale_item_id,
    i.sale_id,
    i.total_pieces,
    i.line_total,
    i.order_item_id,
    i.variant_id,
    bs.sales_channel,
    bs.order_id
  from base_sales bs
  join public.sale_items i on i.sale_id = bs.id
),
allocations as (
  select
    i.sale_item_id,
    a.quantity_pieces,
    b.purchase_unit_cost as unit_cost,
    b.purchase_pieces_per_unit as denominator,
    (
      a.allocation_status = 'fulfilled'
      and a.variant_id = i.variant_id
      and oi.order_id = i.order_id
      and oi.variant_id = i.variant_id
    ) as valid
  from sale_item_rows i
  join public.order_items oi on oi.id = i.order_item_id
  join public.order_stock_allocations a on a.order_item_id = oi.id
  join public.stock_batches b on b.id = a.batch_id
  where i.sales_channel = 'online'
  union all
  select
    i.sale_item_id,
    a.quantity_pieces,
    a.purchase_unit_cost as unit_cost,
    a.purchase_pieces_per_unit as denominator,
    (
      i.order_item_id is null
      and a.variant_id = i.variant_id
      and m.id is not null
      and m.batch_id = a.batch_id
      and m.movement_type = 'sale'
      and m.quantity_change = -a.quantity_pieces
      and m.reserved_change = 0
      and row(a.purchase_unit_cost, a.purchase_pieces_per_unit)
          is not distinct from
          row(b.purchase_unit_cost, b.purchase_pieces_per_unit)
    ) as valid
  from sale_item_rows i
  join public.sale_stock_allocations a on a.sale_item_id = i.sale_item_id
  join public.stock_batches b on b.id = a.batch_id
  left join public.stock_movements m on m.sale_stock_allocation_id = a.id
  where i.sales_channel = 'walk_in'
),
line_sums as (
  select
    i.sale_id,
    i.sale_item_id,
    i.total_pieces,
    i.line_total,
    coalesce(sum(a.quantity_pieces) filter (where a.unit_cost is not null and a.denominator > 1), 0)::bigint as raw_known,
    coalesce(sum(a.quantity_pieces::numeric * a.unit_cost / nullif(a.denominator, 0)), 0) as raw_cost,
    (coalesce(bool_and(a.valid), false) and coalesce(sum(a.quantity_pieces), 0) = i.total_pieces) as allocation_valid
  from sale_item_rows i
  left join allocations a on a.sale_item_id = i.sale_item_id
  group by i.sale_id, i.sale_item_id, i.total_pieces, i.line_total
),
sale_line_agg as (
  select
    ls.sale_id,
    count(*) as line_count,
    coalesce(sum(ls.total_pieces), 0)::bigint as pieces,
    coalesce(sum(case when ls.allocation_valid then ls.raw_known else 0 end), 0)::bigint as known_pieces,
    coalesce(sum(case when ls.allocation_valid then ls.raw_cost else 0 end), 0) as known_cost,
    coalesce(bool_and(ls.allocation_valid), false) as alloc_valid,
    coalesce(sum(ls.line_total), 0) as line_total
  from line_sums ls
  group by ls.sale_id
),
payment_rows as (
  select
    bs.id as sale_id,
    bs.total as sale_total,
    bs.order_total,
    bs.order_payment_method,
    null::uuid as receipt_payment_id,
    p.id as payment_id,
    p.payment_status,
    p.confirmed_at,
    p.amount,
    p.payment_method
  from base_sales bs
  join public.payments p on p.order_id = bs.order_id
  where bs.sales_channel = 'online'
  union all
  select
    bs.id as sale_id,
    bs.total as sale_total,
    null::numeric as order_total,
    null::text as order_payment_method,
    bs.receipt_payment_id,
    p.id as payment_id,
    p.payment_status,
    p.confirmed_at,
    p.amount,
    p.payment_method
  from base_sales bs
  join public.payments p on p.sale_id = bs.id
  where bs.sales_channel = 'walk_in'
),
payment_agg as (
  select
    sale_id,
    count(*) as payment_count,
    coalesce(sum(amount) filter (where payment_status = 'confirmed'), 0) as paid,
    coalesce(bool_and(payment_status = 'confirmed' and confirmed_at is not null and amount = sale_total), false) as payment_valid,
    coalesce(bool_or(payment_status = 'confirmed' and payment_method = order_payment_method and amount = order_total and confirmed_at is not null), false) as order_payment_match,
    coalesce(bool_or(payment_id = receipt_payment_id and payment_status = 'confirmed' and payment_method = 'cash'), false) as receipt_payment_valid
  from payment_rows
  group by sale_id
),
online_order_item_match as (
  select
    bs.id as sale_id,
    oi.id as order_item_id,
    coalesce(bool_or(
      si.id is not null
      and row(si.variant_id, si.selling_unit_id, si.product_name, si.brand_name, si.variant_name, si.size_label, si.unit_name, si.pieces_per_unit, si.quantity, si.unit_price)
          is not distinct from
          row(oi.variant_id, oi.selling_unit_id, oi.product_name, oi.brand_name, oi.variant_name, oi.size_label, oi.unit_name, oi.pieces_per_unit, oi.quantity, oi.unit_price)
    ), false) as matched
  from base_sales bs
  join public.order_items oi on oi.order_id = bs.order_id
  left join public.sale_items si on si.sale_id = bs.id and si.order_item_id = oi.id
  where bs.sales_channel = 'online'
  group by bs.id, oi.id
),
online_order_items_agg as (
  select
    sale_id,
    count(*) as order_item_count,
    bool_and(matched) as all_order_items_matched
  from online_order_item_match
  group by sale_id
),
evaluated as (
  select
    bs.sale_json,
    bs.sales_channel,
    bs.subtotal,
    bs.order_number,
    bs.customer_id,
    bs.operator_name,
    coalesce(sla.line_count, 0) as line_count,
    coalesce(sla.pieces, 0) as pieces,
    coalesce(sla.known_pieces, 0) as raw_known_pieces,
    coalesce(sla.known_cost, 0) as raw_known_cost,
    coalesce(pa.paid, 0) as paid,
    (
      not coalesce(sla.alloc_valid, false)
      or coalesce(sla.line_count, 0) = 0
      or coalesce(sla.pieces, 0) <= 0
      or coalesce(sla.line_total, 0) <> bs.subtotal
    ) as allocation_review,
    (
      coalesce(pa.payment_count, 0) <> 1
      or not coalesce(pa.payment_valid, false)
      or coalesce(pa.paid, 0) <> bs.total
      or case
        when bs.sales_channel = 'online' then (
          bs.matched_order_id is null
          or bs.order_status is null
          or bs.order_status not in ('completed', 'delivered')
          or bs.processed_by is null
          or bs.subtotal is distinct from bs.order_subtotal
          or bs.delivery_fee is distinct from bs.order_delivery_fee
          or bs.total is distinct from bs.order_total
          or bs.order_total is null
          or not coalesce(pa.order_payment_match, false)
          or coalesce(sla.line_count, 0) <> coalesce(ooa.order_item_count, 0)
          or coalesce(ooa.order_item_count, 0) = 0
          or not coalesce(ooa.all_order_items_matched, false)
        )
        else not coalesce(
          bs.receipt_payment_id is not null
          and bs.receipt_cash_received - bs.receipt_change_given = bs.total
          and coalesce(pa.receipt_payment_valid, false),
          false
        )
      end
    ) as financial_review
  from base_sales bs
  left join sale_line_agg sla on sla.sale_id = bs.id
  left join payment_agg pa on pa.sale_id = bs.id
  left join online_order_items_agg ooa on ooa.sale_id = bs.id
),
finalized as (
  select
    e.*,
    (e.allocation_review or e.financial_review) as review_required,
    case
      when (e.allocation_review or e.financial_review) then 'review_required'
      when e.raw_known_pieces = 0 then 'unknown'
      when e.raw_known_pieces < e.pieces then 'partial'
      else 'known'
    end as cost_status,
    case when (e.allocation_review or e.financial_review) then 0::bigint else e.raw_known_pieces end as eff_known,
    case when (e.allocation_review or e.financial_review) then 0::numeric else e.raw_known_cost end as eff_cost
  from evaluated e
)
select
  f.sale_json || jsonb_build_object(
    'order_number', f.order_number,
    'customer_id', f.customer_id,
    'operator_name', f.operator_name,
    'operator_name_historical', f.sales_channel = 'walk_in',
    'line_count', f.line_count,
    'pieces', f.pieces,
    'confirmed_payment_amount', f.paid,
    'review_required', f.review_required,
    'financial_review_required', f.financial_review,
    'allocation_review_required', f.allocation_review,
    'cost_status', f.cost_status,
    'known_cost_pieces', f.eff_known,
    'unknown_cost_pieces', f.pieces - f.eff_known,
    'known_allocated_cost', case when f.eff_known > 0 then round(f.eff_cost, 2) else null end,
    'cost_of_goods_sold', case when f.cost_status = 'known' then round(f.eff_cost, 2) else null end,
    'gross_profit', case when f.cost_status = 'known' then f.subtotal - round(f.eff_cost, 2) else null end,
    'gross_margin_pct', case when f.cost_status = 'known' and f.subtotal > 0 then round(100 * (f.subtotal - round(f.eff_cost, 2)) / f.subtotal, 2) else null end
  )
from finalized f;
$function$;

CREATE OR REPLACE FUNCTION gfh_private.admin_sales_ledger(
  p_start date,
  p_end date,
  p_channel text,
  p_search text,
  p_cost_status text,
  p_limit integer,
  p_offset integer
)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_result jsonb;
  v_summary jsonb;
begin
  perform gfh_private.require_admin();
  perform gfh_private.report_validate_period(p_start, p_end, p_channel);
  perform gfh_private.admin_validate_page(p_search, p_limit, p_offset);
  if p_cost_status is null or p_cost_status not in ('all', 'known', 'partial', 'unknown', 'review_required') then
    raise exception 'GFH_INVALID_REPORT_FILTER' using errcode = '22023';
  end if;

  with rows as materialized (
    select j
    from gfh_private.report_sales_rows(p_start, p_end, p_channel, p_search) j
    where p_cost_status = 'all' or j->>'cost_status' = p_cost_status
  ),
  sums as (
    select
      count(*) n,
      coalesce(sum((j->>'subtotal')::numeric), 0) merchandise,
      coalesce(sum((j->>'delivery_fee')::numeric), 0) fees,
      coalesce(sum((j->>'total')::numeric), 0) total,
      coalesce(sum((j->>'confirmed_payment_amount')::numeric), 0) confirmed,
      coalesce(sum((j->>'pieces')::bigint), 0) pieces,
      coalesce(sum((j->>'known_cost_pieces')::bigint), 0) known_pieces,
      count(*) filter (where j->>'cost_status' = 'known') known_sales,
      count(*) filter (where j->>'cost_status' = 'partial') partial_sales,
      count(*) filter (where j->>'cost_status' = 'unknown') unknown_sales,
      count(*) filter (where j->>'cost_status' = 'review_required') review_sales,
      coalesce(sum((j->>'subtotal')::numeric) filter (where j->>'cost_status' = 'known'), 0) costed_revenue,
      sum((j->>'cost_of_goods_sold')::numeric) costed_cogs,
      sum((j->>'gross_profit')::numeric) costed_profit,
      sum((j->>'known_allocated_cost')::numeric) known_allocated_cost,
      coalesce(sum((j->>'subtotal')::numeric) filter (where j->>'sales_channel' = 'online'), 0) online,
      coalesce(sum((j->>'subtotal')::numeric) filter (where j->>'sales_channel' = 'walk_in'), 0) walk_in
    from rows
  ),
  summary_obj as (
    select jsonb_build_object(
      'transactions', n,
      'merchandise_sales', merchandise,
      'delivery_fees', fees,
      'transaction_total', total,
      'confirmed_payments_for_sales', confirmed,
      'pieces_sold', pieces,
      'known_cost_pieces', known_pieces,
      'unknown_cost_pieces', pieces - known_pieces,
      'cost_coverage_pct', case when pieces > 0 then round(100::numeric * known_pieces / pieces, 2) else null end,
      'fully_costed_sales', known_sales,
      'partially_costed_sales', partial_sales,
      'unknown_cost_sales', unknown_sales,
      'review_required_sales', review_sales,
      'fully_costed_merchandise', costed_revenue,
      'fully_costed_cogs', costed_cogs,
      'fully_costed_gross_profit', costed_profit,
      'fully_costed_margin_pct', case when costed_revenue > 0 then round(100 * costed_profit / costed_revenue, 2) else null end,
      'known_allocated_cost', known_allocated_cost,
      'gross_profit_available', n > 0 and known_sales = n,
      'cost_of_goods_sold', case when n > 0 and known_sales = n then costed_cogs else null end,
      'gross_profit', case when n > 0 and known_sales = n then costed_profit else null end,
      'gross_margin_pct', case when n > 0 and known_sales = n and merchandise > 0 then round(100 * costed_profit / merchandise, 2) else null end,
      'online_sales', online,
      'walk_in_sales', walk_in
    ) as s
    from sums
  ),
  page as (
    select j
    from rows
    order by (j->>'created_at')::timestamptz desc, j->>'id' desc
    limit p_limit offset p_offset
  ),
  page_agg as (
    select coalesce(jsonb_agg(j order by (j->>'created_at')::timestamptz desc, j->>'id' desc), '[]'::jsonb) as sales
    from page
  )
  select summary_obj.s, page_agg.sales
  into v_summary, v_result
  from summary_obj, page_agg;

  return jsonb_build_object(
    'start', p_start,
    'end', p_end,
    'channel', p_channel,
    'timezone', 'Asia/Manila',
    'as_of', now(),
    'total_count', v_summary->'transactions',
    'limit', p_limit,
    'offset', p_offset,
    'summary', v_summary,
    'sales', v_result
  );
end;
$function$;

COMMIT;
