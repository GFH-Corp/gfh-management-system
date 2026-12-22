-- Snapshot the current demo prices so a later supplier quote cannot reprice a past sale.
create table gfh_private.demo_batch_cost_estimates (
  batch_id uuid primary key references public.stock_batches(id) on delete cascade,
  case_cost numeric not null check (case_cost > 0 and case_cost < 'Infinity'::numeric),
  case_pieces integer not null check (case_pieces > 1),
  captured_at timestamptz not null default now()
);
alter table gfh_private.demo_batch_cost_estimates enable row level security;
revoke all on gfh_private.demo_batch_cost_estimates from public, anon, authenticated;

insert into gfh_private.demo_batch_cost_estimates(batch_id, case_cost, case_pieces)
select b.id as batch_id, cp.unit_cost as case_cost, cp.pieces_per_unit as case_pieces
from public.stock_batches b
join public.product_variants v on v.id = b.variant_id and v.is_active
join public.products p on p.id = v.product_id and p.is_active
join public.selling_units u on u.variant_id = v.id and u.unit_name = 'case' and u.is_active
join gfh_private.supplier_case_prices cp on cp.selling_unit_id = u.id
  and cp.pieces_per_unit = u.pieces_per_unit and cp.source = 'demo'
where b.batch_number like 'DEMO-%' and b.purchase_unit_cost is null
  and b.purchase_order_item_id is null and b.purchase_receipt_id is null
  and b.expiration_date > date '2026-12-22';

CREATE OR REPLACE FUNCTION gfh_private.report_summarize_sales(p_start date, p_end date, p_channel text, p_search text, p_cost_status text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with rows as materialized(select j from gfh_private.report_sales_rows(p_start,p_end,p_channel,p_search) j where p_cost_status='all' or j->>'cost_status'=p_cost_status),
 -- Only consider sales already validated by report_sales_rows. Keep actual amounts separate.
 missing_items as materialized (
   select i.id, i.sale_id, i.order_item_id, i.variant_id, j->>'sales_channel' as channel
   from rows join public.sale_items i on i.sale_id = (j->>'id')::uuid
   where j->>'cost_status' in ('partial','unknown')
 ),
 lots as (
   select i.sale_id, a.batch_id, a.quantity_pieces, i.variant_id
   from missing_items i join public.order_stock_allocations a on a.order_item_id = i.order_item_id
   where i.channel = 'online' and a.allocation_status = 'fulfilled'
   union all
   select i.sale_id, a.batch_id, a.quantity_pieces, i.variant_id
   from missing_items i join public.sale_stock_allocations a on a.sale_item_id = i.id
   where i.channel = 'walk_in'
 ),
 estimates as (
   select l.sale_id, sum(l.quantity_pieces) as covered_pieces,
     round(sum(l.quantity_pieces::numeric *
       coalesce(b.purchase_unit_cost, d.case_cost) /
       nullif(coalesce(b.purchase_pieces_per_unit, d.case_pieces), 0)), 2) as estimated_cogs
   from lots l
   join public.stock_batches b on b.id = l.batch_id and b.variant_id = l.variant_id
   left join gfh_private.demo_batch_cost_estimates d on d.batch_id = b.id
   group by l.sale_id
   having bool_and(b.purchase_unit_cost is not null or d.batch_id is not null)
 ),
 sums as (
 select count(*) n,coalesce(sum((j->>'subtotal')::numeric),0) merchandise,coalesce(sum((j->>'delivery_fee')::numeric),0) fees,
 coalesce(sum((j->>'total')::numeric),0) total,coalesce(sum((j->>'confirmed_payment_amount')::numeric),0) confirmed,
 coalesce(sum((j->>'pieces')::bigint),0) pieces,coalesce(sum((j->>'known_cost_pieces')::bigint),0) known_pieces,
 count(*) filter(where j->>'cost_status'='known') known_sales,
 count(*) filter(where j->>'cost_status'='partial') partial_sales,
 count(*) filter(where j->>'cost_status'='unknown') unknown_sales,
 count(*) filter(where j->>'cost_status'='review_required') review_sales,
 coalesce(sum((j->>'subtotal')::numeric) filter(where j->>'cost_status'='known'),0) costed_revenue,
 sum((j->>'cost_of_goods_sold')::numeric) costed_cogs,
 sum((j->>'gross_profit')::numeric) costed_profit,
 sum((j->>'known_allocated_cost')::numeric) known_allocated_cost,
 coalesce(sum((j->>'subtotal')::numeric) filter(where j->>'sales_channel'='online'),0) online,
 coalesce(sum((j->>'subtotal')::numeric) filter(where j->>'sales_channel'='walk_in'),0) walk_in,
 count(e.sale_id) as estimated_sales,
 sum((j->>'subtotal')::numeric - e.estimated_cogs) as estimated_profit
 from rows left join estimates e on e.sale_id = (j->>'id')::uuid and e.covered_pieces = (j->>'pieces')::bigint)
select jsonb_build_object('transactions',n,'merchandise_sales',merchandise,'delivery_fees',fees,'transaction_total',total,'confirmed_payments_for_sales',confirmed,
 'pieces_sold',pieces,'known_cost_pieces',known_pieces,'unknown_cost_pieces',pieces-known_pieces,
 'cost_coverage_pct',case when pieces>0 then round(100::numeric*known_pieces/pieces,2) else null end,
 'fully_costed_sales',known_sales,'partially_costed_sales',partial_sales,'unknown_cost_sales',unknown_sales,'review_required_sales',review_sales,
 'fully_costed_merchandise',costed_revenue,'fully_costed_cogs',costed_cogs,'fully_costed_gross_profit',costed_profit,
 'fully_costed_margin_pct',case when costed_revenue>0 then round(100*costed_profit/costed_revenue,2) else null end,
 'known_allocated_cost',known_allocated_cost,'gross_profit_available',n>0 and known_sales=n,
 'estimated_gross_profit',case when estimated_sales>0 and known_sales+estimated_sales=n and review_sales=0
   then coalesce(costed_profit,0) + estimated_profit else null end,
 'estimated_sales',estimated_sales,
 'cost_of_goods_sold',case when n>0 and known_sales=n then costed_cogs else null end,
 'gross_profit',case when n>0 and known_sales=n then costed_profit else null end,
 'gross_margin_pct',case when n>0 and known_sales=n and merchandise>0 then round(100*costed_profit/merchandise,2) else null end,
 'online_sales',online,'walk_in_sales',walk_in) from sums;
$function$;
revoke all on function gfh_private.report_summarize_sales(date,date,text,text,text) from public, anon, authenticated;
