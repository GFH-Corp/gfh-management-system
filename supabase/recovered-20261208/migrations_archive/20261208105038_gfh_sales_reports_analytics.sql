
-- Phase 6.7 read-only reporting; existing transactions remain untouched.
create function gfh_private.report_validate_period(p_start date,p_end date,p_channel text default null) returns void
language plpgsql stable set search_path='' as $$
begin
 if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end) or p_start<date '1900-01-01' or p_end>(now() at time zone 'Asia/Manila')::date or p_end<p_start or p_end-p_start>3659 or (p_channel is not null and p_channel not in ('online','walk_in')) then
 raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023';
 end if;
end; $$;

-- Validated original acquisition-cost ratios. Unknown costs are not zero costs.
create function gfh_private.report_sale_lines(p_sale_id uuid)
returns table(sale_item_id uuid,total_pieces bigint,allocated_pieces bigint,known_pieces bigint,known_cost numeric,allocation_valid boolean)
language sql stable set search_path='' as $$
with source as (
 select i.id,i.total_pieces,i.order_item_id,i.variant_id,s.sales_channel,s.order_id
 from public.sale_items i join public.sales s on s.id=i.sale_id where i.sale_id=p_sale_id
), allocations as (
 select i.id sale_item_id,a.quantity_pieces,b.purchase_unit_cost unit_cost,b.purchase_pieces_per_unit denominator,
 (a.allocation_status='fulfilled' and a.variant_id=i.variant_id and oi.order_id=i.order_id and oi.variant_id=i.variant_id) valid
 from source i join public.order_items oi on oi.id=i.order_item_id join public.order_stock_allocations a on a.order_item_id=oi.id join public.stock_batches b on b.id=a.batch_id
 where i.sales_channel='online'
 union all
 select i.id,a.quantity_pieces,a.purchase_unit_cost,a.purchase_pieces_per_unit,
 (i.order_item_id is null and a.variant_id=i.variant_id and m.id is not null and m.batch_id=a.batch_id and m.movement_type='sale' and m.quantity_change=-a.quantity_pieces and m.reserved_change=0 and row(a.purchase_unit_cost,a.purchase_pieces_per_unit) is not distinct from row(b.purchase_unit_cost,b.purchase_pieces_per_unit)) valid
 from source i join public.sale_stock_allocations a on a.sale_item_id=i.id join public.stock_batches b on b.id=a.batch_id left join public.stock_movements m on m.sale_stock_allocation_id=a.id
 where i.sales_channel='walk_in'
), sums as (
 select i.id,i.total_pieces,coalesce(sum(a.quantity_pieces),0)::bigint allocated,
 coalesce(sum(a.quantity_pieces) filter(where a.unit_cost is not null and a.denominator>1),0)::bigint known,
 coalesce(sum(a.quantity_pieces::numeric*a.unit_cost/nullif(a.denominator,0)),0) cost,
 coalesce(bool_and(a.valid),false) and coalesce(sum(a.quantity_pieces),0)=i.total_pieces valid
 from source i left join allocations a on a.sale_item_id=i.id group by i.id,i.total_pieces
)
select id,total_pieces,allocated,case when valid then known else 0 end,case when valid then cost else 0 end,valid from sums;
$$;

