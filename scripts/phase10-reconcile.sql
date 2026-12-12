with allocations as (
 select si.sale_id, a.quantity_pieces * b.purchase_unit_cost / b.purchase_pieces_per_unit as cost
 from public.order_stock_allocations a join public.sale_items si on si.order_item_id=a.order_item_id
 join public.stock_batches b on b.id=a.batch_id where a.allocation_status='fulfilled'
 union all
 select si.sale_id,a.quantity_pieces*b.purchase_unit_cost/b.purchase_pieces_per_unit
 from public.sale_stock_allocations a join public.sale_items si on si.id=a.sale_item_id
 join public.stock_batches b on b.id=a.batch_id
), costs as (
 select sale_id,round(sum(cost),2) as cost from allocations group by sale_id
), merchandise as (
 select sale_id,sum(line_total) as revenue from public.sale_items group by sale_id
), paid as (
 select coalesce(p.sale_id,s.id) sale_id,p.amount from public.payments p
 left join public.sales s on s.order_id=p.order_id where p.payment_status='confirmed'
), totals as (
select date_trunc('PERIOD_GRAIN',s.created_at at time zone 'Asia/Manila')::date as period_start,
 count(*) as sales,coalesce(sum(m.revenue) filter(where sales_channel='online'),0) as online_php,
 coalesce(sum(m.revenue) filter(where sales_channel='walk_in'),0) as walk_in_php,
 sum(s.delivery_fee) as fees_php,sum(p.amount) as payments_php,sum(c.cost) as cogs_php,
 sum(m.revenue-c.cost) as gross_profit_php, sum(m.revenue) as merchandise_php,
 round(100*sum(m.revenue-c.cost)/sum(m.revenue),2) as gross_margin_pct
from public.sales s join costs c on c.sale_id=s.id join merchandise m on m.sale_id=s.id
join paid p on p.sale_id=s.id group by 1
)
select calendar.period_start::date, coalesce(t.sales,0) sales,
 coalesce(t.online_php,0) online_php, coalesce(t.walk_in_php,0) walk_in_php,
 coalesce(t.fees_php,0) fees_php, coalesce(t.payments_php,0) payments_php,
 coalesce(t.cogs_php,0) cogs_php, coalesce(t.gross_profit_php,0) gross_profit_php,
 coalesce(t.merchandise_php,0) merchandise_php, t.gross_margin_pct
from generate_series(timestamp '2024-01-01',timestamp '2026-12-12',interval '1 PERIOD_GRAIN') calendar(period_start)
left join totals t on t.period_start=calendar.period_start::date order by 1