create function gfh_private.report_sale_row(p_sale_id uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare s public.sales%rowtype; v_order_number text; v_customer uuid; v_operator text; v_lines bigint; v_pieces bigint; v_known bigint; v_cost numeric; v_line_total numeric; v_alloc_valid boolean; v_review boolean; v_status text; v_paid numeric; v_payment_count bigint; v_payment_valid boolean; v_cogs numeric; v_profit numeric;
begin
 select * into s from public.sales where id=p_sale_id;
 if not found then raise exception 'GFH_REPORT_SALE_NOT_FOUND' using errcode='22023'; end if;
 select o.order_number,o.customer_id into v_order_number,v_customer from public.orders o where o.id=s.order_id;
 select coalesce(r.operator_name,nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),'')) into v_operator from public.sales x left join gfh_private.pos_cash_receipts r on r.sale_id=x.id left join public.profiles p on p.id=x.processed_by where x.id=s.id;
 select count(*),coalesce(sum(l.total_pieces),0),coalesce(sum(l.known_pieces),0),coalesce(sum(l.known_cost),0),coalesce(bool_and(l.allocation_valid),false)
 into v_lines,v_pieces,v_known,v_cost,v_alloc_valid from gfh_private.report_sale_lines(s.id) l;
 select coalesce(sum(i.line_total),0) into v_line_total from public.sale_items i where i.sale_id=s.id;
 select count(*),coalesce(sum(p.amount) filter(where p.payment_status='confirmed'),0),coalesce(bool_and(p.payment_status='confirmed' and p.confirmed_at is not null and p.amount=s.total),false) into v_payment_count,v_paid,v_payment_valid
 from public.payments p where (s.sales_channel='online' and p.order_id=s.order_id) or (s.sales_channel='walk_in' and p.sale_id=s.id);
 v_review:=not v_alloc_valid or v_lines=0 or v_pieces<=0 or v_line_total<>s.subtotal or v_payment_count<>1 or not v_payment_valid or v_paid<>s.total;
 if s.sales_channel='online' then
 v_review:=v_review or gfh_private.order_financial_review_required(s.order_id) or not gfh_private.order_allocations_valid(s.order_id,'fulfilled');
 else
 v_review:=v_review or not exists(select 1 from gfh_private.pos_cash_receipts r join public.payments p on p.id=r.payment_id and p.sale_id=r.sale_id where r.sale_id=s.id and r.cash_received-r.change_given=s.total and p.payment_status='confirmed' and p.payment_method='cash');
 end if;
 v_status:=case when v_review then 'review_required' when v_known=0 then 'unknown' when v_known<v_pieces then 'partial' else 'known' end;
 if v_review then v_known:=0; v_cost:=0; end if;
 if v_status='known' then v_cogs:=round(v_cost,2); v_profit:=s.subtotal-v_cogs; end if;
 return to_jsonb(s)||jsonb_build_object('order_number',v_order_number,'customer_id',v_customer,'operator_name',v_operator,'operator_name_historical',s.sales_channel='walk_in',
 'line_count',v_lines,'pieces',v_pieces,'confirmed_payment_amount',v_paid,'payment_review_required',v_review,
 'cost_status',v_status,'known_cost_pieces',v_known,'unknown_cost_pieces',v_pieces-v_known,'known_allocated_cost',case when v_known>0 then round(v_cost,2) else null end,
 'cost_of_goods_sold',v_cogs,'gross_profit',v_profit,'gross_margin_pct',case when v_profit is not null and s.subtotal>0 then round(100*v_profit/s.subtotal,2) else null end);
end; $$;

create function gfh_private.report_sales_rows(p_start date,p_end date,p_channel text,p_search text)
returns setof jsonb language sql stable set search_path='' as $$
select gfh_private.report_sale_row(s.id) from public.sales s left join public.orders o on o.id=s.order_id left join gfh_private.pos_cash_receipts r on r.sale_id=s.id
where s.created_at>=(p_start::timestamp at time zone 'Asia/Manila') and s.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila')
and (p_channel is null or s.sales_channel=p_channel)
and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',s.sale_number,s.customer_name,o.order_number,r.operator_name)),lower(btrim(p_search)))>0
or exists(select 1 from public.sale_items i where i.sale_id=s.id and strpos(lower(concat_ws(' ',i.product_name,i.brand_name,i.variant_name,i.size_label)),lower(btrim(p_search)))>0)
or exists(select 1 from public.payments p where ((s.sales_channel='online' and p.order_id=s.order_id) or (s.sales_channel='walk_in' and p.sale_id=s.id)) and strpos(lower(coalesce(p.reference_number,'')),lower(btrim(p_search)))>0));
$$;

-- Sum individually rounded sale COGS, so reports reconcile exactly with receipts.
create function gfh_private.report_summarize_sales(p_start date,p_end date,p_channel text,p_search text,p_cost_status text) returns jsonb
language sql stable set search_path='' as $$
with rows as materialized(select j from gfh_private.report_sales_rows(p_start,p_end,p_channel,p_search) j where p_cost_status='all' or j->>'cost_status'=p_cost_status),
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
 coalesce(sum((j->>'subtotal')::numeric) filter(where j->>'sales_channel'='walk_in'),0) walk_in
 from rows)
select jsonb_build_object('transactions',n,'merchandise_sales',merchandise,'delivery_fees',fees,'transaction_total',total,'confirmed_payments_for_sales',confirmed,
 'pieces_sold',pieces,'known_cost_pieces',known_pieces,'unknown_cost_pieces',pieces-known_pieces,
 'cost_coverage_pct',case when pieces>0 then round(100::numeric*known_pieces/pieces,2) else null end,
 'fully_costed_sales',known_sales,'partially_costed_sales',partial_sales,'unknown_cost_sales',unknown_sales,'review_required_sales',review_sales,
 'fully_costed_merchandise',costed_revenue,'fully_costed_cogs',costed_cogs,'fully_costed_gross_profit',costed_profit,
 'fully_costed_margin_pct',case when costed_revenue>0 then round(100*costed_profit/costed_revenue,2) else null end,
 'known_allocated_cost',known_allocated_cost,'gross_profit_available',n>0 and known_sales=n,
 'cost_of_goods_sold',case when n>0 and known_sales=n then costed_cogs else null end,
 'gross_profit',case when n>0 and known_sales=n then costed_profit else null end,
 'gross_margin_pct',case when n>0 and known_sales=n and merchandise>0 then round(100*costed_profit/merchandise,2) else null end,
 'online_sales',online,'walk_in_sales',walk_in) from sums;
$$;

create function gfh_private.admin_sales_ledger(p_start date,p_end date,p_channel text,p_search text,p_cost_status text,p_limit integer,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb; v_summary jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,p_channel);
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_cost_status is null or p_cost_status not in('all','known','partial','unknown','review_required') then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 v_summary:=gfh_private.report_summarize_sales(p_start,p_end,p_channel,p_search,p_cost_status);
 select coalesce(jsonb_agg(j order by (j->>'created_at')::timestamptz desc,j->>'id' desc),'[]'::jsonb) into v_result from (
 select j from gfh_private.report_sales_rows(p_start,p_end,p_channel,p_search) j where p_cost_status='all' or j->>'cost_status'=p_cost_status order by (j->>'created_at')::timestamptz desc,j->>'id' desc limit p_limit offset p_offset) page;
 return jsonb_build_object('start',p_start,'end',p_end,'channel',p_channel,'timezone','Asia/Manila','as_of',now(),'total_count',v_summary->'transactions','limit',p_limit,'offset',p_offset,'summary',v_summary,'sales',v_result);
end; $$;

create function gfh_private.admin_sales_detail(p_sale_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare s public.sales%rowtype; v_result jsonb;
begin
 perform gfh_private.require_admin();
 select * into s from public.sales where id=p_sale_id;
 if not found then raise exception 'GFH_REPORT_SALE_NOT_FOUND' using errcode='22023'; end if;
 select jsonb_build_object('sale',gfh_private.report_sale_row(s.id),'items',(
 select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('allocated_pieces',l.allocated_pieces,'known_cost_pieces',l.known_pieces,'unknown_cost_pieces',l.total_pieces-l.known_pieces,'allocation_valid',l.allocation_valid,'known_allocated_cost',case when l.known_pieces>0 then round(l.known_cost,2) else null end,'cost_of_goods_sold',case when l.allocation_valid and l.known_pieces=l.total_pieces then round(l.known_cost,2) else null end) order by i.created_at,i.id),'[]'::jsonb)
 from public.sale_items i join gfh_private.report_sale_lines(s.id) l on l.sale_item_id=i.id where i.sale_id=s.id),
 'payments',(select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at,p.id),'[]'::jsonb) from public.payments p where (s.sales_channel='online' and p.order_id=s.order_id) or (s.sales_channel='walk_in' and p.sale_id=s.id)),
 'cash_received',(select r.cash_received from gfh_private.pos_cash_receipts r where r.sale_id=s.id),'change_given',(select r.change_given from gfh_private.pos_cash_receipts r where r.sale_id=s.id),'timezone','Asia/Manila') into v_result;
 return v_result;
end; $$;

create function gfh_private.admin_financial_report(p_start date,p_end date,p_channel text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_summary jsonb; v_existing jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,p_channel);
 v_summary:=gfh_private.report_summarize_sales(p_start,p_end,p_channel,null,'all');
 v_existing:=gfh_private.admin_sales_analytics(p_start,p_end,p_channel);
 return v_existing||jsonb_build_object('summary',v_summary,'gross_profit',v_summary->'gross_profit','gross_profit_available',v_summary->'gross_profit_available','cost_of_goods_sold',v_summary->'cost_of_goods_sold','gross_margin_pct',v_summary->'gross_margin_pct','net_profit',null,'net_profit_available',false,'cost_rounding','sale_total_to_cent','payment_period_basis','confirmed_at','sale_period_basis','sale_created_at');
end; $$;

create function gfh_private.admin_payment_ledger(p_start date,p_end date,p_channel text,p_search text,p_status text,p_limit integer,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,p_channel);
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in('all','pending','confirmed','failed','refunded') then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 with filtered as(
 select p.*,case when p.order_id is not null then 'online' else 'walk_in' end channel,
 coalesce(p.confirmed_at,p.created_at) effective_at,s.id transaction_id,s.sale_number,o.order_number,coalesce(s.customer_name,o.customer_name) customer_name
 from public.payments p left join public.orders o on o.id=p.order_id left join public.sales s on (p.sale_id=s.id or p.order_id=s.order_id)
 where coalesce(p.confirmed_at,p.created_at)>=(p_start::timestamp at time zone 'Asia/Manila') and coalesce(p.confirmed_at,p.created_at)<((p_end+1)::timestamp at time zone 'Asia/Manila')
 and (p_channel is null or (p_channel='online' and p.order_id is not null) or (p_channel='walk_in' and p.sale_id is not null))
 and (p_status='all' or p.payment_status=p_status)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.reference_number,s.sale_number,o.order_number,s.customer_name,o.customer_name)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by effective_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','start',p_start,'end',p_end,'channel',p_channel,'total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,
 'confirmed_amount',(select coalesce(sum(amount),0) from filtered where payment_status='confirmed' and confirmed_at is not null),
 'confirmed_count',(select count(*) from filtered where payment_status='confirmed' and confirmed_at is not null),
 'review_required_count',(select count(*) from filtered where payment_status='confirmed' and confirmed_at is null),
 'payments',(select coalesce(jsonb_agg(to_jsonb(page) order by effective_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $$;

create function gfh_private.report_customer_row(p_customer_id uuid) returns jsonb
language sql stable set search_path='' as $$
select jsonb_build_object('id',u.id,'first_name',p.first_name,'last_name',p.last_name,'email',u.email,'phone',p.phone,'created_at',u.created_at,
 'status',case when u.banned_until>now() then 'disabled' when u.email_confirmed_at is not null then 'verified' else 'unverified' end,
 'profile_complete',btrim(p.first_name)<>'' and btrim(p.last_name)<>'' and coalesce(p.phone,'') ~ '^[+]639[0-9]{9}$',
 'order_count',(select count(*) from public.orders o where o.customer_id=u.id),
 'completed_order_count',(select count(*) from public.orders o where o.customer_id=u.id and o.status in('completed','delivered')),
 'cancelled_order_count',(select count(*) from public.orders o where o.customer_id=u.id and o.status='cancelled'),
 'lifetime_merchandise',(select coalesce(sum(s.subtotal),0) from public.sales s join public.orders o on o.id=s.order_id where o.customer_id=u.id and s.sales_channel='online'),
 'last_order_at',(select max(o.created_at) from public.orders o where o.customer_id=u.id))
from auth.users u join public.profiles p on p.id=u.id join public.user_roles r on r.user_id=u.id where u.id=p_customer_id and r.role='customer' and not u.is_anonymous and u.deleted_at is null and nullif(btrim(u.email),'') is not null;
$$;
create function gfh_private.admin_customer_list(p_search text,p_status text,p_limit integer,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in('all','verified','unverified','disabled') then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 with filtered as(
 select u.id,u.created_at from auth.users u join public.profiles p on p.id=u.id join public.user_roles r on r.user_id=u.id where r.role='customer' and not u.is_anonymous and u.deleted_at is null and nullif(btrim(u.email),'') is not null
 and (p_status='all' or p_status=case when u.banned_until>now() then 'disabled' when u.email_confirmed_at is not null then 'verified' else 'unverified' end)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.first_name,p.last_name,u.email,p.phone)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'customers',(select coalesce(jsonb_agg(gfh_private.report_customer_row(page.id) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $$;
create function gfh_private.admin_customer_detail(p_customer_id uuid,p_limit integer,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_customer jsonb; v_orders jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.admin_validate_page(null,p_limit,p_offset);
 v_customer:=gfh_private.report_customer_row(p_customer_id);
 if v_customer is null then raise exception 'GFH_REPORT_CUSTOMER_NOT_FOUND' using errcode='22023'; end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]'::jsonb) into v_orders from(
 select o.id,o.order_number,o.status,o.fulfillment_method,o.payment_method,o.subtotal,o.delivery_fee,o.total,o.created_at,o.updated_at from public.orders o where o.customer_id=p_customer_id order by o.created_at desc,o.id desc limit p_limit offset p_offset)x;
 return jsonb_build_object('customer',v_customer,'orders',v_orders,'total_count',v_customer->'order_count','limit',p_limit,'offset',p_offset,'timezone','Asia/Manila');
end; $$;

create function gfh_private.admin_activity_list(p_start date,p_end date,p_search text,p_entity_type text,p_action text,p_limit integer,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,null);
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if length(coalesce(p_entity_type,''))>100 or length(coalesce(p_action,''))>100 or coalesce(p_entity_type,'') ~ '[[:cntrl:]]' or coalesce(p_action,'') ~ '[[:cntrl:]]' then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 with filtered as(
 select a.id,a.performed_by,a.action,a.entity_type,a.entity_id,a.description,a.created_at,
 coalesce(nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),''),case when a.performed_by is null then 'System / unavailable actor' else 'Unnamed actor' end) actor_name,
 jsonb_strip_nulls(jsonb_build_object('from_status',a.details->'from_status','to_status',a.details->'to_status','receipt_number',a.details->'receipt_number','sale_number',a.details->'sale_number','quantity_delta',a.details->'quantity_delta','received_pieces',a.details->'received_pieces','received_cost',a.details->'received_cost','total',a.details->'total')) summary
 from public.activity_logs a left join public.profiles p on p.id=a.performed_by
 where a.created_at>=(p_start::timestamp at time zone 'Asia/Manila') and a.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila')
 and (p_entity_type is null or a.entity_type=p_entity_type) and (p_action is null or a.action=p_action)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',a.action,a.entity_type,a.description,a.entity_id::text,p.first_name,p.last_name)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,
 'entity_types',(select coalesce(jsonb_agg(distinct entity_type order by entity_type),'[]'::jsonb) from public.activity_logs),
 'actions',(select coalesce(jsonb_agg(distinct action order by action),'[]'::jsonb) from public.activity_logs),
 'logs',(select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $$;

create function gfh_private.admin_inventory_cost_report(p_search text,p_status text,p_limit integer,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb; v_today date:=(now() at time zone 'Asia/Manila')::date;
begin
 perform gfh_private.require_admin();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in('all','known_cost','unknown_cost','expired','expiring','reserved','inactive') then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 with filtered as(
 select b.id batch_id,b.variant_id,b.batch_number,b.expiration_date,b.received_at,b.quantity_on_hand,b.quantity_reserved,
 case when b.expiration_date is null or b.expiration_date>v_today then b.quantity_on_hand-b.quantity_reserved else 0 end available_unexpired,
 case when b.expiration_date<=v_today then b.quantity_on_hand else 0 end expired_pieces,
 b.purchase_unit_cost,b.purchase_pieces_per_unit,b.purchase_receipt_id,
 case when b.purchase_unit_cost is not null then b.quantity_on_hand::numeric*b.purchase_unit_cost/b.purchase_pieces_per_unit else null end cost_basis,
 p.name product_name,br.name brand_name,c.name category_name,v.sku,v.variant_name,v.size_label,(p.is_active and v.is_active and c.is_active and br.is_active) effective_active,
 case when b.expiration_date is null then 'unknown' when b.expiration_date<=v_today then 'expired' when b.expiration_date<=v_today+30 then 'expiring' else 'valid' end expiry_status
 from public.stock_batches b join public.product_variants v on v.id=b.variant_id join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id join public.brands br on br.id=p.brand_id
 where b.quantity_on_hand>0 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',b.batch_number,v.sku,p.name,br.name,c.name,v.variant_name,v.size_label)),lower(btrim(p_search)))>0)
 and (p_status='all' or (p_status='known_cost' and b.purchase_unit_cost is not null) or (p_status='unknown_cost' and b.purchase_unit_cost is null) or (p_status='expired' and b.expiration_date<=v_today) or (p_status='expiring' and b.expiration_date>v_today and b.expiration_date<=v_today+30) or (p_status='reserved' and b.quantity_reserved>0) or (p_status='inactive' and not(p.is_active and v.is_active and c.is_active and br.is_active)))
 ), page as(select * from filtered order by lower(product_name),sku,expiration_date nulls last,received_at,batch_id limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','as_of',now(),'today',v_today,'total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,
 'summary',(select jsonb_build_object('on_hand',coalesce(sum(quantity_on_hand),0),'reserved',coalesce(sum(quantity_reserved),0),'available_unexpired',coalesce(sum(available_unexpired),0),'expired_pieces',coalesce(sum(expired_pieces),0),
 'known_cost_pieces',coalesce(sum(quantity_on_hand) filter(where purchase_unit_cost is not null),0),'unknown_cost_pieces',coalesce(sum(quantity_on_hand) filter(where purchase_unit_cost is null),0),'known_cost_basis',round(coalesce(sum(cost_basis),0),2)) from filtered),
 'batches',(select coalesce(jsonb_agg(to_jsonb(page)||jsonb_build_object('cost_basis',round(cost_basis,2)) order by lower(product_name),sku,expiration_date nulls last,received_at,batch_id),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $$;

create function gfh_private.admin_receiving_report(p_start date,p_end date,p_supplier_id uuid,p_search text,p_limit integer,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,null);
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 with filtered as(
 select r.id,r.receipt_number,r.purchase_order_id,po.purchase_order_number,po.supplier_id,po.supplier_snapshot->>'name' supplier_name,r.supplier_delivery_reference,r.received_at,r.received_by,
 nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),'') received_by_name,
 (select count(*) from public.purchase_receipt_items i where i.receipt_id=r.id) line_count,
 (select coalesce(sum(i.total_pieces),0) from public.purchase_receipt_items i where i.receipt_id=r.id) received_pieces,
 (select coalesce(sum(i.line_total),0) from public.purchase_receipt_items i where i.receipt_id=r.id) received_cost
 from public.purchase_receipts r join public.purchase_orders po on po.id=r.purchase_order_id left join public.profiles p on p.id=r.received_by
 where r.received_at>=(p_start::timestamp at time zone 'Asia/Manila') and r.received_at<((p_end+1)::timestamp at time zone 'Asia/Manila') and (p_supplier_id is null or po.supplier_id=p_supplier_id)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',r.receipt_number,po.purchase_order_number,po.supplier_snapshot->>'name',r.supplier_delivery_reference)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by received_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','start',p_start,'end',p_end,'total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,
 'summary',(select jsonb_build_object('receipt_count',count(*),'received_pieces',coalesce(sum(received_pieces),0),'received_cost',coalesce(sum(received_cost),0)) from filtered),
 'receipts',(select coalesce(jsonb_agg(to_jsonb(page) order by received_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $$;
-- Read-only reports use the existing admin session guard. No new write permissions.
create index if not exists gfh_activity_created_idx on public.activity_logs(created_at desc,id desc);
create index if not exists gfh_activity_entity_created_idx on public.activity_logs(entity_type,created_at desc,id desc);
create index if not exists gfh_payment_effective_idx on public.payments((coalesce(confirmed_at,created_at)),id);
create index if not exists gfh_receipts_received_idx on public.purchase_receipts(received_at desc,id desc);

create function public.admin_sales_ledger(p_start date,p_end date,p_channel text default null,p_search text default null,p_cost_status text default 'all',p_limit integer default 25,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path='' as $$select gfh_private.admin_sales_ledger(p_start,p_end,p_channel,p_search,p_cost_status,p_limit,p_offset);$$;
revoke all on function public.admin_sales_ledger(date,date,text,text,text,integer,integer),gfh_private.admin_sales_ledger(date,date,text,text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_sales_ledger(date,date,text,text,text,integer,integer),gfh_private.admin_sales_ledger(date,date,text,text,text,integer,integer) to authenticated;
create function public.admin_sales_detail(p_sale_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$select gfh_private.admin_sales_detail(p_sale_id);$$;
revoke all on function public.admin_sales_detail(uuid),gfh_private.admin_sales_detail(uuid) from public,anon,authenticated,service_role;
grant execute on function public.admin_sales_detail(uuid),gfh_private.admin_sales_detail(uuid) to authenticated;
create function public.admin_financial_report(p_start date,p_end date,p_channel text default null) returns jsonb language sql stable security invoker set search_path='' as $$select gfh_private.admin_financial_report(p_start,p_end,p_channel);$$;
revoke all on function public.admin_financial_report(date,date,text),gfh_private.admin_financial_report(date,date,text) from public,anon,authenticated,service_role;
grant execute on function public.admin_financial_report(date,date,text),gfh_private.admin_financial_report(date,date,text) to authenticated;
create function public.admin_payment_ledger(p_start date,p_end date,p_channel text default null,p_search text default null,p_status text default 'all',p_limit integer default 25,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path='' as $$select gfh_private.admin_payment_ledger(p_start,p_end,p_channel,p_search,p_status,p_limit,p_offset);$$;
revoke all on function public.admin_payment_ledger(date,date,text,text,text,integer,integer),gfh_private.admin_payment_ledger(date,date,text,text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_payment_ledger(date,date,text,text,text,integer,integer),gfh_private.admin_payment_ledger(date,date,text,text,text,integer,integer) to authenticated;
create function public.admin_customer_list(p_search text default null,p_status text default 'all',p_limit integer default 25,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path='' as $$select gfh_private.admin_customer_list(p_search,p_status,p_limit,p_offset);$$;
revoke all on function public.admin_customer_list(text,text,integer,integer),gfh_private.admin_customer_list(text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_customer_list(text,text,integer,integer),gfh_private.admin_customer_list(text,text,integer,integer) to authenticated;
create function public.admin_customer_detail(p_customer_id uuid,p_limit integer default 25,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path='' as $$select gfh_private.admin_customer_detail(p_customer_id,p_limit,p_offset);$$;
revoke all on function public.admin_customer_detail(uuid,integer,integer),gfh_private.admin_customer_detail(uuid,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_customer_detail(uuid,integer,integer),gfh_private.admin_customer_detail(uuid,integer,integer) to authenticated;
create function public.admin_activity_list(p_start date,p_end date,p_search text default null,p_entity_type text default null,p_action text default null,p_limit integer default 25,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path='' as $$select gfh_private.admin_activity_list(p_start,p_end,p_search,p_entity_type,p_action,p_limit,p_offset);$$;
revoke all on function public.admin_activity_list(date,date,text,text,text,integer,integer),gfh_private.admin_activity_list(date,date,text,text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_activity_list(date,date,text,text,text,integer,integer),gfh_private.admin_activity_list(date,date,text,text,text,integer,integer) to authenticated;
create function public.admin_inventory_cost_report(p_search text default null,p_status text default 'all',p_limit integer default 25,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path='' as $$select gfh_private.admin_inventory_cost_report(p_search,p_status,p_limit,p_offset);$$;
revoke all on function public.admin_inventory_cost_report(text,text,integer,integer),gfh_private.admin_inventory_cost_report(text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_inventory_cost_report(text,text,integer,integer),gfh_private.admin_inventory_cost_report(text,text,integer,integer) to authenticated;
create function public.admin_receiving_report(p_start date,p_end date,p_supplier_id uuid default null,p_search text default null,p_limit integer default 25,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path='' as $$select gfh_private.admin_receiving_report(p_start,p_end,p_supplier_id,p_search,p_limit,p_offset);$$;
revoke all on function public.admin_receiving_report(date,date,uuid,text,integer,integer),gfh_private.admin_receiving_report(date,date,uuid,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_receiving_report(date,date,uuid,text,integer,integer),gfh_private.admin_receiving_report(date,date,uuid,text,integer,integer) to authenticated;
revoke all on function gfh_private.report_validate_period(date,date,text) from public,anon,authenticated,service_role;
revoke all on function gfh_private.report_sale_lines(uuid) from public,anon,authenticated,service_role;
revoke all on function gfh_private.report_sale_row(uuid) from public,anon,authenticated,service_role;
revoke all on function gfh_private.report_sales_rows(date,date,text,text) from public,anon,authenticated,service_role;
revoke all on function gfh_private.report_summarize_sales(date,date,text,text,text) from public,anon,authenticated,service_role;
revoke all on function gfh_private.report_customer_row(uuid) from public,anon,authenticated,service_role;